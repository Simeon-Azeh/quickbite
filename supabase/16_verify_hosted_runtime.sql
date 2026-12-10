-- DEVELOPMENT verification after 15. Run as SQL Editor postgres; NEVER COMMIT.
-- No real orders, accounts or credentials. All fixtures roll back.
BEGIN;
DO $tests$
DECLARE
  v_key text := encode(sha256(convert_to(gen_random_uuid()::text,'UTF8')),'hex');
  v_session text := encode(sha256(convert_to(gen_random_uuid()::text,'UTF8')),'hex');
  v_owner uuid := gen_random_uuid(); v_other uuid := gen_random_uuid(); v_result jsonb;
BEGIN
  IF NOT public.quickbite_runtime_lease('acquire',v_key,v_owner) THEN RAISE EXCEPTION 'Lease not acquired'; END IF;
  IF public.quickbite_runtime_lease('acquire',v_key,v_other) THEN RAISE EXCEPTION 'Concurrent lease accepted'; END IF;
  PERFORM public.quickbite_runtime_session('put','guest',v_session,v_key,v_owner,'v1.fictional.encrypted.fixture',clock_timestamp()+interval '1 hour');
  v_result:=public.quickbite_runtime_session('get','guest',v_session,v_key,v_owner);
  IF v_result IS DISTINCT FROM to_jsonb('v1.fictional.encrypted.fixture'::text) THEN RAISE EXCEPTION 'Session did not persist'; END IF;
  PERFORM public.quickbite_runtime_session('destroy','guest',v_session,v_key,v_owner);
  IF public.quickbite_runtime_session('get','guest',v_session,v_key,v_owner) IS NOT NULL THEN RAISE EXCEPTION 'Revoked session readable'; END IF;
  BEGIN
    PERFORM public.quickbite_runtime_session('put','guest',v_session,v_key,v_owner,'v1.cannot.resurrect.fixture',clock_timestamp()+interval '1 hour');
    RAISE EXCEPTION 'Revoked session resurrected' USING ERRCODE='XX000';
  EXCEPTION WHEN raise_exception THEN NULL; END;
  -- Expiry permits a new owner; all previous-owner writes must be fenced.
  UPDATE quickbite_private.runtime_leases SET expires_at=clock_timestamp()-interval '1 second' WHERE key=v_key;
  IF NOT public.quickbite_runtime_lease('acquire',v_key,v_other) THEN RAISE EXCEPTION 'Expired lease could not be replaced'; END IF;
  BEGIN
    PERFORM public.quickbite_runtime_session('get','guest',v_session,v_key,v_owner);
    RAISE EXCEPTION 'Old owner was not fenced' USING ERRCODE='XX000';
  EXCEPTION WHEN SQLSTATE '55000' THEN NULL; END;
  BEGIN
    PERFORM public.quickbite_hosted_rpc('quickbite_submit_order','{}'::jsonb,v_key,v_owner);
    RAISE EXCEPTION 'Mutation accepted stale lease' USING ERRCODE='XX000';
  EXCEPTION WHEN SQLSTATE '55000' THEN NULL; END;
  BEGIN
    PERFORM public.quickbite_hosted_rpc('arbitrary_sql','{}'::jsonb,v_key,v_other);
    RAISE EXCEPTION 'Unknown mutation accepted' USING ERRCODE='XX000';
  EXCEPTION WHEN SQLSTATE '22023' THEN NULL; END;
  PERFORM public.quickbite_runtime_lease('release',v_key,v_owner);
  IF NOT EXISTS(SELECT 1 FROM quickbite_private.runtime_leases WHERE key=v_key AND owner=v_other)
    THEN RAISE EXCEPTION 'Old owner released new lease'; END IF;
  -- Fixed-window shared quotas deny the third reservation.
  IF NOT public.quickbite_runtime_quota(jsonb_build_array(jsonb_build_object('key',v_key,'count',2,'seconds',86400)))
    OR NOT public.quickbite_runtime_quota(jsonb_build_array(jsonb_build_object('key',v_key,'count',2,'seconds',86400)))
    THEN RAISE EXCEPTION 'Quota denied valid reservation'; END IF;
  IF public.quickbite_runtime_quota(jsonb_build_array(jsonb_build_object('key',v_key,'count',2,'seconds',86400)))
    THEN RAISE EXCEPTION 'Quota exceeded'; END IF;
  IF has_function_privilege('anon','public.quickbite_runtime_lease(text,text,uuid)','EXECUTE')
    OR has_function_privilege('authenticated','public.quickbite_runtime_session(text,text,text,text,uuid,text,timestamptz)','EXECUTE')
    OR has_function_privilege('anon','public.quickbite_runtime_quota(jsonb)','EXECUTE')
    OR has_function_privilege('authenticated','public.quickbite_hosted_rpc(text,jsonb,text,uuid)','EXECUTE')
    OR has_table_privilege('service_role','quickbite_private.runtime_sessions','SELECT')
    THEN RAISE EXCEPTION 'Private runtime privilege exposed'; END IF;
  RAISE NOTICE 'Hosted runtime fixture checks passed; ROLLBACK follows.';
END; $tests$;
ROLLBACK;

-- Additional TWO-CONNECTION locking check, separately in a development project:
-- A: acquire and COMMIT a lease with known fictional key/owner placeholders.
-- A: BEGIN; SELECT quickbite_private.assert_runtime_lease(key,owner); keep open.
-- A: after its expiry, keep the SHARE lock transaction open for this check only.
-- B: SELECT public.quickbite_runtime_lease('acquire',key,other_owner);
-- B must wait (or hit the configured lock timeout), never enter concurrently.
-- A: ROLLBACK. B can then acquire. Verify old-owner session/guarded RPC rejection.
-- Use fresh random fixture IDs. Remove the fixture lease afterwards as postgres.
-- If an assertion failed earlier, issue ROLLBACK explicitly before continuing.

-- Run once as SQL Editor postgres after 01,02,03,05,06,07,09,11,14.
-- Private encrypted sessions, fenced request leases and atomic bounded quotas.
BEGIN;
DO $guard$ BEGIN
  IF current_user <> 'postgres' THEN RAISE EXCEPTION 'Run as SQL Editor postgres.'; END IF;
END; $guard$;

CREATE TABLE quickbite_private.runtime_sessions (
  namespace text NOT NULL CHECK (namespace IN ('guest','admin','chat')),
  key text NOT NULL CHECK (key ~ '^[0-9a-f]{64}$'),
  data text CHECK (octet_length(data) <= 32768),
  expires_at timestamptz NOT NULL,
  revoked boolean NOT NULL DEFAULT false,
  PRIMARY KEY(namespace,key)
);
CREATE INDEX ON quickbite_private.runtime_sessions(expires_at);
CREATE TABLE quickbite_private.runtime_leases (
  key text PRIMARY KEY CHECK (key ~ '^[0-9a-f]{64}$'), owner uuid NOT NULL, expires_at timestamptz NOT NULL
);
CREATE INDEX ON quickbite_private.runtime_leases(expires_at);
CREATE TABLE quickbite_private.runtime_quotas (
  key text PRIMARY KEY CHECK (key ~ '^[0-9a-f]{64}$'), count integer NOT NULL, expires_at timestamptz NOT NULL
);
CREATE INDEX ON quickbite_private.runtime_quotas(expires_at);
ALTER TABLE quickbite_private.runtime_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE quickbite_private.runtime_leases ENABLE ROW LEVEL SECURITY;
ALTER TABLE quickbite_private.runtime_quotas ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON quickbite_private.runtime_sessions, quickbite_private.runtime_leases, quickbite_private.runtime_quotas
  FROM PUBLIC, anon, authenticated, service_role, quickbite_backend, quickbite_function_owner;

CREATE FUNCTION quickbite_private.assert_runtime_lease(p_key text,p_owner uuid)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog AS $function$
BEGIN
  -- SHARE holds the lease row through the entire protected transaction. A new
  -- owner cannot steal an expired lease while a previous database mutation runs.
  PERFORM 1 FROM quickbite_private.runtime_leases
    WHERE key=p_key AND owner=p_owner AND expires_at>clock_timestamp() FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Request lease unavailable.' USING ERRCODE='55000'; END IF;
END; $function$;
REVOKE ALL ON FUNCTION quickbite_private.assert_runtime_lease(text,uuid)
  FROM PUBLIC,anon,authenticated,service_role,quickbite_backend,quickbite_function_owner;

CREATE FUNCTION public.quickbite_runtime_lease(p_action text,p_key text,p_owner uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $function$
DECLARE v_owner uuid;
BEGIN
  IF p_key IS NULL OR p_key !~ '^[0-9a-f]{64}$' OR p_owner IS NULL THEN RAISE EXCEPTION 'Invalid lease.'; END IF;
  IF p_action='release' THEN
    DELETE FROM quickbite_private.runtime_leases WHERE key=p_key AND owner=p_owner;
    RETURN true;
  END IF;
  IF p_action IS DISTINCT FROM 'acquire' THEN RAISE EXCEPTION 'Invalid lease action.'; END IF;
  PERFORM pg_advisory_xact_lock(150001);
  DELETE FROM quickbite_private.runtime_leases WHERE key IN
    (SELECT key FROM quickbite_private.runtime_leases WHERE expires_at<=clock_timestamp() LIMIT 100);
  IF (SELECT count(*) FROM quickbite_private.runtime_leases)>=10000 THEN RETURN false; END IF;
  INSERT INTO quickbite_private.runtime_leases(key,owner,expires_at)
    VALUES(p_key,p_owner,clock_timestamp()+interval '120 seconds')
    ON CONFLICT(key) DO NOTHING RETURNING owner INTO v_owner;
  RETURN v_owner IS NOT NULL;
END; $function$;

CREATE FUNCTION public.quickbite_runtime_session(p_action text,p_namespace text,p_key text,
  p_lock_key text,p_owner uuid,p_data text DEFAULT NULL,p_expires_at timestamptz DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $function$
DECLARE v_data text;
BEGIN
  PERFORM quickbite_private.assert_runtime_lease(p_lock_key,p_owner);
  IF p_namespace IS NULL OR p_namespace NOT IN ('guest','admin','chat') OR p_key IS NULL OR p_key !~ '^[0-9a-f]{64}$'
    THEN RAISE EXCEPTION 'Invalid session.'; END IF;
  IF p_action='get' THEN
    SELECT data INTO v_data FROM quickbite_private.runtime_sessions
      WHERE namespace=p_namespace AND key=p_key AND NOT revoked AND expires_at>clock_timestamp();
    RETURN to_jsonb(v_data);
  ELSIF p_action='destroy' THEN
    UPDATE quickbite_private.runtime_sessions SET data=NULL,revoked=true WHERE namespace=p_namespace AND key=p_key;
    RETURN 'true'::jsonb;
  ELSIF p_action IS DISTINCT FROM 'put' THEN RAISE EXCEPTION 'Invalid session action.';
  END IF;
  IF p_data IS NULL OR left(p_data,3)<>'v1.' OR octet_length(p_data)>32768 OR p_expires_at IS NULL
    OR NOT isfinite(p_expires_at) OR p_expires_at<=clock_timestamp()
    OR p_expires_at>clock_timestamp()+interval '24 hours 1 minute' THEN RAISE EXCEPTION 'Invalid session data.'; END IF;
  PERFORM pg_advisory_xact_lock(150002);
  DELETE FROM quickbite_private.runtime_sessions WHERE (namespace,key) IN
    (SELECT namespace,key FROM quickbite_private.runtime_sessions WHERE expires_at<clock_timestamp()-interval '1 day' LIMIT 100);
  IF NOT EXISTS(SELECT 1 FROM quickbite_private.runtime_sessions WHERE namespace=p_namespace AND key=p_key)
    AND (SELECT count(*) FROM quickbite_private.runtime_sessions)>=10000 THEN RAISE EXCEPTION 'Session capacity reached.'; END IF;
  INSERT INTO quickbite_private.runtime_sessions(namespace,key,data,expires_at) VALUES(p_namespace,p_key,p_data,p_expires_at)
    ON CONFLICT(namespace,key) DO UPDATE SET data=excluded.data,expires_at=least(runtime_sessions.expires_at,excluded.expires_at)
    WHERE NOT runtime_sessions.revoked AND runtime_sessions.expires_at>clock_timestamp();
  IF NOT FOUND THEN RAISE EXCEPTION 'Session unavailable.'; END IF;
  RETURN 'true'::jsonb;
END; $function$;

CREATE FUNCTION public.quickbite_runtime_quota(p_limits jsonb)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $function$
DECLARE v_item jsonb; v_key text; v_limit integer; v_seconds integer; v_count integer; v_expiry timestamptz;
BEGIN
  IF jsonb_typeof(p_limits) IS DISTINCT FROM 'array' OR jsonb_array_length(p_limits) NOT BETWEEN 1 AND 8
    THEN RAISE EXCEPTION 'Invalid quota.'; END IF;
  -- One short atomic transaction avoids partially checked, racing quota decisions.
  PERFORM pg_advisory_xact_lock(150003);
  DELETE FROM quickbite_private.runtime_quotas WHERE key IN
    (SELECT key FROM quickbite_private.runtime_quotas WHERE expires_at<=clock_timestamp() LIMIT 100);
  FOR v_item IN SELECT value FROM jsonb_array_elements(p_limits) LOOP
    v_key:=v_item->>'key'; v_limit:=(v_item->>'count')::integer; v_seconds:=(v_item->>'seconds')::integer;
    IF v_key IS NULL OR v_key !~ '^[0-9a-f]{64}$' OR v_limit IS NULL OR v_limit NOT BETWEEN 1 AND 10000
      OR v_seconds IS NULL OR v_seconds NOT IN (60,900,3600,86400) THEN RAISE EXCEPTION 'Invalid quota.'; END IF;
    IF NOT EXISTS(SELECT 1 FROM quickbite_private.runtime_quotas WHERE key=v_key)
      AND (SELECT count(*) FROM quickbite_private.runtime_quotas)>=20000 THEN RETURN false; END IF;
    v_expiry:=to_timestamp((floor(extract(epoch FROM clock_timestamp())/v_seconds)+1)*v_seconds);
    INSERT INTO quickbite_private.runtime_quotas AS q(key,count,expires_at) VALUES(v_key,1,v_expiry)
      ON CONFLICT(key) DO UPDATE SET count=CASE WHEN q.expires_at<=clock_timestamp() THEN 1 ELSE least(q.count+1,10001) END,
        expires_at=CASE WHEN q.expires_at<=clock_timestamp() THEN excluded.expires_at ELSE q.expires_at END RETURNING count INTO v_count;
    IF v_count>v_limit THEN RETURN false; END IF;
  END LOOP;
  RETURN true;
END; $function$;

CREATE FUNCTION public.quickbite_hosted_rpc(p_name text,p_args jsonb,p_lock_key text,p_owner uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $function$
BEGIN
  PERFORM quickbite_private.assert_runtime_lease(p_lock_key,p_owner);
  -- No dynamic SQL; existing functions retain all ownership/role/price checks.
  CASE p_name
    WHEN 'quickbite_submit_order' THEN RETURN public.quickbite_submit_order(
      (p_args->>'p_attempt_id')::uuid,p_args->>'p_guest_session_hash',(p_args->>'p_session_expires_at')::timestamptz,
      p_args->>'p_confirmation_token_hash',p_args->'p_payload');
    WHEN 'quickbite_admin_meals' THEN RETURN public.quickbite_admin_meals(
      (p_args->>'p_admin_user_id')::uuid,p_args->>'p_action',p_args->>'p_meal_id',p_args->'p_meal',(p_args->>'p_expected_updated_at')::timestamptz);
    WHEN 'quickbite_admin_orders' THEN RETURN public.quickbite_admin_orders(
      (p_args->>'p_admin_user_id')::uuid,p_args->>'p_action',(p_args->>'p_order_id')::uuid,(p_args->>'p_page')::integer,
      p_args->>'p_expected_status',(p_args->>'p_expected_updated_at')::timestamptz,p_args->>'p_next_status');
    WHEN 'quickbite_request_support_review' THEN RETURN public.quickbite_request_support_review(p_args->>'p_order_reference',p_args->>'p_category');
    ELSE RAISE EXCEPTION 'Operation unavailable.' USING ERRCODE='22023';
  END CASE;
END; $function$;

REVOKE ALL ON FUNCTION public.quickbite_runtime_lease(text,text,uuid),
  public.quickbite_runtime_session(text,text,text,text,uuid,text,timestamptz),
  public.quickbite_runtime_quota(jsonb),public.quickbite_hosted_rpc(text,jsonb,text,uuid)
  FROM PUBLIC,anon,authenticated,service_role,quickbite_backend,quickbite_function_owner;
GRANT EXECUTE ON FUNCTION public.quickbite_runtime_lease(text,text,uuid),
  public.quickbite_runtime_session(text,text,text,text,uuid,text,timestamptz),
  public.quickbite_runtime_quota(jsonb),public.quickbite_hosted_rpc(text,jsonb,text,uuid) TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;

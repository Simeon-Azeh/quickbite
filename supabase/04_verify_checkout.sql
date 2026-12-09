-- OPTIONAL VERIFICATION, not a deployment migration. Run AFTER 03_checkout.sql
-- AND 05_confirmation_recovery.sql (05 is a migration, this file is a test).
-- as SQL Editor postgres in the DEVELOPMENT project only. Uses fictional data.
-- Changes, test orders, and trigger are rolled back. If an assertion interrupts
-- execution, run ROLLBACK separately before doing anything else. Never COMMIT.
BEGIN;

-- Deterministic test prices within this rollback-only transaction.
UPDATE public.meals SET price_fcfa = 2500, is_available = true WHERE id = 'classic-burger';
UPDATE public.meals SET price_fcfa = 2000, is_available = true WHERE id = 'chicken-shawarma';

DO $tests$
DECLARE
  v_session text := repeat('a',64);
  v_secret text := repeat('b',64);
  v_expiry timestamptz := now() + interval '23 hours';
  v_attempt uuid := gen_random_uuid();
  v_other uuid;
  v_payload jsonb := '{"items":[{"meal_id":"classic-burger","quantity":2,"expected_unit_price_fcfa":2500}],"delivery":{"name":"Demo Customer","phone":"000000000","address":"123 Example Street, Demo City","instructions":"Demo only"},"outcome":"success"}';
  v_result jsonb;
  v_original jsonb;
  v_failed boolean;
  v_count integer;
BEGIN
  v_result := public.quickbite_submit_order(v_attempt,v_session,v_expiry,v_secret,v_payload);
  IF v_result->'order'->>'total_fcfa' IS DISTINCT FROM '5000' OR v_result->'order'->>'status' IS DISTINCT FROM 'pending' THEN
    RAISE EXCEPTION '5000 FCFA example failed';
  END IF;
  v_original := v_result->'order';
  IF public.quickbite_recover_attempt(v_attempt,v_session,v_secret) IS DISTINCT FROM v_original OR
     public.quickbite_recover_attempt(v_attempt,repeat('c',64),v_secret) IS NOT NULL THEN
    RAISE EXCEPTION 'Protected attempt recovery failed';
  END IF;
  SELECT count(*) INTO v_count FROM public.order_items WHERE order_id = (v_original->>'id')::uuid;
  IF v_count <> 1 THEN RAISE EXCEPTION 'Expected one saved item'; END IF;

  -- Repricing must NOT change a successful retry's historical result.
  UPDATE public.meals SET price_fcfa = 3000 WHERE id = 'classic-burger';
  v_result := public.quickbite_submit_order(v_attempt,v_session,v_expiry,v_secret,v_payload);
  IF v_result->>'replayed' IS DISTINCT FROM 'true' OR v_result->'order' IS DISTINCT FROM v_original THEN
    RAISE EXCEPTION 'Historical authorized retry failed';
  END IF;
  IF (SELECT count(*) FROM public.orders WHERE checkout_attempt_id = v_attempt) <> 1 THEN
    RAISE EXCEPTION 'Duplicate order created';
  END IF;
  v_failed := false;
  BEGIN
    PERFORM public.quickbite_submit_order(v_attempt,v_session,v_expiry,v_secret,
      jsonb_set(v_payload,'{items,0,quantity}','3'));
  EXCEPTION WHEN SQLSTATE '22023' THEN v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'Conflicting retry accepted'; END IF;
  v_failed := false;
  BEGIN
    PERFORM public.quickbite_submit_order(v_attempt,repeat('c',64),v_expiry,v_secret,v_payload);
  EXCEPTION WHEN SQLSTATE '22023' THEN v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'Cross-session retry accepted'; END IF;
  IF public.quickbite_get_confirmation((v_original->>'id')::uuid,repeat('c',64),v_secret) IS NOT NULL OR
     public.quickbite_get_confirmation((v_original->>'id')::uuid,v_session,repeat('c',64)) IS NOT NULL THEN
    RAISE EXCEPTION 'Unauthorized confirmation exposed';
  END IF;

  v_other := gen_random_uuid();
  v_result := public.quickbite_submit_order(v_other,v_session,v_expiry,repeat('d',64),v_payload);
  IF v_result->>'code' IS DISTINCT FROM 'PRICE_CHANGED' OR v_result->>'total_fcfa' IS DISTINCT FROM '6000' OR
     EXISTS (SELECT 1 FROM public.orders WHERE checkout_attempt_id = v_other) THEN
    RAISE EXCEPTION 'Changed price was not gated before save';
  END IF;
  UPDATE public.meals SET price_fcfa = 2500 WHERE id = 'classic-burger';

  v_other := gen_random_uuid();
  v_result := public.quickbite_submit_order(v_other,v_session,v_expiry,repeat('e',64),
    jsonb_set(v_payload,'{items}',(v_payload->'items') ||
      '[{"meal_id":"chicken-shawarma","quantity":1,"expected_unit_price_fcfa":2000}]'::jsonb));
  IF v_result->'order'->>'total_fcfa' IS DISTINCT FROM '7000' OR v_result->'order'->>'delivery_fee_fcfa' IS DISTINCT FROM '0' THEN
    RAISE EXCEPTION '7000 FCFA / fixed zero fee example failed';
  END IF;
  -- Item order/key order are normalized: reordered equivalent input replays.
  v_result := public.quickbite_submit_order(v_other,v_session,v_expiry,repeat('e',64),
    jsonb_set(v_payload,'{items}',
      '[{"quantity":1,"expected_unit_price_fcfa":2000,"meal_id":"chicken-shawarma"}]'::jsonb || (v_payload->'items')));
  IF v_result->>'replayed' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Canonical item-order retry failed'; END IF;

  v_other := gen_random_uuid();
  v_result := public.quickbite_submit_order(v_other,v_session,v_expiry,repeat('f',64),
    jsonb_set(v_payload,'{outcome}','"failure"'));
  IF v_result->>'code' IS DISTINCT FROM 'SIMULATED_FAILURE' OR
     EXISTS (SELECT 1 FROM public.orders WHERE checkout_attempt_id = v_other) THEN
    RAISE EXCEPTION 'Simulated failure saved an order';
  END IF;

  -- Raw fractions/duplicates/bad IDs are rejected before insertion.
  FOR v_result IN SELECT value FROM jsonb_array_elements(jsonb_build_array(
    jsonb_set(v_payload,'{items,0,quantity}','1.5'),
    jsonb_set(v_payload,'{items,0,quantity}','0'),
    jsonb_set(v_payload,'{items,0,quantity}','100'),
    jsonb_set(v_payload,'{items}',(v_payload->'items') || (v_payload->'items')),
    jsonb_set(v_payload,'{items,0,meal_id}','"missing-meal"'),
    jsonb_set(v_payload,'{delivery,phone}','"letters"'),
    v_payload || '{"total_fcfa":1}'::jsonb
  )) LOOP
    v_failed := false;
    BEGIN
      PERFORM public.quickbite_submit_order(gen_random_uuid(),v_session,v_expiry,repeat('f',64),v_result);
    EXCEPTION WHEN SQLSTATE '22023' THEN v_failed := true;
    END;
    IF NOT v_failed THEN RAISE EXCEPTION 'Invalid payload accepted'; END IF;
  END LOOP;

  UPDATE public.meals SET is_available = false WHERE id = 'classic-burger';
  v_failed := false;
  BEGIN
    PERFORM public.quickbite_submit_order(gen_random_uuid(),v_session,v_expiry,repeat('f',64),v_payload);
  EXCEPTION WHEN SQLSTATE '22023' THEN v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'Unavailable meal accepted'; END IF;
  UPDATE public.meals SET is_available = true WHERE id = 'classic-burger';
  -- Expiry checks use an internally consistent past order window, rolled back.
  UPDATE public.orders SET created_at = now() - interval '2 hours',
    confirmation_expires_at = now() - interval '1 hour', retry_expires_at = now() - interval '1 hour'
    WHERE checkout_attempt_id = v_attempt;
  IF public.quickbite_get_confirmation((v_original->>'id')::uuid,v_session,v_secret) IS NOT NULL THEN
    RAISE EXCEPTION 'Expired confirmation exposed';
  END IF;
  IF public.quickbite_recover_attempt(v_attempt,v_session,v_secret) IS NOT NULL THEN
    RAISE EXCEPTION 'Expired attempt recovery exposed';
  END IF;
  v_failed := false;
  BEGIN
    PERFORM public.quickbite_submit_order(v_attempt,v_session,v_expiry,v_secret,v_payload);
  EXCEPTION WHEN SQLSTATE '22023' THEN v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'Expired retry accepted'; END IF;
  RAISE NOTICE 'PASS: prices, immutable retry, canonical hashing, duplicates, validation, session isolation, failure and availability';
END;
$tests$;

-- Force a CHILD insertion error to prove its already-inserted parent rolls back.
CREATE FUNCTION pg_temp.quickbite_test_reject_item() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $trigger$
BEGIN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Intentional test child failure'; END;
$trigger$;
CREATE TRIGGER quickbite_test_child_failure BEFORE INSERT ON public.order_items
FOR EACH ROW EXECUTE FUNCTION pg_temp.quickbite_test_reject_item();
DO $atomic$
DECLARE v_attempt uuid := gen_random_uuid(); v_failed boolean := false;
BEGIN
  BEGIN
    PERFORM public.quickbite_submit_order(v_attempt,repeat('a',64),now()+interval '23 hours',repeat('9',64),
      '{"items":[{"meal_id":"classic-burger","quantity":2,"expected_unit_price_fcfa":2500}],"delivery":{"name":"Demo Customer","phone":"000000000","address":"123 Example Street, Demo City","instructions":""},"outcome":"success"}');
  EXCEPTION WHEN check_violation THEN v_failed := true;
  END;
  IF NOT v_failed OR EXISTS (SELECT 1 FROM public.orders WHERE checkout_attempt_id=v_attempt) THEN
    RAISE EXCEPTION 'Atomic child/parent rollback failed';
  END IF;
  RAISE NOTICE 'PASS: child insertion failure rolled back parent';
END;
$atomic$;

DO $permissions$
BEGIN
  IF has_function_privilege('anon','public.quickbite_submit_order(uuid,text,timestamptz,text,jsonb)','EXECUTE') OR
     has_function_privilege('authenticated','public.quickbite_get_confirmation(uuid,text,text)','EXECUTE') OR
     has_function_privilege('anon','public.quickbite_recover_attempt(uuid,text,text)','EXECUTE') OR
     has_function_privilege('service_role','public.quickbite_order_result(uuid)','EXECUTE') OR
     has_table_privilege('service_role','public.orders','INSERT') OR
     has_table_privilege('anon','public.orders','SELECT') THEN
    RAISE EXCEPTION 'Unexpected protected function/table grant';
  END IF;
  IF NOT has_function_privilege('service_role','public.quickbite_submit_order(uuid,text,timestamptz,text,jsonb)','EXECUTE') THEN
    RAISE EXCEPTION 'Backend RPC grant missing';
  END IF;
  RAISE NOTICE 'PASS: protected RPC/helper/table permissions';
END;
$permissions$;
ROLLBACK;

-- MANUAL CONCURRENCY TEST (two SQL Editor sessions, fictional test IDs only):
-- A: BEGIN; submit an order; leave transaction open.
-- B: submit SAME attempt/session/payload; it waits, then replays after A commits.
-- B: an UPDATE of a selected meal waits for A's FOR SHARE lock to release.
-- Confirm one saved order and consistent snapshot totals; explicitly approve
-- cleanup of these separately COMMITTED test orders afterward. This rollback-only
-- script cannot itself prove inter-session blocking. Do not use production data.

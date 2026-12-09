-- OPTIONAL TEST, NOT a migration. Run after 07 in the DEVELOPMENT project as postgres.
-- Requires one already provisioned admin profile and the existing fictional burger.
-- Blocks concurrent order/meal changes while testing. ALL fixture changes roll back.
-- If any assertion fails, run ROLLBACK separately. Never COMMIT this script.
BEGIN;
LOCK TABLE public.orders, public.meals IN SHARE ROW EXCLUSIVE MODE;
UPDATE public.meals SET price_fcfa = 2500, is_available = true WHERE id = 'classic-burger';
DO $tests$
DECLARE
  v_admin uuid;
  v_before jsonb;
  v_after jsonb;
  v_result jsonb;
  v_order uuid;
  v_rejected boolean := false;
  v_payload jsonb := '{"items":[{"meal_id":"classic-burger","quantity":2,"expected_unit_price_fcfa":2500}],"delivery":{"name":"Demo Customer","phone":"000000000","address":"123 Example Street, Demo City","instructions":"Demo only"},"outcome":"success"}';
BEGIN
  SELECT id INTO v_admin FROM public.profiles WHERE role = 'admin' LIMIT 1;
  IF v_admin IS NULL THEN RAISE EXCEPTION 'Provision a test administrator first.'; END IF;
  v_before := public.quickbite_admin_dashboard(v_admin);
  v_result := public.quickbite_submit_order(gen_random_uuid(), repeat('a',64), now() + interval '23 hours',
    encode(sha256(gen_random_uuid()::text::bytea),'hex'), v_payload);
  IF v_result->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Test checkout failed'; END IF;
  v_order := (v_result->'order'->>'id')::uuid;
  v_after := public.quickbite_admin_dashboard(v_admin);
  IF (v_after->'metrics'->>'non_cancelled_order_count')::numeric <> (v_before->'metrics'->>'non_cancelled_order_count')::numeric + 1 OR
     (v_after->'metrics'->>'simulated_order_value_fcfa')::numeric <> (v_before->'metrics'->>'simulated_order_value_fcfa')::numeric + 5000 THEN
    RAISE EXCEPTION 'Pending order must count once and add 5000 FCFA';
  END IF;
  -- Test trusted SQL only; this does NOT add a status-changing application endpoint.
  UPDATE public.orders SET status = 'cancelled' WHERE id = v_order;
  v_after := public.quickbite_admin_dashboard(v_admin);
  IF v_after->'metrics' IS DISTINCT FROM v_before->'metrics' THEN
    RAISE EXCEPTION 'Cancelled order must be excluded from metrics';
  END IF;
  IF jsonb_array_length(v_after->'recent_orders') > 10 OR EXISTS (
    SELECT 1 FROM jsonb_array_elements(v_after->'recent_orders') AS r(value)
    WHERE (r.value - 'reference' - 'status' - 'created_at' - 'total_fcfa') <> '{}'::jsonb
  ) THEN RAISE EXCEPTION 'Recent orders must be bounded and contain only approved fields'; END IF;
  BEGIN
    PERFORM public.quickbite_admin_dashboard(NULL);
  EXCEPTION WHEN insufficient_privilege THEN v_rejected := true;
  END;
  IF NOT v_rejected THEN RAISE EXCEPTION 'Missing administrator was accepted'; END IF;
  IF has_function_privilege('anon', 'public.quickbite_admin_dashboard(uuid)', 'EXECUTE') OR
     has_function_privilege('authenticated', 'public.quickbite_admin_dashboard(uuid)', 'EXECUTE') OR
     NOT has_function_privilege('service_role', 'public.quickbite_admin_dashboard(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Incorrect dashboard function permissions';
  END IF;
END;
$tests$;
ROLLBACK;

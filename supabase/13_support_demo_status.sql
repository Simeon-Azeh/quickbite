-- Read-only support status projection. Run once as SQL Editor postgres after 01/02.
-- Other existing application migrations remain unchanged. No new table grants.
BEGIN;
DO $guard$ BEGIN
  IF current_user <> 'postgres' THEN RAISE EXCEPTION 'Run as SQL Editor postgres.'; END IF;
END; $guard$;

-- The agent cannot call this function. Only the backend key can; Express enforces
-- the opt-in flag, support secret and single configured reference before calling.
-- DEFINER is necessary because backend roles have no SELECT on protected orders.
CREATE FUNCTION public.quickbite_support_demo_order_status(p_order_reference text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog
AS $function$
  SELECT jsonb_build_object('order_reference',o.order_reference,'status',o.status,'simulated',true)
  FROM public.orders o
  WHERE o.order_reference = p_order_reference
    AND o.payment_method = 'simulated' AND o.payment_status = 'simulated_success';
$function$;
REVOKE ALL ON FUNCTION public.quickbite_support_demo_order_status(text)
  FROM PUBLIC, anon, authenticated, service_role, quickbite_backend;
GRANT EXECUTE ON FUNCTION public.quickbite_support_demo_order_status(text) TO service_role, quickbite_backend;
NOTIFY pgrst, 'reload schema';
COMMIT;

-- Read-only permission checks, execute selections separately:
-- SELECT has_function_privilege('anon','public.quickbite_support_demo_order_status(text)','EXECUTE') AS must_be_false,
--        has_function_privilege('authenticated','public.quickbite_support_demo_order_status(text)','EXECUTE') AS must_be_false,
--        has_function_privilege('service_role','public.quickbite_support_demo_order_status(text)','EXECUTE') AS must_be_true;
-- Do not grant agent credentials direct table reads or public RPC execution.

-- M04-T05. Run ONCE as SQL Editor postgres AFTER 03_checkout.sql.
-- Read-only recovery by attempt ID: no insertion, no repricing, no resubmission.
-- SECURITY DEFINER is necessary because API roles cannot read protected tables.
BEGIN;
DO $guard$
BEGIN
  IF current_user <> 'postgres' THEN RAISE EXCEPTION 'Run as SQL Editor postgres.'; END IF;
END;
$guard$;

CREATE FUNCTION public.quickbite_recover_attempt(
  p_attempt_id uuid, p_guest_session_hash text, p_confirmation_token_hash text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $function$
DECLARE v_id uuid;
BEGIN
  SELECT id INTO v_id FROM public.orders
  WHERE checkout_attempt_id = p_attempt_id
    AND guest_session_hash = p_guest_session_hash
    AND confirmation_token_hash = p_confirmation_token_hash
    AND confirmation_expires_at > clock_timestamp()
    AND retry_expires_at > clock_timestamp();
  IF v_id IS NULL THEN RETURN NULL; END IF;
  RETURN public.quickbite_order_result(v_id);
END;
$function$;
REVOKE ALL ON FUNCTION public.quickbite_recover_attempt(uuid,text,text)
  FROM PUBLIC, anon, authenticated, service_role, quickbite_backend, quickbite_function_owner;
GRANT EXECUTE ON FUNCTION public.quickbite_recover_attempt(uuid,text,text)
  TO service_role, quickbite_backend;
NOTIFY pgrst, 'reload schema';
COMMIT;

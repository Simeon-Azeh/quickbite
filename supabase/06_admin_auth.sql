-- M05-T01: run once as SQL Editor postgres after successful migrations 01, 02, 03, 05.
-- No accounts, passwords, public profile access or meal/order write grants.
BEGIN;
DO $guard$
BEGIN
  IF current_user <> 'postgres' THEN
    RAISE EXCEPTION 'Run as SQL Editor postgres.';
  END IF;
END;
$guard$;

-- A narrow backend-only role lookup. Supabase Auth /user verifies identity first;
-- Express supplies that verified UUID, never an ID taken from the browser body.
-- DEFINER is necessary because the backend has no SELECT grant on profiles.
CREATE FUNCTION public.quickbite_is_admin(p_user_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles AS p
    WHERE p.id = p_user_id AND p.role = 'admin'
  );
$function$;
REVOKE ALL ON FUNCTION public.quickbite_is_admin(uuid)
  FROM PUBLIC, anon, authenticated, service_role, quickbite_backend;
GRANT EXECUTE ON FUNCTION public.quickbite_is_admin(uuid) TO service_role, quickbite_backend;
-- Keep profiles inaccessible to ordinary clients, including authenticated users.
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.profiles FROM PUBLIC, anon, authenticated, service_role, quickbite_backend;
NOTIFY pgrst, 'reload schema';
COMMIT;

-- Read-only permission verification, run separately:
-- SELECT has_function_privilege('anon', 'public.quickbite_is_admin(uuid)', 'EXECUTE') AS anon_must_be_false,
--        has_function_privilege('authenticated', 'public.quickbite_is_admin(uuid)', 'EXECUTE') AS authenticated_must_be_false,
--        has_function_privilege('service_role', 'public.quickbite_is_admin(uuid)', 'EXECUTE') AS backend_must_be_true;
-- SELECT has_table_privilege('authenticated', 'public.profiles', 'INSERT') AS must_be_false;

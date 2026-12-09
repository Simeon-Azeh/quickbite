-- QuickBite M04-T03 prerequisites. Run SECOND, as SQL Editor postgres,
-- after 01_schema_seed.sql. Prepared only: not executed against Supabase.
-- One-time migration; no destructive reset or existing-policy replacement.
BEGIN;

DO $guard$
BEGIN
  IF current_user <> 'postgres' THEN
    RAISE EXCEPTION 'Run this migration as the SQL Editor postgres role.';
  END IF;
END;
$guard$;

-- SECTION 1: Permission groups, NOT user accounts or administrator provisioning.
-- No password, LOGIN, API exposure, elevated role attributes, or browser membership.
CREATE ROLE quickbite_backend NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE
  NOINHERIT NOREPLICATION NOBYPASSRLS;
CREATE ROLE quickbite_function_owner NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE
  NOINHERIT NOREPLICATION NOBYPASSRLS;
-- Role creation already establishes role-management authority for its creator.
-- Grant ordinary membership for managing defaults, not ADMIN OPTION back to
-- postgres: that circular ADMIN grant can fail with SQLSTATE 0LP01 on Supabase.
-- Browsers/authenticator receive no membership.
GRANT quickbite_function_owner TO postgres;

-- SECTION 2: Explicit current grants and RLS. No private-table policies = deny.
ALTER TABLE public.meals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.meals, public.orders, public.order_items, public.profiles
  FROM PUBLIC, anon, authenticated, service_role, quickbite_backend, quickbite_function_owner;
REVOKE CREATE ON SCHEMA public FROM PUBLIC, anon, authenticated, service_role,
  quickbite_backend, quickbite_function_owner;
GRANT USAGE ON SCHEMA public TO anon, authenticated, quickbite_backend;

-- Only catalogue fields are public; RLS also limits which rows can be read.
GRANT SELECT (id, name, description, category, image_reference, price_fcfa, is_available)
  ON public.meals TO anon, authenticated, quickbite_backend;
CREATE POLICY meals_read_available ON public.meals
  FOR SELECT TO anon, authenticated, quickbite_backend
  USING (is_available = true);

-- No policies or grants for guest order/item/profile access, or any guest writes.
-- In M04-T04 explicitly grant the backend EXECUTE on reviewed checkout/confirmation
-- functions only. Give their owner only required table privileges and narrow
-- policies; verify session ownership INSIDE privileged functions before returning
-- data. Do not solve permissions by disabling RLS or giving the backend BYPASSRLS.
-- Create the dedicated backend LOGIN and excluded credentials in a later secure
-- setup step, then grant only quickbite_backend membership. Never connect Express
-- as postgres or with a service-role API key merely to bypass these restrictions.

-- SECTION 3: Private helpers and restrictive future application privileges.
REVOKE ALL ON SCHEMA quickbite_private FROM PUBLIC, anon, authenticated,
  service_role, quickbite_backend, quickbite_function_owner;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA quickbite_private
  FROM PUBLIC, anon, authenticated, service_role, quickbite_backend, quickbite_function_owner;

-- Explicitly remove global PUBLIC EXECUTE first; schema defaults are additive.
-- These defaults apply to FUTURE functions of the named creators, not existing
-- platform functions. All QuickBite functions must use these migration creators.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres, quickbite_function_owner
  REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon, authenticated, service_role, quickbite_backend;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres, quickbite_function_owner
  IN SCHEMA public, quickbite_private
  REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon, authenticated, service_role, quickbite_backend;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres, quickbite_function_owner
  IN SCHEMA public, quickbite_private
  REVOKE ALL ON TABLES FROM PUBLIC, anon, authenticated, service_role, quickbite_backend;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres, quickbite_function_owner
  IN SCHEMA public, quickbite_private
  REVOKE ALL ON SEQUENCES FROM PUBLIC, anon, authenticated, service_role, quickbite_backend;

-- Do not revoke execution on ALL existing public functions: that could alter
-- Supabase/platform or unrelated application functionality. Future application
-- functions must receive explicit REVOKE/GRANT statements in their own migration.
-- Table owners and platform BYPASSRLS roles remain privileged by PostgreSQL
-- design. Their keys are not public-client credentials; keep them off the frontend.

-- SECTION 4: M05 boundary.
-- profiles remains EMPTY. No Auth account, profile insert, administrator policy,
-- self-promotion path, login page, or dashboard is created here. M05 provisions
-- admins through a controlled process and adds reviewed admin-only operations.

COMMIT;

-- OPTIONAL READ-ONLY VERIFICATION (run selections separately in SQL Editor):
-- SELECT c.relname, c.relrowsecurity
-- FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
-- WHERE n.nspname = 'public' AND c.relname IN ('meals','orders','order_items','profiles');
-- SELECT tablename, policyname, roles, cmd, qual, with_check
-- FROM pg_policies WHERE schemaname = 'public'
-- AND tablename IN ('meals','orders','order_items','profiles');
-- Expected: just meals_read_available, SELECT, is_available = true.
-- SELECT grantee, table_name, privilege_type FROM information_schema.table_privileges
-- WHERE table_schema = 'public' AND table_name IN ('meals','orders','order_items','profiles');
-- SELECT grantee, table_name, column_name, privilege_type
-- FROM information_schema.column_privileges WHERE table_schema = 'public'
-- AND table_name IN ('meals','orders','order_items','profiles');
-- SELECT rolname, rolcanlogin, rolsuper, rolcreaterole, rolbypassrls FROM pg_roles
-- WHERE rolname IN ('quickbite_backend','quickbite_function_owner');
-- SELECT defaclrole::regrole, defaclnamespace::regnamespace, defaclobjtype, defaclacl
-- FROM pg_default_acl WHERE defaclrole IN
-- ('postgres'::regrole, 'quickbite_function_owner'::regrole);
-- SELECT has_function_privilege('anon', 'quickbite_private.utf16_length(text)', 'EXECUTE');
-- Expected false; check authenticated and quickbite_backend too.
-- SELECT has_table_privilege('anon', 'public.orders', 'SELECT'),
--        has_table_privilege('authenticated', 'public.profiles', 'INSERT'),
--        has_table_privilege('quickbite_backend', 'public.order_items', 'INSERT');
-- Expected false for all three.

-- BEHAVIOR CHECKS: SQL Editor postgres bypasses RLS as owner, so its normal SELECT
-- output does not prove guest isolation. In a separate rollback-only test:
-- BEGIN;
-- SET LOCAL ROLE anon;
-- SELECT id, name, price_fcfa FROM public.meals; -- four seeded available meals
-- SELECT id FROM public.meals WHERE is_available = false; -- zero rows
-- ROLLBACK;
-- Repeat using authenticated and the backend role (as a permitted test operator).
-- To prove filtering, mark one meal unavailable as postgres INSIDE a test
-- transaction, SET LOCAL ROLE anon, query approved columns, RESET ROLE, ROLLBACK.
-- Test each forbidden SELECT/INSERT/UPDATE/DELETE individually in its own
-- BEGIN/ROLLBACK (or SAVEPOINT): orders/items/profiles access and meal writes
-- must fail. Do not use SELECT * for meals: timestamps are intentionally not granted.
-- No negative/behavior tests in this comment block have been run remotely.

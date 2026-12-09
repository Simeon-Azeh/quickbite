-- QuickBite M04-T02. Run FIRST in the SQL Editor of the NEW development project,
-- as postgres. Then run 02_security.sql. Neither file has been executed remotely.
-- One-time migration: existing names cause a transaction rollback, not a reset.
-- No DROP/TRUNCATE, no administrator accounts, no checkout functions.
-- Limits implement the bounded proposals in docs/M04_IMPLEMENTATION_PLAN.md.
BEGIN;

DO $guard$
BEGIN
  IF current_user <> 'postgres' THEN
    RAISE EXCEPTION 'Run this migration as the SQL Editor postgres role.';
  END IF;
END;
$guard$;

-- SECTION 1: Private validation/timestamp helpers (not checkout operations).
CREATE SCHEMA quickbite_private AUTHORIZATION postgres;
REVOKE ALL ON SCHEMA quickbite_private FROM PUBLIC, anon, authenticated, service_role;

-- New functions normally inherit PUBLIC EXECUTE globally. Remove that default
-- for the migration creator, then remove schema-specific API defaults too.
-- This changes FUTURE postgres-created functions database-wide, not existing
-- Supabase functions. IN SCHEMA alone cannot undo global PUBLIC EXECUTE.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres
  REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public, quickbite_private
  REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon, authenticated, service_role;

-- JavaScript counts UTF-16 units: supplementary Unicode characters count as two.
CREATE FUNCTION quickbite_private.utf16_length(value text)
RETURNS integer
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE SECURITY INVOKER
SET search_path = pg_catalog
AS $function$
  SELECT coalesce(sum(CASE WHEN ascii(ch) > 65535 THEN 2 ELSE 1 END), 0)::integer
  FROM string_to_table(value, NULL) AS characters(ch);
$function$;

CREATE FUNCTION quickbite_private.touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER
SET search_path = pg_catalog
AS $function$
BEGIN
  NEW.updated_at := greatest(clock_timestamp(), OLD.updated_at);
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION quickbite_private.utf16_length(text),
  quickbite_private.touch_updated_at() FROM PUBLIC, anon, authenticated, service_role;

-- SECTION 2: Current menu. Text IDs preserve existing saved browser carts.
CREATE TABLE public.meals (
  id text PRIMARY KEY,
  name text NOT NULL,
  description text NOT NULL,
  category text NOT NULL,
  image_reference text NOT NULL,
  price_fcfa integer NOT NULL,
  is_available boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT meals_id_format CHECK (id ~ '^[a-z0-9-]{1,64}$'),
  CONSTRAINT meals_name_valid CHECK (name = btrim(name) AND char_length(name) BETWEEN 1 AND 120),
  CONSTRAINT meals_description_valid CHECK (description = btrim(description) AND char_length(description) BETWEEN 1 AND 1000),
  CONSTRAINT meals_category_valid CHECK (category = btrim(category) AND char_length(category) BETWEEN 1 AND 80),
  CONSTRAINT meals_image_local CHECK (image_reference ~ '^assets/images/[a-z0-9-]+\.(jpg|jpeg|png|webp)$'),
  CONSTRAINT meals_price_bounds CHECK (price_fcfa BETWEEN 1 AND 1000000),
  CONSTRAINT meals_timestamps CHECK (isfinite(created_at) AND isfinite(updated_at) AND updated_at >= created_at)
);

CREATE TRIGGER meals_touch_updated_at BEFORE UPDATE ON public.meals
FOR EACH ROW EXECUTE FUNCTION quickbite_private.touch_updated_at();

-- SECTION 3: Accepted simulated orders. Fictional delivery data only.
CREATE TABLE public.orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_reference text NOT NULL UNIQUE DEFAULT ('QB-DEMO-' || gen_random_uuid()::text),
  recipient_name text NOT NULL,
  recipient_phone text NOT NULL,
  delivery_address text NOT NULL,
  delivery_instructions text,
  status text NOT NULL DEFAULT 'pending',
  subtotal_fcfa integer NOT NULL,
  delivery_fee_fcfa integer NOT NULL DEFAULT 0,
  total_fcfa integer NOT NULL,
  payment_method text NOT NULL DEFAULT 'simulated',
  payment_status text NOT NULL DEFAULT 'simulated_success',
  checkout_attempt_id uuid NOT NULL UNIQUE,
  checkout_payload_hash text NOT NULL,
  guest_session_hash text NOT NULL,
  confirmation_token_hash text NOT NULL UNIQUE,
  confirmation_expires_at timestamptz NOT NULL,
  retry_expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT orders_reference_valid CHECK (order_reference = btrim(order_reference) AND char_length(order_reference) BETWEEN 1 AND 80),
  CONSTRAINT orders_name_valid CHECK (recipient_name = btrim(recipient_name) AND quickbite_private.utf16_length(recipient_name) BETWEEN 2 AND 80),
  -- Backend removes allowed phone separators before storing; leading zeroes stay.
  CONSTRAINT orders_phone_normalized CHECK (recipient_phone ~ '^\+?[0-9]{7,15}$'),
  CONSTRAINT orders_address_valid CHECK (delivery_address = btrim(delivery_address) AND quickbite_private.utf16_length(delivery_address) BETWEEN 10 AND 250),
  CONSTRAINT orders_instructions_valid CHECK (delivery_instructions IS NULL OR
    (delivery_instructions = btrim(delivery_instructions) AND quickbite_private.utf16_length(delivery_instructions) BETWEEN 1 AND 300)),
  CONSTRAINT orders_status_valid CHECK (status IN ('pending', 'preparing', 'out_for_delivery', 'delivered', 'cancelled')),
  CONSTRAINT orders_subtotal_bounds CHECK (subtotal_fcfa BETWEEN 1 AND 1980000000),
  CONSTRAINT orders_fee_fixed CHECK (delivery_fee_fcfa = 0),
  CONSTRAINT orders_total_bounds CHECK (total_fcfa BETWEEN 1 AND 1980000000),
  CONSTRAINT orders_total_matches CHECK (total_fcfa::bigint = subtotal_fcfa::bigint + delivery_fee_fcfa::bigint),
  CONSTRAINT orders_payment_simulated CHECK (payment_method = 'simulated' AND payment_status = 'simulated_success'),
  CONSTRAINT orders_payload_hash_valid CHECK (checkout_payload_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT orders_session_hash_valid CHECK (guest_session_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT orders_confirmation_hash_valid CHECK (confirmation_token_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT orders_timestamps CHECK (isfinite(created_at) AND isfinite(updated_at) AND updated_at >= created_at),
  CONSTRAINT orders_confirmation_window CHECK (isfinite(confirmation_expires_at) AND
    confirmation_expires_at > created_at AND confirmation_expires_at <= created_at + interval '24 hours'),
  CONSTRAINT orders_retry_window CHECK (isfinite(retry_expires_at) AND
    retry_expires_at > created_at AND retry_expires_at <= created_at + interval '24 hours'),
  CONSTRAINT orders_shared_expiry CHECK (retry_expires_at = confirmation_expires_at)
);

COMMENT ON COLUMN public.orders.confirmation_token_hash IS
  'Included per the current schema request in addition to guest_session_hash. SHA-256/HMAC hex only; never a raw token. A live authorized guest session is still mandatory. Future backend must define a server-held per-order secret; no bearer token in browser storage or URLs.';
COMMENT ON COLUMN public.orders.guest_session_hash IS
  'Server-derived session HMAC. Never accept ownership from a browser field. Access also requires a live server session and unexpired authorization.';

CREATE TRIGGER orders_touch_updated_at BEFORE UPDATE ON public.orders
FOR EACH ROW EXECUTE FUNCTION quickbite_private.touch_updated_at();
CREATE INDEX orders_guest_session_expiry_idx ON public.orders (guest_session_hash, confirmation_expires_at);
CREATE INDEX orders_created_at_idx ON public.orders (created_at);

-- SECTION 4: Immutable-at-application-level historical meal snapshots.
CREATE TABLE public.order_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE RESTRICT,
  meal_id text REFERENCES public.meals(id) ON DELETE SET NULL,
  meal_name text NOT NULL,
  unit_price_fcfa integer NOT NULL,
  quantity integer NOT NULL,
  line_total_fcfa integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT order_items_one_meal UNIQUE (order_id, meal_id),
  CONSTRAINT order_items_meal_name_valid CHECK (meal_name = btrim(meal_name) AND char_length(meal_name) BETWEEN 1 AND 120),
  CONSTRAINT order_items_price_bounds CHECK (unit_price_fcfa BETWEEN 1 AND 1000000),
  CONSTRAINT order_items_quantity_bounds CHECK (quantity BETWEEN 1 AND 99),
  CONSTRAINT order_items_line_bounds CHECK (line_total_fcfa BETWEEN 1 AND 99000000),
  CONSTRAINT order_items_line_matches CHECK (line_total_fcfa::bigint = unit_price_fcfa::bigint * quantity::bigint),
  CONSTRAINT order_items_timestamp CHECK (isfinite(created_at))
);
CREATE INDEX order_items_meal_id_idx ON public.order_items (meal_id);

-- SECTION 5: Reserved administrator profile metadata, not passwords/accounts.
CREATE TABLE public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role = 'admin'),
  created_at timestamptz NOT NULL DEFAULT now() CHECK (isfinite(created_at))
);

-- SECTION 6: Fail closed before this file commits, even before 02_security.sql.
ALTER TABLE public.meals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.meals, public.orders, public.order_items, public.profiles
  FROM PUBLIC, anon, authenticated, service_role;

-- Cross-row guarantees are intentionally NOT claimed by these CHECK constraints:
-- at least one / at most 20 items, sum(items) = subtotal, required live meal on
-- creation, trusted snapshots, allowed status transitions, session ownership,
-- and idempotency payload matching belong to the M04-T04 transaction functions.
-- PostgreSQL can round fractional values cast to integer: the future request
-- function must validate raw JSON number types/integrality BEFORE any cast.
-- No application role can insert/edit orders/items directly in these scripts.

-- SECTION 7: Exact fictional seed from data/meals.json. Existing local images
-- stay on disk. No UPDATE/upsert that could overwrite later administrator edits.
INSERT INTO public.meals (id, name, description, category, image_reference, price_fcfa, is_available)
VALUES
  ('classic-burger', 'Classic Burger',
   'A satisfying burger with a juicy patty, crisp lettuce, and a soft bun.',
   'Burgers', 'assets/images/classic-burger.jpg', 2500, true),
  ('margherita-pizza', 'Margherita Pizza',
   'A golden pizza topped with tomato sauce, melted cheese, and basil.',
   'Pizza', 'assets/images/margherita-pizza.jpg', 4000, true),
  ('grilled-chicken', 'Grilled Chicken',
   'Tender grilled chicken with a savoury seasoning and a golden finish.',
   'Chicken', 'assets/images/grilled-chicken.jpg', 3000, true),
  ('chicken-shawarma', 'Chicken Shawarma',
   'Seasoned chicken, crunchy vegetables, and a creamy sauce in a soft wrap.',
   'Wraps', 'assets/images/chicken-shawarma.jpg', 2000, true);

COMMIT;

-- OPTIONAL VERIFICATION: select and run these read-only queries after both files.
-- SELECT id, name, description, category, image_reference, price_fcfa, is_available
-- FROM public.meals ORDER BY id;
-- SELECT table_name, column_name, data_type, is_nullable, column_default
-- FROM information_schema.columns
-- WHERE table_schema = 'public' AND table_name IN ('meals','orders','order_items','profiles')
-- ORDER BY table_name, ordinal_position;
-- SELECT conrelid::regclass AS table_name, conname, pg_get_constraintdef(oid)
-- FROM pg_constraint
-- WHERE conrelid IN ('public.meals'::regclass, 'public.orders'::regclass,
--                   'public.order_items'::regclass, 'public.profiles'::regclass)
-- ORDER BY table_name, conname;
-- SELECT count(*) AS reserved_profiles_should_be_zero FROM public.profiles;
-- Negative tests belong in a separate BEGIN ... ROLLBACK session: invalid price,
-- quantity 0/100, invalid hash, nonzero fee, inconsistent line/total, duplicate
-- attempt, invalid status, orphan item/profile. Use SAVEPOINT for expected errors.
-- Test meal deletion with fictional order fixtures in that rollback session:
-- item must remain, meal_id becomes NULL, name/price snapshots stay unchanged.

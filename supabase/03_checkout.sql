-- M04-T04: run once as SQL Editor postgres AFTER 01_schema_seed.sql and
-- corrected 02_security.sql. No remote execution has been performed by Codex.
-- REST RPC integration: only the trusted backend's secret-key service_role and
-- reserved quickbite_backend may call the entry points. No table grants added.
-- SECURITY DEFINER is needed because API roles have no order-table privileges.
-- Functions are owned by the migration's postgres role, use pg_catalog only as
-- search_path, qualify all app objects, and contain no dynamic SQL. This avoids
-- managed-role ownership grants and keeps privileged writes inside audited code.
BEGIN;
DO $guard$
BEGIN
  IF current_user <> 'postgres' THEN RAISE EXCEPTION 'Run as SQL Editor postgres.'; END IF;
END;
$guard$;

-- SECTION 1: Internal serializer; never callable by API roles. No hashes/secrets.
CREATE FUNCTION public.quickbite_order_result(p_order_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER
SET search_path = pg_catalog
AS $function$
  SELECT jsonb_build_object(
    'id', o.id, 'reference', o.order_reference, 'status', o.status,
    'payment', 'Simulated success - no money charged',
    'subtotal_fcfa', o.subtotal_fcfa, 'delivery_fee_fcfa', o.delivery_fee_fcfa,
    'total_fcfa', o.total_fcfa,
    'delivery', jsonb_build_object('name', o.recipient_name, 'phone', o.recipient_phone,
      'address', o.delivery_address, 'instructions', coalesce(o.delivery_instructions, '')),
    'items', (SELECT jsonb_agg(jsonb_build_object('meal_id', i.meal_id,
      'name', i.meal_name, 'unit_price_fcfa', i.unit_price_fcfa,
      'quantity', i.quantity, 'line_total_fcfa', i.line_total_fcfa) ORDER BY i.meal_name, i.id)
      FROM public.order_items i WHERE i.order_id = o.id)
  ) FROM public.orders o WHERE o.id = p_order_id;
$function$;
REVOKE ALL ON FUNCTION public.quickbite_order_result(uuid)
  FROM PUBLIC, anon, authenticated, service_role, quickbite_backend, quickbite_function_owner;

-- SECTION 2: Canonical validation, authorized retries, locked pricing, atomic save.
-- p_payload = {items:[{meal_id,quantity,expected_unit_price_fcfa}],
--              delivery:{name,phone,address,instructions},outcome:success|failure}
-- Session identity, session expiry, and confirmation hash come ONLY from Express.
CREATE FUNCTION public.quickbite_submit_order(
  p_attempt_id uuid, p_guest_session_hash text, p_session_expires_at timestamptz,
  p_confirmation_token_hash text, p_payload jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $function$
DECLARE
  v_delivery jsonb;
  v_items jsonb;
  v_canonical jsonb;
  v_hash text;
  v_name text;
  v_phone text;
  v_raw_phone text;
  v_address text;
  v_instructions text;
  v_outcome text;
  v_item jsonb;
  v_meal public.meals%ROWTYPE;
  v_existing public.orders%ROWTYPE;
  v_id uuid;
  v_quantity integer;
  v_subtotal bigint := 0;
  v_quote jsonb := '[]'::jsonb;
  v_price_changed boolean := false;
BEGIN
  IF p_attempt_id IS NULL OR p_guest_session_hash IS NULL OR
     p_guest_session_hash !~ '^[0-9a-f]{64}$' OR p_confirmation_token_hash IS NULL OR
     p_confirmation_token_hash !~ '^[0-9a-f]{64}$' OR p_session_expires_at IS NULL OR
     NOT isfinite(p_session_expires_at) OR p_session_expires_at <= clock_timestamp() OR
     p_session_expires_at > clock_timestamp() + interval '24 hours' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid checkout session.';
  END IF;
  IF p_payload IS NULL OR octet_length(p_payload::text) > 16384 OR
     jsonb_typeof(p_payload) <> 'object' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid checkout payload.';
  END IF;
  IF (SELECT count(*) FROM jsonb_object_keys(p_payload)) <> 3 OR
     NOT (p_payload ?& ARRAY['items','delivery','outcome']) OR
     jsonb_typeof(p_payload->'items') <> 'array' OR
     jsonb_typeof(p_payload->'delivery') <> 'object' OR
     jsonb_typeof(p_payload->'outcome') <> 'string' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid checkout fields.';
  END IF;
  v_outcome := p_payload->>'outcome';
  v_delivery := p_payload->'delivery';
  IF v_outcome NOT IN ('success','failure') OR
     jsonb_array_length(p_payload->'items') NOT BETWEEN 1 AND 20 OR
     (SELECT count(*) FROM jsonb_object_keys(v_delivery)) <> 4 OR
     NOT (v_delivery ?& ARRAY['name','phone','address','instructions']) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid checkout fields.';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_each(v_delivery) e WHERE jsonb_typeof(e.value) <> 'string') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Delivery fields must be text.';
  END IF;
  -- Express applies JavaScript trim first. Database validates normalized bounds
  -- using the same UTF-16 length helper as existing schema constraints.
  v_name := btrim(v_delivery->>'name');
  v_raw_phone := btrim(v_delivery->>'phone');
  v_phone := regexp_replace(v_raw_phone, '[[:space:]().-]', '', 'g');
  v_address := btrim(v_delivery->>'address');
  v_instructions := btrim(v_delivery->>'instructions');
  IF quickbite_private.utf16_length(v_name) NOT BETWEEN 2 AND 80 OR
     quickbite_private.utf16_length(v_raw_phone) > 64 OR
     v_raw_phone !~ '^\+?[0-9[:space:]().-]+$' OR v_phone !~ '^\+?[0-9]{7,15}$' OR
     quickbite_private.utf16_length(v_address) NOT BETWEEN 10 AND 250 OR
     quickbite_private.utf16_length(v_delivery->>'instructions') > 300 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid fictional delivery details.';
  END IF;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_payload->'items') LOOP
    IF jsonb_typeof(v_item) <> 'object' THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid cart entry.';
    END IF;
    IF (SELECT count(*) FROM jsonb_object_keys(v_item)) <> 3 OR
       NOT (v_item ?& ARRAY['meal_id','quantity','expected_unit_price_fcfa']) OR
       jsonb_typeof(v_item->'meal_id') <> 'string' OR
       (v_item->>'meal_id') !~ '^[a-z0-9-]{1,64}$' OR
       jsonb_typeof(v_item->'quantity') <> 'number' OR
       jsonb_typeof(v_item->'expected_unit_price_fcfa') <> 'number' THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid cart entry.';
    END IF;
    -- Check numeric integrality BEFORE casting: integer casts can round fractions.
    IF (v_item->>'quantity')::numeric <> trunc((v_item->>'quantity')::numeric) OR
       (v_item->>'quantity')::numeric NOT BETWEEN 1 AND 99 OR
       (v_item->>'expected_unit_price_fcfa')::numeric <> trunc((v_item->>'expected_unit_price_fcfa')::numeric) OR
       (v_item->>'expected_unit_price_fcfa')::numeric NOT BETWEEN 1 AND 1000000 THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid quantity or expected price.';
    END IF;
  END LOOP;
  IF (SELECT count(DISTINCT item->>'meal_id') FROM jsonb_array_elements(p_payload->'items') item)
      <> jsonb_array_length(p_payload->'items') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Duplicate meal identifiers.';
  END IF;
  SELECT jsonb_agg(jsonb_build_object('meal_id', item->>'meal_id',
    'quantity', (item->>'quantity')::integer,
    'expected_unit_price_fcfa', (item->>'expected_unit_price_fcfa')::integer)
    ORDER BY item->>'meal_id') INTO v_items
  FROM jsonb_array_elements(p_payload->'items') item;
  v_canonical := jsonb_build_object('items', v_items, 'outcome', v_outcome,
    'delivery', jsonb_build_object('name',v_name,'phone',v_phone,'address',v_address,'instructions',v_instructions));
  v_hash := encode(sha256(convert_to(v_canonical::text, 'UTF8')), 'hex');

  -- Serialize identical attempt IDs. A collision only serializes unrelated calls.
  PERFORM pg_advisory_xact_lock(hashtextextended(p_attempt_id::text, 0));
  SELECT * INTO v_existing FROM public.orders WHERE checkout_attempt_id = p_attempt_id;
  IF FOUND THEN
    IF v_existing.guest_session_hash <> p_guest_session_hash OR
       v_existing.checkout_payload_hash <> v_hash OR
       v_existing.confirmation_token_hash <> p_confirmation_token_hash OR
       v_existing.retry_expires_at <= clock_timestamp() THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Checkout attempt cannot be reused.';
    END IF;
    -- Crucially return the stored snapshot BEFORE reading today's prices.
    RETURN jsonb_build_object('ok',true,'replayed',true,'order',public.quickbite_order_result(v_existing.id));
  END IF;

  -- Sorted row locks prevent concurrent price/availability edits/deletion until
  -- this transaction finishes and avoid inconsistent multi-meal snapshots.
  PERFORM m.id FROM public.meals m
    WHERE m.id IN (SELECT item->>'meal_id' FROM jsonb_array_elements(v_items) item)
    ORDER BY m.id FOR SHARE;
  FOR v_item IN SELECT value FROM jsonb_array_elements(v_items) LOOP
    SELECT * INTO v_meal FROM public.meals WHERE id = v_item->>'meal_id';
    IF NOT FOUND OR NOT v_meal.is_available THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'A selected meal is missing or unavailable.';
    END IF;
    v_quantity := (v_item->>'quantity')::integer;
    v_subtotal := v_subtotal + v_meal.price_fcfa::bigint * v_quantity;
    v_price_changed := v_price_changed OR v_meal.price_fcfa <> (v_item->>'expected_unit_price_fcfa')::integer;
    v_quote := v_quote || jsonb_build_array(jsonb_build_object('meal_id',v_meal.id,
      'name',v_meal.name,'quantity',v_quantity,'unit_price_fcfa',v_meal.price_fcfa,
      'line_total_fcfa',v_meal.price_fcfa::bigint * v_quantity));
  END LOOP;
  IF v_subtotal NOT BETWEEN 1 AND 1980000000 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Order amount exceeds the permitted limit.';
  END IF;
  IF v_price_changed THEN
    RETURN jsonb_build_object('ok',false,'code','PRICE_CHANGED','items',v_quote,
      'subtotal_fcfa',v_subtotal,'delivery_fee_fcfa',0,'total_fcfa',v_subtotal);
  END IF;
  IF v_outcome = 'failure' THEN
    RETURN jsonb_build_object('ok',false,'code','SIMULATED_FAILURE');
  END IF;
  IF p_session_expires_at <= clock_timestamp() THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Checkout session expired.';
  END IF;

  INSERT INTO public.orders (recipient_name,recipient_phone,delivery_address,delivery_instructions,
    status,subtotal_fcfa,delivery_fee_fcfa,total_fcfa,payment_method,payment_status,
    checkout_attempt_id,checkout_payload_hash,guest_session_hash,confirmation_token_hash,
    confirmation_expires_at,retry_expires_at)
  VALUES (v_name,v_phone,v_address,nullif(v_instructions,''),'pending',v_subtotal::integer,0,
    v_subtotal::integer,'simulated','simulated_success',p_attempt_id,v_hash,p_guest_session_hash,
    p_confirmation_token_hash,p_session_expires_at,p_session_expires_at) RETURNING id INTO v_id;
  INSERT INTO public.order_items (order_id,meal_id,meal_name,unit_price_fcfa,quantity,line_total_fcfa)
  SELECT v_id, item->>'meal_id', item->>'name', (item->>'unit_price_fcfa')::integer,
    (item->>'quantity')::integer, (item->>'line_total_fcfa')::integer
  FROM jsonb_array_elements(v_quote) item;
  RETURN jsonb_build_object('ok',true,'replayed',false,'order',public.quickbite_order_result(v_id));
  -- Unhandled exceptions roll back both parent and children automatically.
END;
$function$;

-- SECTION 3: Protected confirmation. Never authorize by reference/UUID alone.
CREATE FUNCTION public.quickbite_get_confirmation(
  p_order_id uuid, p_guest_session_hash text, p_confirmation_token_hash text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $function$
DECLARE v_id uuid;
BEGIN
  SELECT id INTO v_id FROM public.orders
  WHERE id = p_order_id AND guest_session_hash = p_guest_session_hash
    AND confirmation_token_hash = p_confirmation_token_hash
    AND confirmation_expires_at > clock_timestamp();
  IF v_id IS NULL THEN RETURN NULL; END IF;
  RETURN public.quickbite_order_result(v_id);
END;
$function$;

-- SECTION 4: Explicit revocation/grants within the SAME transaction as creation.
REVOKE ALL ON FUNCTION public.quickbite_submit_order(uuid,text,timestamptz,text,jsonb),
  public.quickbite_get_confirmation(uuid,text,text)
  FROM PUBLIC, anon, authenticated, service_role, quickbite_backend, quickbite_function_owner;
GRANT USAGE ON SCHEMA public TO service_role;
GRANT EXECUTE ON FUNCTION public.quickbite_submit_order(uuid,text,timestamptz,text,jsonb),
  public.quickbite_get_confirmation(uuid,text,text) TO service_role, quickbite_backend;
-- No service_role table grants: the backend secret may call only these RPCs and
-- may not directly SELECT/INSERT orders/items/profiles. Keep this key server-only.
NOTIFY pgrst, 'reload schema';
COMMIT;

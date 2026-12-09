-- Optional DEVELOPMENT verification after 11. Requires one provisioned admin.
-- Fixture meal/order are created through existing trusted functions, then rolled back.
-- If any assertion fails, run ROLLBACK separately. NEVER COMMIT this test.
-- Briefly blocks other order writes so metric comparisons cannot race submissions.
BEGIN;
LOCK TABLE public.orders IN SHARE ROW EXCLUSIVE MODE;
DO $tests$
DECLARE
  v_admin uuid;
  v_meal_id text := 'meal-' || gen_random_uuid()::text;
  v_order_id uuid;
  v_result jsonb;
  v_original jsonb;
  v_items jsonb;
  v_version timestamptz;
  v_from text;
  v_to text;
  v_allowed boolean;
  v_before_metrics jsonb;
  v_after_metrics jsonb;
  v_rejected boolean := false;
BEGIN
  SELECT id INTO v_admin FROM public.profiles WHERE role = 'admin' LIMIT 1;
  IF v_admin IS NULL THEN RAISE EXCEPTION 'Provision a development administrator first.'; END IF;
  PERFORM public.quickbite_admin_meals(v_admin,'create',v_meal_id,
    '{"name":"Demo Order Test Meal","description":"Fictional test meal.","category":"Burgers","image_reference":"assets/images/classic-burger.jpg","price_fcfa":2500,"is_available":true}'::jsonb);
  v_result := public.quickbite_submit_order(gen_random_uuid(),repeat('a',64),now() + interval '23 hours',
    encode(sha256(gen_random_uuid()::text::bytea),'hex'),jsonb_build_object(
      'items',jsonb_build_array(jsonb_build_object('meal_id',v_meal_id,'quantity',2,'expected_unit_price_fcfa',2500)),
      'delivery',jsonb_build_object('name','Demo Customer','phone','000000000','address','123 Example Street, Demo City','instructions','Demo only'),'outcome','success'));
  IF v_result->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Test checkout failed'; END IF;
  v_order_id := (v_result->'order'->>'id')::uuid;
  SELECT to_jsonb(o) - 'status' - 'updated_at' INTO v_original FROM public.orders o WHERE id = v_order_id;
  SELECT jsonb_agg(to_jsonb(i) ORDER BY i.id) INTO v_items FROM public.order_items i WHERE order_id = v_order_id;

  -- Test-only direct resets exercise all 25 source/destination combinations.
  -- Application callers receive no equivalent direct update grant.
  FOREACH v_from IN ARRAY ARRAY['pending','preparing','out_for_delivery','delivered','cancelled'] LOOP
    FOREACH v_to IN ARRAY ARRAY['pending','preparing','out_for_delivery','delivered','cancelled'] LOOP
      UPDATE public.orders SET status = v_from WHERE id = v_order_id RETURNING updated_at INTO v_version;
      v_allowed := (v_from = 'pending' AND v_to IN ('preparing','cancelled')) OR
        (v_from = 'preparing' AND v_to IN ('out_for_delivery','cancelled')) OR
        (v_from = 'out_for_delivery' AND v_to = 'delivered');
      v_result := public.quickbite_admin_orders(v_admin,'status',v_order_id,1,v_from,v_version,v_to);
      IF v_allowed THEN
        IF v_result->>'ok' IS DISTINCT FROM 'true' OR v_result->'order'->>'status' IS DISTINCT FROM v_to THEN RAISE EXCEPTION 'Allowed transition failed'; END IF;
      ELSE
        IF v_result->>'code' IS DISTINCT FROM 'INVALID_TRANSITION' OR (SELECT status FROM public.orders WHERE id = v_order_id) IS DISTINCT FROM v_from THEN RAISE EXCEPTION 'Invalid transition accepted'; END IF;
      END IF;
      IF (SELECT to_jsonb(o) - 'status' - 'updated_at' FROM public.orders o WHERE id = v_order_id) IS DISTINCT FROM v_original OR
         (SELECT jsonb_agg(to_jsonb(i) ORDER BY i.id) FROM public.order_items i WHERE order_id = v_order_id) IS DISTINCT FROM v_items THEN
        RAISE EXCEPTION 'Status operation changed financial, delivery, ownership or item information';
      END IF;
    END LOOP;
  END LOOP;
  UPDATE public.orders SET status = 'pending' WHERE id = v_order_id RETURNING updated_at INTO v_version;
  v_result := public.quickbite_admin_orders(v_admin,'status',v_order_id,1,'pending',v_version - interval '1 second','preparing');
  IF v_result->>'code' IS DISTINCT FROM 'CONFLICT' THEN RAISE EXCEPTION 'Stale version accepted'; END IF;
  v_result := public.quickbite_admin_orders(v_admin,'status',v_order_id,1,'preparing',v_version,'out_for_delivery');
  IF v_result->>'code' IS DISTINCT FROM 'CONFLICT' THEN RAISE EXCEPTION 'Conflicting current status accepted'; END IF;
  v_before_metrics := public.quickbite_admin_dashboard(v_admin)->'metrics';
  PERFORM public.quickbite_admin_orders(v_admin,'status',v_order_id,1,'pending',v_version,'cancelled');
  v_after_metrics := public.quickbite_admin_dashboard(v_admin)->'metrics';
  IF (v_before_metrics->>'non_cancelled_order_count')::numeric - (v_after_metrics->>'non_cancelled_order_count')::numeric <> 1 OR
     (v_before_metrics->>'simulated_order_value_fcfa')::numeric - (v_after_metrics->>'simulated_order_value_fcfa')::numeric <> 5000 THEN
    RAISE EXCEPTION 'Cancellation did not update simulated sales correctly';
  END IF;
  BEGIN PERFORM public.quickbite_admin_orders(NULL,'list');
  EXCEPTION WHEN insufficient_privilege THEN v_rejected := true; END;
  IF NOT v_rejected THEN RAISE EXCEPTION 'Missing administrator accepted'; END IF;
  IF has_function_privilege('anon','public.quickbite_admin_orders(uuid,text,uuid,integer,text,timestamptz,text)','EXECUTE') OR
     has_function_privilege('authenticated','public.quickbite_admin_orders(uuid,text,uuid,integer,text,timestamptz,text)','EXECUTE') OR
     has_table_privilege('authenticated','public.orders','UPDATE') OR
     NOT has_function_privilege('service_role','public.quickbite_admin_orders(uuid,text,uuid,integer,text,timestamptz,text)','EXECUTE') THEN
    RAISE EXCEPTION 'Incorrect administrator order privileges';
  END IF;
END;
$tests$;
ROLLBACK;

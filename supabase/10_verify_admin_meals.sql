-- Optional rollback-only DEVELOPMENT test, after 09. Requires a provisioned admin.
-- Uses only a newly generated fictional meal/order. Never COMMIT this test.
-- On any failure, run ROLLBACK separately. No SQL has been executed by the agent.
BEGIN;
DO $tests$
DECLARE
  v_admin uuid;
  v_id text := 'meal-' || gen_random_uuid()::text;
  v_meal jsonb := '{"name":"Demo Test Meal","description":"Fictional test meal.","category":"Burgers","image_reference":"assets/images/classic-burger.jpg","price_fcfa":2500,"is_available":true}';
  v_result jsonb;
  v_version timestamptz;
  v_order uuid;
  v_snapshot jsonb;
  v_rejected boolean;
BEGIN
  SELECT id INTO v_admin FROM public.profiles WHERE role = 'admin' LIMIT 1;
  IF v_admin IS NULL THEN RAISE EXCEPTION 'Provision a test administrator first.'; END IF;
  v_result := public.quickbite_admin_meals(v_admin, 'create', v_id, v_meal);
  v_version := (v_result->'meal'->>'updated_at')::timestamptz;
  IF v_result->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Create failed'; END IF;
  v_result := public.quickbite_submit_order(gen_random_uuid(), repeat('a',64), now() + interval '23 hours',
    encode(sha256(gen_random_uuid()::text::bytea),'hex'), jsonb_build_object(
      'items', jsonb_build_array(jsonb_build_object('meal_id',v_id,'quantity',2,'expected_unit_price_fcfa',2500)),
      'delivery', jsonb_build_object('name','Demo Customer','phone','000000000','address','123 Example Street, Demo City','instructions','Demo only'), 'outcome','success'));
  IF v_result->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Test checkout failed'; END IF;
  v_order := (v_result->'order'->>'id')::uuid;
  SELECT to_jsonb(i) - 'meal_id' INTO v_snapshot FROM public.order_items AS i WHERE order_id = v_order;

  v_meal := v_meal || '{"name":"Changed name","price_fcfa":3000,"is_available":false}'::jsonb;
  v_result := public.quickbite_admin_meals(v_admin, 'update', v_id, v_meal, v_version - interval '1 second');
  IF v_result->>'code' IS DISTINCT FROM 'CONFLICT' THEN RAISE EXCEPTION 'Stale update accepted'; END IF;
  v_result := public.quickbite_admin_meals(v_admin, 'update', v_id, v_meal, v_version);
  IF v_result->>'ok' IS DISTINCT FROM 'true' OR (v_result->'meal'->>'is_available')::boolean THEN RAISE EXCEPTION 'Update/unavailability failed'; END IF;
  v_version := (v_result->'meal'->>'updated_at')::timestamptz;
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(public.quickbite_admin_meals(v_admin,'list')->'meals') m WHERE m->>'id' = v_id) THEN
    RAISE EXCEPTION 'Admin list hid an unavailable meal';
  END IF;
  v_result := public.quickbite_admin_meals(v_admin,'delete',v_id,NULL,v_version);
  IF v_result->>'ok' IS DISTINCT FROM 'true' OR EXISTS (SELECT 1 FROM public.meals WHERE id = v_id) OR
     NOT EXISTS (SELECT 1 FROM public.order_items i WHERE i.order_id = v_order AND i.meal_id IS NULL AND to_jsonb(i) - 'meal_id' = v_snapshot) OR
     (SELECT total_fcfa FROM public.orders WHERE id = v_order) <> 5000 THEN
    RAISE EXCEPTION 'Deletion damaged historical order snapshots';
  END IF;
  v_rejected := false;
  BEGIN
    PERFORM public.quickbite_admin_meals(v_admin,'create',v_id,v_meal || '{"price_fcfa":1.5}'::jsonb);
  EXCEPTION WHEN invalid_parameter_value THEN v_rejected := true;
  END;
  IF NOT v_rejected THEN RAISE EXCEPTION 'Fractional price accepted'; END IF;
  v_rejected := false;
  BEGIN
    PERFORM public.quickbite_admin_meals(NULL,'list');
  EXCEPTION WHEN insufficient_privilege THEN v_rejected := true;
  END;
  IF NOT v_rejected THEN RAISE EXCEPTION 'Missing administrator accepted'; END IF;
  IF has_function_privilege('anon','public.quickbite_admin_meals(uuid,text,text,jsonb,timestamptz)','EXECUTE') OR
     has_function_privilege('authenticated','public.quickbite_admin_meals(uuid,text,text,jsonb,timestamptz)','EXECUTE') OR
     has_table_privilege('anon','public.meals','INSERT') OR
     NOT has_function_privilege('service_role','public.quickbite_admin_meals(uuid,text,text,jsonb,timestamptz)','EXECUTE') THEN
    RAISE EXCEPTION 'Incorrect meal-management privileges';
  END IF;
END;
$tests$;
ROLLBACK;

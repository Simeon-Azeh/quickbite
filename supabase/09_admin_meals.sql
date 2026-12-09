-- Run once as SQL Editor postgres after 06 (and the existing 07 dashboard migration).
BEGIN;
DO $guard$ BEGIN
  IF current_user <> 'postgres' THEN RAISE EXCEPTION 'Run as SQL Editor postgres.'; END IF;
END; $guard$;

-- Backend-only validated CRUD. No public table grants or role-promotion policies.
CREATE FUNCTION public.quickbite_admin_meals(
  p_admin_user_id uuid, p_action text, p_meal_id text DEFAULT NULL,
  p_meal jsonb DEFAULT NULL, p_expected_updated_at timestamptz DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
AS $function$
DECLARE
  v_old public.meals%ROWTYPE;
  v_saved public.meals%ROWTYPE;
  v_key text;
  v_max integer;
  v_price numeric;
BEGIN
  IF NOT public.quickbite_is_admin(p_admin_user_id) THEN
    RAISE EXCEPTION 'Administrator access required.' USING ERRCODE = '42501';
  END IF;
  IF p_action = 'list' THEN
    RETURN jsonb_build_object('ok', true, 'meals', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name, 'description', m.description,
        'category', m.category, 'image_reference', m.image_reference, 'price_fcfa', m.price_fcfa,
        'is_available', m.is_available, 'updated_at', m.updated_at) ORDER BY m.name, m.id)
      FROM public.meals AS m), '[]'::jsonb));
  END IF;
  IF p_action IS NULL OR p_action NOT IN ('create', 'update', 'delete') OR
     p_meal_id IS NULL OR p_meal_id !~ '^[a-z0-9-]{1,64}$' THEN
    RAISE EXCEPTION 'Invalid meal operation.' USING ERRCODE = '22023';
  END IF;
  IF p_action IN ('create', 'update') THEN
    IF jsonb_typeof(p_meal) IS DISTINCT FROM 'object' OR
       NOT (p_meal ?& ARRAY['name','description','category','image_reference','price_fcfa','is_available']) OR
       (SELECT count(*) FROM jsonb_object_keys(p_meal)) <> 6 THEN
      RAISE EXCEPTION 'Invalid meal fields.' USING ERRCODE = '22023';
    END IF;
    FOREACH v_key IN ARRAY ARRAY['name','description','category'] LOOP
      v_max := CASE v_key WHEN 'name' THEN 120 WHEN 'description' THEN 1000 ELSE 80 END;
      IF jsonb_typeof(p_meal->v_key) IS DISTINCT FROM 'string' OR
         char_length(p_meal->>v_key) NOT BETWEEN 1 AND v_max OR
         (p_meal->>v_key) <> btrim(p_meal->>v_key) THEN
        RAISE EXCEPTION 'Invalid meal text.' USING ERRCODE = '22023';
      END IF;
    END LOOP;
    IF jsonb_typeof(p_meal->'image_reference') IS DISTINCT FROM 'string' OR
       (p_meal->>'image_reference') NOT IN ('assets/images/classic-burger.jpg',
         'assets/images/margherita-pizza.jpg','assets/images/grilled-chicken.jpg','assets/images/chicken-shawarma.jpg') OR
       jsonb_typeof(p_meal->'price_fcfa') IS DISTINCT FROM 'number' OR
       jsonb_typeof(p_meal->'is_available') IS DISTINCT FROM 'boolean' THEN
      RAISE EXCEPTION 'Invalid image, price or availability.' USING ERRCODE = '22023';
    END IF;
    v_price := (p_meal->>'price_fcfa')::numeric;
    IF v_price <> trunc(v_price) OR v_price NOT BETWEEN 1 AND 1000000 THEN
      RAISE EXCEPTION 'Invalid integer FCFA price.' USING ERRCODE = '22023';
    END IF;
  END IF;
  IF p_action IN ('update', 'delete') THEN
    SELECT * INTO v_old FROM public.meals WHERE id = p_meal_id FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND'); END IF;
    IF p_expected_updated_at IS NULL OR v_old.updated_at <> p_expected_updated_at THEN
      RETURN jsonb_build_object('ok', false, 'code', 'CONFLICT');
    END IF;
  END IF;
  IF p_action = 'delete' THEN
    -- Existing FK ON DELETE SET NULL detaches only the live meal pointer.
    -- It NEVER deletes order items or changes their stored names/prices/totals.
    DELETE FROM public.meals WHERE id = p_meal_id;
    RETURN jsonb_build_object('ok', true, 'deleted_id', p_meal_id);
  ELSIF p_action = 'create' THEN
    INSERT INTO public.meals(id, name, description, category, image_reference, price_fcfa, is_available)
    VALUES(p_meal_id, p_meal->>'name', p_meal->>'description', p_meal->>'category',
      p_meal->>'image_reference', v_price::integer, (p_meal->>'is_available')::boolean)
    RETURNING * INTO v_saved;
  ELSE
    UPDATE public.meals SET name = p_meal->>'name', description = p_meal->>'description',
      category = p_meal->>'category', image_reference = p_meal->>'image_reference',
      price_fcfa = v_price::integer, is_available = (p_meal->>'is_available')::boolean
    WHERE id = p_meal_id RETURNING * INTO v_saved;
  END IF;
  RETURN jsonb_build_object('ok', true, 'meal', to_jsonb(v_saved) - 'created_at');
END;
$function$;
REVOKE ALL ON FUNCTION public.quickbite_admin_meals(uuid,text,text,jsonb,timestamptz)
  FROM PUBLIC, anon, authenticated, service_role, quickbite_backend;
GRANT EXECUTE ON FUNCTION public.quickbite_admin_meals(uuid,text,text,jsonb,timestamptz)
  TO service_role, quickbite_backend;
NOTIFY pgrst, 'reload schema';
COMMIT;

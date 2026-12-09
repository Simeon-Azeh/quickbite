-- M05-T02. Run once as SQL Editor postgres after migrations 03, 06, 07 and 09.
BEGIN;
DO $guard$ BEGIN
  IF current_user <> 'postgres' THEN RAISE EXCEPTION 'Run as SQL Editor postgres.'; END IF;
END; $guard$;

-- Protected list/detail/status operations. No direct order-table grants.
CREATE FUNCTION public.quickbite_admin_orders(
  p_admin_user_id uuid, p_action text, p_order_id uuid DEFAULT NULL, p_page integer DEFAULT 1,
  p_expected_status text DEFAULT NULL, p_expected_updated_at timestamptz DEFAULT NULL, p_next_status text DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
AS $function$
DECLARE v_order public.orders%ROWTYPE;
BEGIN
  IF NOT public.quickbite_is_admin(p_admin_user_id) THEN
    RAISE EXCEPTION 'Administrator access required.' USING ERRCODE = '42501';
  END IF;
  IF p_action = 'list' THEN
    IF p_page IS NULL OR p_page NOT BETWEEN 1 AND 999999 THEN RAISE EXCEPTION 'Invalid order page.' USING ERRCODE = '22023'; END IF;
    RETURN (
      WITH batch AS (
        SELECT o.id, o.order_reference, o.status, o.created_at, o.total_fcfa
        FROM public.orders o ORDER BY o.created_at DESC, o.id DESC
        LIMIT 51 OFFSET ((p_page - 1)::bigint * 50)
      ), visible AS (SELECT * FROM batch ORDER BY created_at DESC, id DESC LIMIT 50)
      SELECT jsonb_build_object('ok',true,'has_more',(SELECT count(*) > 50 FROM batch),
        'orders',coalesce((SELECT jsonb_agg(jsonb_build_object('id',v.id,'reference',v.order_reference,
          'status',v.status,'created_at',v.created_at,'total_fcfa',v.total_fcfa) ORDER BY v.created_at DESC,v.id DESC)
          FROM visible v),'[]'::jsonb))
    );
  END IF;
  IF p_action IS NULL OR p_action NOT IN ('detail','status') OR p_order_id IS NULL THEN
    RAISE EXCEPTION 'Invalid order operation.' USING ERRCODE = '22023';
  END IF;
  IF p_action = 'status' THEN
    -- Serialize competing administrators. Checkout financial/item data is untouched.
    SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  ELSE
    SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR SHARE;
  END IF;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','NOT_FOUND'); END IF;
  IF p_action = 'status' THEN
    IF p_expected_status IS DISTINCT FROM v_order.status OR p_expected_updated_at IS DISTINCT FROM v_order.updated_at THEN
      RETURN jsonb_build_object('ok',false,'code','CONFLICT');
    END IF;
    IF p_next_status IS NULL OR NOT (
      (v_order.status = 'pending' AND p_next_status IN ('preparing','cancelled')) OR
      (v_order.status = 'preparing' AND p_next_status IN ('out_for_delivery','cancelled')) OR
      (v_order.status = 'out_for_delivery' AND p_next_status = 'delivered')
    ) THEN RETURN jsonb_build_object('ok',false,'code','INVALID_TRANSITION'); END IF;
    -- Only status changes; existing timestamp trigger updates updated_at.
    UPDATE public.orders SET status = p_next_status WHERE id = p_order_id RETURNING * INTO v_order;
  END IF;
  -- Reuse historical serializer; its API execution remains revoked.
  RETURN jsonb_build_object('ok',true,'order', public.quickbite_order_result(p_order_id) || jsonb_build_object(
    'created_at',v_order.created_at,'updated_at',v_order.updated_at,
    'payment_method',v_order.payment_method,'payment_status',v_order.payment_status));
END;
$function$;
REVOKE ALL ON FUNCTION public.quickbite_admin_orders(uuid,text,uuid,integer,text,timestamptz,text)
  FROM PUBLIC, anon, authenticated, service_role, quickbite_backend;
GRANT EXECUTE ON FUNCTION public.quickbite_admin_orders(uuid,text,uuid,integer,text,timestamptz,text)
  TO service_role, quickbite_backend;
NOTIFY pgrst, 'reload schema';
COMMIT;

-- M05 read-only overview. Run once as SQL Editor postgres after 06_admin_auth.sql.
BEGIN;
DO $guard$
BEGIN
  IF current_user <> 'postgres' THEN
    RAISE EXCEPTION 'Run as SQL Editor postgres.';
  END IF;
END;
$guard$;

-- No direct table grants: expose only aggregates and a bounded, non-private list.
-- DEFINER is needed because backend roles cannot SELECT protected order tables.
CREATE FUNCTION public.quickbite_admin_dashboard(p_admin_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog
AS $function$
BEGIN
  IF NOT public.quickbite_is_admin(p_admin_user_id) THEN
    RAISE EXCEPTION 'Administrator access required.' USING ERRCODE = '42501';
  END IF;
  -- One statement gives metrics/recent orders a consistent database snapshot.
  RETURN (
    WITH accepted AS (
      SELECT o.id, o.order_reference, o.status, o.created_at, o.total_fcfa
      FROM public.orders AS o
      WHERE o.payment_method = 'simulated' AND o.payment_status = 'simulated_success'
    ), metrics AS (
      SELECT count(*) FILTER (WHERE status <> 'cancelled') AS order_count,
        coalesce(sum(total_fcfa::bigint) FILTER (WHERE status <> 'cancelled'), 0) AS order_value
      FROM accepted
    ), recent AS (
      SELECT * FROM accepted ORDER BY created_at DESC, id DESC LIMIT 10
    )
    SELECT jsonb_build_object(
      'metrics', jsonb_build_object(
        -- Decimal strings preserve exact aggregate integers beyond JS safe range.
        'non_cancelled_order_count', metrics.order_count::text,
        'simulated_order_value_fcfa', metrics.order_value::text),
      'recent_orders', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'reference', recent.order_reference, 'status', recent.status,
        'created_at', recent.created_at, 'total_fcfa', recent.total_fcfa)
        ORDER BY recent.created_at DESC, recent.id DESC) FROM recent), '[]'::jsonb)
    ) FROM metrics
  );
END;
$function$;
REVOKE ALL ON FUNCTION public.quickbite_admin_dashboard(uuid)
  FROM PUBLIC, anon, authenticated, service_role, quickbite_backend;
GRANT EXECUTE ON FUNCTION public.quickbite_admin_dashboard(uuid) TO service_role, quickbite_backend;
NOTIFY pgrst, 'reload schema';
COMMIT;

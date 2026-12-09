-- Run once as SQL Editor postgres after 06_admin_auth.sql and checkout migrations.
-- Minimal durable queue: no transcripts, guest identifiers or delivery details.
BEGIN;
DO $guard$ BEGIN
  IF current_user <> 'postgres' THEN RAISE EXCEPTION 'Run as SQL Editor postgres.'; END IF;
END; $guard$;
CREATE TABLE public.support_reviews (
  order_reference text NOT NULL CHECK (length(order_reference) BETWEEN 1 AND 80),
  category text NOT NULL CHECK (category IN ('late_order','incorrect_order','food_quality','other')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (order_reference, category)
);
ALTER TABLE public.support_reviews ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.support_reviews FROM PUBLIC, anon, authenticated, service_role, quickbite_backend, quickbite_function_owner;
CREATE FUNCTION public.quickbite_request_support_review(p_order_reference text, p_category text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $function$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.orders WHERE order_reference = p_order_reference) THEN
    RAISE EXCEPTION 'Order unavailable.' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.support_reviews(order_reference,category) VALUES (p_order_reference,p_category)
    ON CONFLICT DO NOTHING;
  RETURN jsonb_build_object('saved',true);
END; $function$;
CREATE FUNCTION public.quickbite_admin_support_reviews(p_admin_user_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $function$
BEGIN
  IF NOT public.quickbite_is_admin(p_admin_user_id) THEN
    RAISE EXCEPTION 'Administrator access required.' USING ERRCODE = '42501';
  END IF;
  RETURN (SELECT coalesce(jsonb_agg(to_jsonb(r)),'[]'::jsonb) FROM (
    SELECT order_reference AS reference, category, created_at FROM public.support_reviews
    ORDER BY created_at DESC, order_reference, category LIMIT 100
  ) r);
END; $function$;
REVOKE ALL ON FUNCTION public.quickbite_request_support_review(text,text), public.quickbite_admin_support_reviews(uuid)
  FROM PUBLIC, anon, authenticated, service_role, quickbite_backend, quickbite_function_owner;
GRANT EXECUTE ON FUNCTION public.quickbite_request_support_review(text,text), public.quickbite_admin_support_reviews(uuid)
  TO service_role, quickbite_backend;
NOTIFY pgrst, 'reload schema';
COMMIT;

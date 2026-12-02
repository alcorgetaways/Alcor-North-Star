-- Expose only approved and complete source totals to the signed-in hotel owner.
-- Raw provider payloads, daily staging rows, drafts, and other hotels stay private.
CREATE OR REPLACE FUNCTION public.my_ads_source_growth(_source text)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE c uuid := public.my_client_id();
BEGIN
  IF c IS NULL THEN RAISE EXCEPTION 'Owner access only'; END IF;
  IF _source NOT IN ('google_ads', 'meta_ads') THEN RAISE EXCEPTION 'Unsupported ads source'; END IF;
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object(
      'month', f.month,
      'mapping_id', f.mapping_id,
      'source', f.source,
      'values', (SELECT coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb)
        FROM jsonb_each(coalesce(f.corrected_values, f.fetched_values)) e
        WHERE jsonb_typeof(e.value) IN ('number', 'null'))
    ) ORDER BY f.month, f.mapping_id)
    FROM public.kpi_fetched_values f
    JOIN public.client_pipelines cp ON cp.id = f.client_pipeline_id
    JOIN public.pipelines p ON p.id = cp.pipeline_id
    WHERE cp.client_id = c AND cp.status = 'active' AND p.code = 'performance_marketing'
      AND f.source = _source AND f.status = 'approved' AND NOT f.is_partial
      AND f.month < date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata')::date
  ), '[]'::jsonb);
END;
$$;

REVOKE ALL ON FUNCTION public.my_ads_source_growth(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_ads_source_growth(text) TO authenticated;
COMMENT ON FUNCTION public.my_ads_source_growth(text) IS
  'Owner-only approved Google or Meta monthly source values; excludes drafts, partial months, raw data, and other clients.';

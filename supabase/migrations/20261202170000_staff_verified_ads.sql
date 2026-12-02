-- Serve the same verified advertising datasets to staff who can view this pipeline.
CREATE FUNCTION public.staff_verified_ads(_client_pipeline_id uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  hotel uuid;
  completed_before date := date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata')::date;
BEGIN
  IF auth.uid() IS NULL OR public.has_role(auth.uid(), 'client')
    OR public.can_view_pipeline(_client_pipeline_id) IS NOT TRUE THEN
    RAISE EXCEPTION 'Pipeline access required' USING ERRCODE = '42501';
  END IF;

  SELECT cp.client_id INTO hotel
  FROM public.client_pipelines cp
  JOIN public.pipelines p ON p.id = cp.pipeline_id
  WHERE cp.id = _client_pipeline_id AND p.code = 'performance_marketing' AND cp.status <> 'ended';

  IF hotel IS NULL THEN
    RAISE EXCEPTION 'Active advertising pipeline required' USING ERRCODE = '42501';
  END IF;

  RETURN (
    WITH approved AS (
      SELECT f.source, f.month, f.mapping_id,
        (SELECT coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb)
          FROM jsonb_each(coalesce(x.extra_values, '{}'::jsonb) || f.fetched_values
            || coalesce(f.corrected_values, '{}'::jsonb)) e
          WHERE jsonb_typeof(e.value) IN ('number', 'null') AND CASE f.source
            WHEN 'google_ads' THEN e.key IN ('clicks', 'impressions', 'conversions', 'spend')
            WHEN 'meta_ads' THEN e.key IN ('clicks', 'impressions', 'spend', 'leads', 'lead_spend', 'website_contacts')
            ELSE false END) AS vals
      FROM public.kpi_fetched_values f
      JOIN public.kpi_source_mappings m ON m.id = f.mapping_id
        AND m.client_pipeline_id = f.client_pipeline_id AND m.source = f.source
        AND m.confirmed_by IS NOT NULL
      LEFT JOIN public.kpi_fetched_extras x ON x.fetched_value_id = f.id
      WHERE f.client_pipeline_id = _client_pipeline_id AND f.source IN ('google_ads', 'meta_ads')
        AND f.status = 'approved' AND NOT f.is_partial AND f.month < completed_before
    ), meta AS (
      SELECT month, mapping_id, vals FROM approved WHERE source = 'meta_ads'
      UNION ALL
      SELECT e.month, NULL::uuid, jsonb_build_object(
        'spend', e.total_spend, 'lead_spend', e.lead_spend, 'leads', e.leads,
        'website_contacts', e.website_contacts)
      FROM public.meta_ads_monthly_exports e
      WHERE e.client_id = hotel AND e.month < completed_before
        AND NOT EXISTS (SELECT 1 FROM approved a WHERE a.source = 'meta_ads' AND a.month = e.month)
    )
    SELECT jsonb_build_object(
      'googleExports', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'month', e.month, 'accountTotal', e.account_total, 'dailyTotals', e.daily_totals) ORDER BY e.month)
        FROM public.google_ads_monthly_exports e WHERE e.client_id = hotel AND e.month < completed_before), '[]'::jsonb),
      'sources', jsonb_build_object(
        'google_ads', coalesce((SELECT jsonb_agg(jsonb_build_object('month', month, 'values', vals)
          ORDER BY month, mapping_id) FROM approved WHERE source = 'google_ads'), '[]'::jsonb),
        'meta_ads', coalesce((SELECT jsonb_agg(jsonb_build_object('month', month, 'values', vals)
          ORDER BY month, mapping_id) FROM meta), '[]'::jsonb)
      )
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.staff_verified_ads(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.staff_verified_ads(uuid) TO authenticated;

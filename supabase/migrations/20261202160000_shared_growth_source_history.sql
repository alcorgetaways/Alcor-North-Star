-- Apply the same entitlement and source identity checks to every My Growth provider.
CREATE FUNCTION public._growth_source_months(_source text, _client uuid)
RETURNS TABLE(client_pipeline_id uuid, start_date date, months jsonb)
LANGUAGE plpgsql STABLE SET search_path = public AS $$
DECLARE
  owner_id uuid := public.my_client_id();
  pipeline_code text := CASE _source
    WHEN 'google_ads' THEN 'performance_marketing' WHEN 'meta_ads' THEN 'performance_marketing'
    WHEN 'mailchimp' THEN 'email_marketing' WHEN 'outreachable' THEN 'whatsapp'
    WHEN 'localo' THEN 'gbp' WHEN 'metricool' THEN 'social_media' END;
BEGIN
  IF _client IS NULL AND (owner_id IS NULL OR NOT public.has_role(auth.uid(), 'client')) THEN
    RAISE EXCEPTION 'Owner access only';
  END IF;
  IF pipeline_code IS NULL THEN RAISE EXCEPTION 'Unsupported growth source'; END IF;
  IF _client IS NULL AND NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements(public.my_pipeline_status()) s
    WHERE s->>'code' = pipeline_code AND s->>'active' = 'true'
  ) THEN RETURN; END IF;

  RETURN QUERY
  SELECT cp.id, cp.start_date, coalesce((
    SELECT jsonb_agg(jsonb_build_object(
      'month', f.month, 'mapping_id', f.mapping_id,
      'values', (SELECT coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb)
        FROM jsonb_each(coalesce(x.extra_values, '{}'::jsonb) || f.fetched_values || coalesce(f.corrected_values, '{}'::jsonb)) e
        WHERE jsonb_typeof(e.value) IN ('number', 'null') AND CASE _source
          WHEN 'google_ads' THEN e.key IN ('clicks','impressions','conversions','spend','cost_per_conversion')
          WHEN 'meta_ads' THEN e.key IN ('clicks','impressions','spend','leads','lead_spend','website_contacts','cost_per_lead')
          WHEN 'mailchimp' THEN e.key IN ('campaigns_count','emails_sent','unique_opens','open_rate','unique_clicks','click_rate','unsubscribes','bounces')
          WHEN 'outreachable' THEN e.key IN ('messages_sent','messages_delivered','messages_read','messages_failed','delivery_rate','read_rate')
          WHEN 'localo' THEN e.key IN ('views','calls','direction_requests','website_clicks','reviews_received','five_star_reviews')
          WHEN 'metricool' THEN e.key ~ '^(facebook|instagram|youtube|pinterest)\.'
          ELSE false END)
    ) ORDER BY f.month, f.mapping_id)
    FROM public.kpi_fetched_values f
    JOIN public.kpi_source_mappings m ON m.id = f.mapping_id
      AND m.client_pipeline_id = f.client_pipeline_id AND m.source = f.source AND m.confirmed_by IS NOT NULL
    LEFT JOIN public.kpi_fetched_extras x ON x.fetched_value_id = f.id
    WHERE f.client_pipeline_id = cp.id AND f.source = _source
      AND f.status IN ('fetched', 'confirmed', 'approved') AND NOT f.is_partial
      AND f.month < date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata')::date
  ), '[]'::jsonb)
  FROM public.client_pipelines cp JOIN public.pipelines p ON p.id = cp.pipeline_id
  WHERE cp.client_id = coalesce(_client, owner_id) AND cp.status <> 'ended' AND p.code = pipeline_code
    AND (_client IS NULL OR (auth.uid() IS NOT NULL
      AND NOT public.has_role(auth.uid(), 'client') AND public.can_view_pipeline(cp.id)));
END;
$$;


REVOKE ALL ON FUNCTION public._growth_source_months(text, uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public._owner_growth_source_months(_source text)
RETURNS TABLE(client_pipeline_id uuid, start_date date, months jsonb)
LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT * FROM public._growth_source_months(_source, NULL);
$$;

CREATE FUNCTION public.staff_growth_source_history(_source text, _client uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(jsonb_agg(to_jsonb(s) ORDER BY s.client_pipeline_id), '[]'::jsonb)
  FROM public._growth_source_months(_source, _client) s
  WHERE _client IS NOT NULL;
$$;

REVOKE ALL ON FUNCTION public.staff_growth_source_history(text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.staff_growth_source_history(text, uuid) TO authenticated;
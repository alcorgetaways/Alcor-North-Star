-- Full-month Localo recheck supplied for Yadu’s Jawai, October 2026.
DO $$
DECLARE
  target public.kpi_fetched_values%ROWTYPE;
  prior_values jsonb;
  revised_values jsonb;
  old_metrics constant jsonb := '{"views":12830,"calls":116,"direction_requests":303,"website_clicks":129}';
  full_month_metrics constant jsonb := '{"views":13195,"calls":121,"direction_requests":310,"website_clicks":133}';
BEGIN
  SELECT f.* INTO target
  FROM public.kpi_fetched_values f
  JOIN public.kpi_source_mappings m ON m.id = f.mapping_id
    AND m.client_pipeline_id = f.client_pipeline_id AND m.source = f.source
  JOIN public.client_pipelines cp ON cp.id = f.client_pipeline_id
  WHERE cp.client_id = '1d3d41f1-1f75-46bb-b361-de72c614660b'
    AND cp.id = 'e3476c63-a702-4dab-b31a-6ba4fcec409f'
    AND m.external_id = 'SxKpOBf8EHlYxpds6UPhPA'
    AND f.source = 'localo' AND f.month = DATE '2026-10-01'
    AND f.status = 'approved' AND NOT f.is_partial
  FOR UPDATE OF f;

  IF NOT FOUND THEN
    RAISE NOTICE 'The expected approved October Localo record was absent';
    RETURN;
  END IF;

  prior_values := target.fetched_values || coalesce(target.corrected_values, '{}'::jsonb);
  IF prior_values @> full_month_metrics THEN
    RETURN;
  END IF;
  IF NOT (prior_values @> old_metrics) THEN
    RAISE WARNING 'The October Localo figures differ from the audited values. Review before correcting.';
    RETURN;
  END IF;

  revised_values := prior_values || full_month_metrics;
  UPDATE public.kpi_fetched_values
  SET corrected_values = revised_values, corrected_by = auth.uid(), corrected_at = now()
  WHERE id = target.id;

  INSERT INTO public.kpi_source_history (fetched_id, actor, action, before_values, after_values)
  VALUES (target.id, auth.uid(), 'corrected', prior_values, revised_values);
END;
$$;

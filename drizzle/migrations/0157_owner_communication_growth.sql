CREATE OR REPLACE FUNCTION public.my_communication_growth(_source text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE c uuid := public.my_client_id(); expected_code text;
BEGIN
  IF c IS NULL THEN RAISE EXCEPTION 'Owner access only'; END IF;
  expected_code := CASE _source WHEN 'mailchimp' THEN 'email_marketing' WHEN 'outreachable' THEN 'whatsapp' END;
  IF expected_code IS NULL THEN RAISE EXCEPTION 'Unsupported communication source'; END IF;
  RETURN COALESCE((SELECT jsonb_agg(jsonb_build_object(
    'client_pipeline_id',cp.id,'start_date',cp.start_date,
    'months',COALESCE((SELECT jsonb_agg(jsonb_build_object(
      'month',f.month,'mapping_id',f.mapping_id,'values',
      (SELECT COALESCE(jsonb_object_agg(e.key,e.value),'{}'::jsonb)
       FROM jsonb_each(f.fetched_values || COALESCE(f.corrected_values,'{}'::jsonb)) e
       WHERE jsonb_typeof(e.value) IN ('number','null') AND e.key IN (
         'campaigns_count','emails_sent','unique_opens','open_rate','unique_clicks','click_rate','unsubscribes','bounces',
         'messages_sent','messages_delivered','messages_read','messages_failed','delivery_rate','read_rate'))
      ) ORDER BY f.month)
      FROM public.kpi_fetched_values f WHERE f.client_pipeline_id=cp.id AND f.source=_source
        AND f.status='approved' AND NOT f.is_partial
        AND f.month < date_trunc('month',now() AT TIME ZONE 'Asia/Kolkata')::date),'[]'::jsonb)) ORDER BY cp.id)
    FROM public.client_pipelines cp JOIN public.pipelines p ON p.id=cp.pipeline_id
    WHERE cp.client_id=c AND p.code=expected_code AND cp.status <> 'ended'),'[]'::jsonb);
END;
$$;
REVOKE ALL ON FUNCTION public.my_communication_growth(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_communication_growth(text) TO authenticated;
COMMENT ON FUNCTION public.my_communication_growth(text) IS 'Owner-only approved communication metrics; no raw API data, no scoring or baseline mutation.';
CREATE FUNCTION public.my_marketing_source_history(_source text) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE c uuid := public.my_client_id(); code text;
BEGIN
 IF c IS NULL OR NOT public.has_role(auth.uid(),'client') THEN RAISE EXCEPTION 'Owner access only'; END IF;
 code := CASE _source WHEN 'localo' THEN 'gbp' WHEN 'metricool' THEN 'social_media' END;
 IF code IS NULL THEN RAISE EXCEPTION 'Unsupported marketing source'; END IF;
 RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('client_pipeline_id',cp.id,'start_date',cp.start_date,'months',coalesce((SELECT jsonb_agg(jsonb_build_object('month',f.month,'mapping_id',f.mapping_id,'values',(SELECT coalesce(jsonb_object_agg(e.key,e.value),'{}'::jsonb) FROM jsonb_each(coalesce(x.extra_values,'{}'::jsonb)||f.fetched_values||coalesce(f.corrected_values,'{}'::jsonb)) e WHERE jsonb_typeof(e.value) IN ('number','null') AND e.key NOT LIKE 'keyword_rank.%')) ORDER BY f.month,f.mapping_id) FROM public.kpi_fetched_values f LEFT JOIN public.kpi_fetched_extras x ON x.fetched_value_id=f.id WHERE f.client_pipeline_id=cp.id AND f.source=_source AND f.status='approved' AND NOT f.is_partial AND f.month < date_trunc('month',now() AT TIME ZONE 'Asia/Kolkata')::date),'[]'::jsonb)) ORDER BY cp.id) FROM public.client_pipelines cp JOIN public.pipelines p ON p.id=cp.pipeline_id WHERE cp.client_id=c AND p.code=code AND cp.status<>'ended' AND EXISTS(SELECT 1 FROM jsonb_array_elements(public.my_pipeline_status()) s WHERE s->>'code'=code AND (s->>'active')::boolean)),'[]'::jsonb);
END $$;
REVOKE ALL ON FUNCTION public.my_marketing_source_history(text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.my_marketing_source_history(text) TO authenticated;
COMMENT ON FUNCTION public.my_marketing_source_history(text) IS 'Owner-only approved complete per-mapping history; no raw-data/RLS or scoring changes.';
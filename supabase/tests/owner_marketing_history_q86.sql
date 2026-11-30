DO $$
DECLARE
 owner_id uuid := 'c3ed1abe-f5d1-41cc-9b4f-0ad82c52ab19';
 hotel uuid := '1d3d41f1-1f75-46bb-b361-de72c614660b';
 gbp_cp uuid := 'e3476c63-a702-4dab-b31a-6ba4fcec409f';
 source_id uuid;
 result jsonb;
 denied boolean := false;
 source_before jsonb;
 weekly_before jsonb;
BEGIN
 SELECT jsonb_agg(to_jsonb(w) ORDER BY w.id) INTO weekly_before FROM public.weekly_kpi_entries w WHERE w.client_id=hotel;
 SELECT jsonb_agg(to_jsonb(f) ORDER BY f.id) INTO source_before FROM public.kpi_fetched_values f WHERE f.client_pipeline_id=gbp_cp;
 SELECT f.id INTO source_id FROM public.kpi_fetched_values f WHERE f.client_pipeline_id=gbp_cp AND f.month='2026-10-01' AND f.source='localo' AND f.status='approved' AND NOT f.is_partial LIMIT 1;
 IF source_id IS NULL THEN RAISE EXCEPTION 'Missing approved October Yadus fixture'; END IF;
 PERFORM set_config('request.jwt.claim.sub',owner_id::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated')::text,true);
 SET LOCAL ROLE authenticated;
 result := public.my_marketing_source_history('localo');
 IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(result) p CROSS JOIN LATERAL jsonb_array_elements(p->'months') m WHERE p->>'client_pipeline_id'=gbp_cp::text AND m->>'month'='2026-10-01' AND (m->'values'->>'views')::numeric=12830 AND (m->'values'->>'five_star_reviews')::numeric=1095) THEN RAISE EXCEPTION 'Exact approved October GBP source values missing'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(result) p WHERE NOT EXISTS(SELECT 1 FROM public.client_pipelines cp WHERE cp.id=(p->>'client_pipeline_id')::uuid AND cp.client_id=hotel)) THEN RAISE EXCEPTION 'Cross-hotel source history'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(result) p CROSS JOIN LATERAL jsonb_array_elements(p->'months') m WHERE (m->>'month')::date>=date_trunc('month',now() AT TIME ZONE 'Asia/Kolkata')::date) THEN RAISE EXCEPTION 'Running month exposed'; END IF;
 BEGIN PERFORM public.my_marketing_source_history('mailchimp'); EXCEPTION WHEN OTHERS THEN denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'Unsupported source accepted'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(public.my_pipeline_status()) s WHERE s->>'code'='website_seo' AND (s->>'active')::boolean) THEN RAISE EXCEPTION 'Audit-only Yadus has recurring SEO tab'; END IF;
 IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(public.my_pipeline_status()) s WHERE s->>'code'='gbp' AND (s->>'active')::boolean) THEN RAISE EXCEPTION 'Unrelated GBP subscription removed'; END IF;
 RESET ROLE;

 UPDATE public.kpi_fetched_values SET status='fetched' WHERE id=source_id;
 SET LOCAL ROLE authenticated;
 result:=public.my_marketing_source_history('localo');
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(result) p CROSS JOIN LATERAL jsonb_array_elements(p->'months') m WHERE m->>'month'='2026-10-01') THEN RAISE EXCEPTION 'Unapproved source exposed'; END IF;
 RESET ROLE;
 denied:=false;
 BEGIN UPDATE public.kpi_fetched_values SET status='approved',is_partial=true WHERE id=source_id; EXCEPTION WHEN OTHERS THEN denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'Partial month could be approved'; END IF;
 SET LOCAL ROLE authenticated;
 result:=public.my_marketing_source_history('localo');
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(result) p CROSS JOIN LATERAL jsonb_array_elements(p->'months') m WHERE m->>'month'='2026-10-01') THEN RAISE EXCEPTION 'Partial source exposed'; END IF;
 RESET ROLE;
 UPDATE public.kpi_fetched_values SET status='approved' WHERE id=source_id;

 UPDATE public.custom_plan_services SET service_name='Website SEO' WHERE custom_plan_id='83b88336-0d87-4952-b98e-a485e14934d7' AND pipeline_code='website_seo';
 SET LOCAL ROLE authenticated;
 IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(public.my_pipeline_status()) s WHERE s->>'code'='website_seo' AND (s->>'active')::boolean) THEN RAISE EXCEPTION 'Actual SEO subscription hidden'; END IF;
 RESET ROLE;
 UPDATE public.custom_plan_services SET service_name='Website Audit & CRO' WHERE custom_plan_id='83b88336-0d87-4952-b98e-a485e14934d7' AND pipeline_code='website_seo';

 IF (SELECT jsonb_agg(to_jsonb(w) ORDER BY w.id) FROM public.weekly_kpi_entries w WHERE w.client_id=hotel) IS DISTINCT FROM weekly_before THEN RAISE EXCEPTION 'Weekly Ads data modified'; END IF;
 IF (SELECT jsonb_agg(to_jsonb(f) ORDER BY f.id) FROM public.kpi_fetched_values f WHERE f.client_pipeline_id=gbp_cp) IS DISTINCT FROM source_before THEN RAISE EXCEPTION 'Source provenance changed'; END IF;
 PERFORM set_config('request.jwt.claim.sub','0479e31f-39cb-40ea-be37-9d028cf0848e',true);
 SET LOCAL ROLE authenticated;
 denied:=false;
 BEGIN PERFORM public.my_marketing_source_history('localo'); EXCEPTION WHEN OTHERS THEN denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'Non-owner accepted by owner read'; END IF;
 RESET ROLE;
 RAISE EXCEPTION 'PASS Q86: exact GBP values, owner isolation, approvals, partial/running months, unsupported source, audit versus SEO, Ads/source preservation; rollback complete';
END $$;
DO $$
DECLARE
 cp uuid := '94bb0024-1703-45be-b16d-a22cb4b9769d';
 hotel uuid := '1d3d41f1-1f75-46bb-b361-de72c614660b';
 owner_id uuid := 'c3ed1abe-f5d1-41cc-9b4f-0ad82c52ab19';
 head_id uuid := '98c22e12-4483-4663-b51f-37dc798c6a31';
 manager_id uuid := '0479e31f-39cb-40ea-be37-9d028cf0848e';
 r public.influencer_reports;
 denied boolean;
 result jsonb;
 monthly_id uuid;
BEGIN
 SELECT * INTO r FROM public.influencer_reports WHERE client_pipeline_id=cp AND kind='snapshot' AND as_of='2026-11-26';
 IF r.id IS NULL THEN RAISE EXCEPTION 'Missing Yadus snapshot'; END IF;
 PERFORM public.validate_influencer_report(r.payload);
 IF (SELECT sum((c->>'followers')::numeric) FROM jsonb_array_elements(r.payload->'creators') c)<>396900 THEN RAISE EXCEPTION 'Follower sum'; END IF;
 IF (SELECT sum((reel->>'views')::numeric) FROM jsonb_array_elements(r.payload->'creators') c CROSS JOIN LATERAL jsonb_array_elements(c->'reels') reel)<>249700 THEN RAISE EXCEPTION 'Reel view sum'; END IF;

 PERFORM set_config('request.jwt.claim.sub',owner_id::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated')::text,true);
 SET LOCAL ROLE authenticated;
 IF public.influencer_report_can_edit(cp) THEN RAISE EXCEPTION 'Owner can edit'; END IF;
 IF public.influencer_report_can_read(cp,'submitted') THEN RAISE EXCEPTION 'Draft owner visibility'; END IF;
 IF public.influencer_report_can_read(cp,'approved') IS DISTINCT FROM true THEN RAISE EXCEPTION 'Approved owner visibility'; END IF;
 denied:=false;
 BEGIN PERFORM public.decide_influencer_report(r.id,'approve'); EXCEPTION WHEN OTHERS THEN denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'Owner can approve'; END IF;
 RESET ROLE;

 PERFORM set_config('request.jwt.claim.sub',head_id::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',head_id,'role','authenticated')::text,true);
 SET LOCAL ROLE authenticated;
 IF public.influencer_report_can_edit(cp) IS DISTINCT FROM true THEN RAISE EXCEPTION 'Nisha cannot edit assigned report'; END IF;
 denied:=false;
 BEGIN PERFORM public.decide_influencer_report(r.id,'approve'); EXCEPTION WHEN OTHERS THEN denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'Head can approve'; END IF;
 denied:=false;
 BEGIN PERFORM public.save_influencer_report(cp,'2026-11-01','2026-11-26','snapshot',jsonb_set(r.payload,'{visit_target}','-1'::jsonb),r.id); EXCEPTION WHEN OTHERS THEN denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'Negative count accepted'; END IF;
 denied:=false;
 BEGIN PERFORM public.save_influencer_report(cp,'2026-10-01','2026-10-31','snapshot',r.payload,r.id); EXCEPTION WHEN OTHERS THEN denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'Report identity mutable'; END IF;
 monthly_id:=public.save_influencer_report(cp,'2026-11-01','2026-11-26','monthly',r.payload);
 IF (now() AT TIME ZONE 'Asia/Kolkata')::date < '2026-12-01'::date THEN
   denied:=false;
   BEGIN PERFORM public.decide_influencer_report(monthly_id,'submit'); EXCEPTION WHEN OTHERS THEN denied:=true; END;
   IF NOT denied THEN RAISE EXCEPTION 'November monthly report submitted before December'; END IF;
 END IF;
 IF public.influencer_report_file_access(hotel::text||'/influencer-reports/'||r.id::text||'/proof.pdf',true) THEN RAISE EXCEPTION 'Submitted PDF upload allowed'; END IF;
 RESET ROLE;

 UPDATE public.influencer_reports SET status='submitted' WHERE id=r.id;
 PERFORM set_config('request.jwt.claim.sub',manager_id::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',manager_id,'role','authenticated')::text,true);
 SET LOCAL ROLE authenticated;
 PERFORM public.decide_influencer_report(r.id,'approve');
 denied:=false;
 BEGIN PERFORM public.save_influencer_report(cp,r.month,r.as_of,r.kind,r.payload,r.id); EXCEPTION WHEN OTHERS THEN denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'Approved report editable'; END IF;
 RESET ROLE;

 PERFORM set_config('request.jwt.claim.sub',owner_id::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated')::text,true);
 SET LOCAL ROLE authenticated;
 result:=public.influencer_report_workspace(hotel);
 IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(result->'reports') report WHERE report->>'id'=r.id::text) THEN RAISE EXCEPTION 'Approved report missing from owner read'; END IF;
 IF EXISTS(SELECT 1 FROM public.influencer_reports ir JOIN public.client_pipelines c ON c.id=ir.client_pipeline_id WHERE c.client_id<>hotel) THEN RAISE EXCEPTION 'Cross-hotel access'; END IF;
 IF public.influencer_report_workspace('8b9db5a9-3080-42ec-a743-ac8e2905d9e6') IS NOT NULL THEN RAISE EXCEPTION 'Cross-hotel workspace'; END IF;
 RESET ROLE;
 RAISE EXCEPTION 'PASS Q85: report totals, Nisha edit, owner isolation, approval and immutability; changes rolled back';
END $$;
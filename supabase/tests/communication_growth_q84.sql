-- Q84: owner-safe communication history. The PASS exception rolls all fixtures back.
DO $$
DECLARE
  owner_id uuid := (SELECT p.id FROM public.profiles p JOIN public.clients c ON c.id=p.client_id WHERE c.hotel_name='Yadus Jawai - By Alcor' LIMIT 1);
  cp uuid := '8f0c0d57-9b5d-4491-8107-9ded47d93eb4';
  hotel uuid := '1d3d41f1-1f75-46bb-b361-de72c614660b';
  payload jsonb; vals jsonb; denied boolean := false;
BEGIN
  IF owner_id IS NULL THEN RAISE EXCEPTION 'FAIL Q84: owner fixture missing'; END IF;
  INSERT INTO public.kpi_fetched_values(mapping_id,client_pipeline_id,month,source,fetched_values,status,is_partial)
  VALUES ('2fac12ae-e162-4931-8862-da4b5e508240',cp,'2001-01-01','mailchimp','{"emails_sent":500,"raw_secret":123}', 'approved',false),
         ('2fac12ae-e162-4931-8862-da4b5e508240',cp,'2001-02-01','mailchimp','{"emails_sent":999}', 'fetched',false),
         ('2fac12ae-e162-4931-8862-da4b5e508240',cp,'2001-03-01','mailchimp','{"emails_sent":999}', 'approved',true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated')::text,true);
  payload := public.my_communication_growth('mailchimp');
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(payload) p WHERE NOT EXISTS(SELECT 1 FROM public.client_pipelines x WHERE x.id=(p->>'client_pipeline_id')::uuid AND x.client_id=hotel)) THEN RAISE EXCEPTION 'FAIL Q84: cross-hotel pipeline'; END IF;
  SELECT m->'values' INTO vals FROM jsonb_array_elements(payload) p CROSS JOIN LATERAL jsonb_array_elements(p->'months') m WHERE m->>'month'='2001-01-01';
  IF vals->>'emails_sent' IS DISTINCT FROM '500' THEN RAISE EXCEPTION 'FAIL Q84: approved value missing'; END IF;
  IF vals ? 'raw_secret' THEN RAISE EXCEPTION 'FAIL Q84: non-allowlisted value exposed'; END IF;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(payload) p CROSS JOIN LATERAL jsonb_array_elements(p->'months') m WHERE m->>'month' IN ('2001-02-01','2001-03-01')) THEN RAISE EXCEPTION 'FAIL Q84: pending/partial row exposed'; END IF;
  PERFORM set_config('request.jwt.claims','{}',true);
  BEGIN PERFORM public.my_communication_growth('mailchimp'); EXCEPTION WHEN OTHERS THEN denied := SQLERRM='Owner access only'; END;
  IF NOT denied THEN RAISE EXCEPTION 'FAIL Q84: anonymous caller allowed'; END IF;
  RAISE EXCEPTION 'PASS Q84: approved values, ownership, allowlist, partial exclusion and anonymous denial';
END $$;
CREATE OR REPLACE FUNCTION public._kpi_col_ok(_tbl text, _col text)
RETURNS boolean LANGUAGE sql STABLE SET search_path TO 'public' AS $$
  SELECT _tbl IN ('ota_records','gbp_kpi_entries','social_kpi_entries') AND EXISTS (
    SELECT 1 FROM information_schema.columns c
    WHERE c.table_schema='public' AND c.table_name=_tbl AND c.column_name=_col
      AND c.data_type IN ('numeric','integer','bigint','smallint','real','double precision'));
$$;
REVOKE EXECUTE ON FUNCTION public._kpi_col_ok(text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public._kpi_col_ok(text,text) TO authenticated, service_role;
CREATE OR REPLACE FUNCTION public.all_kpi_values(_cp uuid, _month date)
 RETURNS TABLE(definition_id uuid, name text, kpi_type text, unit text, direction text, main_position integer, main_group text, value numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE m date:=date_trunc('month',_month)::date; cid uuid; pid uuid; owner_read boolean; d record; v numeric; cur numeric; base numeric; metric_key text;
BEGIN
 SELECT cp.client_id,cp.pipeline_id INTO cid,pid FROM client_pipelines cp WHERE cp.id=_cp;
 owner_read:=coalesce(public.my_client_id()=cid AND public.has_role(auth.uid(),'client'),false);
 IF auth.uid() IS NULL OR pid IS NULL OR NOT (owner_read OR public.can_view_pipeline(_cp)) THEN RETURN; END IF;
 FOR d IN SELECT k.* FROM kpi_definitions k WHERE k.pipeline_id=pid AND k.active ORDER BY k.main_position LOOP
 v:=NULL;
 IF d.source_key LIKE 'weekly.%' THEN
 v:=public.kpi_source_value(_cp,m,d.source_key);
 ELSIF d.source_key LIKE 'auto.cc.%' THEN
 IF NOT owner_read OR EXISTS(SELECT 1 FROM monthly_reports r WHERE r.client_pipeline_id=_cp AND r.month=m AND r.status='approved') THEN
 SELECT count(*),count(*) FILTER(WHERE t.status='done') INTO cur,base FROM client_tasks t WHERE t.client_id=cid AND t.pipeline_code='corporate_comms' AND t.due_date>=m AND t.due_date<(m+interval '1 month')::date;
 v:=CASE d.source_key WHEN 'auto.cc.assigned' THEN cur WHEN 'auto.cc.completed' THEN base ELSE cur-base END;
 END IF;
 ELSIF d.source_key LIKE 'yoy.ota.%' THEN
 metric_key:=CASE WHEN d.source_key LIKE '%bookings' THEN 'bookings' ELSE 'revenue' END;
 IF NOT public._kpi_col_ok('ota_records',metric_key) THEN metric_key:=NULL; END IF;
 IF metric_key IS NOT NULL THEN EXECUTE format('select sum(%I) from ota_records where client_pipeline_id=$1 and month=$2 and status=''approved''',metric_key) INTO cur USING _cp,m;
 EXECUTE format('select sum(%I) from ota_records where client_pipeline_id=$1 and month=$2 and status=''approved''',metric_key) INTO base USING _cp,(m-interval '1 year')::date; END IF;
 v:=CASE WHEN base>0 AND cur IS NOT NULL THEN round((cur-base)/base*100,1) END;
 ELSIF d.source_key LIKE 'sync:%' THEN
 metric_key:=substr(d.source_key,6); IF metric_key LIKE '%.content_views' THEN metric_key:=replace(metric_key,'.content_views','.publication_views'); END IF;
 SELECT sum((e.value#>>'{}')::numeric) INTO v FROM kpi_fetched_values f LEFT JOIN kpi_fetched_extras x ON x.fetched_value_id=f.id CROSS JOIN LATERAL jsonb_each(coalesce(x.extra_values,'{}')||f.fetched_values||coalesce(f.corrected_values,'{}')) e
 WHERE f.client_pipeline_id=_cp AND f.month=m AND NOT f.is_partial AND (NOT owner_read OR f.status='approved') AND e.key=metric_key AND jsonb_typeof(e.value)='number';
 ELSIF d.source_key LIKE 'gbp.%' THEN
 metric_key:=substr(d.source_key,5);
 IF metric_key IN ('chat_clicks','booking_clicks') THEN
 SELECT sum((coalesce(f.fetched_values->metric_key,x.extra_values->metric_key)#>>'{}')::numeric) INTO v FROM kpi_fetched_values f LEFT JOIN kpi_fetched_extras x ON x.fetched_value_id=f.id WHERE f.client_pipeline_id=_cp AND f.month=m AND f.source='localo' AND NOT f.is_partial AND (NOT owner_read OR f.status='approved') AND jsonb_typeof(coalesce(f.fetched_values->metric_key,x.extra_values->metric_key))='number';
 IF v IS NULL AND public._kpi_col_ok('gbp_kpi_entries',metric_key) THEN EXECUTE format('select sum(%I) from gbp_kpi_entries where client_pipeline_id=$1 and month=$2 and ($3=false or status=''approved'')',metric_key) INTO v USING _cp,m,owner_read; END IF;
 ELSE
 IF public._kpi_col_ok('gbp_kpi_entries',metric_key) THEN EXECUTE format('select sum(%I) from gbp_kpi_entries where client_pipeline_id=$1 and month=$2 and ($3=false or status=''approved'')',metric_key) INTO v USING _cp,m,owner_read; END IF;
 IF v IS NULL THEN SELECT sum((coalesce(f.corrected_values->metric_key,f.fetched_values->metric_key,x.extra_values->metric_key)#>>'{}')::numeric) INTO v FROM kpi_fetched_values f LEFT JOIN kpi_fetched_extras x ON x.fetched_value_id=f.id WHERE f.client_pipeline_id=_cp AND f.month=m AND NOT f.is_partial AND (NOT owner_read OR f.status='approved'); END IF;
 END IF;
 ELSIF d.source_key LIKE 'social.%' THEN
 metric_key:=split_part(d.source_key,'.',3);
 IF metric_key IN ('new_followers','engagement') THEN
 SELECT sum((e.value#>>'{}')::numeric) INTO v FROM kpi_fetched_values f LEFT JOIN kpi_fetched_extras x ON x.fetched_value_id=f.id CROSS JOIN LATERAL jsonb_each(coalesce(x.extra_values,'{}')||f.fetched_values) e WHERE f.client_pipeline_id=_cp AND f.month=m AND NOT f.is_partial AND (NOT owner_read OR f.status='approved') AND e.key LIKE '%.'||CASE metric_key WHEN 'new_followers' THEN 'new_subscribers' ELSE 'interactions' END AND jsonb_typeof(e.value)='number';
 END IF;
 IF v IS NULL AND public._kpi_col_ok('social_kpi_entries',metric_key) THEN EXECUTE format('select sum(%I) from social_kpi_entries where client_pipeline_id=$1 and month=$2 and ($3=false or status=''approved'')',metric_key) INTO v USING _cp,m,owner_read; END IF;
 IF v IS NULL THEN SELECT sum((e.value#>>'{}')::numeric) INTO v FROM kpi_fetched_values f LEFT JOIN kpi_fetched_extras x ON x.fetched_value_id=f.id CROSS JOIN LATERAL jsonb_each(coalesce(x.extra_values,'{}')||f.fetched_values||coalesce(f.corrected_values,'{}')) e WHERE f.client_pipeline_id=_cp AND f.month=m AND NOT f.is_partial AND (NOT owner_read OR f.status='approved') AND e.key LIKE '%.'||metric_key AND jsonb_typeof(e.value)='number'; END IF;
 ELSIF d.source_key LIKE 'ota.%' THEN
 metric_key:=split_part(d.source_key,'.',3);
 IF public._kpi_col_ok('ota_records',metric_key) THEN EXECUTE format('select %s(%I) from ota_records where client_pipeline_id=$1 and month=$2 and ($3=false or status=''approved'')',CASE split_part(d.source_key,'.',2) WHEN 'max' THEN 'max' WHEN 'avg' THEN 'avg' ELSE 'sum' END,metric_key) INTO v USING _cp,m,owner_read; END IF;
 ELSIF d.source_key LIKE 'pke.%' THEN
 metric_key:=substr(d.source_key,5);
 SELECT CASE WHEN d.kpi_type='percentage' OR d.unit='minutes' THEN avg((e.metrics->>metric_key)::numeric) ELSE sum((e.metrics->>metric_key)::numeric) END INTO v FROM pipeline_kpi_entries e WHERE e.client_pipeline_id=_cp AND e.month=m AND (NOT owner_read OR e.status='approved') AND jsonb_typeof(e.metrics->metric_key)='number';
 END IF;
 definition_id:=d.id;name:=d.name;kpi_type:=d.kpi_type;unit:=d.unit;direction:=d.direction;main_position:=d.main_position;main_group:=d.main_group;value:=v;RETURN NEXT;
 END LOOP;
END $function$;
CREATE OR REPLACE FUNCTION public.main_kpi_values(_cp uuid, _month date)
 RETURNS TABLE(definition_id uuid, name text, kpi_type text, unit text, direction text, main_position integer, main_group text, value numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE m date:=date_trunc('month',_month)::date; cid uuid; pid uuid; owner_read boolean; d record; v numeric; cur numeric; base numeric; metric_key text;
BEGIN
 SELECT cp.client_id,cp.pipeline_id INTO cid,pid FROM client_pipelines cp WHERE cp.id=_cp;
 owner_read:=coalesce(public.my_client_id()=cid AND public.has_role(auth.uid(),'client'),false);
 IF auth.uid() IS NULL OR pid IS NULL OR NOT (owner_read OR public.can_view_pipeline(_cp)) THEN RETURN; END IF;
 FOR d IN SELECT k.* FROM kpi_definitions k WHERE k.pipeline_id=pid AND k.is_main AND k.active ORDER BY k.main_position LOOP
 v:=NULL;
 IF d.source_key LIKE 'weekly.%' THEN
 v:=public.kpi_source_value(_cp,m,d.source_key);
 ELSIF d.source_key LIKE 'auto.cc.%' THEN
 IF NOT owner_read OR EXISTS(SELECT 1 FROM monthly_reports r WHERE r.client_pipeline_id=_cp AND r.month=m AND r.status='approved') THEN
 SELECT count(*),count(*) FILTER(WHERE t.status='done') INTO cur,base FROM client_tasks t WHERE t.client_id=cid AND t.pipeline_code='corporate_comms' AND t.due_date>=m AND t.due_date<(m+interval '1 month')::date;
 v:=CASE d.source_key WHEN 'auto.cc.assigned' THEN cur WHEN 'auto.cc.completed' THEN base ELSE cur-base END;
 END IF;
 ELSIF d.source_key LIKE 'yoy.ota.%' THEN
 metric_key:=CASE WHEN d.source_key LIKE '%bookings' THEN 'bookings' ELSE 'revenue' END;
 IF NOT public._kpi_col_ok('ota_records',metric_key) THEN metric_key:=NULL; END IF;
 IF metric_key IS NOT NULL THEN EXECUTE format('select sum(%I) from ota_records where client_pipeline_id=$1 and month=$2 and status=''approved''',metric_key) INTO cur USING _cp,m;
 EXECUTE format('select sum(%I) from ota_records where client_pipeline_id=$1 and month=$2 and status=''approved''',metric_key) INTO base USING _cp,(m-interval '1 year')::date; END IF;
 v:=CASE WHEN base>0 AND cur IS NOT NULL THEN round((cur-base)/base*100,1) END;
 ELSIF d.source_key LIKE 'sync:%' THEN
 metric_key:=substr(d.source_key,6); IF metric_key LIKE '%.content_views' THEN metric_key:=replace(metric_key,'.content_views','.publication_views'); END IF;
 SELECT sum((e.value#>>'{}')::numeric) INTO v FROM kpi_fetched_values f LEFT JOIN kpi_fetched_extras x ON x.fetched_value_id=f.id CROSS JOIN LATERAL jsonb_each(coalesce(x.extra_values,'{}')||f.fetched_values||coalesce(f.corrected_values,'{}')) e
 WHERE f.client_pipeline_id=_cp AND f.month=m AND NOT f.is_partial AND (NOT owner_read OR f.status='approved') AND e.key=metric_key AND jsonb_typeof(e.value)='number';
 ELSIF d.source_key LIKE 'gbp.%' THEN
 metric_key:=substr(d.source_key,5);
 IF metric_key IN ('chat_clicks','booking_clicks') THEN
 SELECT sum((coalesce(f.fetched_values->metric_key,x.extra_values->metric_key)#>>'{}')::numeric) INTO v FROM kpi_fetched_values f LEFT JOIN kpi_fetched_extras x ON x.fetched_value_id=f.id WHERE f.client_pipeline_id=_cp AND f.month=m AND f.source='localo' AND NOT f.is_partial AND (NOT owner_read OR f.status='approved') AND jsonb_typeof(coalesce(f.fetched_values->metric_key,x.extra_values->metric_key))='number';
 IF v IS NULL AND public._kpi_col_ok('gbp_kpi_entries',metric_key) THEN EXECUTE format('select sum(%I) from gbp_kpi_entries where client_pipeline_id=$1 and month=$2 and ($3=false or status=''approved'')',metric_key) INTO v USING _cp,m,owner_read; END IF;
 ELSE
 IF public._kpi_col_ok('gbp_kpi_entries',metric_key) THEN EXECUTE format('select sum(%I) from gbp_kpi_entries where client_pipeline_id=$1 and month=$2 and ($3=false or status=''approved'')',metric_key) INTO v USING _cp,m,owner_read; END IF;
 IF v IS NULL THEN SELECT sum((coalesce(f.corrected_values->metric_key,f.fetched_values->metric_key,x.extra_values->metric_key)#>>'{}')::numeric) INTO v FROM kpi_fetched_values f LEFT JOIN kpi_fetched_extras x ON x.fetched_value_id=f.id WHERE f.client_pipeline_id=_cp AND f.month=m AND NOT f.is_partial AND (NOT owner_read OR f.status='approved'); END IF;
 END IF;
 ELSIF d.source_key LIKE 'social.%' THEN
 metric_key:=split_part(d.source_key,'.',3);
 IF metric_key IN ('new_followers','engagement') THEN
 SELECT sum((e.value#>>'{}')::numeric) INTO v FROM kpi_fetched_values f LEFT JOIN kpi_fetched_extras x ON x.fetched_value_id=f.id CROSS JOIN LATERAL jsonb_each(coalesce(x.extra_values,'{}')||f.fetched_values) e WHERE f.client_pipeline_id=_cp AND f.month=m AND NOT f.is_partial AND (NOT owner_read OR f.status='approved') AND e.key LIKE '%.'||CASE metric_key WHEN 'new_followers' THEN 'new_subscribers' ELSE 'interactions' END AND jsonb_typeof(e.value)='number';
 END IF;
 IF v IS NULL AND public._kpi_col_ok('social_kpi_entries',metric_key) THEN EXECUTE format('select sum(%I) from social_kpi_entries where client_pipeline_id=$1 and month=$2 and ($3=false or status=''approved'')',metric_key) INTO v USING _cp,m,owner_read; END IF;
 IF v IS NULL THEN SELECT sum((e.value#>>'{}')::numeric) INTO v FROM kpi_fetched_values f LEFT JOIN kpi_fetched_extras x ON x.fetched_value_id=f.id CROSS JOIN LATERAL jsonb_each(coalesce(x.extra_values,'{}')||f.fetched_values||coalesce(f.corrected_values,'{}')) e WHERE f.client_pipeline_id=_cp AND f.month=m AND NOT f.is_partial AND (NOT owner_read OR f.status='approved') AND e.key LIKE '%.'||metric_key AND jsonb_typeof(e.value)='number'; END IF;
 ELSIF d.source_key LIKE 'ota.%' THEN
 metric_key:=split_part(d.source_key,'.',3);
 IF public._kpi_col_ok('ota_records',metric_key) THEN EXECUTE format('select %s(%I) from ota_records where client_pipeline_id=$1 and month=$2 and ($3=false or status=''approved'')',CASE split_part(d.source_key,'.',2) WHEN 'max' THEN 'max' WHEN 'avg' THEN 'avg' ELSE 'sum' END,metric_key) INTO v USING _cp,m,owner_read; END IF;
 ELSIF d.source_key LIKE 'pke.%' THEN
 metric_key:=substr(d.source_key,5);
 SELECT CASE WHEN d.kpi_type='percentage' OR d.unit='minutes' THEN avg((e.metrics->>metric_key)::numeric) ELSE sum((e.metrics->>metric_key)::numeric) END INTO v FROM pipeline_kpi_entries e WHERE e.client_pipeline_id=_cp AND e.month=m AND (NOT owner_read OR e.status='approved') AND jsonb_typeof(e.metrics->metric_key)='number';
 END IF;
 definition_id:=d.id;name:=d.name;kpi_type:=d.kpi_type;unit:=d.unit;direction:=d.direction;main_position:=d.main_position;main_group:=d.main_group;value:=v;RETURN NEXT;
 END LOOP;
END $function$;
CREATE OR REPLACE FUNCTION public.merge_clients(_survivor uuid, _merged uuid, _field_choices jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  t text; ids uuid[]; moved jsonb := '{}'::jsonb;
  tables text[] := ARRAY[
    'client_launches','client_tasks','client_gates','client_module_assignments','documents',
    'internal_notes','client_pipelines','client_questions','action_items','room_categories',
    'client_assets','client_credentials','client_social_accounts','client_checklist_items',
    'client_message_outbox','onboarding_audit_log','gbp_kpi_entries','gbp_monthly_goals',
    'gbp_reports','social_kpi_entries','ota_records','pipeline_kpi_entries','weekly_kpi_entries',
    'monthly_reports','profiles'
  ];
  f text; val text;
  contact_fields text[] := ARRAY['owner_name','contact_person','email','mobile','whatsapp','address','city','state','country','pin_code','website','gst_number'];
BEGIN
  IF NOT public.is_manager(auth.uid()) THEN
    RAISE EXCEPTION 'Only admin or management can merge clients';
  END IF;
  IF _survivor = _merged THEN
    RAISE EXCEPTION 'Survivor and merged record must be different';
  END IF;
  PERFORM 1 FROM public.clients WHERE id = _survivor;
  IF NOT FOUND THEN RAISE EXCEPTION 'Surviving client not found'; END IF;
  PERFORM 1 FROM public.clients WHERE id = _merged;
  IF NOT FOUND THEN RAISE EXCEPTION 'Merged client not found'; END IF;

  IF _field_choices IS NOT NULL AND jsonb_typeof(_field_choices) <> 'object' THEN
    RAISE EXCEPTION 'Invalid field choices';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_each_text(COALESCE(_field_choices,'{}'::jsonb)) e
             WHERE NOT (e.key = ANY(contact_fields)) OR e.value NOT IN ('survivor','merged')) THEN
    RAISE EXCEPTION 'Invalid field choices';
  END IF;
  FOREACH f IN ARRAY contact_fields LOOP
    IF _field_choices ->> f = 'merged' THEN
      EXECUTE format('SELECT %I::text FROM public.clients WHERE id = $1', f) INTO val USING _merged;
      EXECUTE format('UPDATE public.clients SET %I = $1, updated_at = now() WHERE id = $2', f) USING val, _survivor;
    END IF;
  END LOOP;

  FOREACH t IN ARRAY tables LOOP
    EXECUTE format('WITH u AS (UPDATE public.%I SET client_id = $1 WHERE client_id = $2 RETURNING id) SELECT array_agg(id) FROM u', t)
      INTO ids USING _survivor, _merged;
    moved := moved || jsonb_build_object(t, COALESCE(to_jsonb(ids), '[]'::jsonb));
  END LOOP;

  UPDATE public.clients SET status = 'merged', updated_at = now() WHERE id = _merged;

  INSERT INTO public.client_merges (survivor_id, merged_id, merged_by, field_choices, moved)
  VALUES (_survivor, _merged, auth.uid(), COALESCE(_field_choices, '{}'::jsonb), moved);

  INSERT INTO public.admin_audit_log (actor, action, target_type, target_id, outcome, details)
  VALUES (auth.uid(), 'client_merge', 'client', _merged::text, 'success',
          jsonb_build_object('survivor_id', _survivor, 'field_choices', COALESCE(_field_choices, '{}'::jsonb), 'moved', moved));

  RETURN moved;
END $function$;
DROP POLICY IF EXISTS task_files_read ON storage.objects;
CREATE POLICY task_files_read ON storage.objects FOR SELECT TO authenticated
USING (bucket_id = 'task-files' AND (owner = auth.uid() OR EXISTS (
  SELECT 1 FROM public.manual_tasks t
  WHERE (t.id)::text = (storage.foldername(objects.name))[1]
    AND (t.assignee_id = auth.uid() OR public.manual_task_can_manage(t.client_pipeline_id, t.department_pipeline_id, t.assigned_by)))));
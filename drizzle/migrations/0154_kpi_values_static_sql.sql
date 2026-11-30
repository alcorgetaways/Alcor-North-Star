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
 IF metric_key IS NOT NULL THEN SELECT sum((to_jsonb(o)->>metric_key)::numeric) INTO cur FROM ota_records o WHERE o.client_pipeline_id=_cp AND o.month=m AND o.status='approved';
 SELECT sum((to_jsonb(o)->>metric_key)::numeric) INTO base FROM ota_records o WHERE o.client_pipeline_id=_cp AND o.month=(m-interval '1 year')::date AND o.status='approved'; END IF;
 v:=CASE WHEN base>0 AND cur IS NOT NULL THEN round((cur-base)/base*100,1) END;
 ELSIF d.source_key LIKE 'sync:%' THEN
 metric_key:=substr(d.source_key,6); IF metric_key LIKE '%.content_views' THEN metric_key:=replace(metric_key,'.content_views','.publication_views'); END IF;
 SELECT sum((e.value#>>'{}')::numeric) INTO v FROM kpi_fetched_values f LEFT JOIN kpi_fetched_extras x ON x.fetched_value_id=f.id CROSS JOIN LATERAL jsonb_each(coalesce(x.extra_values,'{}')||f.fetched_values||coalesce(f.corrected_values,'{}')) e
 WHERE f.client_pipeline_id=_cp AND f.month=m AND NOT f.is_partial AND (NOT owner_read OR f.status='approved') AND e.key=metric_key AND jsonb_typeof(e.value)='number';
 ELSIF d.source_key LIKE 'gbp.%' THEN
 metric_key:=substr(d.source_key,5);
 IF metric_key IN ('chat_clicks','booking_clicks') THEN
 SELECT sum((coalesce(f.fetched_values->metric_key,x.extra_values->metric_key)#>>'{}')::numeric) INTO v FROM kpi_fetched_values f LEFT JOIN kpi_fetched_extras x ON x.fetched_value_id=f.id WHERE f.client_pipeline_id=_cp AND f.month=m AND f.source='localo' AND NOT f.is_partial AND (NOT owner_read OR f.status='approved') AND jsonb_typeof(coalesce(f.fetched_values->metric_key,x.extra_values->metric_key))='number';
 IF v IS NULL AND public._kpi_col_ok('gbp_kpi_entries',metric_key) THEN SELECT sum((to_jsonb(g)->>metric_key)::numeric) INTO v FROM gbp_kpi_entries g WHERE g.client_pipeline_id=_cp AND g.month=m AND (NOT owner_read OR g.status='approved'); END IF;
 ELSE
 IF public._kpi_col_ok('gbp_kpi_entries',metric_key) THEN SELECT sum((to_jsonb(g)->>metric_key)::numeric) INTO v FROM gbp_kpi_entries g WHERE g.client_pipeline_id=_cp AND g.month=m AND (NOT owner_read OR g.status='approved'); END IF;
 IF v IS NULL THEN SELECT sum((coalesce(f.corrected_values->metric_key,f.fetched_values->metric_key,x.extra_values->metric_key)#>>'{}')::numeric) INTO v FROM kpi_fetched_values f LEFT JOIN kpi_fetched_extras x ON x.fetched_value_id=f.id WHERE f.client_pipeline_id=_cp AND f.month=m AND NOT f.is_partial AND (NOT owner_read OR f.status='approved'); END IF;
 END IF;
 ELSIF d.source_key LIKE 'social.%' THEN
 metric_key:=split_part(d.source_key,'.',3);
 IF metric_key IN ('new_followers','engagement') THEN
 SELECT sum((e.value#>>'{}')::numeric) INTO v FROM kpi_fetched_values f LEFT JOIN kpi_fetched_extras x ON x.fetched_value_id=f.id CROSS JOIN LATERAL jsonb_each(coalesce(x.extra_values,'{}')||f.fetched_values) e WHERE f.client_pipeline_id=_cp AND f.month=m AND NOT f.is_partial AND (NOT owner_read OR f.status='approved') AND e.key LIKE '%.'||CASE metric_key WHEN 'new_followers' THEN 'new_subscribers' ELSE 'interactions' END AND jsonb_typeof(e.value)='number';
 END IF;
 IF v IS NULL AND public._kpi_col_ok('social_kpi_entries',metric_key) THEN SELECT sum((to_jsonb(s)->>metric_key)::numeric) INTO v FROM social_kpi_entries s WHERE s.client_pipeline_id=_cp AND s.month=m AND (NOT owner_read OR s.status='approved'); END IF;
 IF v IS NULL THEN SELECT sum((e.value#>>'{}')::numeric) INTO v FROM kpi_fetched_values f LEFT JOIN kpi_fetched_extras x ON x.fetched_value_id=f.id CROSS JOIN LATERAL jsonb_each(coalesce(x.extra_values,'{}')||f.fetched_values||coalesce(f.corrected_values,'{}')) e WHERE f.client_pipeline_id=_cp AND f.month=m AND NOT f.is_partial AND (NOT owner_read OR f.status='approved') AND e.key LIKE '%.'||metric_key AND jsonb_typeof(e.value)='number'; END IF;
 ELSIF d.source_key LIKE 'ota.%' THEN
 metric_key:=split_part(d.source_key,'.',3);
 IF public._kpi_col_ok('ota_records',metric_key) THEN SELECT CASE split_part(d.source_key,'.',2) WHEN 'max' THEN max(q.x) WHEN 'avg' THEN avg(q.x) ELSE sum(q.x) END INTO v FROM (SELECT (to_jsonb(o)->>metric_key)::numeric x FROM ota_records o WHERE o.client_pipeline_id=_cp AND o.month=m AND (NOT owner_read OR o.status='approved')) q; END IF;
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
 IF metric_key IS NOT NULL THEN SELECT sum((to_jsonb(o)->>metric_key)::numeric) INTO cur FROM ota_records o WHERE o.client_pipeline_id=_cp AND o.month=m AND o.status='approved';
 SELECT sum((to_jsonb(o)->>metric_key)::numeric) INTO base FROM ota_records o WHERE o.client_pipeline_id=_cp AND o.month=(m-interval '1 year')::date AND o.status='approved'; END IF;
 v:=CASE WHEN base>0 AND cur IS NOT NULL THEN round((cur-base)/base*100,1) END;
 ELSIF d.source_key LIKE 'sync:%' THEN
 metric_key:=substr(d.source_key,6); IF metric_key LIKE '%.content_views' THEN metric_key:=replace(metric_key,'.content_views','.publication_views'); END IF;
 SELECT sum((e.value#>>'{}')::numeric) INTO v FROM kpi_fetched_values f LEFT JOIN kpi_fetched_extras x ON x.fetched_value_id=f.id CROSS JOIN LATERAL jsonb_each(coalesce(x.extra_values,'{}')||f.fetched_values||coalesce(f.corrected_values,'{}')) e
 WHERE f.client_pipeline_id=_cp AND f.month=m AND NOT f.is_partial AND (NOT owner_read OR f.status='approved') AND e.key=metric_key AND jsonb_typeof(e.value)='number';
 ELSIF d.source_key LIKE 'gbp.%' THEN
 metric_key:=substr(d.source_key,5);
 IF metric_key IN ('chat_clicks','booking_clicks') THEN
 SELECT sum((coalesce(f.fetched_values->metric_key,x.extra_values->metric_key)#>>'{}')::numeric) INTO v FROM kpi_fetched_values f LEFT JOIN kpi_fetched_extras x ON x.fetched_value_id=f.id WHERE f.client_pipeline_id=_cp AND f.month=m AND f.source='localo' AND NOT f.is_partial AND (NOT owner_read OR f.status='approved') AND jsonb_typeof(coalesce(f.fetched_values->metric_key,x.extra_values->metric_key))='number';
 IF v IS NULL AND public._kpi_col_ok('gbp_kpi_entries',metric_key) THEN SELECT sum((to_jsonb(g)->>metric_key)::numeric) INTO v FROM gbp_kpi_entries g WHERE g.client_pipeline_id=_cp AND g.month=m AND (NOT owner_read OR g.status='approved'); END IF;
 ELSE
 IF public._kpi_col_ok('gbp_kpi_entries',metric_key) THEN SELECT sum((to_jsonb(g)->>metric_key)::numeric) INTO v FROM gbp_kpi_entries g WHERE g.client_pipeline_id=_cp AND g.month=m AND (NOT owner_read OR g.status='approved'); END IF;
 IF v IS NULL THEN SELECT sum((coalesce(f.corrected_values->metric_key,f.fetched_values->metric_key,x.extra_values->metric_key)#>>'{}')::numeric) INTO v FROM kpi_fetched_values f LEFT JOIN kpi_fetched_extras x ON x.fetched_value_id=f.id WHERE f.client_pipeline_id=_cp AND f.month=m AND NOT f.is_partial AND (NOT owner_read OR f.status='approved'); END IF;
 END IF;
 ELSIF d.source_key LIKE 'social.%' THEN
 metric_key:=split_part(d.source_key,'.',3);
 IF metric_key IN ('new_followers','engagement') THEN
 SELECT sum((e.value#>>'{}')::numeric) INTO v FROM kpi_fetched_values f LEFT JOIN kpi_fetched_extras x ON x.fetched_value_id=f.id CROSS JOIN LATERAL jsonb_each(coalesce(x.extra_values,'{}')||f.fetched_values) e WHERE f.client_pipeline_id=_cp AND f.month=m AND NOT f.is_partial AND (NOT owner_read OR f.status='approved') AND e.key LIKE '%.'||CASE metric_key WHEN 'new_followers' THEN 'new_subscribers' ELSE 'interactions' END AND jsonb_typeof(e.value)='number';
 END IF;
 IF v IS NULL AND public._kpi_col_ok('social_kpi_entries',metric_key) THEN SELECT sum((to_jsonb(s)->>metric_key)::numeric) INTO v FROM social_kpi_entries s WHERE s.client_pipeline_id=_cp AND s.month=m AND (NOT owner_read OR s.status='approved'); END IF;
 IF v IS NULL THEN SELECT sum((e.value#>>'{}')::numeric) INTO v FROM kpi_fetched_values f LEFT JOIN kpi_fetched_extras x ON x.fetched_value_id=f.id CROSS JOIN LATERAL jsonb_each(coalesce(x.extra_values,'{}')||f.fetched_values||coalesce(f.corrected_values,'{}')) e WHERE f.client_pipeline_id=_cp AND f.month=m AND NOT f.is_partial AND (NOT owner_read OR f.status='approved') AND e.key LIKE '%.'||metric_key AND jsonb_typeof(e.value)='number'; END IF;
 ELSIF d.source_key LIKE 'ota.%' THEN
 metric_key:=split_part(d.source_key,'.',3);
 IF public._kpi_col_ok('ota_records',metric_key) THEN SELECT CASE split_part(d.source_key,'.',2) WHEN 'max' THEN max(q.x) WHEN 'avg' THEN avg(q.x) ELSE sum(q.x) END INTO v FROM (SELECT (to_jsonb(o)->>metric_key)::numeric x FROM ota_records o WHERE o.client_pipeline_id=_cp AND o.month=m AND (NOT owner_read OR o.status='approved')) q; END IF;
 ELSIF d.source_key LIKE 'pke.%' THEN
 metric_key:=substr(d.source_key,5);
 SELECT CASE WHEN d.kpi_type='percentage' OR d.unit='minutes' THEN avg((e.metrics->>metric_key)::numeric) ELSE sum((e.metrics->>metric_key)::numeric) END INTO v FROM pipeline_kpi_entries e WHERE e.client_pipeline_id=_cp AND e.month=m AND (NOT owner_read OR e.status='approved') AND jsonb_typeof(e.metrics->metric_key)='number';
 END IF;
 definition_id:=d.id;name:=d.name;kpi_type:=d.kpi_type;unit:=d.unit;direction:=d.direction;main_position:=d.main_position;main_group:=d.main_group;value:=v;RETURN NEXT;
 END LOOP;
END $function$;
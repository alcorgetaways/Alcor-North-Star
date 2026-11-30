CREATE OR REPLACE FUNCTION public.kpi_source_value_legacy(_cp uuid, _month date, _key text, _avg boolean DEFAULT false)
 RETURNS numeric
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE m0 date := date_trunc('month', _month)::date; m1 date := (date_trunc('month', _month) + interval '1 month')::date;
        parts text[] := string_to_array(_key, '.'); v numeric; s numeric; l numeric;
BEGIN
  IF _key IS NULL THEN RETURN NULL; END IF;
  IF parts[1] = 'weekly' THEN
    IF parts[2] = 'cpl' THEN
      SELECT sum(w.ad_spend * (LEAST(w.week_start + 7, m1) - GREATEST(w.week_start, m0))::numeric / 7),
             sum(w.leads * (LEAST(w.week_start + 7, m1) - GREATEST(w.week_start, m0))::numeric / 7)
        INTO s, l FROM weekly_kpi_entries w
       WHERE w.client_pipeline_id = _cp AND w.week_start > m0 - 7 AND w.week_start < m1
         AND w.week_start + 6 >= (SELECT coalesce(start_date, '-infinity'::date) FROM client_pipelines WHERE id = _cp);
      RETURN CASE WHEN coalesce(l, 0) = 0 THEN NULL ELSE round(s / l, 2) END;
    END IF;
    IF parts[2] = 'max' THEN
      EXECUTE format('SELECT max(%I)::numeric FROM weekly_kpi_entries WHERE client_pipeline_id=$1 AND week_start>$2-7 AND week_start<$3 AND week_start + 6 >= (SELECT coalesce(start_date, ''-infinity''::date) FROM client_pipelines WHERE id = $1)', parts[3])
        INTO v USING _cp, m0, m1;
    ELSE
      EXECUTE format('SELECT round(sum(%I * (LEAST(week_start + 7, $3) - GREATEST(week_start, $2))::numeric / 7), 2) FROM weekly_kpi_entries WHERE client_pipeline_id=$1 AND week_start>$2-7 AND week_start<$3 AND week_start + 6 >= (SELECT coalesce(start_date, ''-infinity''::date) FROM client_pipelines WHERE id = $1)', parts[3])
        INTO v USING _cp, m0, m1;
    END IF;
  ELSIF parts[1] = 'social' THEN
    EXECUTE format('SELECT sum(%I)::numeric FROM social_kpi_entries WHERE client_pipeline_id=$1 AND month=$2', parts[3]) INTO v USING _cp, m0;
  ELSIF parts[1] = 'gbp' THEN
    EXECUTE format('SELECT sum(%I)::numeric FROM gbp_kpi_entries WHERE client_pipeline_id=$1 AND month=$2', parts[2]) INTO v USING _cp, m0;
  ELSIF parts[1] = 'ota' THEN
    EXECUTE format('SELECT round(%s(%I)::numeric,2) FROM ota_records WHERE client_pipeline_id=$1 AND month=$2',
      CASE parts[2] WHEN 'max' THEN 'max' WHEN 'avg' THEN 'avg' ELSE 'sum' END, parts[3]) INTO v USING _cp, m0;
  ELSIF parts[1] = 'pke' THEN
    SELECT CASE WHEN _avg THEN round(avg((metrics->>parts[2])::numeric), 2) ELSE sum((metrics->>parts[2])::numeric) END INTO v
      FROM pipeline_kpi_entries WHERE client_pipeline_id = _cp AND month = m0 AND (metrics->>parts[2]) ~ '^-?[0-9]+(\.[0-9]+)?$';
  END IF;
  RETURN v;
END $function$;

CREATE OR REPLACE FUNCTION public.get_my_kpis(_from date DEFAULT ((date_trunc('month'::text, now()) - '5 mons'::interval))::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE c uuid := public.my_client_id(); f date := date_trunc('month',_from)::date;
BEGIN
  IF c IS NULL THEN RAISE EXCEPTION 'Owner access only'; END IF;
  RETURN jsonb_build_object(
    'weekly_ads', coalesce((SELECT jsonb_agg(jsonb_build_object('week_start',w.week_start,'channel',w.channel,'ad_spend',w.ad_spend,'leads',w.leads,'campaigns_live',w.campaigns_live,'cost_per_lead',w.cost_per_lead) ORDER BY w.week_start)
        FROM weekly_kpi_entries w WHERE w.client_id=c AND w.week_start>=f
          AND w.week_start + 6 >= (SELECT coalesce(start_date, '-infinity'::date) FROM client_pipelines WHERE id = w.client_pipeline_id)),'[]'),
    'social', coalesce((SELECT jsonb_agg(jsonb_build_object('month',s.month,'platform',s.platform,'posts',s.posts,'followers',s.followers,'new_followers',s.new_followers,'content_views',s.content_views,'profile_views',s.profile_views,'engagement',s.engagement) ORDER BY s.month, s.platform)
        FROM social_kpi_entries s WHERE s.client_id=c AND s.month>=f AND s.status='approved'),'[]'),
    'gbp', coalesce((SELECT jsonb_agg(jsonb_build_object('month',g.month,'posts',g.posts,'photos',g.photos,'five_star_reviews',g.five_star_reviews,'views',g.views,'calls',g.calls,'website_clicks',g.website_clicks,'direction_requests',g.direction_requests,'booking_clicks',g.booking_clicks,'chat_clicks',g.chat_clicks) ORDER BY g.month)
        FROM gbp_kpi_entries g WHERE g.client_id=c AND g.month>=f AND g.status='approved'),'[]'),
    'ota', coalesce((SELECT jsonb_agg(jsonb_build_object('month',o.month,'ota_name',o.ota_name,'live_channels',o.live_channels,'content_score',o.content_score,'reputation_score',o.reputation_score,'conversion_rate',o.conversion_rate,'ranking',o.ranking,'room_nights',o.room_nights,'revenue',o.revenue,'adr',o.adr,'bookings',o.bookings) ORDER BY o.month, o.ota_name)
        FROM ota_records o WHERE o.client_id=c AND o.month>=f AND o.status='approved'),'[]'),
    'other', coalesce((SELECT jsonb_agg(jsonb_build_object('month',p.month,'pipeline',pl.code,'channel',p.channel,'metrics',p.metrics) ORDER BY p.month)
        FROM pipeline_kpi_entries p JOIN client_pipelines cp ON cp.id=p.client_pipeline_id JOIN pipelines pl ON pl.id=cp.pipeline_id
        WHERE p.client_id=c AND p.month>=f AND p.status='approved'),'[]')
  );
END $function$;
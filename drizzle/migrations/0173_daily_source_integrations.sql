-- Extend the existing source mapping/review system to the same daily collector.
ALTER TABLE public.kpi_source_mappings
  DROP CONSTRAINT IF EXISTS kpi_source_mappings_source_check,
  ADD CONSTRAINT kpi_source_mappings_source_check
    CHECK (source IN ('metricool', 'localo', 'google_ads', 'meta_ads', 'mailchimp', 'outreachable')),
  ADD COLUMN source_config jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(source_config) = 'object');

ALTER TABLE public.kpi_daily_values
  DROP CONSTRAINT kpi_daily_values_source_check,
  ADD CONSTRAINT kpi_daily_values_source_check
    CHECK (source IN ('localo', 'metricool', 'google_ads', 'meta_ads', 'mailchimp', 'outreachable'));

DROP FUNCTION public.confirm_kpi_mapping(text, text, text, uuid);
CREATE FUNCTION public.confirm_kpi_mapping(
  _source text,
  _external text,
  _name text,
  _cp uuid,
  _source_config jsonb DEFAULT '{}'::jsonb
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE mid uuid; expected_pipeline text;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Admin confirmation required'; END IF;
  expected_pipeline := CASE _source
    WHEN 'metricool' THEN 'social_media'
    WHEN 'localo' THEN 'gbp'
    WHEN 'google_ads' THEN 'performance_marketing'
    WHEN 'meta_ads' THEN 'performance_marketing'
    WHEN 'mailchimp' THEN 'email_marketing'
    WHEN 'outreachable' THEN 'whatsapp'
    ELSE NULL
  END;
  IF expected_pipeline IS NULL OR nullif(trim(_external), '') IS NULL
     OR jsonb_typeof(coalesce(_source_config, '{}'::jsonb)) IS DISTINCT FROM 'object'
     OR pg_column_size(coalesce(_source_config, '{}'::jsonb)) > 10000 THEN
    RAISE EXCEPTION 'Invalid KPI source mapping';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.client_pipelines c
    JOIN public.pipelines p ON p.id = c.pipeline_id
    WHERE c.id = _cp AND c.status = 'active' AND p.code = expected_pipeline
  ) THEN RAISE EXCEPTION 'Select the matching contracted pipeline'; END IF;
  INSERT INTO public.kpi_source_mappings(source, external_id, external_name, client_pipeline_id, confirmed_by, source_config)
  VALUES (_source, trim(_external), trim(_name), _cp, auth.uid(), coalesce(_source_config, '{}'::jsonb))
  ON CONFLICT (source, external_id) DO UPDATE SET
    external_name = excluded.external_name,
    client_pipeline_id = excluded.client_pipeline_id,
    confirmed_by = auth.uid(),
    confirmed_at = now(),
    source_config = kpi_source_mappings.source_config || excluded.source_config,
    active = true
  WHERE (
    kpi_source_mappings.client_pipeline_id = excluded.client_pipeline_id
    AND (
      excluded.source <> 'meta_ads'
      OR coalesce(kpi_source_mappings.source_config->'lead_campaign_ids', '[]'::jsonb) =
         coalesce(excluded.source_config->'lead_campaign_ids', kpi_source_mappings.source_config->'lead_campaign_ids', '[]'::jsonb)
      OR NOT EXISTS (SELECT 1 FROM public.kpi_daily_values d WHERE d.mapping_id = kpi_source_mappings.id)
    )
  )
     OR (
       NOT EXISTS (SELECT 1 FROM public.kpi_daily_values d WHERE d.mapping_id = kpi_source_mappings.id)
       AND NOT EXISTS (SELECT 1 FROM public.kpi_fetched_values f WHERE f.mapping_id = kpi_source_mappings.id)
     )
  RETURNING id INTO mid;
  IF mid IS NULL THEN RAISE EXCEPTION 'Changing the hotel or lead campaign scope for an account with reporting history requires reconciliation'; END IF;
  INSERT INTO public.admin_audit_log(actor, action, target_type, target_id, details)
  VALUES (auth.uid(), 'kpi_mapping_confirmed', 'kpi_source_mappings', mid::text,
    jsonb_build_object('source', _source, 'pipeline', _cp, 'config', _source_config));
  RETURN mid;
END $$;
REVOKE ALL ON FUNCTION public.confirm_kpi_mapping(text, text, text, uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.confirm_kpi_mapping(text, text, text, uuid, jsonb) TO authenticated;
COMMENT ON COLUMN public.kpi_source_mappings.source_config IS
  'Provider account reporting settings captured when an admin confirms its source mapping (currency/time zone and safe metric scope); never a secret.';

-- A daily total may settle after the 3rd. Let the assigned staff CONFIRM that completed month whenever it arrives,
-- but only for rows written by the daily collector (raw_data->>'aggregation' = 'daily_stability_lock_v1'), never partial
-- and never the running month. Every other row keeps today's rule (confirmation only in the 1st-3rd IST review window,
-- earlier months any time). Management approval is unchanged.
--
-- Guarantees: (1) idempotent - if the exception is already in the function it does nothing;
--             (2) fails loudly - unless the function text contains exactly ONE of the two known guard spellings;
--             (3) touches nothing else: the function is re-created from its own current definition, so owner, ACL,
--                 SECURITY DEFINER, search_path and comments are kept.
DO $migration$
DECLARE
  original text := pg_get_functiondef('public.review_fetched_kpis(uuid,jsonb,boolean)'::regprocedure);
  -- guard as it is in the live database (supabase/migrations/20261030180000_gbp_fetch_corrections_anytime.sql)
  guard_live constant text := 'IF _confirm AND NOT public.q57_can_review(f.month) THEN';
  -- guard as written in drizzle/migrations/0100 (kept so a rebuilt database from drizzle alone also works)
  guard_0100 constant text := 'IF NOT public.q57_can_review(f.month) THEN';
  daily_exception constant text :=
    ' AND NOT (coalesce(f.raw_data->>''aggregation'', '''') = ''daily_stability_lock_v1'' AND NOT f.is_partial'
    || ' AND f.month < date_trunc(''month'', now() AT TIME ZONE ''Asia/Kolkata'')::date)';
  patched_live constant text := left(guard_live, length(guard_live) - 5) || daily_exception || ' THEN';
  patched_0100 constant text := left(guard_0100, length(guard_0100) - 5) || daily_exception || ' THEN';
  hits_live int := (length(original) - length(replace(original, guard_live, ''))) / length(guard_live);
  hits_0100 int := (length(original) - length(replace(original, guard_0100, ''))) / length(guard_0100);
  done_live int := (length(original) - length(replace(original, patched_live, ''))) / length(patched_live);
  done_0100 int := (length(original) - length(replace(original, patched_0100, ''))) / length(patched_0100);
BEGIN
  IF done_live + done_0100 = 1 AND hits_live + hits_0100 = 0 THEN
    RAISE NOTICE 'review_fetched_kpis already allows completed daily-total months to be confirmed; nothing to change';
    RETURN;
  END IF;
  IF hits_live + hits_0100 <> 1 OR done_live + done_0100 <> 0 THEN
    RAISE EXCEPTION 'Check the existing source-review function before enabling daily totals (guard matches: live=%, drizzle0100=%, already patched=%)',
      hits_live, hits_0100, done_live + done_0100;
  END IF;
  EXECUTE CASE WHEN hits_live = 1 THEN replace(original, guard_live, patched_live)
               ELSE replace(original, guard_0100, patched_0100) END;
END $migration$;

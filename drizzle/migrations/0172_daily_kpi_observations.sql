-- Daily source observations are private staging data. The existing approved monthly
-- kpi_fetched_values rows remain the only owner-visible source of truth.
CREATE TABLE public.kpi_daily_values (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  mapping_id uuid NOT NULL REFERENCES public.kpi_source_mappings(id),
  client_pipeline_id uuid NOT NULL REFERENCES public.client_pipelines(id),
  day date NOT NULL,
  source text NOT NULL CHECK (source IN ('localo', 'metricool')),
  "values" jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof("values") = 'object'),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'locked', 'not_settled')),
  fetch_count integer NOT NULL DEFAULT 0 CHECK (fetch_count >= 0),
  same_answer_count integer NOT NULL DEFAULT 0 CHECK (same_answer_count >= 0),
  attempt integer NOT NULL DEFAULT 1 CHECK (attempt > 0),
  fetched_at timestamptz,
  locked_at timestamptz,
  not_settled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (mapping_id, day)
);

CREATE INDEX kpi_daily_values_open_idx
  ON public.kpi_daily_values (day, mapping_id) WHERE status = 'open';
CREATE INDEX kpi_daily_values_pipeline_day_idx
  ON public.kpi_daily_values (client_pipeline_id, day);

CREATE TABLE public.kpi_daily_fetch_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  daily_value_id uuid NOT NULL REFERENCES public.kpi_daily_values(id),
  mapping_id uuid NOT NULL REFERENCES public.kpi_source_mappings(id),
  day date NOT NULL,
  attempt integer NOT NULL,
  sample_number integer NOT NULL,
  "values" jsonb NOT NULL CHECK (jsonb_typeof("values") = 'object'),
  raw_data jsonb NOT NULL DEFAULT '{}'::jsonb,
  fetched_at timestamptz NOT NULL DEFAULT now(),
  state_after text NOT NULL CHECK (state_after IN ('open', 'locked', 'not_settled'))
);
CREATE INDEX kpi_daily_fetch_log_day_idx ON public.kpi_daily_fetch_log (mapping_id, day, fetched_at);

ALTER TABLE public.kpi_daily_values ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kpi_daily_fetch_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.kpi_daily_values, public.kpi_daily_fetch_log FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.kpi_daily_values, public.kpi_daily_fetch_log TO authenticated;
GRANT ALL ON public.kpi_daily_values, public.kpi_daily_fetch_log TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.kpi_daily_fetch_log_id_seq TO service_role;

-- The unique slot prevents duplicate scheduler deliveries from counting as new polls.
CREATE TABLE public.kpi_daily_sync_slots (
  slot timestamptz PRIMARY KEY,
  started_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.kpi_daily_sync_slots ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.kpi_daily_sync_slots FROM PUBLIC, anon, authenticated;
GRANT INSERT, SELECT ON public.kpi_daily_sync_slots TO service_role;

CREATE POLICY kpi_daily_values_staff_read ON public.kpi_daily_values FOR SELECT TO authenticated
  USING (public.is_manager(auth.uid()) OR public.manages_pipeline(client_pipeline_id));
CREATE POLICY kpi_daily_fetch_log_staff_read ON public.kpi_daily_fetch_log FOR SELECT TO authenticated
  USING (public.is_manager(auth.uid()) OR EXISTS (
    SELECT 1 FROM public.kpi_daily_values d
    WHERE d.id = daily_value_id AND public.manages_pipeline(d.client_pipeline_id)
  ));

CREATE FUNCTION public.record_kpi_daily_observation(
  _mapping_id uuid,
  _day date,
  _values jsonb,
  _raw_data jsonb DEFAULT '{}'::jsonb,
  _fetched_at timestamptz DEFAULT now()
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  m public.kpi_source_mappings;
  d public.kpi_daily_values;
  next_same integer;
  next_count integer;
  next_status text;
  has_known_value boolean;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Service role required';
  END IF;
  IF _day IS NULL OR _day >= date_trunc('day', now() AT TIME ZONE 'Asia/Kolkata')::date
     OR jsonb_typeof(_values) IS DISTINCT FROM 'object'
     OR jsonb_typeof(coalesce(_raw_data, '{}'::jsonb)) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Invalid daily KPI observation';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_each(_values) e WHERE jsonb_typeof(e.value) NOT IN ('number', 'null')) THEN
    RAISE EXCEPTION 'Daily KPI values must be numbers or unknown';
  END IF;
  SELECT * INTO m FROM public.kpi_source_mappings WHERE id = _mapping_id AND active AND confirmed_by IS NOT NULL FOR UPDATE;
  IF m.id IS NULL THEN RAISE EXCEPTION 'Active confirmed KPI mapping required'; END IF;
  SELECT * INTO d FROM public.kpi_daily_values WHERE mapping_id = _mapping_id AND day = _day FOR UPDATE;
  IF d.status IN ('locked', 'not_settled') THEN
    RAISE EXCEPTION 'This day is closed; reopen it through management review';
  END IF;
  IF _fetched_at IS NULL OR _fetched_at > now() OR d.fetched_at >= _fetched_at THEN
    RAISE EXCEPTION 'A newer daily observation is required';
  END IF;

  next_count := coalesce(d.fetch_count, 0) + 1;
  has_known_value := EXISTS (SELECT 1 FROM jsonb_each(_values) e WHERE e.value <> 'null'::jsonb);
  IF has_known_value AND d.fetch_count > 0 AND d."values" = _values THEN
    next_same := d.same_answer_count + 1;
    next_status := CASE WHEN next_same >= 3 THEN 'locked' ELSE 'open' END;
  ELSIF has_known_value THEN
    next_same := 1;
    next_status := 'open';
  ELSE
    next_same := 0;
    next_status := 'open';
  END IF;
  IF next_count >= 10 AND next_status = 'open' THEN next_status := 'not_settled'; END IF;

  INSERT INTO public.kpi_daily_values (
    mapping_id, client_pipeline_id, day, source, "values", status, fetch_count,
    same_answer_count, attempt, fetched_at, locked_at, not_settled_at
  ) VALUES (
    m.id, m.client_pipeline_id, _day, m.source, _values, next_status, next_count,
    next_same, coalesce(d.attempt, 1), _fetched_at,
    CASE WHEN next_status = 'locked' THEN _fetched_at END,
    CASE WHEN next_status = 'not_settled' THEN _fetched_at END
  )
  ON CONFLICT (mapping_id, day) DO UPDATE SET
    "values" = excluded."values", status = excluded.status,
    fetch_count = excluded.fetch_count, same_answer_count = excluded.same_answer_count,
    fetched_at = excluded.fetched_at, locked_at = excluded.locked_at,
    not_settled_at = excluded.not_settled_at
  RETURNING * INTO d;

  INSERT INTO public.kpi_daily_fetch_log (
    daily_value_id, mapping_id, day, attempt, sample_number, "values", raw_data, fetched_at, state_after
  ) VALUES (d.id, d.mapping_id, d.day, d.attempt, d.fetch_count, _values, coalesce(_raw_data, '{}'::jsonb), _fetched_at, d.status);
  RETURN jsonb_build_object('id', d.id, 'status', d.status, 'fetch_count', d.fetch_count, 'same_answer_count', d.same_answer_count);
END $$;

CREATE FUNCTION public.reject_kpi_daily_log_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Daily KPI fetch history is append-only'; END $$;
CREATE TRIGGER kpi_daily_fetch_log_immutable
  BEFORE UPDATE OR DELETE ON public.kpi_daily_fetch_log
  FOR EACH ROW EXECUTE FUNCTION public.reject_kpi_daily_log_mutation();

CREATE FUNCTION public.reopen_kpi_daily_value(_id uuid, _reason text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d public.kpi_daily_values;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_manager(auth.uid()) THEN RAISE EXCEPTION 'Management access required'; END IF;
  IF length(trim(coalesce(_reason, ''))) < 10 THEN RAISE EXCEPTION 'Enter a reason of at least 10 characters'; END IF;
  SELECT * INTO d FROM public.kpi_daily_values WHERE id = _id FOR UPDATE;
  IF d.id IS NULL OR d.status = 'open' THEN RAISE EXCEPTION 'A closed daily value is required'; END IF;
  INSERT INTO public.admin_audit_log(actor, action, target_type, target_id, details)
  VALUES (auth.uid(), 'kpi_daily_reopened', 'kpi_daily_values', d.id::text,
    jsonb_build_object('reason', trim(_reason), 'day', d.day, 'previous_status', d.status,
      'previous_values', d."values", 'previous_fetch_count', d.fetch_count, 'attempt', d.attempt));
  UPDATE public.kpi_daily_values SET status = 'open', fetch_count = 0, same_answer_count = 0,
    attempt = attempt + 1, locked_at = NULL, not_settled_at = NULL WHERE id = d.id;
END $$;

REVOKE ALL ON FUNCTION public.record_kpi_daily_observation(uuid,date,jsonb,jsonb,timestamptz), public.reopen_kpi_daily_value(uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_kpi_daily_observation(uuid,date,jsonb,jsonb,timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.reopen_kpi_daily_value(uuid,text) TO authenticated;

COMMENT ON TABLE public.kpi_daily_values IS 'Private daily KPI staging values. A date locks after three matching known observations for every source, or is marked not_settled after ten attempts.';
COMMENT ON TABLE public.kpi_daily_fetch_log IS 'Append-only source response history for daily KPI stability checks.';

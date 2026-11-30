-- Keep this migration self-contained so it can also be run directly in the
-- Supabase SQL Editor when the earlier GBP columns are missing.
ALTER TABLE public.gbp_kpi_entries
  ADD COLUMN IF NOT EXISTS review_responses integer,
  ADD COLUMN IF NOT EXISTS citation_updates integer;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'gbp_kpi_entries_review_responses_nonnegative'
      AND conrelid = 'public.gbp_kpi_entries'::regclass
  ) THEN
    ALTER TABLE public.gbp_kpi_entries
      ADD CONSTRAINT gbp_kpi_entries_review_responses_nonnegative
      CHECK (review_responses IS NULL OR review_responses >= 0);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'gbp_kpi_entries_citation_updates_nonnegative'
      AND conrelid = 'public.gbp_kpi_entries'::regclass
  ) THEN
    ALTER TABLE public.gbp_kpi_entries
      ADD CONSTRAINT gbp_kpi_entries_citation_updates_nonnegative
      CHECK (citation_updates IS NULL OR citation_updates >= 0);
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.review_fetched_kpis(_id uuid, _values jsonb, _confirm boolean DEFAULT false)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE f public.kpi_fetched_values;
BEGIN
  SELECT * INTO f FROM public.kpi_fetched_values WHERE id = _id FOR UPDATE;
  IF f.id IS NULL OR NOT public.manages_pipeline(f.client_pipeline_id) THEN
    RAISE EXCEPTION 'Only the assigned pipeline head or team can review source data';
  END IF;
  IF f.is_partial OR f.month >= date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata')::date THEN
    RAISE EXCEPTION 'Running-month source data cannot be edited';
  END IF;
  IF _confirm AND NOT public.q57_can_review(f.month) THEN
    RAISE EXCEPTION 'Confirm the previous month on the 1st–3rd (IST); earlier months can be confirmed any time';
  END IF;
  IF f.status = 'approved' THEN
    RAISE EXCEPTION 'Approved source values are locked';
  END IF;
  IF jsonb_typeof(_values) <> 'object' OR EXISTS (
    SELECT 1 FROM jsonb_each(_values) v
    WHERE jsonb_typeof(v.value) NOT IN ('number', 'null')
  ) THEN
    RAISE EXCEPTION 'Corrections must contain numeric KPI values';
  END IF;

  INSERT INTO public.kpi_source_history(fetched_id, actor, action, before_values, after_values)
  VALUES (
    _id,
    auth.uid(),
    CASE WHEN _confirm THEN 'confirmed' ELSE 'corrected' END,
    coalesce(f.corrected_values, f.fetched_values),
    _values
  );

  UPDATE public.kpi_fetched_values
  SET corrected_values = _values,
      corrected_by = auth.uid(),
      corrected_at = now(),
      confirmed_by = CASE WHEN _confirm THEN auth.uid() ELSE NULL END,
      confirmed_at = CASE WHEN _confirm THEN now() ELSE NULL END,
      status = CASE WHEN _confirm THEN 'confirmed' ELSE 'fetched' END
  WHERE id = _id;
END;
$function$;

NOTIFY pgrst, 'reload schema';

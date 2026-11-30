-- Store the additional GBP delivery counts entered during monthly KPI review.
-- Historical rows stay NULL so unknown values are never presented as zero.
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

NOTIFY pgrst, 'reload schema';

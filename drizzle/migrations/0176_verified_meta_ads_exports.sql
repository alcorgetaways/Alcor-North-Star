CREATE TABLE public.meta_ads_monthly_exports (
  client_id uuid NOT NULL REFERENCES public.clients(id),
  month date NOT NULL CHECK (extract(day FROM month) = 1),
  total_spend numeric(15, 2) NOT NULL CHECK (total_spend >= 0),
  lead_spend numeric(15, 2) NOT NULL CHECK (lead_spend BETWEEN 0 AND total_spend),
  leads integer NOT NULL CHECK (leads >= 0),
  website_contacts integer NOT NULL CHECK (website_contacts >= 0),
  PRIMARY KEY (client_id, month)
);
--> statement-breakpoint
ALTER TABLE public.meta_ads_monthly_exports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.meta_ads_monthly_exports FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
-- Meta Ads Manager export for 1–31 October 2026. Two of the five lead
-- campaigns had spend and zero reported leads.
INSERT INTO public.meta_ads_monthly_exports (client_id, month, total_spend, lead_spend, leads, website_contacts)
SELECT id, DATE '2026-10-01', 10614.68, 9621.93, 103, 45
FROM public.clients
WHERE id = '1d3d41f1-1f75-46bb-b361-de72c614660b'
  AND hotel_name ILIKE '%jawai%';
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.my_ads_source_growth(_source text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF _source IS NULL OR _source NOT IN ('google_ads', 'meta_ads') THEN
    RAISE EXCEPTION 'Unsupported ads source';
  END IF;

  RETURN (
    WITH owned_pipelines AS MATERIALIZED (
      SELECT * FROM public._owner_growth_source_months(_source)
    ),
    verified AS (
      SELECT e.month, jsonb_build_object(
        'month', e.month, 'source', _source,
        'values', jsonb_build_object(
          'spend', e.total_spend, 'lead_spend', e.lead_spend,
          'leads', e.leads, 'website_contacts', e.website_contacts
        )
      ) AS metrics
      FROM public.meta_ads_monthly_exports e
      WHERE _source = 'meta_ads'
        AND EXISTS (SELECT 1 FROM owned_pipelines)
        AND e.client_id = public.my_client_id()
        AND e.month < date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata')::date
    ),
    results AS (
      SELECT v.month, v.metrics FROM verified v
      UNION ALL
      SELECT (entry.value->>'month')::date, entry.value || jsonb_build_object('source', _source)
      FROM owned_pipelines p
      CROSS JOIN LATERAL jsonb_array_elements(p.months) AS entry(value)
      WHERE NOT EXISTS (SELECT 1 FROM verified v WHERE v.month = (entry.value->>'month')::date)
    )
    SELECT coalesce(jsonb_agg(r.metrics ORDER BY r.month, r.metrics->>'mapping_id'), '[]'::jsonb)
    FROM results r
  );
END;
$$;

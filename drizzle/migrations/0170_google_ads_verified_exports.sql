-- Verified Google Ads campaign export for 1-31 October 2026.
-- Vectors store clicks, impressions, conversion hundredths, and INR paise.
CREATE TABLE public.google_ads_monthly_exports (
  client_id uuid NOT NULL REFERENCES public.clients(id),
  month date NOT NULL CHECK (extract(day FROM month) = 1),
  account_total jsonb NOT NULL CHECK (jsonb_typeof(account_total) = 'array' AND jsonb_array_length(account_total) = 4),
  daily_totals jsonb NOT NULL CHECK (jsonb_typeof(daily_totals) = 'object'),
  PRIMARY KEY (client_id, month)
);
--> statement-breakpoint
ALTER TABLE public.google_ads_monthly_exports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.google_ads_monthly_exports FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
CREATE FUNCTION public.my_google_ads_exports() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(jsonb_agg(
    jsonb_build_object('month', e.month, 'accountTotal', e.account_total, 'dailyTotals', e.daily_totals)
    ORDER BY e.month
  ), '[]'::jsonb)
  FROM public.google_ads_monthly_exports e
  WHERE e.client_id = public.my_client_id()
    AND public.has_role(auth.uid(), 'client')
    AND e.month < date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata')::date
    AND EXISTS (
      SELECT 1 FROM jsonb_array_elements(public.my_pipeline_status()) s
      WHERE s->>'code' = 'performance_marketing' AND (s->>'active')::boolean
    );
$$;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION public.my_google_ads_exports() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_google_ads_exports() TO authenticated;
--> statement-breakpoint
INSERT INTO public.google_ads_monthly_exports (client_id, month, account_total, daily_totals)
SELECT id, DATE '2026-10-01', '[3586,27188,48901,11212428]'::jsonb, '{"2026-10-01":[135,756,2700,551003],"2026-10-02":[39,220,1000,128669],"2026-10-03":[68,642,1000,188798],"2026-10-04":[245,1854,3500,802964],"2026-10-05":[228,1661,2873,803364],"2026-10-06":[176,1357,3527,627830],"2026-10-07":[121,719,2200,503198],"2026-10-08":[98,628,1600,400811],"2026-10-09":[107,573,1300,405785],"2026-10-10":[106,566,800,396153],"2026-10-11":[30,171,500,116255],"2026-10-12":[0,0,0,0],"2026-10-13":[19,131,400,58391],"2026-10-14":[110,1026,1600,369252],"2026-10-15":[92,834,900,289340],"2026-10-16":[91,736,1600,279661],"2026-10-17":[97,636,1231,282726],"2026-10-18":[108,716,1970,313782],"2026-10-19":[94,738,800,276080],"2026-10-20":[134,912,2300,385117],"2026-10-21":[123,1023,1400,352171],"2026-10-22":[153,1335,1600,435953],"2026-10-23":[168,1230,1900,508485],"2026-10-24":[165,1257,1700,502799],"2026-10-25":[62,509,500,184359],"2026-10-26":[47,453,500,124318],"2026-10-27":[145,1251,2399,366948],"2026-10-28":[146,1342,2100,367352],"2026-10-29":[141,1380,1633,320876],"2026-10-30":[172,1286,2166,422145],"2026-10-31":[166,1246,1200,447841]}'::jsonb
FROM public.clients
WHERE id = '1d3d41f1-1f75-46bb-b361-de72c614660b'
  AND hotel_name ILIKE '%jawai%';

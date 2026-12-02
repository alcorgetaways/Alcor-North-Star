-- 1. Expand the source check constraint on kpi_source_mappings
ALTER TABLE public.kpi_source_mappings 
  DROP CONSTRAINT IF EXISTS kpi_source_mappings_source_check;

ALTER TABLE public.kpi_source_mappings 
  ADD CONSTRAINT kpi_source_mappings_source_check 
  CHECK (source = ANY (ARRAY['metricool'::text, 'localo'::text, 'mailchimp'::text, 'outreachable'::text]));

-- 2. Update confirm_kpi_mapping to validate email_marketing and whatsapp pipelines
CREATE OR REPLACE FUNCTION public.confirm_kpi_mapping(_source text, _external text, _name text, _cp uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE 
  mid uuid;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Admin confirmation required';
  END IF;

  IF NOT EXISTS (
    SELECT 1 
    FROM client_pipelines c 
    JOIN pipelines p ON p.id = c.pipeline_id 
    WHERE c.id = _cp 
      AND p.code = CASE _source 
        WHEN 'metricool' THEN 'social_media' 
        WHEN 'localo' THEN 'gbp' 
        WHEN 'mailchimp' THEN 'email_marketing'
        WHEN 'outreachable' THEN 'whatsapp'
      END
  ) THEN 
    RAISE EXCEPTION 'Select the matching contracted pipeline'; 
  END IF;

  INSERT INTO kpi_source_mappings(source, external_id, external_name, client_pipeline_id, confirmed_by) 
  VALUES (_source, _external, _name, _cp, auth.uid()) 
  ON CONFLICT (source, external_id) DO UPDATE 
    SET external_name = excluded.external_name,
        client_pipeline_id = excluded.client_pipeline_id,
        confirmed_by = auth.uid(),
        confirmed_at = now(),
        active = true 
  RETURNING id INTO mid;

  INSERT INTO admin_audit_log(actor, action, target_type, target_id, details) 
  VALUES (
    auth.uid(),
    'kpi_mapping_confirmed',
    'kpi_source_mappings',
    mid::text,
    jsonb_build_object('source', _source, 'pipeline', _cp)
  );

  RETURN mid; 
END;
$function$;

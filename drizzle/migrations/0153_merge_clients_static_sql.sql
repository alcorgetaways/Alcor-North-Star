CREATE OR REPLACE FUNCTION public.merge_clients(_survivor uuid, _merged uuid, _field_choices jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  c jsonb := COALESCE(_field_choices, '{}'::jsonb);
  moved jsonb := '{}'::jsonb;
  ids uuid[];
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
  IF jsonb_typeof(c) <> 'object' OR EXISTS (
    SELECT 1 FROM jsonb_each_text(c) e
    WHERE NOT (e.key = ANY(contact_fields)) OR e.value NOT IN ('survivor','merged')) THEN
    RAISE EXCEPTION 'Invalid field choices';
  END IF;

  UPDATE public.clients s SET
    owner_name     = CASE WHEN c->>'owner_name'='merged'     THEN m.owner_name     ELSE s.owner_name END,
    contact_person = CASE WHEN c->>'contact_person'='merged' THEN m.contact_person ELSE s.contact_person END,
    email          = CASE WHEN c->>'email'='merged'          THEN m.email          ELSE s.email END,
    mobile         = CASE WHEN c->>'mobile'='merged'         THEN m.mobile         ELSE s.mobile END,
    whatsapp       = CASE WHEN c->>'whatsapp'='merged'       THEN m.whatsapp       ELSE s.whatsapp END,
    address        = CASE WHEN c->>'address'='merged'        THEN m.address        ELSE s.address END,
    city           = CASE WHEN c->>'city'='merged'           THEN m.city           ELSE s.city END,
    state          = CASE WHEN c->>'state'='merged'          THEN m.state          ELSE s.state END,
    country        = CASE WHEN c->>'country'='merged'        THEN m.country        ELSE s.country END,
    pin_code       = CASE WHEN c->>'pin_code'='merged'       THEN m.pin_code       ELSE s.pin_code END,
    website        = CASE WHEN c->>'website'='merged'        THEN m.website        ELSE s.website END,
    gst_number     = CASE WHEN c->>'gst_number'='merged'     THEN m.gst_number     ELSE s.gst_number END,
    updated_at = now()
  FROM public.clients m
  WHERE s.id = _survivor AND m.id = _merged
    AND EXISTS (SELECT 1 FROM jsonb_each_text(c) e WHERE e.value = 'merged');

  WITH u AS (UPDATE public.client_launches SET client_id=_survivor WHERE client_id=_merged RETURNING id) SELECT array_agg(id) INTO ids FROM u; moved := moved || jsonb_build_object('client_launches', COALESCE(to_jsonb(ids),'[]'::jsonb));
  WITH u AS (UPDATE public.client_tasks SET client_id=_survivor WHERE client_id=_merged RETURNING id) SELECT array_agg(id) INTO ids FROM u; moved := moved || jsonb_build_object('client_tasks', COALESCE(to_jsonb(ids),'[]'::jsonb));
  WITH u AS (UPDATE public.client_gates SET client_id=_survivor WHERE client_id=_merged RETURNING id) SELECT array_agg(id) INTO ids FROM u; moved := moved || jsonb_build_object('client_gates', COALESCE(to_jsonb(ids),'[]'::jsonb));
  WITH u AS (UPDATE public.client_module_assignments SET client_id=_survivor WHERE client_id=_merged RETURNING id) SELECT array_agg(id) INTO ids FROM u; moved := moved || jsonb_build_object('client_module_assignments', COALESCE(to_jsonb(ids),'[]'::jsonb));
  WITH u AS (UPDATE public.documents SET client_id=_survivor WHERE client_id=_merged RETURNING id) SELECT array_agg(id) INTO ids FROM u; moved := moved || jsonb_build_object('documents', COALESCE(to_jsonb(ids),'[]'::jsonb));
  WITH u AS (UPDATE public.internal_notes SET client_id=_survivor WHERE client_id=_merged RETURNING id) SELECT array_agg(id) INTO ids FROM u; moved := moved || jsonb_build_object('internal_notes', COALESCE(to_jsonb(ids),'[]'::jsonb));
  WITH u AS (UPDATE public.client_pipelines SET client_id=_survivor WHERE client_id=_merged RETURNING id) SELECT array_agg(id) INTO ids FROM u; moved := moved || jsonb_build_object('client_pipelines', COALESCE(to_jsonb(ids),'[]'::jsonb));
  WITH u AS (UPDATE public.client_questions SET client_id=_survivor WHERE client_id=_merged RETURNING id) SELECT array_agg(id) INTO ids FROM u; moved := moved || jsonb_build_object('client_questions', COALESCE(to_jsonb(ids),'[]'::jsonb));
  WITH u AS (UPDATE public.action_items SET client_id=_survivor WHERE client_id=_merged RETURNING id) SELECT array_agg(id) INTO ids FROM u; moved := moved || jsonb_build_object('action_items', COALESCE(to_jsonb(ids),'[]'::jsonb));
  WITH u AS (UPDATE public.room_categories SET client_id=_survivor WHERE client_id=_merged RETURNING id) SELECT array_agg(id) INTO ids FROM u; moved := moved || jsonb_build_object('room_categories', COALESCE(to_jsonb(ids),'[]'::jsonb));
  WITH u AS (UPDATE public.client_assets SET client_id=_survivor WHERE client_id=_merged RETURNING id) SELECT array_agg(id) INTO ids FROM u; moved := moved || jsonb_build_object('client_assets', COALESCE(to_jsonb(ids),'[]'::jsonb));
  WITH u AS (UPDATE public.client_credentials SET client_id=_survivor WHERE client_id=_merged RETURNING id) SELECT array_agg(id) INTO ids FROM u; moved := moved || jsonb_build_object('client_credentials', COALESCE(to_jsonb(ids),'[]'::jsonb));
  WITH u AS (UPDATE public.client_social_accounts SET client_id=_survivor WHERE client_id=_merged RETURNING id) SELECT array_agg(id) INTO ids FROM u; moved := moved || jsonb_build_object('client_social_accounts', COALESCE(to_jsonb(ids),'[]'::jsonb));
  WITH u AS (UPDATE public.client_checklist_items SET client_id=_survivor WHERE client_id=_merged RETURNING id) SELECT array_agg(id) INTO ids FROM u; moved := moved || jsonb_build_object('client_checklist_items', COALESCE(to_jsonb(ids),'[]'::jsonb));
  WITH u AS (UPDATE public.client_message_outbox SET client_id=_survivor WHERE client_id=_merged RETURNING id) SELECT array_agg(id) INTO ids FROM u; moved := moved || jsonb_build_object('client_message_outbox', COALESCE(to_jsonb(ids),'[]'::jsonb));
  WITH u AS (UPDATE public.onboarding_audit_log SET client_id=_survivor WHERE client_id=_merged RETURNING id) SELECT array_agg(id) INTO ids FROM u; moved := moved || jsonb_build_object('onboarding_audit_log', COALESCE(to_jsonb(ids),'[]'::jsonb));
  WITH u AS (UPDATE public.gbp_kpi_entries SET client_id=_survivor WHERE client_id=_merged RETURNING id) SELECT array_agg(id) INTO ids FROM u; moved := moved || jsonb_build_object('gbp_kpi_entries', COALESCE(to_jsonb(ids),'[]'::jsonb));
  WITH u AS (UPDATE public.gbp_monthly_goals SET client_id=_survivor WHERE client_id=_merged RETURNING id) SELECT array_agg(id) INTO ids FROM u; moved := moved || jsonb_build_object('gbp_monthly_goals', COALESCE(to_jsonb(ids),'[]'::jsonb));
  WITH u AS (UPDATE public.gbp_reports SET client_id=_survivor WHERE client_id=_merged RETURNING id) SELECT array_agg(id) INTO ids FROM u; moved := moved || jsonb_build_object('gbp_reports', COALESCE(to_jsonb(ids),'[]'::jsonb));
  WITH u AS (UPDATE public.social_kpi_entries SET client_id=_survivor WHERE client_id=_merged RETURNING id) SELECT array_agg(id) INTO ids FROM u; moved := moved || jsonb_build_object('social_kpi_entries', COALESCE(to_jsonb(ids),'[]'::jsonb));
  WITH u AS (UPDATE public.ota_records SET client_id=_survivor WHERE client_id=_merged RETURNING id) SELECT array_agg(id) INTO ids FROM u; moved := moved || jsonb_build_object('ota_records', COALESCE(to_jsonb(ids),'[]'::jsonb));
  WITH u AS (UPDATE public.pipeline_kpi_entries SET client_id=_survivor WHERE client_id=_merged RETURNING id) SELECT array_agg(id) INTO ids FROM u; moved := moved || jsonb_build_object('pipeline_kpi_entries', COALESCE(to_jsonb(ids),'[]'::jsonb));
  WITH u AS (UPDATE public.weekly_kpi_entries SET client_id=_survivor WHERE client_id=_merged RETURNING id) SELECT array_agg(id) INTO ids FROM u; moved := moved || jsonb_build_object('weekly_kpi_entries', COALESCE(to_jsonb(ids),'[]'::jsonb));
  WITH u AS (UPDATE public.monthly_reports SET client_id=_survivor WHERE client_id=_merged RETURNING id) SELECT array_agg(id) INTO ids FROM u; moved := moved || jsonb_build_object('monthly_reports', COALESCE(to_jsonb(ids),'[]'::jsonb));
  WITH u AS (UPDATE public.profiles SET client_id=_survivor WHERE client_id=_merged RETURNING id) SELECT array_agg(id) INTO ids FROM u; moved := moved || jsonb_build_object('profiles', COALESCE(to_jsonb(ids),'[]'::jsonb));

  UPDATE public.clients SET status = 'merged', updated_at = now() WHERE id = _merged;

  INSERT INTO public.client_merges (survivor_id, merged_id, merged_by, field_choices, moved)
  VALUES (_survivor, _merged, auth.uid(), c, moved);

  INSERT INTO public.admin_audit_log (actor, action, target_type, target_id, outcome, details)
  VALUES (auth.uid(), 'client_merge', 'client', _merged::text, 'success',
          jsonb_build_object('survivor_id', _survivor, 'field_choices', c, 'moved', moved));

  RETURN moved;
END $function$;
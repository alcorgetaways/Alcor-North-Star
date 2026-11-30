-- Correct the swapped staff/email mapping confirmed on 2 Nov 2026:
--   Aashish = hotelsalesmastery@gmail.com
--   Ronak   = alcorsparesort@gmail.com
-- TA is the Email & B2B launch module; WA is the WhatsApp launch module.
-- Gate A-locked client_tasks are deliberately not bypassed here.
DO $$
DECLARE
  v_ashish uuid;
  v_ronak uuid;
  v_mayank uuid;
  v_mohnish uuid;
  v_email_pipeline uuid;
  v_whatsapp_pipeline uuid;
  v_funnel_pipeline uuid;
  v_social_pipeline uuid;
  v_corporate_pipeline uuid;
  v_count integer;
  v_module_assignments integer;
  v_client_tasks integer;
  v_memberships integer;
  v_more_memberships integer;
  v_locked_tasks integer;
BEGIN
  SELECT count(*) INTO v_count FROM public.profiles
  WHERE lower(btrim(email)) = 'hotelsalesmastery@gmail.com' AND status = 'active';
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'Expected one active profile for hotelsalesmastery@gmail.com; found %', v_count;
  END IF;
  SELECT id INTO v_ashish FROM public.profiles
  WHERE lower(btrim(email)) = 'hotelsalesmastery@gmail.com' AND status = 'active';

  SELECT count(*) INTO v_count FROM public.profiles
  WHERE lower(btrim(email)) = 'alcorsparesort@gmail.com' AND status = 'active';
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'Expected one active profile for alcorsparesort@gmail.com; found %', v_count;
  END IF;
  SELECT id INTO v_ronak FROM public.profiles
  WHERE lower(btrim(email)) = 'alcorsparesort@gmail.com' AND status = 'active';

  SELECT count(*) INTO v_count FROM public.profiles
  WHERE lower(btrim(email)) = 'alcorgetaways@gmail.com' AND status = 'active';
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'Expected one active profile for alcorgetaways@gmail.com; found %', v_count;
  END IF;
  SELECT id INTO v_mayank FROM public.profiles
  WHERE lower(btrim(email)) = 'alcorgetaways@gmail.com' AND status = 'active';

  SELECT count(*) INTO v_count FROM public.profiles
  WHERE lower(btrim(email)) = 'mohnish@group2001.in' AND status = 'active';
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'Expected one active profile for mohnish@group2001.in; found %', v_count;
  END IF;
  SELECT id INTO v_mohnish FROM public.profiles
  WHERE lower(btrim(email)) = 'mohnish@group2001.in' AND status = 'active';

  -- Correct the staff labels/roles without changing either auth email or password.
  UPDATE public.profiles
  SET full_name = 'Aashish',
      department = 'Social Media Marketing Associate + Performance Marketing (in training)'
  WHERE id = v_ashish;
  UPDATE public.profiles
  SET full_name = 'Ronak',
      department = 'WhatsApp Automations & Drip Marketing + Email Marketing (Travel Agent Connect) + Marketing Funnel Development'
  WHERE id = v_ronak;

  DELETE FROM public.user_roles WHERE user_id = v_ashish AND role = 'pipeline_manager';
  DELETE FROM public.user_roles WHERE user_id = v_ronak AND role = 'team_member';
  INSERT INTO public.user_roles (user_id, role) VALUES (v_ashish, 'team_member') ON CONFLICT DO NOTHING;
  INSERT INTO public.user_roles (user_id, role) VALUES (v_ronak, 'pipeline_manager') ON CONFLICT DO NOTHING;

  SELECT count(*) INTO v_count FROM public.pipelines WHERE code = 'email_marketing' AND active;
  IF v_count <> 1 THEN RAISE EXCEPTION 'Expected one active email_marketing pipeline; found %', v_count; END IF;
  SELECT id INTO v_email_pipeline FROM public.pipelines WHERE code = 'email_marketing' AND active;

  SELECT count(*) INTO v_count FROM public.pipelines WHERE code = 'whatsapp' AND active;
  IF v_count <> 1 THEN RAISE EXCEPTION 'Expected one active whatsapp pipeline; found %', v_count; END IF;
  SELECT id INTO v_whatsapp_pipeline FROM public.pipelines WHERE code = 'whatsapp' AND active;

  SELECT count(*) INTO v_count FROM public.pipelines WHERE code = 'marketing_funnel' AND active;
  IF v_count <> 1 THEN RAISE EXCEPTION 'Expected one active marketing_funnel pipeline; found %', v_count; END IF;
  SELECT id INTO v_funnel_pipeline FROM public.pipelines WHERE code = 'marketing_funnel' AND active;

  SELECT count(*) INTO v_count FROM public.pipelines WHERE code = 'social_media' AND active;
  IF v_count <> 1 THEN RAISE EXCEPTION 'Expected one active social_media pipeline; found %', v_count; END IF;
  SELECT id INTO v_social_pipeline FROM public.pipelines WHERE code = 'social_media' AND active;

  SELECT count(*) INTO v_count FROM public.pipelines WHERE code = 'corporate_comms' AND active;
  IF v_count <> 1 THEN RAISE EXCEPTION 'Expected one active corporate_comms pipeline; found %', v_count;
  END IF;
  SELECT id INTO v_corporate_pipeline FROM public.pipelines WHERE code = 'corporate_comms' AND active;

  -- Ronak leads Email/B2B, WhatsApp and Marketing Funnel; Aashish is a member
  -- of Social Media and Corporate Communications, matching the staff roster.
  INSERT INTO public.pipeline_members (user_id, pipeline_id, role, source, active)
  VALUES
    (v_ronak, v_email_pipeline, 'head', 'manual', true),
    (v_ronak, v_whatsapp_pipeline, 'head', 'manual', true),
    (v_ronak, v_funnel_pipeline, 'head', 'manual', true),
    (v_ashish, v_social_pipeline, 'team_member', 'manual', true),
    (v_ashish, v_corporate_pipeline, 'team_member', 'manual', true)
  ON CONFLICT (user_id, pipeline_id, role)
  DO UPDATE SET active = true, source = 'manual';

  -- Deactivate only the swapped identities' conflicting memberships.
  UPDATE public.pipeline_members
  SET active = false
  WHERE active AND user_id = v_ashish
    AND pipeline_id IN (v_email_pipeline, v_whatsapp_pipeline, v_funnel_pipeline);
  GET DIAGNOSTICS v_memberships = ROW_COUNT;
  UPDATE public.pipeline_members
  SET active = false
  WHERE active AND user_id = v_ronak
    AND pipeline_id IN (v_email_pipeline, v_whatsapp_pipeline, v_funnel_pipeline)
    AND role <> 'head';
  GET DIAGNOSTICS v_more_memberships = ROW_COUNT;
  v_memberships := v_memberships + v_more_memberships;
  UPDATE public.pipeline_members
  SET active = false
  WHERE active AND user_id = v_ronak
    AND pipeline_id IN (v_social_pipeline, v_corporate_pipeline);
  v_memberships := v_memberships + v_more_memberships;
  UPDATE public.pipeline_members
  SET active = false
  WHERE active AND user_id = v_ashish
    AND pipeline_id IN (v_social_pipeline, v_corporate_pipeline)
    AND role <> 'team_member';
  GET DIAGNOSTICS v_more_memberships = ROW_COUNT;
  v_memberships := v_memberships + v_more_memberships;

  -- Correct active/current per-launch assignment defaults for Email & B2B/TA
  -- and WhatsApp/WA. Preserve unrelated service assignments.
  UPDATE public.client_module_assignments a
  SET primary_user_id = CASE WHEN a.primary_user_id = v_ashish THEN v_ronak ELSE a.primary_user_id END,
      backup_user_id = CASE
        WHEN a.backup_user_id = v_ashish
          OR (a.primary_user_id = v_ashish AND a.backup_user_id = v_ronak)
        THEN CASE a.module_code WHEN 'TA' THEN v_mayank WHEN 'WA' THEN v_mohnish END
        ELSE a.backup_user_id
      END
  FROM public.client_launches l
  WHERE l.id = a.launch_id
    AND l.status IN ('draft', 'awaiting_day0', 'active', 'live', 'on_hold')
    AND a.module_code IN ('TA', 'WA')
    AND (a.primary_user_id = v_ashish OR a.backup_user_id = v_ashish);
  GET DIAGNOSTICS v_module_assignments = ROW_COUNT;

  -- Respect Gate A: leave locked onboarding tasks for a management override
  -- in the app, which records the authorized actor and reason.
  SELECT count(*) INTO v_locked_tasks
  FROM public.client_tasks t
  JOIN public.client_launches l ON l.id = t.launch_id
  WHERE l.status IN ('draft', 'awaiting_day0', 'active', 'live', 'on_hold')
    AND t.phase = 'onboarding'
    AND t.module_code IN ('TA', 'WA')
    AND (t.assignee_id = v_ashish OR t.backup_id = v_ashish)
    AND public.task_gate_a_locked(t.id);

  UPDATE public.client_tasks t
  SET assignee_id = CASE WHEN t.assignee_id = v_ashish THEN v_ronak ELSE t.assignee_id END,
      backup_id = CASE
        WHEN t.backup_id = v_ashish
          OR (t.assignee_id = v_ashish AND t.backup_id = v_ronak)
        THEN CASE t.module_code WHEN 'TA' THEN v_mayank WHEN 'WA' THEN v_mohnish END
        ELSE t.backup_id
      END
  FROM public.client_launches l
  WHERE l.id = t.launch_id
    AND l.status IN ('draft', 'awaiting_day0', 'active', 'live', 'on_hold')
    AND t.phase = 'onboarding'
    AND t.module_code IN ('TA', 'WA')
    AND (t.assignee_id = v_ashish OR t.backup_id = v_ashish)
    AND NOT public.task_gate_a_locked(t.id);
  GET DIAGNOSTICS v_client_tasks = ROW_COUNT;

  RAISE NOTICE 'Staff/email correction complete: % module assignments, % unlocked onboarding tasks, % conflicting memberships updated; % Gate A-locked tasks still need a management override.',
    v_module_assignments, v_client_tasks, v_memberships, v_locked_tasks;
END $$;

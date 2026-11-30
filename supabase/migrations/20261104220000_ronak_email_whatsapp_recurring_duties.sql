-- Replace only Ronak's recurring-duty templates in Email & B2B and WhatsApp.
-- Other owners and all other pipeline schedules are left unchanged.
-- Current-month duties are materialized here so they appear in My Tasks
-- immediately after this migration is applied.
BEGIN;

DO $migration$
DECLARE
  v_owner uuid;
  v_email_pipeline uuid;
  v_whatsapp_pipeline uuid;
  v_email_anchor uuid;
  v_whatsapp_anchor uuid;
  v_email_backup uuid;
  v_whatsapp_backup uuid;
  v_template_id uuid;
  v_task record;
  v_pipeline uuid;
  v_anchor uuid;
  v_backup uuid;
  v_duty public.staff_duty_templates%ROWTYPE;
  v_month date := date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_month_end date;
  v_day date;
  v_due date;
  v_family uuid;
  v_plan uuid;
  v_item uuid;
  v_occ uuid;
  v_titles text[] := ARRAY[
    'Create and send monthly email campaigns to travel agents, covering all properties',
    'Create, design and schedule email campaigns for Excel Hotels & Resorts, covering all destinations',
    'Assign all unassigned leads in the CRM and distribute them among sales agents',
    'Plan, launch and manage WhatsApp marketing campaigns as per business requirements',
    'Resolve client-reported issues related to CRM, API integrations, webhooks and other software tools'
  ];
BEGIN
  SELECT id INTO STRICT v_owner
  FROM public.profiles
  WHERE lower(email) = 'hotelsalesmastery@gmail.com'
    AND status = 'active'
  LIMIT 1;

  SELECT id INTO STRICT v_email_pipeline FROM public.pipelines WHERE code = 'email_marketing';
  SELECT id INTO STRICT v_whatsapp_pipeline FROM public.pipelines WHERE code = 'whatsapp';

  -- Reuse Ronak's existing pipeline-specific anchors where possible.
  SELECT anchor_client_pipeline_id, backup_id
    INTO v_email_anchor, v_email_backup
  FROM public.staff_duty_templates
  WHERE pipeline_id = v_email_pipeline AND owner_id = v_owner
  ORDER BY active DESC, created_at
  LIMIT 1;
  SELECT anchor_client_pipeline_id, backup_id
    INTO v_whatsapp_anchor, v_whatsapp_backup
  FROM public.staff_duty_templates
  WHERE pipeline_id = v_whatsapp_pipeline AND owner_id = v_owner
  ORDER BY active DESC, created_at
  LIMIT 1;

  IF v_email_anchor IS NULL THEN
    SELECT cp.id INTO v_email_anchor
    FROM public.client_pipelines cp
    JOIN public.clients c ON c.id = cp.client_id
    WHERE cp.pipeline_id = v_email_pipeline AND cp.status <> 'ended'
    ORDER BY c.is_internal DESC, (cp.status = 'active') DESC, cp.created_at
    LIMIT 1;
  END IF;
  IF v_whatsapp_anchor IS NULL THEN
    SELECT cp.id INTO v_whatsapp_anchor
    FROM public.client_pipelines cp
    JOIN public.clients c ON c.id = cp.client_id
    WHERE cp.pipeline_id = v_whatsapp_pipeline AND cp.status <> 'ended'
    ORDER BY c.is_internal DESC, (cp.status = 'active') DESC, cp.created_at
    LIMIT 1;
  END IF;

  IF v_email_anchor IS NULL THEN
    RAISE EXCEPTION 'No active Email Marketing client pipeline is available for Ronak''s recurring duties';
  END IF;
  IF v_whatsapp_anchor IS NULL THEN
    RAISE EXCEPTION 'No active WhatsApp client pipeline is available for Ronak''s recurring duties';
  END IF;

  v_email_backup := coalesce(v_email_backup, public.pipeline_member_backup(v_email_pipeline, v_owner));
  v_whatsapp_backup := coalesce(v_whatsapp_backup, public.pipeline_member_backup(v_whatsapp_pipeline, v_owner));

  -- Retire only Ronak's existing templates in the two requested pipelines.
  UPDATE public.staff_duty_templates
  SET active = false
  WHERE owner_id = v_owner
    AND pipeline_id IN (v_email_pipeline, v_whatsapp_pipeline)
    AND active;

  -- Keep old open generated occurrences out of My Tasks; completed history stays.
  WITH retired AS (
    UPDATE public.recurring_tasks t
    SET status = 'superseded'
    FROM public.activity_plans ap
    JOIN public.client_pipelines cp ON cp.id = ap.client_pipeline_id
    JOIN public.activity_items ai ON ai.plan_id = ap.id
    WHERE t.plan_id = ap.id
      AND t.item_id = ai.id
      AND cp.pipeline_id IN (v_email_pipeline, v_whatsapp_pipeline)
      AND t.owner_id = v_owner
      AND ai.name <> ALL(v_titles)
      AND t.status NOT IN ('done', 'closed', 'superseded')
    RETURNING t.id, t.due_date
  )
  INSERT INTO public.activity_task_history(task_id, actor, action, reason, old_due, new_due)
  SELECT id, NULL, 'superseded',
         'Replaced by Ronak''s approved Email & B2B and WhatsApp recurring-duty list.',
         due_date, due_date
  FROM retired;

  -- Insert/update only the five duties supplied for Ronak.
  FOR v_task IN
    SELECT * FROM (VALUES
      ('email_marketing',
       'Create and send monthly email campaigns to travel agents, covering all properties',
       'Create and send one email campaign each month to travel agents, covering all properties.',
       'monthly', 1),
      ('email_marketing',
       'Create, design and schedule email campaigns for Excel Hotels & Resorts, covering all destinations',
       'Create, design and schedule two emails per destination each month for Excel Hotels & Resorts.',
       'monthly', 2),
      ('email_marketing',
       'Assign all unassigned leads in the CRM and distribute them among sales agents',
       'Review all unassigned CRM leads every working day and distribute them among the appropriate sales agents.',
       'daily', 1),
      ('whatsapp',
       'Plan, launch and manage WhatsApp marketing campaigns as per business requirements',
       'Plan, launch and manage WhatsApp marketing campaigns according to business requirements.',
       'weekly', 1),
      ('whatsapp',
       'Resolve client-reported issues related to CRM, API integrations, webhooks and other software tools',
       'Review and resolve client-reported CRM, API integration, webhook and other software issues. Coordinate with the relevant technical support team when needed.',
       'weekly', 1)
    ) AS duties(pipeline_code, title, details, frequency, count_target)
  LOOP
    v_pipeline := CASE v_task.pipeline_code
      WHEN 'email_marketing' THEN v_email_pipeline
      ELSE v_whatsapp_pipeline
    END;
    v_anchor := CASE v_task.pipeline_code
      WHEN 'email_marketing' THEN v_email_anchor
      ELSE v_whatsapp_anchor
    END;
    v_backup := CASE v_task.pipeline_code
      WHEN 'email_marketing' THEN v_email_backup
      ELSE v_whatsapp_backup
    END;

    SELECT id INTO v_template_id
    FROM public.staff_duty_templates
    WHERE pipeline_id = v_pipeline
      AND owner_id = v_owner
      AND lower(btrim(title)) = lower(btrim(v_task.title))
    ORDER BY created_at
    LIMIT 1;

    IF v_template_id IS NULL THEN
      INSERT INTO public.staff_duty_templates (
        pipeline_id, anchor_client_pipeline_id, owner_id, backup_id,
        title, details, frequency, count_target, active
      ) VALUES (
        v_pipeline, v_anchor, v_owner, v_backup,
        v_task.title, v_task.details, v_task.frequency, v_task.count_target, true
      );
    ELSE
      UPDATE public.staff_duty_templates
      SET anchor_client_pipeline_id = v_anchor,
          backup_id = v_backup,
          title = v_task.title,
          details = v_task.details,
          frequency = v_task.frequency,
          month_days = NULL,
          count_target = v_task.count_target,
          active = true
      WHERE id = v_template_id;
    END IF;
  END LOOP;

  -- Materialize the current month's duties for these two pipelines only.
  v_month_end := (v_month + interval '1 month' - interval '1 day')::date;
  FOR v_duty IN
    SELECT * FROM public.staff_duty_templates
    WHERE owner_id = v_owner
      AND pipeline_id IN (v_email_pipeline, v_whatsapp_pipeline)
      AND active
      AND title = ANY(v_titles)
  LOOP
    v_family := md5('staffduty-plan:' || v_duty.anchor_client_pipeline_id::text || ':' || v_month::text)::uuid;
    SELECT id INTO v_plan FROM public.activity_plans WHERE family_id = v_family;
    IF v_plan IS NULL THEN
      INSERT INTO public.activity_plans
        (client_pipeline_id, month, version, family_id, status, created_by, approved_by, approved_at)
      VALUES
        (v_duty.anchor_client_pipeline_id, v_month, 1, v_family, 'approved', v_owner, v_owner, now())
      RETURNING id INTO v_plan;
    END IF;

    v_occ := md5('staffduty-item:' || v_duty.id::text)::uuid;
    SELECT id INTO v_item FROM public.activity_items
    WHERE plan_id = v_plan AND occurrence_key = v_occ;
    IF v_item IS NULL THEN
      INSERT INTO public.activity_items
        (plan_id, occurrence_key, activity_type_id, name, quantity, publish_on, owner_id, backup_id)
      VALUES
        (v_plan, v_occ, NULL, v_duty.title, greatest(coalesce(v_duty.count_target, 1), 1),
         public._duty_working_on_or_before(v_month_end), v_duty.owner_id,
         coalesce(v_duty.backup_id, v_duty.owner_id))
      RETURNING id INTO v_item;
    ELSE
      UPDATE public.activity_items
      SET name = v_duty.title,
          quantity = greatest(coalesce(v_duty.count_target, 1), 1),
          owner_id = v_duty.owner_id,
          backup_id = coalesce(v_duty.backup_id, v_duty.owner_id)
      WHERE id = v_item;
    END IF;

    IF v_duty.frequency = 'daily' THEN
      FOR v_due IN
        SELECT dd::date FROM generate_series(v_month, v_month_end, interval '1 day') dd
        WHERE extract(isodow FROM dd) <> 7
          AND NOT EXISTS (SELECT 1 FROM public.activity_holidays h WHERE h.day = dd::date)
      LOOP
        IF v_month = date_trunc('month', v_today)::date AND v_due < v_today THEN CONTINUE; END IF;
        v_occ := md5('staffduty-task:' || v_duty.id::text || ':' || v_due::text)::uuid;
        IF NOT EXISTS (SELECT 1 FROM public.recurring_tasks rt WHERE rt.family_id = v_family AND rt.occurrence_key = v_occ) THEN
          INSERT INTO public.recurring_tasks
            (plan_id, item_id, family_id, occurrence_key, stage, due_date, original_due_date, owner_id, backup_id, status)
          VALUES
            (v_plan, v_item, v_family, v_occ, 'publish', v_due, v_due,
             v_duty.owner_id, coalesce(v_duty.backup_id, v_duty.owner_id), 'not_started');
        END IF;
      END LOOP;
    ELSIF v_duty.frequency = 'weekly' THEN
      FOR v_day IN
        SELECT dd::date FROM generate_series(v_month, v_month_end, interval '1 day') dd
        WHERE extract(isodow FROM dd) = 6
      LOOP
        v_due := public._duty_working_on_or_before(v_day);
        IF date_trunc('month', v_due)::date <> v_month THEN v_due := v_day; END IF;
        IF v_month = date_trunc('month', v_today)::date AND v_due < v_today THEN CONTINUE; END IF;
        v_occ := md5('staffduty-task:' || v_duty.id::text || ':' || v_due::text)::uuid;
        IF NOT EXISTS (SELECT 1 FROM public.recurring_tasks rt WHERE rt.family_id = v_family AND rt.occurrence_key = v_occ) THEN
          INSERT INTO public.recurring_tasks
            (plan_id, item_id, family_id, occurrence_key, stage, due_date, original_due_date, owner_id, backup_id, status)
          VALUES
            (v_plan, v_item, v_family, v_occ, 'publish', v_due, v_day,
             v_duty.owner_id, coalesce(v_duty.backup_id, v_duty.owner_id), 'not_started');
        END IF;
      END LOOP;
    ELSE
      v_due := public._duty_working_on_or_before(v_month_end);
      IF v_due >= v_today THEN
        v_occ := md5('staffduty-task:' || v_duty.id::text || ':' || v_month::text)::uuid;
        IF NOT EXISTS (SELECT 1 FROM public.recurring_tasks rt WHERE rt.family_id = v_family AND rt.occurrence_key = v_occ) THEN
          INSERT INTO public.recurring_tasks
            (plan_id, item_id, family_id, occurrence_key, stage, due_date, original_due_date, owner_id, backup_id, status)
          VALUES
            (v_plan, v_item, v_family, v_occ, 'publish', v_due, v_due,
             v_duty.owner_id, coalesce(v_duty.backup_id, v_duty.owner_id), 'not_started');
        END IF;
      END IF;
    END IF;
  END LOOP;
END
$migration$;

COMMIT;

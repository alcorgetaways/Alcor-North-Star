-- Replace only shalini@alcorgetaways.com's Business Development recurring
-- duties with the four items supplied for this account.
-- Other owners, pipelines, and onboarding tasks remain untouched.
BEGIN;

DO $migration$
DECLARE
  v_owner uuid;
  v_pipeline uuid;
  v_internal_client uuid;
  v_anchor uuid;
  v_backup uuid;
  v_template_id uuid;
  v_task record;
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
    'BD Pipeline WhatsApp Update (T-8674) — Suggested daily cadence',
    'Share the top 10 deals to focus on today (T-8671)',
    'Weekly Review Report of OTA (T-9326)',
    'Monthly OTA Performance and Account Health Review (Suggested)'
  ];
BEGIN
  SELECT id INTO STRICT v_owner
  FROM public.profiles
  WHERE lower(email) = 'shalini@alcorgetaways.com'
    AND status = 'active'
  LIMIT 1;

  SELECT id INTO STRICT v_pipeline
  FROM public.pipelines
  WHERE code = 'business_development';

  -- Shalini owns department-wide BD work. Keep her pipeline-head role at the
  -- department level; this does not grant access to hotel records by itself.
  INSERT INTO public.pipeline_members (user_id, pipeline_id, role, source, active)
  VALUES (v_owner, v_pipeline, 'head', 'manual', true)
  ON CONFLICT (user_id, pipeline_id, role) DO UPDATE SET active = true;

  -- Reuse an existing internal portfolio pipeline as the activity anchor.
  -- client_pipelines are launch-derived, so this migration never creates one.
  SELECT c.id, cp.id INTO v_internal_client, v_anchor
  FROM public.client_pipelines cp
  JOIN public.clients c ON c.id = cp.client_id
  WHERE cp.pipeline_id = v_pipeline
    AND cp.status <> 'ended'
    AND c.is_internal AND NOT c.is_demo AND NOT c.is_test
  ORDER BY (cp.status = 'active') DESC, cp.created_at
  LIMIT 1;

  IF v_anchor IS NULL THEN
    RAISE EXCEPTION 'No existing internal Business Development portfolio pipeline is available for department-wide recurring tasks';
  END IF;

  -- Grant Shalini head access only to the internal BD portfolio anchor. This
  -- is what lets My Tasks read/update her department duties without assigning
  -- her to a hotel or modifying client onboarding access.
  INSERT INTO public.client_staff_assignments (
    client_id, user_id, pipeline_id, role, source, excluded,
    matched_service, source_launch_id, last_calculated_at
  ) VALUES (
    v_internal_client, v_owner, v_pipeline, 'head', 'manual', false,
    'Business Development portfolio duties', NULL, now()
  )
  ON CONFLICT (client_id, user_id, pipeline_id) DO UPDATE
    SET role = 'head', source = 'manual', excluded = false,
        matched_service = EXCLUDED.matched_service,
        last_calculated_at = now();

  v_backup := coalesce(v_backup, public.pipeline_member_backup(v_pipeline, v_owner));

  -- Deactivate only Shalini's existing Business Development templates.
  UPDATE public.staff_duty_templates
  SET active = false
  WHERE owner_id = v_owner
    AND pipeline_id = v_pipeline
    AND active;

  -- Preserve completed history; supersede Shalini's open BD recurring duties.
  WITH retired AS (
    UPDATE public.recurring_tasks t
    SET status = 'superseded'
    FROM public.activity_plans ap
    JOIN public.client_pipelines cp ON cp.id = ap.client_pipeline_id
    JOIN public.activity_items ai ON ai.plan_id = ap.id
    WHERE t.plan_id = ap.id
      AND t.item_id = ai.id
      AND cp.pipeline_id = v_pipeline
      AND t.owner_id = v_owner
      AND t.status NOT IN ('done', 'closed', 'superseded')
    RETURNING t.id, t.due_date
  )
  INSERT INTO public.activity_task_history(task_id, actor, action, reason, old_due, new_due)
  SELECT id, NULL, 'superseded',
         'Replaced by Shalini''s approved Business Development recurring-task list.',
         due_date, due_date
  FROM retired;

  FOR v_task IN
    SELECT * FROM (VALUES
      ('BD Pipeline WhatsApp Update (T-8674) — Suggested daily cadence', 'daily'),
      ('Share the top 10 deals to focus on today (T-8671)', 'daily'),
      ('Weekly Review Report of OTA (T-9326)', 'weekly'),
      ('Monthly OTA Performance and Account Health Review (Suggested)', 'monthly')
    ) AS duties(title, frequency)
  LOOP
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
        title, frequency, count_target, active
      ) VALUES (
        v_pipeline, v_anchor, v_owner, v_backup,
        v_task.title, v_task.frequency, 1, true
      );
    ELSE
      UPDATE public.staff_duty_templates
      SET anchor_client_pipeline_id = v_anchor,
          backup_id = v_backup,
          title = v_task.title,
          details = NULL,
          frequency = v_task.frequency,
          month_days = NULL,
          count_target = 1,
          active = true
      WHERE id = v_template_id;
    END IF;
  END LOOP;

  -- Materialize only Shalini's current-month BD duties, without running the
  -- global generator for other pipelines or owners.
  v_month_end := (v_month + interval '1 month' - interval '1 day')::date;
  FOR v_duty IN
    SELECT * FROM public.staff_duty_templates
    WHERE owner_id = v_owner
      AND pipeline_id = v_pipeline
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
        (v_plan, v_occ, NULL, v_duty.title, 1,
         public._duty_working_on_or_before(v_month_end), v_duty.owner_id,
         coalesce(v_duty.backup_id, v_duty.owner_id))
      RETURNING id INTO v_item;
    ELSE
      UPDATE public.activity_items
      SET name = v_duty.title,
          quantity = 1,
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
        IF v_due < v_today THEN CONTINUE; END IF;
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
        IF v_due < v_today THEN CONTINUE; END IF;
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

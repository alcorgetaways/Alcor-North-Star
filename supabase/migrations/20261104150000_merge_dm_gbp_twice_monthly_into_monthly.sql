-- Replace only dm@alcorgetaways.com's GBP recurring schedule with the
-- 11-task schedule in GBP_Recurring_Tasks_Schedule(5).xlsx. The two former
-- twice-monthly tasks are now monthly tasks with explicit twice-monthly work
-- instructions. Other accounts and pipelines are unchanged.
DO $migration$
DECLARE
  v_owner uuid;
  v_pipeline uuid;
  v_anchor uuid;
  v_backup uuid;
  v_duty public.staff_duty_templates%ROWTYPE;
  v_task record;
  v_month date := date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_month_end date;
  v_day date;
  v_due date;
  v_family uuid;
  v_plan uuid;
  v_item uuid;
  v_occ uuid;
  v_current_count integer;
  v_active_count integer;
BEGIN
  SELECT id INTO STRICT v_owner
    FROM public.profiles
   WHERE lower(email) = 'dm@alcorgetaways.com';

  SELECT id INTO STRICT v_pipeline
    FROM public.pipelines
   WHERE code = 'gbp';

  SELECT anchor_client_pipeline_id, backup_id
    INTO v_anchor, v_backup
    FROM public.staff_duty_templates
   WHERE pipeline_id = v_pipeline AND owner_id = v_owner
   ORDER BY active DESC, created_at
   LIMIT 1;

  IF v_anchor IS NULL THEN
    SELECT cp.id INTO v_anchor
      FROM public.client_pipelines cp
      JOIN public.clients c ON c.id = cp.client_id
     WHERE cp.pipeline_id = v_pipeline AND cp.status <> 'ended'
     ORDER BY c.is_internal DESC, (cp.status = 'active') DESC, cp.created_at
     LIMIT 1;
  END IF;

  IF v_anchor IS NULL THEN
    RAISE EXCEPTION 'No GMB SEO client pipeline is available as the duty-task anchor';
  END IF;

  v_backup := coalesce(v_backup, public.pipeline_member_backup(v_pipeline, v_owner));

  SELECT count(*) INTO v_current_count
    FROM public.staff_duty_templates sdt
   WHERE sdt.owner_id = v_owner
     AND sdt.pipeline_id = v_pipeline
     AND sdt.active
     AND (sdt.title, sdt.frequency) IN (
       ('Check and Reply to Reviews – All GBP Profiles', 'daily'),
       ('GBP Updates – All Profiles', 'daily'),
       ('Check All Client Groups and mails and Respons', 'daily'),
       ('Check and Upload Photos on All Google Business Profiles', 'weekly'),
       ('Check and Complete All Localo Tasks', 'weekly'),
       ('GBP Citation Management – All Profiles', 'weekly'),
       ('Review and Image Shortfall Report', 'monthly'),
       ('GBP Event and Offer Posts', 'monthly'),
       ('Monthly Image Reminder', 'monthly'),
       ('Create and Send Monthly GBP Report – All Profiles', 'monthly'),
       ('Update Monthly Records – All GBP Profiles', 'monthly')
     );
  SELECT count(*) INTO v_active_count
    FROM public.staff_duty_templates sdt
   WHERE sdt.owner_id = v_owner
     AND sdt.pipeline_id = v_pipeline
     AND sdt.active;

  IF v_current_count <> 11 OR v_active_count <> 11 THEN
    -- Retire only DM's previous GBP templates and unfinished generated tasks.
    UPDATE public.staff_duty_templates
       SET active = false
     WHERE pipeline_id = v_pipeline
       AND owner_id = v_owner
       AND active;

    WITH retired AS (
      UPDATE public.recurring_tasks t
         SET status = 'superseded'
        FROM public.activity_plans ap
        JOIN public.client_pipelines cp ON cp.id = ap.client_pipeline_id
        JOIN public.activity_items ai ON ai.plan_id = ap.id
        JOIN public.staff_duty_templates old_sdt
          ON ai.occurrence_key = md5('staffduty-item:' || old_sdt.id::text)::uuid
       WHERE t.plan_id = ap.id
         AND t.item_id = ai.id
         AND cp.pipeline_id = v_pipeline
         AND old_sdt.pipeline_id = v_pipeline
         AND old_sdt.owner_id = v_owner
         AND t.owner_id = v_owner
         AND t.status NOT IN ('done', 'closed', 'superseded')
      RETURNING t.id, t.due_date
    )
    INSERT INTO public.activity_task_history(task_id, actor, action, reason, old_due, new_due)
    SELECT id, NULL, 'superseded',
           'Replaced by the revised DM GMB SEO recurring schedule; twice-monthly duties merged into monthly tasks.',
           due_date, due_date
      FROM retired;

    FOR v_task IN
      SELECT * FROM (VALUES
        ('Check and Reply to Reviews – All GBP Profiles', 'Check new customer reviews across all GBP profiles and reply to unanswered reviews with relevant, personalized responses.', 'daily', NULL::int[], NULL::int),
        ('GBP Updates – All Profiles', 'Review profile updates and publish relevant business updates on all GBP profiles as required.', 'daily', NULL::int[], NULL::int),
        ('Check All Client Groups and mails and Respons', 'Check all client groups and emails, then respond to pending messages.', 'daily', NULL::int[], NULL::int),
        ('Check and Upload Photos on All Google Business Profiles', 'Check Google Drive for new images, organize them by property, and upload relevant, high-quality photos to the matching Google Business Profiles.', 'weekly', NULL::int[], NULL::int),
        ('Check and Complete All Localo Tasks', 'Review pending Localo tasks for assigned profiles, complete relevant SEO activities, and update each task status.', 'weekly', NULL::int[], NULL::int),
        ('GBP Citation Management – All Profiles', 'Check business citations and NAP consistency; identify and correct inaccurate business information where required.', 'weekly', NULL::int[], NULL::int),
        ('Review and Image Shortfall Report', 'Check review and image targets at mid-month and month-end, identify shortfalls, and prepare and share the monthly report.', 'monthly', NULL::int[], NULL::int),
        ('GBP Event and Offer Posts', 'Create and publish two relevant event or offer posts per month, scheduled across the month for applicable profiles.', 'monthly', NULL::int[], 2),
        ('Monthly Image Reminder', 'Remind clients to share new and recent property/business images for their GBP profiles.', 'monthly', NULL::int[], NULL::int),
        ('Create and Send Monthly GBP Report – All Profiles', 'Prepare and share monthly GBP performance reports, including relevant profile performance metrics.', 'monthly', NULL::int[], NULL::int),
        ('Update Monthly Records – All GBP Profiles', 'Update monthly records and reporting dates for all GBP profiles, ensuring the correct reporting period and data are recorded.', 'monthly', NULL::int[], NULL::int)
      ) AS duties(title, details, frequency, month_days, count_target)
    LOOP
      INSERT INTO public.staff_duty_templates
        (pipeline_id, anchor_client_pipeline_id, owner_id, backup_id,
         title, details, frequency, month_days, count_target, active)
      VALUES
        (v_pipeline, v_anchor, v_owner, v_backup, v_task.title,
         v_task.details, v_task.frequency, v_task.month_days, v_task.count_target, true);
    END LOOP;
  END IF;

  -- Materialize only this user's GBP duties for the current month. Do not call
  -- the global generator, which could create tasks for other pipelines.
  v_month_end := (v_month + interval '1 month' - interval '1 day')::date;
  FOR v_duty IN
    SELECT * FROM public.staff_duty_templates
     WHERE owner_id = v_owner AND pipeline_id = v_pipeline AND active
       AND frequency IN ('daily', 'weekly', 'monthly')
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
        (v_plan, v_occ, NULL, v_duty.title,
         greatest(coalesce(v_duty.count_target, 1), 1),
         public._duty_working_on_or_before(v_month_end),
         v_duty.owner_id, coalesce(v_duty.backup_id, v_duty.owner_id))
      RETURNING id INTO v_item;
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

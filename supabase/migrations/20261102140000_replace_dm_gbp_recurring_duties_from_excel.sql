-- Replace only dm@alcorgetaways.com's GMB SEO staff-duty schedule with the
-- recurring tasks in GBP_Recurring_Tasks_Schedule(4).xlsx. Other users and
-- pipelines are untouched. Old generated task rows are superseded, not deleted.
DO $migration$
DECLARE
  v_owner uuid;
  v_pipeline uuid;
  v_anchor uuid;
  v_backup uuid;
  v_template_id uuid;
  v_template_anchor uuid;
  v_template_backup uuid;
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
    'Check and Reply to Reviews – All GBP Profiles',
    'GBP Updates – All Profiles',
    'Check All Client Groups and mails and Respons',
    'Mark Attendance and Open Assigned Task List',
    'Check and Upload Photos on All Google Business Profiles',
    'Check and Complete All Localo Tasks',
    'GBP Citation Management – All Profiles',
    'Review and Image Shortfall Report',
    'GBP Event and Offer Posts',
    'Monthly Image Reminder',
    'Create and Send Monthly GBP Report – All Profiles',
    'Update Monthly Records – All GBP Profiles'
  ];
BEGIN
  SELECT id INTO STRICT v_owner
    FROM public.profiles
   WHERE lower(email) = 'dm@alcorgetaways.com';

  SELECT id INTO STRICT v_pipeline
    FROM public.pipelines
   WHERE code = 'gbp';

  -- Prefer the GBP anchor already used for this account's duty templates.
  SELECT anchor_client_pipeline_id, backup_id
    INTO v_anchor, v_backup
    FROM public.staff_duty_templates
   WHERE pipeline_id = v_pipeline AND owner_id = v_owner
   ORDER BY active DESC, created_at
   LIMIT 1;

  -- If this account has no existing template, use an active internal GBP
  -- client pipeline first, then any other GBP pipeline as a safe fallback.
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

  -- Deactivate this account's old GBP templates only.
  UPDATE public.staff_duty_templates
     SET active = false
   WHERE pipeline_id = v_pipeline AND owner_id = v_owner AND active;

  -- Keep one matching template when present (so its history remains linked),
  -- and create any missing rows from the workbook.
  FOR v_task IN
    SELECT * FROM (VALUES
      ('Check and Reply to Reviews – All GBP Profiles', 'Check new customer reviews across all GBP profiles and reply to unanswered reviews with relevant, personalized responses.', 'daily', NULL::int[]),
      ('GBP Updates – All Profiles', 'Review profile updates and publish relevant business updates on all GBP profiles as required.', 'daily', NULL::int[]),
      ('Check All Client Groups and mails and Respons', 'Check All Client Groups and mails and Respons', 'daily', NULL::int[]),
      ('Mark Attendance and Open Assigned Task List', 'All staff: mark attendance and open the assigned task list before the company cutoff. Proof: attendance and day plan.', 'daily', NULL::int[]),
      ('Check and Upload Photos on All Google Business Profiles', 'Check Google Drive for newly received images for all GMB profiles. Verify the images, organize them property-wise, and upload relevant, high-quality photos to the respective Google Business Profiles. Ensure all profiles are updated regularly.', 'weekly', NULL::int[]),
      ('Check and Complete All Localo Tasks', 'Review pending Localo tasks for all assigned profiles, complete the relevant SEO activities, and update task status.', 'weekly', NULL::int[]),
      ('GBP Citation Management – All Profiles', 'Check business citations and NAP consistency; identify and correct inaccurate business information where required.', 'weekly', NULL::int[]),
      ('Review and Image Shortfall Report', 'Check review and image targets against actual progress, identify shortfalls, and prepare/share the shortfall report.', 'twice_monthly', ARRAY[15,30]::int[]),
      ('GBP Event and Offer Posts', 'Create and publish relevant event and offer posts for applicable profiles.', 'twice_monthly', ARRAY[15,30]::int[]),
      ('Monthly Image Reminder', 'Send reminders to clients to share new and recent property/business images for their GBP profiles.', 'monthly', NULL::int[]),
      ('Create and Send Monthly GBP Report – All Profiles', 'Prepare and share monthly GBP performance reports, including relevant profile performance metrics.', 'monthly', NULL::int[]),
      ('Update Monthly Records – All GBP Profiles', 'Update monthly records and reporting dates for all GBP profiles, ensuring the correct reporting period and data are recorded.', 'monthly', NULL::int[])
    ) AS duties(title, details, frequency, month_days)
  LOOP
    v_template_id := NULL;
    v_template_anchor := NULL;
    v_template_backup := NULL;

    SELECT id, anchor_client_pipeline_id, backup_id
      INTO v_template_id, v_template_anchor, v_template_backup
      FROM public.staff_duty_templates
     WHERE pipeline_id = v_pipeline
       AND owner_id = v_owner
       AND lower(btrim(title)) = lower(btrim(v_task.title))
     ORDER BY created_at
     LIMIT 1;

    IF v_template_id IS NULL THEN
      INSERT INTO public.staff_duty_templates
        (pipeline_id, anchor_client_pipeline_id, owner_id, backup_id,
         title, details, frequency, month_days, active)
      VALUES
        (v_pipeline, v_anchor, v_owner, v_backup, v_task.title,
         v_task.details, v_task.frequency, v_task.month_days, true);
    ELSE
      UPDATE public.staff_duty_templates
         SET anchor_client_pipeline_id = v_template_anchor,
             backup_id = coalesce(v_template_backup, v_backup),
             title = v_task.title,
             details = v_task.details,
             frequency = v_task.frequency,
             month_days = v_task.month_days,
             active = true
       WHERE id = v_template_id;
    END IF;
  END LOOP;

  -- Normalize the displayed names for any matching templates reused above.
  UPDATE public.activity_items ai
     SET name = sdt.title
    FROM public.staff_duty_templates sdt
   WHERE ai.occurrence_key = md5('staffduty-item:' || sdt.id::text)::uuid
     AND sdt.owner_id = v_owner
     AND sdt.pipeline_id = v_pipeline
     AND sdt.active;

  -- Retire only unapproved generated duties assigned to DM in GMB SEO.
  -- Keep completed/closed rows as historical records.
  WITH retired AS (
    UPDATE public.recurring_tasks t
       SET status = 'superseded'
      FROM public.activity_plans ap
      JOIN public.client_pipelines cp ON cp.id = ap.client_pipeline_id
      JOIN public.pipelines pl ON pl.id = cp.pipeline_id
      JOIN public.activity_items ai ON ai.plan_id = ap.id
     WHERE t.plan_id = ap.id
       AND t.item_id = ai.id
       AND pl.id = v_pipeline
       AND t.owner_id = v_owner
       AND ai.name <> ALL(v_titles)
       AND t.status NOT IN ('done', 'closed', 'superseded')
    RETURNING t.id, t.due_date
  )
  INSERT INTO public.activity_task_history(task_id, actor, action, reason, old_due, new_due)
  SELECT id, NULL, 'superseded',
         'Replaced by the approved DM GMB SEO recurring schedule from the workbook.',
         due_date, due_date
    FROM retired;

  -- Materialize only this account's replacement duties for the current month.
  -- Do not call the global generator here: that would also materialize any
  -- other pipeline's templates that happen not to have run yet this month.
  v_month_end := (v_month + interval '1 month' - interval '1 day')::date;
  FOR v_duty IN
    SELECT * FROM public.staff_duty_templates
     WHERE owner_id = v_owner AND pipeline_id = v_pipeline AND active
       AND frequency <> 'on_request'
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
    SELECT id INTO v_item
      FROM public.activity_items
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
    ELSIF v_duty.frequency IN ('weekly', 'twice_monthly') THEN
      FOR v_day IN
        SELECT dd::date FROM generate_series(v_month, v_month_end, interval '1 day') dd
         WHERE (v_duty.frequency = 'weekly' AND extract(isodow FROM dd) = 6)
            OR (v_duty.frequency = 'twice_monthly' AND (
                 extract(day FROM dd) = ANY(coalesce(v_duty.month_days, '{15,30}'::int[]))
                 OR (dd::date = v_month_end AND EXISTS (
                       SELECT 1 FROM unnest(coalesce(v_duty.month_days, '{15,30}'::int[])) md
                        WHERE md > extract(day FROM dd)
                    ))
               ))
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


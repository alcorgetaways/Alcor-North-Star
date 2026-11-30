-- For dm@alcorgetaways.com (Anju), replace only her GMB SEO and Website SEO
-- staff-duty schedules with the corresponding workbook tabs. Open generated
-- open recurring occurrences assigned to Anju in those pipelines are
-- superseded so they leave her board; done/closed history is retained.
-- client_tasks/checklist_templates (onboarding) are not
-- read or changed by this migration.
DO $migration$
DECLARE
  v_owner uuid;
  v_gbp uuid;
  v_seo uuid;
  v_gbp_anchor uuid;
  v_seo_anchor uuid;
  v_gbp_backup uuid;
  v_seo_backup uuid;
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
  v_expected_active integer;
  v_active integer;
BEGIN
  SELECT id INTO STRICT v_owner
    FROM public.profiles
   WHERE lower(email) = 'dm@alcorgetaways.com';

  SELECT id INTO STRICT v_gbp FROM public.pipelines WHERE code = 'gbp';
  SELECT id INTO STRICT v_seo FROM public.pipelines WHERE code = 'website_seo';

  -- Reuse each pipeline's prior client-pipeline anchor where available.
  SELECT anchor_client_pipeline_id, backup_id
    INTO v_gbp_anchor, v_gbp_backup
    FROM public.staff_duty_templates
   WHERE owner_id = v_owner AND pipeline_id = v_gbp
   ORDER BY active DESC, created_at
   LIMIT 1;
  SELECT anchor_client_pipeline_id, backup_id
    INTO v_seo_anchor, v_seo_backup
    FROM public.staff_duty_templates
   WHERE owner_id = v_owner AND pipeline_id = v_seo
   ORDER BY active DESC, created_at
   LIMIT 1;

  IF v_gbp_anchor IS NULL THEN
    SELECT cp.id INTO v_gbp_anchor
      FROM public.client_pipelines cp JOIN public.clients c ON c.id = cp.client_id
     WHERE cp.pipeline_id = v_gbp AND cp.status <> 'ended'
     ORDER BY c.is_internal DESC, (cp.status = 'active') DESC, cp.created_at
     LIMIT 1;
  END IF;
  IF v_seo_anchor IS NULL THEN
    SELECT cp.id INTO v_seo_anchor
      FROM public.client_pipelines cp JOIN public.clients c ON c.id = cp.client_id
     WHERE cp.pipeline_id = v_seo AND cp.status <> 'ended'
     ORDER BY c.is_internal DESC, (cp.status = 'active') DESC, cp.created_at
     LIMIT 1;
  END IF;
  IF v_gbp_anchor IS NULL OR v_seo_anchor IS NULL THEN
    RAISE EXCEPTION 'An active or historical client-pipeline anchor is required for both GMB SEO and Website SEO';
  END IF;

  v_gbp_backup := coalesce(v_gbp_backup, public.pipeline_member_backup(v_gbp, v_owner));
  v_seo_backup := coalesce(v_seo_backup, public.pipeline_member_backup(v_seo, v_owner));

  -- Avoid repeating the destructive replacement if this SQL is run again.
  SELECT count(DISTINCT (p.code, sdt.title, sdt.frequency)) INTO v_expected_active
    FROM public.staff_duty_templates sdt
    JOIN public.pipelines p ON p.id = sdt.pipeline_id
   WHERE sdt.owner_id = v_owner AND sdt.active
     AND (p.code, sdt.title, sdt.frequency) IN (
       ('gbp','Check and Reply to Reviews – All GBP Profiles','daily'),
       ('gbp','GBP Updates – All Profiles','daily'),
       ('gbp','Check All Client Groups and mails and Respons','daily'),
       ('gbp','Check and Upload Photos on All Google Business Profiles','weekly'),
       ('gbp','Check and Complete All Localo Tasks','weekly'),
       ('gbp','GBP Citation Management – All Profiles','weekly'),
       ('gbp','Review and Image Shortfall Report','monthly'),
       ('gbp','GBP Event and Offer Posts','monthly'),
       ('gbp','Monthly Image Reminder','monthly'),
       ('gbp','Create and Send Monthly GBP Report – All Profiles','monthly'),
       ('gbp','Update Monthly Records – All GBP Profiles','monthly'),
       ('website_seo','Website Blog Publishing','weekly'),
       ('website_seo','Check Published Blog URLs','weekly'),
       ('website_seo','Backlink Creation','weekly'),
       ('website_seo','Monthly Website SEO Report','monthly'),
       ('website_seo','Google Search Console Performance Check','monthly'),
       ('website_seo','Indexing and Coverage Check','monthly'),
       ('website_seo','Keyword Ranking Tracking','monthly'),
       ('website_seo','Website Technical Issues Review','monthly'),
       ('website_seo','On-Page SEO Review','monthly'),
       ('website_seo','Backlink and Referring Domain Review','quarterly'),
       ('website_seo','Website SEO Audit','quarterly')
     );
  SELECT count(*) INTO v_active
    FROM public.staff_duty_templates
   WHERE owner_id = v_owner AND pipeline_id IN (v_gbp, v_seo) AND active;

  IF v_expected_active <> 22 OR v_active <> 22 THEN
    UPDATE public.staff_duty_templates
       SET active = false
     WHERE owner_id = v_owner AND pipeline_id IN (v_gbp, v_seo) AND active;

    -- Retire all open recurring duties assigned to Anju in these two pipelines.
    -- This does not touch client_tasks/checklist_templates or onboarding.
    WITH retired AS (
      UPDATE public.recurring_tasks t
         SET status = 'superseded'
        FROM public.activity_plans ap
        JOIN public.client_pipelines cp ON cp.id = ap.client_pipeline_id
       WHERE t.plan_id = ap.id
         AND cp.pipeline_id IN (v_gbp, v_seo)
         AND t.owner_id = v_owner
         AND t.status NOT IN ('done', 'closed', 'superseded')
      RETURNING t.id, t.due_date
    )
    INSERT INTO public.activity_task_history(task_id, actor, action, reason, old_due, new_due)
    SELECT id, NULL, 'superseded',
           'Replaced by Anju''s approved GMB SEO and Website SEO recurring schedules from the workbook.',
           due_date, due_date
      FROM retired;

    FOR v_task IN
      SELECT * FROM (VALUES
        ('gbp','Check and Reply to Reviews – All GBP Profiles','Check new customer reviews across all GBP profiles and reply to unanswered reviews with relevant, personalized responses.','daily',NULL::int[],NULL::int),
        ('gbp','GBP Updates – All Profiles','Review profile updates and publish relevant business updates on all GBP profiles as required.','daily',NULL::int[],NULL::int),
        ('gbp','Check All Client Groups and mails and Respons','Check all client groups and emails, then respond to pending messages.','daily',NULL::int[],NULL::int),
        ('gbp','Check and Upload Photos on All Google Business Profiles','Check Google Drive for newly received images for all GMB profiles. Verify the images, organize them property-wise, and upload relevant, high-quality photos to the respective Google Business Profiles. Ensure all profiles are updated regularly.','weekly',NULL::int[],NULL::int),
        ('gbp','Check and Complete All Localo Tasks','Review pending Localo tasks for all assigned profiles, complete the relevant SEO activities, and update task status.','weekly',NULL::int[],NULL::int),
        ('gbp','GBP Citation Management – All Profiles','Check business citations and NAP consistency; identify and correct inaccurate business information where required.','weekly',NULL::int[],NULL::int),
        ('gbp','Review and Image Shortfall Report','Check review and image targets at mid-month and month-end, identify shortfalls, and prepare/share the report at month-end.','monthly',NULL::int[],NULL::int),
        ('gbp','GBP Event and Offer Posts','Prepare and publish two relevant event or offer posts per month for applicable profiles; schedule the posts across the month.','monthly',NULL::int[],2),
        ('gbp','Monthly Image Reminder','Send reminders to clients to share new and recent property/business images for their GBP profiles.','monthly',NULL::int[],NULL::int),
        ('gbp','Create and Send Monthly GBP Report – All Profiles','Prepare and share monthly GBP performance reports, including relevant profile performance metrics.','monthly',NULL::int[],NULL::int),
        ('gbp','Update Monthly Records – All GBP Profiles','Update monthly records and reporting dates for all GBP profiles, ensuring the correct reporting period and data are recorded.','monthly',NULL::int[],NULL::int),
        ('website_seo','Website Blog Publishing','Publish approved SEO blogs on the website. Check the title, headings, target keywords, internal links, images/alt text, meta title and description, and confirm the published URL works.','weekly',NULL::int[],NULL::int),
        ('website_seo','Check Published Blog URLs','Search topic and write blog content; open newly published blog URLs, check that pages load correctly, review formatting and links, and confirm there are no obvious publishing errors.','weekly',NULL::int[],NULL::int),
        ('website_seo','Backlink Creation','Create 25 relevant and quality backlinks. Record source URLs and target pages.','weekly',NULL::int[],25),
        ('website_seo','Monthly Website SEO Report','Prepare a monthly SEO report covering organic clicks and impressions, organic traffic, keyword rankings, top-performing pages, conversions/enquiries (if tracked), and key changes compared with the previous month.','monthly',NULL::int[],NULL::int),
        ('website_seo','Google Search Console Performance Check','Review clicks, impressions, CTR and average position. Identify pages or queries with notable gains or drops and record action items.','monthly',NULL::int[],NULL::int),
        ('website_seo','Indexing and Coverage Check','Review indexing status in Google Search Console, identify important pages that are not indexed, and track valid indexing or exclusion issues that need attention.','monthly',NULL::int[],NULL::int),
        ('website_seo','Keyword Ranking Tracking','Track the approved target keywords, compare rankings with the previous month, identify drops and gains, and note pages that need optimization.','monthly',NULL::int[],NULL::int),
        ('website_seo','Website Technical Issues Review','Review reported website issues such as 404 pages, redirect problems, broken links, sitemap or robots.txt issues, and Core Web Vitals where data is available. Assign fixes to the responsible person.','monthly',NULL::int[],NULL::int),
        ('website_seo','On-Page SEO Review','Review priority pages for title tags, meta descriptions, H1 headings, content relevance, internal links and image alt text. Record recommended updates for the content or development team.','monthly',NULL::int[],NULL::int),
        ('website_seo','Backlink and Referring Domain Review','Review new and lost backlinks, referring domains and potentially harmful or irrelevant links using the available SEO tool. Record trends and investigate unusual changes.','quarterly',NULL::int[],NULL::int),
        ('website_seo','Website SEO Audit','Conduct a broader review of technical SEO, indexability, site structure, page speed/Core Web Vitals, duplicate content, internal linking and priority landing pages. Create an action list for the relevant team.','quarterly',NULL::int[],NULL::int)
      ) AS duties(pipeline_code,title,details,frequency,month_days,count_target)
    LOOP
      INSERT INTO public.staff_duty_templates
        (pipeline_id, anchor_client_pipeline_id, owner_id, backup_id, title,
         details, frequency, month_days, count_target, active)
      VALUES
        (CASE v_task.pipeline_code WHEN 'gbp' THEN v_gbp ELSE v_seo END,
         CASE v_task.pipeline_code WHEN 'gbp' THEN v_gbp_anchor ELSE v_seo_anchor END,
         v_owner,
         CASE v_task.pipeline_code WHEN 'gbp' THEN v_gbp_backup ELSE v_seo_backup END,
         v_task.title, v_task.details, v_task.frequency, v_task.month_days,
         v_task.count_target, true);
    END LOOP;
  END IF;

  -- Generate only Anju's November duties; do not invoke the global generator.
  v_month_end := (v_month + interval '1 month' - interval '1 day')::date;
  FOR v_duty IN
    SELECT * FROM public.staff_duty_templates
     WHERE owner_id = v_owner AND pipeline_id IN (v_gbp, v_seo) AND active
       AND frequency IN ('daily', 'weekly', 'monthly', 'quarterly')
  LOOP
    IF v_duty.frequency = 'quarterly' AND extract(month FROM v_month) NOT IN (3,6,9,12) THEN
      CONTINUE;
    END IF;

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
            (plan_id,item_id,family_id,occurrence_key,stage,due_date,original_due_date,owner_id,backup_id,status)
          VALUES (v_plan,v_item,v_family,v_occ,'publish',v_due,v_due,v_duty.owner_id,
                  coalesce(v_duty.backup_id,v_duty.owner_id),'not_started');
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
            (plan_id,item_id,family_id,occurrence_key,stage,due_date,original_due_date,owner_id,backup_id,status)
          VALUES (v_plan,v_item,v_family,v_occ,'publish',v_due,v_day,v_duty.owner_id,
                  coalesce(v_duty.backup_id,v_duty.owner_id),'not_started');
        END IF;
      END LOOP;
    ELSE
      v_due := public._duty_working_on_or_before(v_month_end);
      IF v_due >= v_today THEN
        v_occ := md5('staffduty-task:' || v_duty.id::text || ':' || v_month::text)::uuid;
        IF NOT EXISTS (SELECT 1 FROM public.recurring_tasks rt WHERE rt.family_id = v_family AND rt.occurrence_key = v_occ) THEN
          INSERT INTO public.recurring_tasks
            (plan_id,item_id,family_id,occurrence_key,stage,due_date,original_due_date,owner_id,backup_id,status)
          VALUES (v_plan,v_item,v_family,v_occ,'publish',v_due,v_due,v_duty.owner_id,
                  coalesce(v_duty.backup_id,v_duty.owner_id),'not_started');
        END IF;
      END IF;
    END IF;
  END LOOP;
END
$migration$;

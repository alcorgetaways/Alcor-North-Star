-- Add a Finance-owned slice of the BD onboarding handoff.
-- Keep the BD checklist intact; do not create a vendor / advertising payer task.
BEGIN;

DO $migration$
DECLARE
  v_finance uuid;
  v_template_plan uuid;
BEGIN
  SELECT id INTO v_finance
  FROM public.profiles
  WHERE lower(email) = 'accounts@alcorgetaways.com'
    AND status = 'active'
  LIMIT 1;

  IF v_finance IS NULL THEN
    RAISE EXCEPTION 'Active Finance profile accounts@alcorgetaways.com was not found';
  END IF;

  SELECT id INTO v_template_plan FROM public.plans WHERE code = 'diamond_scale' LIMIT 1;
  IF v_template_plan IS NULL THEN
    RAISE EXCEPTION 'Diamond Scale plan was not found';
  END IF;

  -- Canonical Finance templates in Core Onboarding (P0). The same templates
  -- are tagged to every plan containing the FIN launch module below.
  INSERT INTO public.checklist_templates (
    plan_id, module_code, code, name, standard, week_label, week_start,
    week_due, sort_order, active, requires_client_approval, evidence_required,
    phase_code, pipeline_code, gate_code
  )
  SELECT v_template_plan, 'FIN', x.code, x.name, x.standard, x.week_label,
         x.week_start, x.week_due, x.sort_order, true, false, false, 'P0', NULL, NULL
  FROM (VALUES
    ('FIN.ONB.01', 'Verify signed financial terms',
     'Compare the executed agreement with the approved plan: retainer, billing cycle, GST/taxes, commissions or incentives, deposits, setup fees, add-ons, and contract dates. Record discrepancies for BD/management before invoicing.', 'D0', 0, 0, 10),
    ('FIN.ONB.02', 'Prepare the first client invoice',
     'Prepare the initial retainer invoice and any approved setup/add-on charges from the executed agreement. Attach the invoice and record its due date in the client finance record.', 'W1', 1, 1, 20),
    ('FIN.ONB.03', 'Reconcile the Day 0 advance',
     'Confirm the contracted advance retainer has cleared. Record the amount, credited date, and payment reference, and attach evidence before Finance marks the Day 0 payment check complete.', 'D0', 0, 0, 30),
    ('FIN.ONB.04', 'Record approved revenue attribution rules',
     'Record the signed basis for any team incentive, including the approved CRM source, UTM, tracking number, or promo code rules and exclusions. Save the owner-approved evidence for future reconciliation.', 'W2', 2, 2, 40),
    ('FIN.ONB.05', 'Set up the commercial calendar',
     'Enter invoice and payment dates, contract start/end, renewal and notice deadlines, and any annual fee revision date. Confirm the dates against the executed agreement.', 'W2', 2, 2, 50)
  ) AS x(code, name, standard, week_label, week_start, week_due, sort_order)
  WHERE NOT EXISTS (
    SELECT 1 FROM public.checklist_templates existing
    WHERE existing.module_code = 'FIN'
      AND existing.code = x.code
      AND existing.superseded_by IS NULL
  );

  -- The FIN module is included with BD onboarding across plans. These P0
  -- templates are therefore available on every plan that has the FIN module.
  INSERT INTO public.checklist_template_plans (template_id, plan_id)
  SELECT t.id, pm.plan_id
  FROM public.checklist_templates t
  JOIN public.plan_modules pm ON pm.module_code = 'FIN'
  WHERE t.module_code = 'FIN'
    AND t.code IN ('FIN.ONB.01','FIN.ONB.02','FIN.ONB.03','FIN.ONB.04','FIN.ONB.05')
    AND t.active
    AND t.superseded_by IS NULL
  ON CONFLICT (template_id, plan_id) DO NOTHING;

  -- Assign the Finance module to Amit on current launches. Preserve an
  -- existing backup; if none exists, retain the former primary as backup.
  INSERT INTO public.client_module_assignments (
    launch_id, client_id, module_code, primary_user_id, backup_user_id
  )
  SELECT l.id, l.client_id, 'FIN', v_finance, NULL
  FROM public.client_launches l
  JOIN public.plan_modules pm ON pm.plan_id = l.plan_id AND pm.module_code = 'FIN'
  WHERE l.status IN ('draft','awaiting_day0','active','live','on_hold')
  ON CONFLICT (launch_id, module_code) DO NOTHING;

  UPDATE public.client_module_assignments a
  SET primary_user_id = v_finance,
      backup_user_id = NULLIF(
        CASE
          WHEN a.backup_user_id = v_finance THEN a.primary_user_id
          WHEN a.backup_user_id IS NULL AND a.primary_user_id IS DISTINCT FROM v_finance THEN a.primary_user_id
          ELSE a.backup_user_id
        END,
        v_finance
      )
  FROM public.client_launches l
  WHERE l.id = a.launch_id
    AND a.module_code = 'FIN'
    AND l.status IN ('draft','awaiting_day0','active','live','on_hold')
    AND (a.primary_user_id IS DISTINCT FROM v_finance OR a.backup_user_id = v_finance);

  -- Backfill current launches. For already activated launches, start this new
  -- Finance handoff from the migration date so tasks are not immediately
  -- overdue based on the original launch's Day 0.
  INSERT INTO public.client_tasks (
    launch_id, client_id, template_id, module_code, code, name, standard,
    week_label, week_start, week_due, due_date, requires_client_approval,
    assignee_id, backup_id, sort_order, status, phase, phase_code, pipeline_code
  )
  SELECT l.id, l.client_id, t.id, t.module_code, t.code, t.name, t.standard,
         t.week_label, t.week_start, t.week_due,
         CASE WHEN l.activated_at IS NOT NULL
              THEN public.launch_due_date((now() AT TIME ZONE 'Asia/Kolkata')::date, t.week_due)
              ELSE public.launch_due_date(l.day0_date, t.week_due)
         END,
         t.requires_client_approval, a.primary_user_id, a.backup_user_id,
         t.sort_order, 'not_started', 'onboarding', 'P0', NULL
  FROM public.client_launches l
  JOIN public.client_module_assignments a
    ON a.launch_id = l.id AND a.client_id = l.client_id AND a.module_code = 'FIN'
  JOIN public.checklist_templates t
    ON t.module_code = 'FIN'
   AND t.code IN ('FIN.ONB.01','FIN.ONB.02','FIN.ONB.03','FIN.ONB.04','FIN.ONB.05')
   AND t.active AND t.superseded_by IS NULL
  WHERE l.status IN ('draft','awaiting_day0','active','live','on_hold')
    AND l.day0_date IS NOT NULL
    AND (
      (l.custom_plan_id IS NULL AND EXISTS (
        SELECT 1 FROM public.checklist_template_plans ctp
        WHERE ctp.template_id = t.id AND ctp.plan_id = l.plan_id
      ))
      OR (l.custom_plan_id IS NOT NULL AND t.phase_code = 'P0')
    )
  ON CONFLICT (launch_id, code) DO NOTHING;
END
$migration$;

-- Finance is not part of is_staff(). Allow the Finance role to read only its
-- assigned Core Onboarding (FIN) tasks; preserve existing staff visibility.
CREATE OR REPLACE FUNCTION public.can_view_task(_task_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.client_tasks t
    WHERE t.id = _task_id
      AND (
        (
          public.is_staff(auth.uid())
          AND (
            t.assignee_id = auth.uid()
            OR t.backup_id = auth.uid()
            OR public.can_view_client_full(t.client_id)
            OR EXISTS (
              SELECT 1
              FROM public.client_module_assignments a
              WHERE a.launch_id = t.launch_id
                AND a.module_code = t.module_code
                AND (a.primary_user_id = auth.uid() OR a.backup_user_id = auth.uid())
            )
          )
        )
        OR (
          public.has_role(auth.uid(), 'finance')
          AND t.module_code = 'FIN'
          AND t.phase = 'onboarding'
          AND (t.assignee_id = auth.uid() OR t.backup_id = auth.uid())
        )
      )
  );
$$;

DROP POLICY IF EXISTS finance_core_onboarding_update ON public.client_tasks;
CREATE POLICY finance_core_onboarding_update ON public.client_tasks
FOR UPDATE TO authenticated
USING (
  public.has_role(auth.uid(), 'finance')
  AND module_code = 'FIN'
  AND phase = 'onboarding'
  AND (assignee_id = auth.uid() OR backup_id = auth.uid())
)
WITH CHECK (
  public.has_role(auth.uid(), 'finance')
  AND module_code = 'FIN'
  AND phase = 'onboarding'
  AND (assignee_id = auth.uid() OR backup_id = auth.uid())
);

COMMIT;

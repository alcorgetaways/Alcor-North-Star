-- Make the Finance Core Onboarding checklist mandatory for every current and
-- future client launch, regardless of whether its plan includes a FIN module.
-- Existing task rows are preserved; missing FIN.ONB rows are backfilled.
BEGIN;

DO $migration$
DECLARE
  v_finance uuid;
  v_guard text;
  v_patched_guard text;
BEGIN
  SELECT id INTO v_finance
  FROM public.profiles
  WHERE lower(email) = 'accounts@alcorgetaways.com'
    AND status = 'active'
  LIMIT 1;

  IF v_finance IS NULL THEN
    RAISE EXCEPTION 'Active Finance profile accounts@alcorgetaways.com was not found';
  END IF;

  -- Give Finance a task assignment on every current launch, including plans
  -- that do not otherwise list Finance as a service module.
  INSERT INTO public.client_module_assignments (
    launch_id, client_id, module_code, primary_user_id, backup_user_id
  )
  SELECT l.id, l.client_id, 'FIN', v_finance, NULL
  FROM public.client_launches l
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

  -- Legacy launches may be marked "no checklist". Permit only these five
  -- Finance P0 tasks on those launches; keep the guard for every other task.
  SELECT pg_get_functiondef('public.gate_a_lock_guard()'::regprocedure) INTO v_guard;
  IF v_guard IS NULL THEN
    RAISE EXCEPTION 'Could not inspect gate_a_lock_guard(); refusing Finance task backfill';
  END IF;
  v_patched_guard := regexp_replace(
    v_guard,
    'NEW\.phase[[:space:]]*=[[:space:]]*''onboarding''[[:space:]]+AND EXISTS[[:space:]]*\([[:space:]]*SELECT 1 FROM (public\.)?client_launches WHERE id[[:space:]]*=[[:space:]]*NEW\.launch_id AND no_launch_checklist\)',
    'NEW.phase=''onboarding'' AND NOT (NEW.module_code=''FIN'' AND NEW.code IN (''FIN.ONB.01'',''FIN.ONB.02'',''FIN.ONB.03'',''FIN.ONB.04'',''FIN.ONB.05'')) AND EXISTS(SELECT 1 FROM client_launches WHERE id=NEW.launch_id AND no_launch_checklist)',
    'i'
  );
  IF position('NEW.module_code=''FIN''' in v_patched_guard) = 0 THEN
    RAISE EXCEPTION 'Could not safely extend gate_a_lock_guard() for Finance core tasks';
  END IF;
  IF v_patched_guard IS DISTINCT FROM v_guard THEN
    EXECUTE v_patched_guard;
  END IF;

  -- Correct ownership on any Finance task rows already created by the prior
  -- Finance-only migration, preserving an existing backup where possible.
  UPDATE public.client_tasks t
  SET assignee_id = v_finance,
      backup_id = CASE
        WHEN t.backup_id = v_finance THEN t.assignee_id
        ELSE t.backup_id
      END
  WHERE t.module_code = 'FIN'
    AND t.phase = 'onboarding'
    AND t.code IN ('FIN.ONB.01','FIN.ONB.02','FIN.ONB.03','FIN.ONB.04','FIN.ONB.05')
    AND t.assignee_id IS DISTINCT FROM v_finance;

  -- Backfill every current client launch. Activated or legacy clients start
  -- the Finance handoff from today; new launches use their configured Day 0.
  INSERT INTO public.client_tasks (
    launch_id, client_id, template_id, module_code, code, name, standard,
    week_label, week_start, week_due, due_date, requires_client_approval,
    assignee_id, backup_id, sort_order, status, phase, phase_code, pipeline_code
  )
  SELECT l.id, l.client_id, t.id, t.module_code, t.code, t.name, t.standard,
         t.week_label, t.week_start, t.week_due,
         CASE WHEN l.activated_at IS NOT NULL OR l.day0_date IS NULL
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
  ON CONFLICT (launch_id, code) DO NOTHING;
END
$migration$;

-- Create the Finance assignment immediately for every future launch, so the
-- existing activate_client_launch() routine can generate the universal P0
-- Finance tasks without depending on plan_modules.
CREATE OR REPLACE FUNCTION public.assign_finance_core_onboarding_owner()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_finance uuid;
BEGIN
  IF NEW.status NOT IN ('draft','awaiting_day0','active','live','on_hold') THEN
    RETURN NEW;
  END IF;

  SELECT id INTO v_finance
  FROM public.profiles
  WHERE lower(email) = 'accounts@alcorgetaways.com'
    AND status = 'active'
  LIMIT 1;

  IF v_finance IS NULL THEN
    RAISE EXCEPTION 'Active Finance profile accounts@alcorgetaways.com is required before creating a client launch';
  END IF;

  INSERT INTO public.client_module_assignments (
    launch_id, client_id, module_code, primary_user_id, backup_user_id
  ) VALUES (NEW.id, NEW.client_id, 'FIN', v_finance, NULL)
  ON CONFLICT (launch_id, module_code) DO UPDATE
    SET primary_user_id = EXCLUDED.primary_user_id,
        backup_user_id = CASE
          WHEN public.client_module_assignments.backup_user_id = EXCLUDED.primary_user_id
            THEN public.client_module_assignments.primary_user_id
          WHEN public.client_module_assignments.backup_user_id IS NULL
               AND public.client_module_assignments.primary_user_id IS DISTINCT FROM EXCLUDED.primary_user_id
            THEN public.client_module_assignments.primary_user_id
          ELSE public.client_module_assignments.backup_user_id
        END;

  -- Generate the checklist as soon as a client launch exists, including Draft
  -- launches before Day 0. If Day 0 is unset, use today for initial due dates.
  IF NEW.status IN ('draft','awaiting_day0','active','live','on_hold') THEN
    INSERT INTO public.client_tasks (
      launch_id, client_id, template_id, module_code, code, name, standard,
      week_label, week_start, week_due, due_date, requires_client_approval,
      assignee_id, backup_id, sort_order, status, phase, phase_code, pipeline_code
    )
    SELECT NEW.id, NEW.client_id, t.id, t.module_code, t.code, t.name, t.standard,
           t.week_label, t.week_start, t.week_due,
           public.launch_due_date(
             CASE WHEN NEW.activated_at IS NOT NULL OR NEW.day0_date IS NULL
                  THEN (now() AT TIME ZONE 'Asia/Kolkata')::date
                  ELSE NEW.day0_date
             END,
             t.week_due
           ),
           t.requires_client_approval, v_finance, NULL,
           t.sort_order, 'not_started', 'onboarding', 'P0', NULL
    FROM public.checklist_templates t
    WHERE t.module_code = 'FIN'
      AND t.code IN ('FIN.ONB.01','FIN.ONB.02','FIN.ONB.03','FIN.ONB.04','FIN.ONB.05')
      AND t.active AND t.superseded_by IS NULL
    ON CONFLICT (launch_id, code) DO NOTHING;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.assign_finance_core_onboarding_owner() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS assign_finance_core_onboarding_owner_insert ON public.client_launches;
CREATE TRIGGER assign_finance_core_onboarding_owner_insert
AFTER INSERT ON public.client_launches
FOR EACH ROW EXECUTE FUNCTION public.assign_finance_core_onboarding_owner();
DROP TRIGGER IF EXISTS assign_finance_core_onboarding_owner_update ON public.client_launches;
CREATE TRIGGER assign_finance_core_onboarding_owner_update
AFTER UPDATE OF plan_id, day0_date, status ON public.client_launches
FOR EACH ROW EXECUTE FUNCTION public.assign_finance_core_onboarding_owner();

-- Re-evaluate open gates so the new P0 financial checks are included in Gate A.
DO $refresh$
DECLARE
  launch_row record;
BEGIN
  FOR launch_row IN
    SELECT DISTINCT launch_id
    FROM public.client_tasks
    WHERE module_code = 'FIN'
      AND phase = 'onboarding'
      AND code IN ('FIN.ONB.01','FIN.ONB.02','FIN.ONB.03','FIN.ONB.04','FIN.ONB.05')
  LOOP
    PERFORM public.refresh_gate_status(launch_row.launch_id);
  END LOOP;
END
$refresh$;

COMMIT;

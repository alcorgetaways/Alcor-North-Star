-- Task Delegation master build (owner approval 19 Nov 2026): every Partial/Missing item from the
-- Automate Business comparison, built on manual_tasks as the single task engine.
--   reporting manager · tabs data (delegated / in loop / all) · checklist that blocks completion ·
--   subtasks · recurring KRAs (daily/weekly/monthly/yearly/every N days/weeks/months, due time, end)
--   · attachments + voice note + photo proof · ≤5 reminders per task · weekly offs (shared with L&A)
--   · templates · mandatory remark on every status change · reopen by assigner/management only
--   · event notifications · manual tasks in the 11/15/18 IST overdue digest.
-- Impact (code + live DB 19 Nov): manual_tasks (+cols, policies, validate trigger), profiles
-- (+reporting_manager_id, guard trigger), task_digest_items (live-only; extended in 20261119091000),
-- new tables/functions below, storage bucket task-files, 2 cron jobs. Screens: /tasks (new),
-- /my-tasks (ManualTasks), AppShell badge. Launch tasks, department_recurring_* untouched.
-- Re-runnable: every object is guarded or replaced.

-- ───────────────────────── 1. Reporting manager ─────────────────────────
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS reporting_manager_id uuid REFERENCES public.profiles(id);
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='profiles_reporting_manager_not_self') THEN
    ALTER TABLE public.profiles ADD CONSTRAINT profiles_reporting_manager_not_self CHECK (reporting_manager_id IS NULL OR reporting_manager_id <> id);
  END IF;
END $c$;
CREATE INDEX IF NOT EXISTS profiles_reporting_manager_idx ON public.profiles(reporting_manager_id) WHERE reporting_manager_id IS NOT NULL;

-- Only admin/management may set who reports to whom (same guard as department/status).
CREATE OR REPLACE FUNCTION public.guard_profile_self_update()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
BEGIN
  IF coalesce(auth.role(),'') = 'service_role' OR auth.uid() IS NULL OR public.is_manager(auth.uid()) THEN
    RETURN NEW;
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.client_id IS DISTINCT FROM OLD.client_id
     OR NEW.status IS DISTINCT FROM OLD.status
     OR NEW.department IS DISTINCT FROM OLD.department
     OR NEW.email IS DISTINCT FROM OLD.email
     OR NEW.launch_roles IS DISTINCT FROM OLD.launch_roles
     OR NEW.joined_on IS DISTINCT FROM OLD.joined_on
     OR NEW.source_sheet_status IS DISTINCT FROM OLD.source_sheet_status
     OR NEW.reporting_manager_id IS DISTINCT FROM OLD.reporting_manager_id THEN
    RAISE EXCEPTION 'You can only update your name, mobile and photo';
  END IF;
  RETURN NEW;
END;
$function$;

-- Is _user somewhere below _manager in the reporting chain? (max 10 levels, cycle-safe)
CREATE OR REPLACE FUNCTION public.reports_to(_manager uuid, _user uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH RECURSIVE chain(id, depth) AS (
    SELECT p.reporting_manager_id, 1 FROM public.profiles p WHERE p.id = _user
    UNION ALL
    SELECT p.reporting_manager_id, c.depth + 1 FROM chain c JOIN public.profiles p ON p.id = c.id
    WHERE c.depth < 10 AND c.id IS NOT NULL
  )
  SELECT _manager IS NOT NULL AND _user IS NOT NULL AND _manager <> _user
     AND EXISTS (SELECT 1 FROM chain WHERE id = _manager);
$$;
REVOKE ALL ON FUNCTION public.reports_to(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reports_to(uuid, uuid) TO authenticated, service_role;

-- ───────────────────────── 2. Weekly offs (shared with Leave & Attendance) ─────────────────────────
-- One company default row (user_id NULL) plus optional per-person rows. weekdays: 0=Sun … 6=Sat.
CREATE TABLE IF NOT EXISTS public.staff_week_offs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid UNIQUE REFERENCES public.profiles(id),
  weekdays smallint[] NOT NULL DEFAULT '{0}' CHECK (weekdays <@ ARRAY[0,1,2,3,4,5,6]::smallint[]),
  updated_by uuid REFERENCES public.profiles(id),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS staff_week_offs_company_default ON public.staff_week_offs((user_id IS NULL)) WHERE user_id IS NULL;
INSERT INTO public.staff_week_offs(user_id, weekdays) SELECT NULL, '{0}'
WHERE NOT EXISTS (SELECT 1 FROM public.staff_week_offs WHERE user_id IS NULL);
REVOKE ALL ON public.staff_week_offs FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.staff_week_offs TO authenticated;
GRANT ALL ON public.staff_week_offs TO service_role;
ALTER TABLE public.staff_week_offs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_week_offs_read ON public.staff_week_offs;
DROP POLICY IF EXISTS staff_week_offs_write ON public.staff_week_offs;
CREATE POLICY staff_week_offs_read ON public.staff_week_offs FOR SELECT TO authenticated
  USING (NOT public.has_role(auth.uid(), 'client'));
CREATE POLICY staff_week_offs_write ON public.staff_week_offs FOR ALL TO authenticated
  USING (public.is_manager(auth.uid())) WITH CHECK (public.is_manager(auth.uid()));

CREATE OR REPLACE FUNCTION public.is_off_day(_user uuid, _day date)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.activity_holidays h WHERE h.day = _day)
      OR extract(dow FROM _day)::smallint = ANY (coalesce(
           (SELECT w.weekdays FROM public.staff_week_offs w WHERE w.user_id = _user),
           (SELECT w.weekdays FROM public.staff_week_offs w WHERE w.user_id IS NULL),
           '{0}'::smallint[]));
$$;
REVOKE ALL ON FUNCTION public.is_off_day(uuid, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_off_day(uuid, date) TO authenticated, service_role;

-- ───────────────────────── 3. New task columns ─────────────────────────
ALTER TABLE public.manual_tasks
  ADD COLUMN IF NOT EXISTS due_time time,
  ADD COLUMN IF NOT EXISTS tags text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS parent_task_id uuid REFERENCES public.manual_tasks(id),
  ADD COLUMN IF NOT EXISTS recurrence_id uuid,
  ADD COLUMN IF NOT EXISTS requires_photo boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS reopened_count integer NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS manual_tasks_parent_idx ON public.manual_tasks(parent_task_id) WHERE parent_task_id IS NOT NULL;

-- ───────────────────────── 4. Recurring tasks (KRAs) ─────────────────────────
CREATE TABLE IF NOT EXISTS public.manual_task_recurrences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL CHECK (btrim(title) <> ''),
  description text,
  client_pipeline_id uuid REFERENCES public.client_pipelines(id),
  department_pipeline_id uuid REFERENCES public.pipelines(id),
  assignee_id uuid NOT NULL REFERENCES public.profiles(id),
  assigned_by uuid NOT NULL REFERENCES public.profiles(id),
  subscriber_ids uuid[] NOT NULL DEFAULT '{}',
  priority text NOT NULL DEFAULT 'medium' CHECK (priority IN ('low','medium','high')),
  category text,
  tags text[] NOT NULL DEFAULT '{}',
  checklist text[] NOT NULL DEFAULT '{}',
  requires_photo boolean NOT NULL DEFAULT false,
  kind text NOT NULL CHECK (kind IN ('daily','weekly','monthly','yearly','every_n_days','every_n_weeks','every_n_months')),
  weekdays smallint[] NOT NULL DEFAULT '{}' CHECK (weekdays <@ ARRAY[0,1,2,3,4,5,6]::smallint[]),
  month_days smallint[] NOT NULL DEFAULT '{}' CHECK (month_days <@ ARRAY[0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30,31]::smallint[]),
  interval_n integer NOT NULL DEFAULT 1 CHECK (interval_n BETWEEN 1 AND 365),
  start_date date NOT NULL,
  end_date date,
  due_time time,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date IS NULL OR end_date >= start_date),
  CHECK (client_pipeline_id IS NULL OR department_pipeline_id IS NULL),
  CHECK (kind NOT IN ('weekly','every_n_weeks') OR cardinality(weekdays) > 0),
  CHECK (kind <> 'monthly' OR cardinality(month_days) > 0)
);
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='manual_tasks_recurrence_fk') THEN
    ALTER TABLE public.manual_tasks ADD CONSTRAINT manual_tasks_recurrence_fk FOREIGN KEY (recurrence_id) REFERENCES public.manual_task_recurrences(id);
  END IF;
END $c$;
CREATE UNIQUE INDEX IF NOT EXISTS manual_tasks_one_per_recurrence_day ON public.manual_tasks(recurrence_id, due_date) WHERE recurrence_id IS NOT NULL;

-- ───────────────────────── 5. Checklist, files, reminders, templates ─────────────────────────
CREATE TABLE IF NOT EXISTS public.manual_task_checklist_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL REFERENCES public.manual_tasks(id) ON DELETE CASCADE,
  label text NOT NULL CHECK (btrim(label) <> ''),
  sort integer NOT NULL DEFAULT 0,
  done boolean NOT NULL DEFAULT false,
  done_by uuid REFERENCES public.profiles(id),
  done_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS manual_task_checklist_task_idx ON public.manual_task_checklist_items(task_id, sort);

CREATE TABLE IF NOT EXISTS public.manual_task_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL REFERENCES public.manual_tasks(id) ON DELETE CASCADE,
  path text NOT NULL UNIQUE,
  file_name text NOT NULL,
  kind text NOT NULL DEFAULT 'file' CHECK (kind IN ('file','voice','proof')),
  mime text,
  size_bytes integer CHECK (size_bytes IS NULL OR size_bytes BETWEEN 0 AND 10485760),
  uploaded_by uuid NOT NULL REFERENCES public.profiles(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (split_part(path, '/', 1) = task_id::text)
);
CREATE INDEX IF NOT EXISTS manual_task_files_task_idx ON public.manual_task_files(task_id);

CREATE TABLE IF NOT EXISTS public.manual_task_reminders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL REFERENCES public.manual_tasks(id) ON DELETE CASCADE,
  offset_minutes integer NOT NULL CHECK (offset_minutes BETWEEN -43200 AND 43200), -- negative = before due, positive = after
  channel text NOT NULL DEFAULT 'app' CHECK (channel IN ('app','email')),
  created_by uuid REFERENCES public.profiles(id),
  sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS manual_task_reminders_unsent_idx ON public.manual_task_reminders(task_id) WHERE sent_at IS NULL;

CREATE TABLE IF NOT EXISTS public.manual_task_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL CHECK (btrim(title) <> ''),
  description text,
  checklist text[] NOT NULL DEFAULT '{}',
  priority text NOT NULL DEFAULT 'medium' CHECK (priority IN ('low','medium','high')),
  category text,
  tags text[] NOT NULL DEFAULT '{}',
  shared boolean NOT NULL DEFAULT true,
  created_by uuid NOT NULL REFERENCES public.profiles(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

REVOKE ALL ON public.manual_task_recurrences, public.manual_task_checklist_items, public.manual_task_files,
  public.manual_task_reminders, public.manual_task_templates FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.manual_task_recurrences, public.manual_task_checklist_items,
  public.manual_task_files, public.manual_task_reminders, public.manual_task_templates TO authenticated;
GRANT ALL ON public.manual_task_recurrences, public.manual_task_checklist_items, public.manual_task_files,
  public.manual_task_reminders, public.manual_task_templates TO service_role;
ALTER TABLE public.manual_task_recurrences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.manual_task_checklist_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.manual_task_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.manual_task_reminders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.manual_task_templates ENABLE ROW LEVEL SECURITY;

-- ───────────────────────── 6. Helpers ─────────────────────────
CREATE OR REPLACE FUNCTION public.manual_task_manage_id(_task uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce((SELECT public.manual_task_can_manage(t.client_pipeline_id, t.department_pipeline_id, t.assigned_by)
                   FROM public.manual_tasks t WHERE t.id = _task), false);
$$;
CREATE OR REPLACE FUNCTION public.manual_task_is_assignee(_task uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.manual_tasks t WHERE t.id = _task AND t.assignee_id = auth.uid());
$$;
-- People rule shared by tasks and recurring rules.
CREATE OR REPLACE FUNCTION public.manual_task_people_ok(_cp uuid, _assignee uuid, _subs uuid[])
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF _cp IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM client_pipelines cp
      JOIN client_staff_assignments a ON a.client_id=cp.client_id AND a.pipeline_id=cp.pipeline_id
      JOIN profiles p ON p.id=a.user_id AND p.status='active'
      WHERE cp.id=_cp AND a.user_id=_assignee AND NOT a.excluded
    ) THEN RETURN 'Choose an active person assigned to this client pipeline'; END IF;
    IF EXISTS (SELECT 1 FROM unnest(_subs) x WHERE NOT EXISTS (
      SELECT 1 FROM client_pipelines cp
      JOIN client_staff_assignments a ON a.client_id=cp.client_id AND a.pipeline_id=cp.pipeline_id
      JOIN profiles p ON p.id=a.user_id AND p.status='active'
      WHERE cp.id=_cp AND a.user_id=x AND NOT a.excluded)) THEN
      RETURN 'Subscribers must be active people assigned to this client pipeline'; END IF;
  ELSE
    IF NOT public.is_active_internal_staff(_assignee) THEN RETURN 'Choose an active team member'; END IF;
    IF EXISTS (SELECT 1 FROM unnest(_subs) x WHERE NOT public.is_active_internal_staff(x)) THEN
      RETURN 'People kept in the loop must be active team members'; END IF;
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.manual_task_manage_id(uuid), public.manual_task_is_assignee(uuid),
  public.manual_task_people_ok(uuid, uuid, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.manual_task_manage_id(uuid), public.manual_task_is_assignee(uuid),
  public.manual_task_people_ok(uuid, uuid, uuid[]) TO authenticated, service_role;

-- ───────────────────────── 7. manual_tasks read policy: + reporting manager ─────────────────────────
DROP POLICY IF EXISTS manual_tasks_read ON public.manual_tasks;
CREATE POLICY manual_tasks_read ON public.manual_tasks FOR SELECT TO authenticated
  USING (
    NOT public.has_role(auth.uid(), 'client') AND (
      assignee_id = auth.uid() OR assigned_by = auth.uid() OR auth.uid() = ANY (subscriber_ids)
      OR public.is_manager(auth.uid())
      OR public.reports_to(auth.uid(), assignee_id)
      OR (client_pipeline_id IS NOT NULL AND public.activity_can_head(client_pipeline_id))
      OR (client_pipeline_id IS NULL AND department_pipeline_id IS NOT NULL AND public.is_pipeline_head(auth.uid(), department_pipeline_id))
    )
    AND (client_pipeline_id IS NULL OR public.activity_can_read(client_pipeline_id)
         OR assignee_id = auth.uid() OR assigned_by = auth.uid() OR auth.uid() = ANY (subscriber_ids)
         OR public.reports_to(auth.uid(), assignee_id))
  );

-- ───────────────────────── 8. Validate trigger (rules 4, 7) ─────────────────────────
CREATE OR REPLACE FUNCTION public.manual_task_validate()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE
  problem text;
  parent public.manual_tasks;
  remark text := nullif(btrim(coalesce(current_setting('north_star.task_remark', true), '')), '');
  system_run boolean := auth.uid() IS NULL;
BEGIN
  IF TG_OP='UPDATE' AND NOT system_run AND NOT public.manual_task_can_manage(OLD.client_pipeline_id, OLD.department_pipeline_id, OLD.assigned_by) THEN
    IF OLD.assignee_id<>auth.uid()
       OR (to_jsonb(NEW)-ARRAY['status','completion_note','completed_at','completed_by','updated_at'])
          IS DISTINCT FROM
          (to_jsonb(OLD)-ARRAY['status','completion_note','completed_at','completed_by','updated_at']) THEN
      RAISE EXCEPTION 'Only the assigner, the head or management can edit task details';
    END IF;
  END IF;

  IF TG_OP='UPDATE' AND NEW.assigned_by IS DISTINCT FROM OLD.assigned_by THEN
    RAISE EXCEPTION 'The assigner of a task cannot be changed';
  END IF;
  IF TG_OP='UPDATE' AND (NEW.parent_task_id IS DISTINCT FROM OLD.parent_task_id OR NEW.recurrence_id IS DISTINCT FROM OLD.recurrence_id) THEN
    RAISE EXCEPTION 'A task cannot be moved to another parent or recurring rule';
  END IF;

  -- Subtasks: one level, under a one-time task; they inherit the hotel / department.
  IF TG_OP='INSERT' AND NEW.parent_task_id IS NOT NULL THEN
    SELECT * INTO parent FROM public.manual_tasks WHERE id = NEW.parent_task_id;
    IF parent.id IS NULL THEN RAISE EXCEPTION 'Parent task not found'; END IF;
    IF parent.parent_task_id IS NOT NULL THEN RAISE EXCEPTION 'Subtasks cannot have their own subtasks'; END IF;
    IF parent.recurrence_id IS NOT NULL THEN RAISE EXCEPTION 'Recurring tasks cannot have subtasks'; END IF;
    IF parent.status IN ('done','cancelled') THEN RAISE EXCEPTION 'The parent task is already closed'; END IF;
    IF NOT system_run AND parent.assignee_id <> auth.uid()
       AND NOT public.manual_task_can_manage(parent.client_pipeline_id, parent.department_pipeline_id, parent.assigned_by) THEN
      RAISE EXCEPTION 'Only the parent task''s assignee or assigner can add subtasks';
    END IF;
    NEW.client_pipeline_id := parent.client_pipeline_id;
    NEW.department_pipeline_id := parent.department_pipeline_id;
  END IF;

  IF NEW.client_pipeline_id IS NOT NULL AND NEW.department_pipeline_id IS NOT NULL THEN
    RAISE EXCEPTION 'A hotel task takes its department from the hotel pipeline';
  END IF;

  IF TG_OP='INSERT'
     OR NEW.client_pipeline_id IS DISTINCT FROM OLD.client_pipeline_id
     OR NEW.assignee_id IS DISTINCT FROM OLD.assignee_id
     OR NEW.subscriber_ids IS DISTINCT FROM OLD.subscriber_ids THEN
    problem := public.manual_task_people_ok(NEW.client_pipeline_id, NEW.assignee_id, array_remove(NEW.subscriber_ids, NEW.assigned_by));
    IF problem IS NOT NULL THEN RAISE EXCEPTION '%', problem; END IF;
  END IF;

  NEW.subscriber_ids := array_remove(NEW.subscriber_ids, NEW.assigned_by);

  IF TG_OP='INSERT' THEN
    NEW.reopened_count := 0;
    NEW.updated_at := now();
    NEW.completed_at := CASE WHEN NEW.status='done' THEN now() ELSE NULL END;
    NEW.completed_by := CASE WHEN NEW.status='done' THEN auth.uid() ELSE NULL END;
    RETURN NEW;
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    -- Rule 4: a remark on every status change (set through manual_task_set_status).
    IF NOT system_run AND remark IS NULL THEN
      RAISE EXCEPTION 'Add a remark to change the status';
    END IF;
    IF remark IS NOT NULL THEN NEW.completion_note := remark; END IF;
    -- Reopen: only the assigner / head / management.
    IF OLD.status IN ('done','cancelled') THEN
      IF NOT system_run AND NOT public.manual_task_can_manage(OLD.client_pipeline_id, OLD.department_pipeline_id, OLD.assigned_by) THEN
        RAISE EXCEPTION 'Only the assigner, the head or management can reopen a task';
      END IF;
      NEW.reopened_count := OLD.reopened_count + 1;
    END IF;
    -- Cancelling is a management decision, not the assignee's.
    IF NEW.status = 'cancelled' AND NOT system_run
       AND NOT public.manual_task_can_manage(OLD.client_pipeline_id, OLD.department_pipeline_id, OLD.assigned_by) THEN
      RAISE EXCEPTION 'Only the assigner, the head or management can cancel a task';
    END IF;
    IF NEW.status = 'done' THEN
      IF EXISTS (SELECT 1 FROM public.manual_task_checklist_items c WHERE c.task_id = NEW.id AND NOT c.done) THEN
        RAISE EXCEPTION 'Tick every checklist item before completing';
      END IF;
      IF EXISTS (SELECT 1 FROM public.manual_tasks s WHERE s.parent_task_id = NEW.id AND s.status NOT IN ('done','cancelled')) THEN
        RAISE EXCEPTION 'Finish every subtask before completing';
      END IF;
      IF NEW.requires_photo AND NOT EXISTS (SELECT 1 FROM public.manual_task_files f WHERE f.task_id = NEW.id AND f.kind = 'proof') THEN
        RAISE EXCEPTION 'Upload a photo as proof before completing';
      END IF;
    END IF;
  ELSE
    NEW.reopened_count := OLD.reopened_count;
  END IF;

  IF NEW.status='done' AND OLD.status<>'done' THEN
    NEW.completed_at := now(); NEW.completed_by := auth.uid();
  ELSIF NEW.status<>'done' THEN
    NEW.completed_at := NULL; NEW.completed_by := NULL;
  ELSE
    NEW.completed_at := OLD.completed_at; NEW.completed_by := OLD.completed_by;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.manual_task_validate() FROM PUBLIC, anon, authenticated;

-- Status change with its remark (the only way the app moves status).
CREATE OR REPLACE FUNCTION public.manual_task_set_status(_task uuid, _status text, _remark text)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE n int;
BEGIN
  IF coalesce(btrim(_remark), '') = '' THEN RAISE EXCEPTION 'Add a remark to change the status'; END IF;
  IF _status NOT IN ('not_started','in_progress','waiting','done','cancelled') THEN RAISE EXCEPTION 'Unknown status'; END IF;
  PERFORM set_config('north_star.task_remark', left(btrim(_remark), 2000), true);
  UPDATE public.manual_tasks SET status = _status WHERE id = _task AND status IS DISTINCT FROM _status;
  GET DIAGNOSTICS n = ROW_COUNT;
  PERFORM set_config('north_star.task_remark', '', true);
  IF n = 0 AND NOT EXISTS (SELECT 1 FROM public.manual_tasks WHERE id = _task) THEN
    RAISE EXCEPTION 'Task not found or not yours to change';
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.manual_task_set_status(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.manual_task_set_status(uuid, text, text) TO authenticated;

-- ───────────────────────── 9. Policies for the new tables ─────────────────────────
-- Checklist: visible with the task; assigner/head/management add or remove; assignee ticks.
DROP POLICY IF EXISTS mt_checklist_read ON public.manual_task_checklist_items;
DROP POLICY IF EXISTS mt_checklist_add ON public.manual_task_checklist_items;
DROP POLICY IF EXISTS mt_checklist_tick ON public.manual_task_checklist_items;
DROP POLICY IF EXISTS mt_checklist_remove ON public.manual_task_checklist_items;
CREATE POLICY mt_checklist_read ON public.manual_task_checklist_items FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.manual_tasks t WHERE t.id = task_id));
CREATE POLICY mt_checklist_add ON public.manual_task_checklist_items FOR INSERT TO authenticated
  WITH CHECK (public.manual_task_manage_id(task_id));
CREATE POLICY mt_checklist_tick ON public.manual_task_checklist_items FOR UPDATE TO authenticated
  USING (public.manual_task_manage_id(task_id) OR public.manual_task_is_assignee(task_id))
  WITH CHECK (public.manual_task_manage_id(task_id) OR public.manual_task_is_assignee(task_id));
CREATE POLICY mt_checklist_remove ON public.manual_task_checklist_items FOR DELETE TO authenticated
  USING (public.manual_task_manage_id(task_id));

CREATE OR REPLACE FUNCTION public.manual_task_checklist_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.manual_task_manage_id(OLD.task_id)
     AND (NEW.label IS DISTINCT FROM OLD.label OR NEW.sort IS DISTINCT FROM OLD.sort OR NEW.task_id IS DISTINCT FROM OLD.task_id) THEN
    RAISE EXCEPTION 'You can only tick checklist items';
  END IF;
  IF NEW.done AND NOT OLD.done THEN NEW.done_by := auth.uid(); NEW.done_at := now();
  ELSIF NOT NEW.done THEN NEW.done_by := NULL; NEW.done_at := NULL;
  ELSE NEW.done_by := OLD.done_by; NEW.done_at := OLD.done_at; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS manual_task_checklist_guard_trigger ON public.manual_task_checklist_items;
CREATE TRIGGER manual_task_checklist_guard_trigger BEFORE UPDATE ON public.manual_task_checklist_items
  FOR EACH ROW EXECUTE FUNCTION public.manual_task_checklist_guard();

-- Files: visible with the task; assignee / assigner / head / management upload; uploader removes.
DROP POLICY IF EXISTS mt_files_read ON public.manual_task_files;
DROP POLICY IF EXISTS mt_files_add ON public.manual_task_files;
DROP POLICY IF EXISTS mt_files_remove ON public.manual_task_files;
CREATE POLICY mt_files_read ON public.manual_task_files FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.manual_tasks t WHERE t.id = task_id));
CREATE POLICY mt_files_add ON public.manual_task_files FOR INSERT TO authenticated
  WITH CHECK (uploaded_by = auth.uid() AND (public.manual_task_is_assignee(task_id) OR public.manual_task_manage_id(task_id)));
CREATE POLICY mt_files_remove ON public.manual_task_files FOR DELETE TO authenticated
  USING (uploaded_by = auth.uid() OR public.manual_task_manage_id(task_id));

-- Reminders: assigner/head/management set them; everyone who sees the task sees them. ≤5 per task.
DROP POLICY IF EXISTS mt_reminders_read ON public.manual_task_reminders;
DROP POLICY IF EXISTS mt_reminders_write ON public.manual_task_reminders;
CREATE POLICY mt_reminders_read ON public.manual_task_reminders FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.manual_tasks t WHERE t.id = task_id));
CREATE POLICY mt_reminders_write ON public.manual_task_reminders FOR ALL TO authenticated
  USING (public.manual_task_manage_id(task_id))
  WITH CHECK (public.manual_task_manage_id(task_id));
CREATE OR REPLACE FUNCTION public.manual_task_reminder_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF (SELECT count(*) FROM public.manual_task_reminders r WHERE r.task_id = NEW.task_id AND r.id <> NEW.id) >= 5 THEN
    RAISE EXCEPTION 'A task can have at most 5 reminders';
  END IF;
  IF TG_OP = 'INSERT' THEN NEW.created_by := auth.uid(); NEW.sent_at := NULL;
  ELSIF NEW.offset_minutes IS DISTINCT FROM OLD.offset_minutes THEN NEW.sent_at := NULL; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS manual_task_reminder_guard_trigger ON public.manual_task_reminders;
CREATE TRIGGER manual_task_reminder_guard_trigger BEFORE INSERT OR UPDATE ON public.manual_task_reminders
  FOR EACH ROW EXECUTE FUNCTION public.manual_task_reminder_guard();

-- Templates: staff read shared ones and their own; creator or management edits.
DROP POLICY IF EXISTS mt_templates_read ON public.manual_task_templates;
DROP POLICY IF EXISTS mt_templates_add ON public.manual_task_templates;
DROP POLICY IF EXISTS mt_templates_edit ON public.manual_task_templates;
DROP POLICY IF EXISTS mt_templates_remove ON public.manual_task_templates;
CREATE POLICY mt_templates_read ON public.manual_task_templates FOR SELECT TO authenticated
  USING (public.is_active_internal_staff(auth.uid()) AND (shared OR created_by = auth.uid() OR public.is_manager(auth.uid())));
CREATE POLICY mt_templates_add ON public.manual_task_templates FOR INSERT TO authenticated
  WITH CHECK (created_by = auth.uid() AND public.is_active_internal_staff(auth.uid()));
CREATE POLICY mt_templates_edit ON public.manual_task_templates FOR UPDATE TO authenticated
  USING (created_by = auth.uid() OR public.is_manager(auth.uid()))
  WITH CHECK (created_by = auth.uid() OR public.is_manager(auth.uid()));
CREATE POLICY mt_templates_remove ON public.manual_task_templates FOR DELETE TO authenticated
  USING (created_by = auth.uid() OR public.is_manager(auth.uid()));

-- Recurring rules: like tasks — anyone on the team creates; assigner/head/management edits.
DROP POLICY IF EXISTS mt_recur_read ON public.manual_task_recurrences;
DROP POLICY IF EXISTS mt_recur_add ON public.manual_task_recurrences;
DROP POLICY IF EXISTS mt_recur_edit ON public.manual_task_recurrences;
CREATE POLICY mt_recur_read ON public.manual_task_recurrences FOR SELECT TO authenticated
  USING (NOT public.has_role(auth.uid(), 'client') AND (
    assignee_id = auth.uid() OR assigned_by = auth.uid() OR auth.uid() = ANY (subscriber_ids)
    OR public.is_manager(auth.uid()) OR public.reports_to(auth.uid(), assignee_id)
    OR (client_pipeline_id IS NOT NULL AND public.activity_can_head(client_pipeline_id))
    OR (department_pipeline_id IS NOT NULL AND public.is_pipeline_head(auth.uid(), department_pipeline_id))));
CREATE POLICY mt_recur_add ON public.manual_task_recurrences FOR INSERT TO authenticated
  WITH CHECK (assigned_by = auth.uid() AND public.is_active_internal_staff(auth.uid())
    AND (client_pipeline_id IS NULL OR public.activity_can_read(client_pipeline_id)));
CREATE POLICY mt_recur_edit ON public.manual_task_recurrences FOR UPDATE TO authenticated
  USING (public.manual_task_can_manage(client_pipeline_id, department_pipeline_id, assigned_by))
  WITH CHECK (public.manual_task_can_manage(client_pipeline_id, department_pipeline_id, assigned_by));

CREATE OR REPLACE FUNCTION public.manual_task_recurrence_validate()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE problem text;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.assigned_by IS DISTINCT FROM OLD.assigned_by THEN
    RAISE EXCEPTION 'The assigner of a recurring task cannot be changed';
  END IF;
  NEW.subscriber_ids := array_remove(NEW.subscriber_ids, NEW.assigned_by);
  problem := public.manual_task_people_ok(NEW.client_pipeline_id, NEW.assignee_id, NEW.subscriber_ids);
  IF problem IS NOT NULL THEN RAISE EXCEPTION '%', problem; END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS manual_task_recurrence_validate_trigger ON public.manual_task_recurrences;
CREATE TRIGGER manual_task_recurrence_validate_trigger BEFORE INSERT OR UPDATE ON public.manual_task_recurrences
  FOR EACH ROW EXECUTE FUNCTION public.manual_task_recurrence_validate();

-- ───────────────────────── 10. Recurrence generator (idempotent, IST) ─────────────────────────
CREATE OR REPLACE FUNCTION public.manual_task_recurs_on(r public.manual_task_recurrences, _d date)
RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
  SELECT _d >= r.start_date AND (r.end_date IS NULL OR _d <= r.end_date) AND CASE r.kind
    WHEN 'daily' THEN true
    WHEN 'weekly' THEN extract(dow FROM _d)::smallint = ANY (r.weekdays)
    WHEN 'monthly' THEN extract(day FROM _d)::smallint = ANY (r.month_days)
      OR ((_d + 1) = date_trunc('month', _d + 1)::date        -- last day of the month:
          AND (0 = ANY (r.month_days) OR EXISTS (SELECT 1 FROM unnest(r.month_days) m WHERE m > extract(day FROM _d))))
    WHEN 'yearly' THEN extract(month FROM _d) = extract(month FROM r.start_date)
      AND (extract(day FROM _d) = extract(day FROM r.start_date)
           OR ((_d + 1) = date_trunc('month', _d + 1)::date AND extract(day FROM r.start_date) > extract(day FROM _d)))
    WHEN 'every_n_days' THEN (_d - r.start_date) % r.interval_n = 0
    WHEN 'every_n_weeks' THEN extract(dow FROM _d)::smallint = ANY (r.weekdays)
      AND (((_d - extract(dow FROM _d)::int) - (r.start_date - extract(dow FROM r.start_date)::int)) / 7) % r.interval_n = 0
    WHEN 'every_n_months' THEN ((extract(year FROM _d) - extract(year FROM r.start_date)) * 12
        + extract(month FROM _d) - extract(month FROM r.start_date))::int % r.interval_n = 0
      AND (extract(day FROM _d) = extract(day FROM r.start_date)
           OR ((_d + 1) = date_trunc('month', _d + 1)::date AND extract(day FROM r.start_date) > extract(day FROM _d)))
    ELSE false END;
$$;

CREATE OR REPLACE FUNCTION public.generate_manual_task_occurrences(_on date DEFAULT ((now() AT TIME ZONE 'Asia/Kolkata')::date), _rule uuid DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.manual_task_recurrences; new_id uuid; n int := 0;
BEGIN
  FOR r IN SELECT * FROM public.manual_task_recurrences x
           WHERE x.active AND (_rule IS NULL OR x.id = _rule) LOOP
    CONTINUE WHEN NOT public.manual_task_recurs_on(r, _on);
    CONTINUE WHEN r.kind = 'daily' AND public.is_off_day(r.assignee_id, _on);
    CONTINUE WHEN NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = r.assignee_id AND p.status = 'active');
    BEGIN
      INSERT INTO public.manual_tasks(title, description, client_pipeline_id, department_pipeline_id, assignee_id, assigned_by,
        subscriber_ids, due_date, due_time, frequency, category, priority, tags, requires_photo, recurrence_id)
      VALUES (r.title, r.description, r.client_pipeline_id, r.department_pipeline_id, r.assignee_id, r.assigned_by,
        r.subscriber_ids, _on, r.due_time, initcap(replace(r.kind, '_', ' ')), r.category, r.priority, r.tags, r.requires_photo, r.id)
      ON CONFLICT (recurrence_id, due_date) WHERE recurrence_id IS NOT NULL DO NOTHING
      RETURNING id INTO new_id;
    EXCEPTION WHEN raise_exception THEN new_id := NULL; -- e.g. assignee no longer on the hotel: skip, keep running
    END;
    IF new_id IS NOT NULL THEN
      INSERT INTO public.manual_task_checklist_items(task_id, label, sort)
      SELECT new_id, l.label, l.ord::int FROM unnest(r.checklist) WITH ORDINALITY l(label, ord) WHERE btrim(l.label) <> '';
      n := n + 1;
    END IF;
  END LOOP;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.generate_manual_task_occurrences(date, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.generate_manual_task_occurrences(date, uuid) TO service_role;

-- A new or re-activated rule creates today's task straight away.
CREATE OR REPLACE FUNCTION public.manual_task_recurrence_kickoff()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.active THEN PERFORM public.generate_manual_task_occurrences((now() AT TIME ZONE 'Asia/Kolkata')::date, NEW.id); END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS manual_task_recurrence_kickoff_trigger ON public.manual_task_recurrences;
CREATE TRIGGER manual_task_recurrence_kickoff_trigger AFTER INSERT OR UPDATE OF active, kind, weekdays, month_days, interval_n, start_date, end_date
  ON public.manual_task_recurrences FOR EACH ROW EXECUTE FUNCTION public.manual_task_recurrence_kickoff();

-- ───────────────────────── 11. Event notifications (rule 5) ─────────────────────────
CREATE OR REPLACE FUNCTION public.manual_task_notify()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE who uuid[]; t text; b text; labels jsonb := '{"not_started":"Not started","in_progress":"In progress","waiting":"Waiting","done":"Done","cancelled":"Cancelled"}';
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.recurrence_id IS NOT NULL THEN RETURN NULL; END IF; -- daily KRAs: reminders/digest instead of a ping per copy
    who := array_append(NEW.subscriber_ids, NEW.assignee_id);
    t := 'New task: ' || NEW.title; b := 'Due ' || to_char(NEW.due_date, 'DD Mon YYYY');
  ELSIF NEW.status IS DISTINCT FROM OLD.status THEN
    who := array_cat(NEW.subscriber_ids, ARRAY[NEW.assignee_id, NEW.assigned_by]);
    t := NEW.title || ' · ' || coalesce(labels->>NEW.status, NEW.status); b := NEW.completion_note;
  ELSIF NEW.assignee_id IS DISTINCT FROM OLD.assignee_id OR NEW.due_date IS DISTINCT FROM OLD.due_date
        OR NEW.title IS DISTINCT FROM OLD.title OR NEW.description IS DISTINCT FROM OLD.description THEN
    who := array_cat(NEW.subscriber_ids, ARRAY[NEW.assignee_id, NEW.assigned_by, OLD.assignee_id]);
    t := 'Task updated: ' || NEW.title; b := 'Due ' || to_char(NEW.due_date, 'DD Mon YYYY');
  ELSE
    RETURN NULL;
  END IF;
  INSERT INTO public.notifications(user_id, title, body, link, kind)
  SELECT DISTINCT u, left(t, 200), b, '/tasks?task=' || NEW.id, 'manual_task'
  FROM unnest(who) u JOIN public.profiles p ON p.id = u AND p.status = 'active'
  WHERE u IS DISTINCT FROM auth.uid();
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS manual_task_notify_trigger ON public.manual_tasks;
CREATE TRIGGER manual_task_notify_trigger AFTER INSERT OR UPDATE ON public.manual_tasks
  FOR EACH ROW EXECUTE FUNCTION public.manual_task_notify();

-- ───────────────────────── 12. Reminder sender (every 15 min; skips week-offs/holidays) ─────────────────────────
CREATE OR REPLACE FUNCTION public.send_manual_task_reminders(_at timestamptz DEFAULT now())
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r record; n int := 0; local_day date := (_at AT TIME ZONE 'Asia/Kolkata')::date;
BEGIN
  FOR r IN
    SELECT m.id, m.channel, m.offset_minutes, t.id task_id, t.title, t.assignee_id, t.due_date, p.email
    FROM public.manual_task_reminders m
    JOIN public.manual_tasks t ON t.id = m.task_id AND t.status NOT IN ('done','cancelled')
    JOIN public.profiles p ON p.id = t.assignee_id AND p.status = 'active'
    WHERE m.sent_at IS NULL
      AND ((t.due_date + coalesce(t.due_time, time '10:00')) AT TIME ZONE 'Asia/Kolkata') + make_interval(mins => m.offset_minutes) <= _at
    FOR UPDATE OF m SKIP LOCKED
  LOOP
    CONTINUE WHEN public.is_off_day(r.assignee_id, local_day);
    INSERT INTO public.notifications(user_id, title, body, link, kind)
    VALUES (r.assignee_id, 'Reminder: ' || left(r.title, 180),
            CASE WHEN r.offset_minutes < 0 THEN 'Due ' ELSE 'Was due ' END || to_char(r.due_date, 'DD Mon YYYY'),
            '/tasks?task=' || r.task_id, 'manual_task_reminder');
    IF r.channel = 'email' AND r.email IS NOT NULL THEN
      INSERT INTO public.staff_digest_outbox(user_id, slot_at, to_address, subject, body, items, held)
      VALUES (r.assignee_id, clock_timestamp(), r.email, 'Task reminder · ' || left(r.title, 150),
              r.title || E'\nDue ' || to_char(r.due_date, 'DD Mon YYYY'),
              jsonb_build_array(jsonb_build_object('kind','task','id',r.task_id,'name',r.title,'due',r.due_date,'link','/tasks?task='||r.task_id)), true)
      ON CONFLICT (user_id, slot_at) DO NOTHING;
    END IF;
    UPDATE public.manual_task_reminders SET sent_at = _at WHERE id = r.id;
    n := n + 1;
  END LOOP;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.send_manual_task_reminders(timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.send_manual_task_reminders(timestamptz) TO service_role;

-- ───────────────────────── 13. Digest: + manual tasks ─────────────────────────
-- Same item shape as task_digest_items (section overdue / today / upcoming = next 2 working days).
CREATE OR REPLACE FUNCTION public.manual_task_digest_items(_on date)
RETURNS TABLE(user_id uuid, item jsonb) LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  WITH horizon AS (
    SELECT max(d)::date AS last_day FROM (
      SELECT d FROM generate_series(_on + 1, _on + 10, interval '1 day') g(d)
      WHERE extract(isodow FROM d) <> 7 AND NOT EXISTS (SELECT 1 FROM public.activity_holidays h WHERE h.day = d::date)
      ORDER BY d LIMIT 2) w
  )
  SELECT t.assignee_id, jsonb_build_object('kind','task','id',t.id,'name',t.title,
    'hotel', coalesce(c.hotel_name, 'Internal'), 'due', t.due_date, 'link', '/tasks?task=' || t.id, 'backup', false,
    'section', CASE WHEN t.due_date < _on THEN 'overdue' WHEN t.due_date = _on THEN 'today' ELSE 'upcoming' END,
    'days_overdue', greatest(_on - t.due_date, 0))
  FROM public.manual_tasks t
  LEFT JOIN public.client_pipelines cp ON cp.id = t.client_pipeline_id
  LEFT JOIN public.clients c ON c.id = cp.client_id
  CROSS JOIN horizon
  WHERE t.status NOT IN ('done','cancelled') AND t.due_date <= coalesce(horizon.last_day, _on + 2);
$$;
REVOKE ALL ON FUNCTION public.manual_task_digest_items(date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.manual_task_digest_items(date) TO service_role;
-- task_digest_items (live-only function) is extended in 20261119091000 once its live body is captured.

-- ───────────────────────── 14. Storage: private bucket for task files ─────────────────────────
INSERT INTO storage.buckets(id, name, public, file_size_limit)
VALUES ('task-files', 'task-files', false, 10485760)
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = 10485760;
DROP POLICY IF EXISTS task_files_read ON storage.objects;
DROP POLICY IF EXISTS task_files_add ON storage.objects;
DROP POLICY IF EXISTS task_files_remove ON storage.objects;
-- Folder = task id; RLS on manual_tasks decides who can see/upload.
CREATE POLICY task_files_read ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'task-files' AND EXISTS (SELECT 1 FROM public.manual_tasks t WHERE t.id::text = (storage.foldername(name))[1]));
CREATE POLICY task_files_add ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'task-files' AND EXISTS (SELECT 1 FROM public.manual_tasks t WHERE t.id::text = (storage.foldername(name))[1]
    AND (t.assignee_id = auth.uid() OR public.manual_task_can_manage(t.client_pipeline_id, t.department_pipeline_id, t.assigned_by))));
CREATE POLICY task_files_remove ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'task-files' AND owner = auth.uid());

-- ───────────────────────── 15. Schedules ─────────────────────────
DO $s$ BEGIN
  PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname IN ('north-star-manual-task-recurrences','north-star-manual-task-reminders');
  PERFORM cron.schedule('north-star-manual-task-recurrences', '5 19 * * *', 'SELECT public.generate_manual_task_occurrences(((now() AT TIME ZONE ''Asia/Kolkata'') + interval ''1 hour'')::date);');
  PERFORM cron.schedule('north-star-manual-task-reminders', '*/15 * * * *', 'SELECT public.send_manual_task_reminders();');
EXCEPTION WHEN undefined_table OR invalid_schema_name OR undefined_function THEN
  RAISE NOTICE 'pg_cron not available here; schedules skipped';
END $s$;

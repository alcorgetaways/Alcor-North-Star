-- Task Delegation points 1+2 (owner decision 19 Nov 2026):
--   1. Any active staff member can assign a task to any active staff member.
--   2. A task may be internal (no hotel). Internal tasks are visible to the assignee,
--      assigner, in-loop people, admin/management and the head of the task's department.
-- Hotel-linked tasks keep today's rules: assignee and in-loop people must be assigned to
-- that hotel pipeline, and only people who can read that hotel pipeline see the task.
-- Impact (checked in code + live DB 19 Nov): only manual_tasks / manual_task_history and
-- src/components/ManualTasks.tsx use these tables; no view, digest, scorecard, report or
-- overdue badge reads them. The 4 existing rows are hotel-linked and remain valid.

ALTER TABLE public.manual_tasks
  ALTER COLUMN client_pipeline_id DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS department_pipeline_id uuid REFERENCES public.pipelines(id);

DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='manual_tasks_department_only_internal') THEN
    ALTER TABLE public.manual_tasks
      ADD CONSTRAINT manual_tasks_department_only_internal
      CHECK (client_pipeline_id IS NULL OR department_pipeline_id IS NULL);
  END IF;
END $c$;

CREATE INDEX IF NOT EXISTS manual_tasks_assigned_by_idx ON public.manual_tasks(assigned_by, due_date);
CREATE INDEX IF NOT EXISTS manual_tasks_department_idx ON public.manual_tasks(department_pipeline_id) WHERE department_pipeline_id IS NOT NULL;

-- Active internal staff = same rule as src/lib/staff.ts fetchActiveStaff():
-- active profile, not linked to a hotel client, holds at least one non-client role.
CREATE OR REPLACE FUNCTION public.is_active_internal_staff(_user uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = _user AND p.status = 'active' AND p.client_id IS NULL
      AND EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = p.id AND r.role <> 'client')
  );
$$;
REVOKE ALL ON FUNCTION public.is_active_internal_staff(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_active_internal_staff(uuid) TO authenticated, service_role;

-- Can the current user manage (edit details of) this task?
CREATE OR REPLACE FUNCTION public.manual_task_can_manage(_cp uuid, _dept uuid, _assigned_by uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT auth.uid() IS NOT NULL AND NOT public.has_role(auth.uid(), 'client') AND (
    public.is_manager(auth.uid())
    OR _assigned_by = auth.uid()
    OR (_cp IS NOT NULL AND public.activity_can_head(_cp))
    OR (_cp IS NULL AND _dept IS NOT NULL AND public.is_pipeline_head(auth.uid(), _dept))
  );
$$;
REVOKE ALL ON FUNCTION public.manual_task_can_manage(uuid, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.manual_task_can_manage(uuid, uuid, uuid) TO authenticated, service_role;

DROP POLICY IF EXISTS manual_tasks_read ON public.manual_tasks;
DROP POLICY IF EXISTS manual_tasks_create ON public.manual_tasks;
DROP POLICY IF EXISTS manual_tasks_update ON public.manual_tasks;

CREATE POLICY manual_tasks_read ON public.manual_tasks FOR SELECT TO authenticated
  USING (
    NOT public.has_role(auth.uid(), 'client') AND (
      (client_pipeline_id IS NOT NULL AND public.activity_can_read(client_pipeline_id)
        AND (public.is_manager(auth.uid()) OR public.activity_can_head(client_pipeline_id)
          OR assignee_id = auth.uid() OR assigned_by = auth.uid() OR auth.uid() = ANY (subscriber_ids)))
      OR
      (client_pipeline_id IS NULL
        AND (public.is_manager(auth.uid())
          OR assignee_id = auth.uid() OR assigned_by = auth.uid() OR auth.uid() = ANY (subscriber_ids)
          OR (department_pipeline_id IS NOT NULL AND public.is_pipeline_head(auth.uid(), department_pipeline_id))))
    )
  );

CREATE POLICY manual_tasks_create ON public.manual_tasks FOR INSERT TO authenticated
  WITH CHECK (
    assigned_by = auth.uid()
    AND public.is_active_internal_staff(auth.uid())
    AND (client_pipeline_id IS NULL OR public.activity_can_read(client_pipeline_id))
  );

CREATE POLICY manual_tasks_update ON public.manual_tasks FOR UPDATE TO authenticated
  USING (
    NOT public.has_role(auth.uid(), 'client')
    AND (client_pipeline_id IS NULL OR public.activity_can_read(client_pipeline_id))
    AND (assignee_id = auth.uid() OR public.manual_task_can_manage(client_pipeline_id, department_pipeline_id, assigned_by))
  )
  WITH CHECK (
    NOT public.has_role(auth.uid(), 'client')
    AND (client_pipeline_id IS NULL OR public.activity_can_read(client_pipeline_id))
    AND (assignee_id = auth.uid() OR public.manual_task_can_manage(client_pipeline_id, department_pipeline_id, assigned_by))
  );

CREATE OR REPLACE FUNCTION public.manual_task_validate()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE
  bad_person boolean;
BEGIN
  -- Only managers, the assigner or the relevant head may change task details;
  -- the assignee may only move status / completion fields.
  IF TG_OP='UPDATE' AND NOT public.manual_task_can_manage(OLD.client_pipeline_id, OLD.department_pipeline_id, OLD.assigned_by) THEN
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

  IF NEW.client_pipeline_id IS NOT NULL AND NEW.department_pipeline_id IS NOT NULL THEN
    RAISE EXCEPTION 'A hotel task takes its department from the hotel pipeline';
  END IF;

  IF TG_OP='INSERT'
     OR NEW.client_pipeline_id IS DISTINCT FROM OLD.client_pipeline_id
     OR NEW.assignee_id IS DISTINCT FROM OLD.assignee_id
     OR NEW.subscriber_ids IS DISTINCT FROM OLD.subscriber_ids THEN
    IF NEW.client_pipeline_id IS NOT NULL THEN
      -- Hotel task: unchanged rule — people must be assigned to this hotel pipeline.
      IF NOT EXISTS (
        SELECT 1 FROM public.client_pipelines cp
        JOIN public.client_staff_assignments a ON a.client_id=cp.client_id AND a.pipeline_id=cp.pipeline_id
        JOIN public.profiles p ON p.id=a.user_id AND p.status='active'
        WHERE cp.id=NEW.client_pipeline_id AND a.user_id=NEW.assignee_id AND NOT a.excluded
      ) THEN RAISE EXCEPTION 'Choose an active person assigned to this client pipeline'; END IF;
      IF EXISTS (
        SELECT 1 FROM unnest(NEW.subscriber_ids) x
        WHERE NOT EXISTS (
          SELECT 1 FROM public.client_pipelines cp
          JOIN public.client_staff_assignments a ON a.client_id=cp.client_id AND a.pipeline_id=cp.pipeline_id
          JOIN public.profiles p ON p.id=a.user_id AND p.status='active'
          WHERE cp.id=NEW.client_pipeline_id AND a.user_id=x AND NOT a.excluded
        )
      ) THEN RAISE EXCEPTION 'Subscribers must be active people assigned to this client pipeline'; END IF;
    ELSE
      -- Internal task: anyone active on the internal team.
      IF NOT public.is_active_internal_staff(NEW.assignee_id) THEN
        RAISE EXCEPTION 'Choose an active team member';
      END IF;
      SELECT EXISTS (SELECT 1 FROM unnest(NEW.subscriber_ids) x WHERE NOT public.is_active_internal_staff(x)) INTO bad_person;
      IF bad_person THEN RAISE EXCEPTION 'People kept in the loop must be active team members'; END IF;
    END IF;
  END IF;

  -- The assigner is already informed; never keep them in their own loop.
  NEW.subscriber_ids := array_remove(NEW.subscriber_ids, NEW.assigned_by);

  IF TG_OP='INSERT' THEN
    NEW.updated_at := now();
    NEW.completed_at := CASE WHEN NEW.status='done' THEN now() ELSE NULL END;
    NEW.completed_by := CASE WHEN NEW.status='done' THEN auth.uid() ELSE NULL END;
    RETURN NEW;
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

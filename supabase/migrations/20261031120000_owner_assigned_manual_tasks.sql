-- Add owner-assigned, one-off tasks without changing launch or recurring tasks.
CREATE TABLE public.manual_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_pipeline_id uuid NOT NULL REFERENCES public.client_pipelines(id),
  title text NOT NULL CHECK (btrim(title) <> ''),
  description text,
  assignee_id uuid NOT NULL REFERENCES public.profiles(id),
  assigned_by uuid NOT NULL REFERENCES public.profiles(id),
  subscriber_ids uuid[] NOT NULL DEFAULT '{}',
  due_date date NOT NULL,
  end_date date,
  frequency text NOT NULL DEFAULT 'One-time' CHECK (btrim(frequency) <> ''),
  category text,
  priority text NOT NULL DEFAULT 'medium' CHECK (priority IN ('low','medium','high')),
  status text NOT NULL DEFAULT 'not_started' CHECK (status IN ('not_started','in_progress','waiting','done','cancelled')),
  completion_note text,
  completed_at timestamptz,
  completed_by uuid REFERENCES public.profiles(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date IS NULL OR end_date >= due_date)
);
CREATE INDEX manual_tasks_assignee_due_idx ON public.manual_tasks(assignee_id, due_date);
CREATE INDEX manual_tasks_pipeline_due_idx ON public.manual_tasks(client_pipeline_id, due_date);

CREATE TABLE public.manual_task_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL REFERENCES public.manual_tasks(id),
  actor_id uuid REFERENCES public.profiles(id),
  event text NOT NULL,
  before_state jsonb,
  after_state jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX manual_task_history_task_idx ON public.manual_task_history(task_id, created_at DESC);

REVOKE ALL ON public.manual_tasks, public.manual_task_history FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.manual_tasks TO authenticated;
GRANT SELECT ON public.manual_task_history TO authenticated;
GRANT ALL ON public.manual_tasks, public.manual_task_history TO service_role;
ALTER TABLE public.manual_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.manual_task_history ENABLE ROW LEVEL SECURITY;

CREATE POLICY manual_tasks_read ON public.manual_tasks FOR SELECT TO authenticated
  USING (
    NOT public.has_role(auth.uid(),'client')
    AND public.activity_can_read(client_pipeline_id)
    AND (public.is_manager(auth.uid()) OR public.activity_can_head(client_pipeline_id)
      OR assignee_id=auth.uid() OR assigned_by=auth.uid() OR auth.uid()=ANY(subscriber_ids))
  );
CREATE POLICY manual_tasks_create ON public.manual_tasks FOR INSERT TO authenticated
  WITH CHECK (
    NOT public.has_role(auth.uid(),'client') AND assigned_by=auth.uid()
    AND (public.is_manager(auth.uid()) OR public.activity_can_head(client_pipeline_id))
  );
CREATE POLICY manual_tasks_update ON public.manual_tasks FOR UPDATE TO authenticated
  USING (
    NOT public.has_role(auth.uid(),'client') AND public.activity_can_read(client_pipeline_id)
    AND (public.is_manager(auth.uid()) OR public.activity_can_head(client_pipeline_id) OR assignee_id=auth.uid())
  )
  WITH CHECK (
    NOT public.has_role(auth.uid(),'client') AND public.activity_can_read(client_pipeline_id)
    AND (public.is_manager(auth.uid()) OR public.activity_can_head(client_pipeline_id) OR assignee_id=auth.uid())
  );
CREATE POLICY manual_task_history_read ON public.manual_task_history FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.manual_tasks t WHERE t.id=task_id));

CREATE OR REPLACE FUNCTION public.manual_task_validate()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF TG_OP='UPDATE' AND NOT (public.is_manager(auth.uid()) OR public.activity_can_head(OLD.client_pipeline_id)) THEN
    IF OLD.assignee_id<>auth.uid()
       OR (to_jsonb(NEW)-ARRAY['status','completion_note','completed_at','completed_by','updated_at'])
          IS DISTINCT FROM
          (to_jsonb(OLD)-ARRAY['status','completion_note','completed_at','completed_by','updated_at']) THEN
      RAISE EXCEPTION 'Only the pipeline head or management can edit task details';
    END IF;
  END IF;

  IF TG_OP='INSERT' THEN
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
    NEW.updated_at := now();
    NEW.completed_at := CASE WHEN NEW.status='done' THEN now() ELSE NULL END;
    NEW.completed_by := CASE WHEN NEW.status='done' THEN auth.uid() ELSE NULL END;
    RETURN NEW;
  END IF;

  IF NEW.client_pipeline_id IS DISTINCT FROM OLD.client_pipeline_id OR NEW.assignee_id IS DISTINCT FROM OLD.assignee_id
     OR NEW.subscriber_ids IS DISTINCT FROM OLD.subscriber_ids THEN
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
CREATE TRIGGER manual_task_validate_trigger BEFORE INSERT OR UPDATE ON public.manual_tasks
  FOR EACH ROW EXECUTE FUNCTION public.manual_task_validate();

CREATE OR REPLACE FUNCTION public.manual_task_record_history()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    INSERT INTO public.manual_task_history(task_id,actor_id,event,after_state)
    VALUES(NEW.id,auth.uid(),'created',to_jsonb(NEW));
    RETURN NEW;
  END IF;
  INSERT INTO public.manual_task_history(task_id,actor_id,event,before_state,after_state)
  VALUES(NEW.id,auth.uid(),CASE WHEN OLD.status IS DISTINCT FROM NEW.status THEN 'status_changed' ELSE 'updated' END,to_jsonb(OLD),to_jsonb(NEW));
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.manual_task_record_history() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER manual_task_history_trigger AFTER INSERT OR UPDATE ON public.manual_tasks
  FOR EACH ROW EXECUTE FUNCTION public.manual_task_record_history();


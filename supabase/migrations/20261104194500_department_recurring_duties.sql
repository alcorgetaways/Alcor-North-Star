-- Department-wide recurring duties: unlike client staff duties, these do not
-- require a client_pipelines row and never inherit hotel/onboarding visibility.
BEGIN;

CREATE TABLE IF NOT EXISTS public.department_recurring_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pipeline_id uuid NOT NULL REFERENCES public.pipelines(id) ON DELETE CASCADE,
  owner_id uuid NOT NULL REFERENCES public.profiles(id),
  backup_id uuid REFERENCES public.profiles(id),
  title text NOT NULL CHECK (btrim(title) <> ''),
  details text,
  frequency text NOT NULL CHECK (frequency IN ('daily','weekly','monthly')),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (pipeline_id, owner_id, title)
);

CREATE TABLE IF NOT EXISTS public.department_recurring_occurrences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  template_id uuid NOT NULL REFERENCES public.department_recurring_templates(id),
  due_date date NOT NULL,
  status text NOT NULL DEFAULT 'not_started'
    CHECK (status IN ('not_started','in_progress','blocked','waiting_client','done','closed','missed_review','superseded')),
  owner_id uuid NOT NULL REFERENCES public.profiles(id),
  backup_id uuid REFERENCES public.profiles(id),
  blocker_reason text,
  evidence text,
  done_at timestamptz,
  done_by uuid REFERENCES public.profiles(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (template_id, due_date)
);
CREATE INDEX IF NOT EXISTS department_recurring_occurrences_owner_due_idx
  ON public.department_recurring_occurrences(owner_id, due_date);

CREATE TABLE IF NOT EXISTS public.department_recurring_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  occurrence_id uuid NOT NULL REFERENCES public.department_recurring_occurrences(id),
  actor_id uuid REFERENCES public.profiles(id),
  action text NOT NULL,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.department_recurring_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.department_recurring_occurrences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.department_recurring_history ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS department_recurring_templates_read ON public.department_recurring_templates;
CREATE POLICY department_recurring_templates_read ON public.department_recurring_templates
  FOR SELECT TO authenticated USING (
    public.is_manager(auth.uid()) OR public.is_pipeline_member(auth.uid(), pipeline_id)
    OR owner_id = auth.uid() OR backup_id = auth.uid()
  );
DROP POLICY IF EXISTS department_recurring_templates_manage ON public.department_recurring_templates;
CREATE POLICY department_recurring_templates_manage ON public.department_recurring_templates
  FOR ALL TO authenticated USING (
    public.is_manager(auth.uid()) OR public.is_pipeline_head(auth.uid(), pipeline_id)
  ) WITH CHECK (
    public.is_manager(auth.uid()) OR public.is_pipeline_head(auth.uid(), pipeline_id)
  );
DROP POLICY IF EXISTS department_recurring_occurrences_read ON public.department_recurring_occurrences;
CREATE POLICY department_recurring_occurrences_read ON public.department_recurring_occurrences
  FOR SELECT TO authenticated USING (
    public.is_manager(auth.uid()) OR owner_id = auth.uid() OR backup_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.department_recurring_templates t
      WHERE t.id = template_id AND public.is_pipeline_head(auth.uid(), t.pipeline_id)
    )
  );
DROP POLICY IF EXISTS department_recurring_history_read ON public.department_recurring_history;
CREATE POLICY department_recurring_history_read ON public.department_recurring_history
  FOR SELECT TO authenticated USING (
    EXISTS (
      SELECT 1 FROM public.department_recurring_occurrences o
      WHERE o.id = occurrence_id
        AND (public.is_manager(auth.uid()) OR o.owner_id = auth.uid() OR o.backup_id = auth.uid()
          OR EXISTS (SELECT 1 FROM public.department_recurring_templates t
                     WHERE t.id = o.template_id AND public.is_pipeline_head(auth.uid(), t.pipeline_id)))
    )
  );

GRANT SELECT ON public.department_recurring_templates,
  public.department_recurring_occurrences, public.department_recurring_history TO authenticated;
GRANT INSERT, UPDATE ON public.department_recurring_templates TO authenticated;
GRANT ALL ON public.department_recurring_templates,
  public.department_recurring_occurrences, public.department_recurring_history TO service_role;

CREATE OR REPLACE FUNCTION public.generate_department_recurring_duties(
  _month date DEFAULT date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata')::date
) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  m date := date_trunc('month', _month)::date;
  month_end date := (date_trunc('month', _month) + interval '1 month' - interval '1 day')::date;
  today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  t public.department_recurring_templates%ROWTYPE;
  d date;
  due date;
  n integer := 0;
BEGIN
  IF auth.uid() IS NOT NULL THEN RAISE EXCEPTION 'Use the scheduled service to generate department recurring duties'; END IF;

  FOR t IN SELECT * FROM public.department_recurring_templates WHERE active LOOP
    IF t.frequency = 'daily' THEN
      FOR d IN SELECT g::date FROM generate_series(m, month_end, interval '1 day') g
        WHERE extract(isodow FROM g) <> 7
          AND NOT EXISTS (SELECT 1 FROM public.activity_holidays h WHERE h.day = g::date)
      LOOP
        IF m = date_trunc('month', today)::date AND d < today THEN CONTINUE; END IF;
        INSERT INTO public.department_recurring_occurrences(template_id,due_date,owner_id,backup_id)
        VALUES(t.id,d,t.owner_id,t.backup_id) ON CONFLICT(template_id,due_date) DO NOTHING;
        IF FOUND THEN n := n + 1; END IF;
      END LOOP;
    ELSIF t.frequency = 'weekly' THEN
      FOR d IN SELECT g::date FROM generate_series(m, month_end, interval '1 day') g
        WHERE extract(isodow FROM g) = 6
      LOOP
        due := public._duty_working_on_or_before(d);
        IF date_trunc('month', due)::date <> m THEN due := d; END IF;
        IF m = date_trunc('month', today)::date AND due < today THEN CONTINUE; END IF;
        INSERT INTO public.department_recurring_occurrences(template_id,due_date,owner_id,backup_id)
        VALUES(t.id,due,t.owner_id,t.backup_id) ON CONFLICT(template_id,due_date) DO NOTHING;
        IF FOUND THEN n := n + 1; END IF;
      END LOOP;
    ELSE
      due := public._duty_working_on_or_before(month_end);
      IF m <> date_trunc('month', today)::date OR due >= today THEN
        INSERT INTO public.department_recurring_occurrences(template_id,due_date,owner_id,backup_id)
        VALUES(t.id,due,t.owner_id,t.backup_id) ON CONFLICT(template_id,due_date) DO NOTHING;
        IF FOUND THEN n := n + 1; END IF;
      END IF;
    END IF;
  END LOOP;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.generate_department_recurring_duties(date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.generate_department_recurring_duties(date) TO service_role;

CREATE OR REPLACE FUNCTION public.department_recurring_workspace(_mine boolean DEFAULT true)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id',o.id,'name',t.title,'quantity',1,'stage','publish',
    'due_date',o.due_date,'original_due_date',o.due_date,'status',o.status,
    'hotel','All clients (portfolio)','pipeline',p.name,'cadence',t.frequency,
    'owner',coalesce(owner_profile.full_name, owner_profile.email),
    'backup',coalesce(backup_profile.full_name, backup_profile.email, '—'),
    'owner_id',o.owner_id,'backup_id',o.backup_id,
    'can_edit',(public.is_manager(auth.uid()) OR public.is_pipeline_head(auth.uid(),t.pipeline_id)
                 OR auth.uid() IN (o.owner_id,o.backup_id)),
    'can_review',(public.is_manager(auth.uid()) OR public.is_pipeline_head(auth.uid(),t.pipeline_id)),
    'on_hold',false,'review_reason',o.blocker_reason,'blocker_reason',o.blocker_reason,
    'escalation_level',0,'people',coalesce((
      SELECT jsonb_agg(jsonb_build_object('id',pm.user_id,'name',coalesce(member_profile.full_name,member_profile.email),'role',pm.role)
                       ORDER BY CASE WHEN pm.role='head' THEN 0 ELSE 1 END, member_profile.full_name)
      FROM public.pipeline_members pm
      JOIN public.profiles member_profile ON member_profile.id=pm.user_id AND member_profile.status='active'
      WHERE pm.pipeline_id=t.pipeline_id AND pm.active
    ),'[]'::jsonb),'source_kind','department'
  ) ORDER BY o.due_date), '[]'::jsonb)
  FROM public.department_recurring_occurrences o
  JOIN public.department_recurring_templates t ON t.id=o.template_id AND t.active
  JOIN public.pipelines p ON p.id=t.pipeline_id
  JOIN public.profiles owner_profile ON owner_profile.id=o.owner_id
  LEFT JOIN public.profiles backup_profile ON backup_profile.id=o.backup_id
  WHERE auth.uid() IS NOT NULL
    AND (public.is_manager(auth.uid()) OR auth.uid() IN (o.owner_id,o.backup_id)
         OR public.is_pipeline_head(auth.uid(),t.pipeline_id))
    AND (_mine IS FALSE OR auth.uid() IN (o.owner_id,o.backup_id))
    AND o.due_date >= date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata')::date
    AND o.due_date < (date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata') + interval '1 month')::date;
$$;
REVOKE ALL ON FUNCTION public.department_recurring_workspace(boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.department_recurring_workspace(boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.update_department_recurring_occurrence(
  _task uuid, _status text, _reason text DEFAULT NULL,
  _evidence text DEFAULT NULL, _due date DEFAULT NULL,
  _owner uuid DEFAULT NULL, _backup uuid DEFAULT NULL
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE o public.department_recurring_occurrences%ROWTYPE; t public.department_recurring_templates%ROWTYPE;
  can_head boolean;
BEGIN
  SELECT * INTO o FROM public.department_recurring_occurrences WHERE id=_task FOR UPDATE;
  SELECT * INTO t FROM public.department_recurring_templates WHERE id=o.template_id;
  can_head := public.is_manager(auth.uid()) OR public.is_pipeline_head(auth.uid(),t.pipeline_id);
  IF o.id IS NULL OR t.id IS NULL OR NOT (can_head OR auth.uid() IN(o.owner_id,o.backup_id)) THEN
    RAISE EXCEPTION 'Recurring task not available';
  END IF;
  IF o.status IN ('done','closed','superseded') THEN RAISE EXCEPTION 'Completed task is preserved'; END IF;
  IF _status NOT IN ('not_started','in_progress','blocked','waiting_client','done','closed') THEN
    RAISE EXCEPTION 'Invalid task status';
  END IF;
  IF _status='blocked' AND coalesce(btrim(_reason),'')='' THEN RAISE EXCEPTION 'Add the blocker reason first'; END IF;
  IF _status='done' AND coalesce(btrim(_evidence),'')='' THEN RAISE EXCEPTION 'Add the evidence link first'; END IF;
  IF (_owner IS NOT NULL OR _backup IS NOT NULL) AND NOT can_head THEN RAISE EXCEPTION 'Pipeline head only'; END IF;
  IF _due IS NOT NULL AND NOT can_head THEN RAISE EXCEPTION 'Pipeline head only'; END IF;
  IF _owner IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.pipeline_members pm WHERE pm.pipeline_id=t.pipeline_id AND pm.user_id=_owner AND pm.active) THEN RAISE EXCEPTION 'Choose an active pipeline member'; END IF;
  IF _backup IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.pipeline_members pm WHERE pm.pipeline_id=t.pipeline_id AND pm.user_id=_backup AND pm.active) THEN RAISE EXCEPTION 'Choose an active pipeline backup'; END IF;
  INSERT INTO public.department_recurring_history(occurrence_id,actor_id,action,reason)
  VALUES(o.id,auth.uid(),CASE WHEN _due IS NOT NULL THEN 'rescheduled' ELSE _status END,coalesce(_reason,_evidence));
  UPDATE public.department_recurring_occurrences SET
    status=_status, blocker_reason=CASE WHEN _status='blocked' THEN btrim(_reason) ELSE blocker_reason END,
    evidence=coalesce(nullif(btrim(_evidence),''),evidence),
    due_date=coalesce(_due,due_date),
    owner_id=coalesce(_owner,owner_id),backup_id=coalesce(_backup,backup_id),
    done_at=CASE WHEN _status='done' THEN now() ELSE done_at END,
    done_by=CASE WHEN _status='done' THEN auth.uid() ELSE done_by END
  WHERE id=o.id;
END $$;
REVOKE ALL ON FUNCTION public.update_department_recurring_occurrence(uuid,text,text,text,date,uuid,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_department_recurring_occurrence(uuid,text,text,text,date,uuid,uuid) TO authenticated;

-- Replace only Shalini's old BD recurring templates/open occurrences. No client
-- pipeline or onboarding tables are changed.
DO $migration$
DECLARE v_owner uuid; v_pipeline uuid;
BEGIN
  SELECT id INTO STRICT v_owner FROM public.profiles
    WHERE lower(email)='shalini@alcorgetaways.com' AND status='active' LIMIT 1;
  SELECT id INTO STRICT v_pipeline FROM public.pipelines WHERE code='business_development';
  INSERT INTO public.pipeline_members(user_id,pipeline_id,role,source,active)
    VALUES(v_owner,v_pipeline,'head','manual',true)
    ON CONFLICT(user_id,pipeline_id,role) DO UPDATE SET active=true;

  UPDATE public.staff_duty_templates SET active=false
    WHERE owner_id=v_owner AND pipeline_id=v_pipeline AND active;
  WITH retired AS (
    UPDATE public.recurring_tasks r SET status='superseded'
    FROM public.activity_plans ap JOIN public.client_pipelines cp ON cp.id=ap.client_pipeline_id
    WHERE r.plan_id=ap.id AND cp.pipeline_id=v_pipeline AND r.owner_id=v_owner
      AND r.status NOT IN('done','closed','superseded')
    RETURNING r.id,r.due_date
  )
  INSERT INTO public.activity_task_history(task_id,actor,action,reason,old_due,new_due)
  SELECT id,NULL,'superseded','Replaced by pipeline-level Business Development duties.',due_date,due_date FROM retired;

  INSERT INTO public.department_recurring_templates(pipeline_id,owner_id,title,frequency,active)
    VALUES(v_pipeline,v_owner,'BD Pipeline WhatsApp Update (T-8674) — Suggested daily cadence','daily',true)
    ON CONFLICT(pipeline_id,owner_id,title) DO UPDATE SET frequency='daily',active=true
    ;
  INSERT INTO public.department_recurring_templates(pipeline_id,owner_id,title,frequency,active)
    VALUES(v_pipeline,v_owner,'Share the top 10 deals to focus on today (T-8671)','daily',true)
    ON CONFLICT(pipeline_id,owner_id,title) DO UPDATE SET frequency='daily',active=true
    ;
  INSERT INTO public.department_recurring_templates(pipeline_id,owner_id,title,frequency,active)
    VALUES(v_pipeline,v_owner,'Weekly Review Report of OTA (T-9326)','weekly',true)
    ON CONFLICT(pipeline_id,owner_id,title) DO UPDATE SET frequency='weekly',active=true
    ;
  INSERT INTO public.department_recurring_templates(pipeline_id,owner_id,title,frequency,active)
    VALUES(v_pipeline,v_owner,'Monthly OTA Performance and Account Health Review (Suggested)','monthly',true)
    ON CONFLICT(pipeline_id,owner_id,title) DO UPDATE SET frequency='monthly',active=true
    ;

  PERFORM public.generate_department_recurring_duties((now() AT TIME ZONE 'Asia/Kolkata')::date);
END
$migration$;

DO $cron$
DECLARE j record;
BEGIN
  FOR j IN SELECT jobid FROM cron.job WHERE jobname='north-star-department-recurring-duties' LOOP
    PERFORM cron.unschedule(j.jobid);
  END LOOP;
  PERFORM cron.schedule('north-star-department-recurring-duties','35 1 * * *',
    'SELECT public.generate_department_recurring_duties();');
END
$cron$;

COMMIT;

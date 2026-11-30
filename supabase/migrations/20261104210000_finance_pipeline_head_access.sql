-- Give Amit a real, client-scoped Finance pipeline so Finance has the same
-- owner-assigned task workflow as the other pipeline heads.
-- Also let the assigned Finance lead sign Gate A, but only for launches where
-- they are assigned to the FIN module. Other Gate A signers remain unchanged.
BEGIN;

DO $finance_head$
DECLARE
  v_finance uuid;
  v_pipeline uuid;
BEGIN
  SELECT id INTO v_finance
  FROM public.profiles
  WHERE lower(email) = 'accounts@alcorgetaways.com'
    AND status = 'active'
  LIMIT 1;

  IF v_finance IS NULL THEN
    RAISE EXCEPTION 'Active Finance profile accounts@alcorgetaways.com was not found';
  END IF;

  INSERT INTO public.pipelines (code, name, icon, sort_order, active, client_facing)
  VALUES ('finance', 'Finance', 'IndianRupee', 90, true, false)
  ON CONFLICT (code) DO UPDATE
    SET name = EXCLUDED.name,
        active = true,
        client_facing = false;

  SELECT id INTO v_pipeline FROM public.pipelines WHERE code = 'finance';

  INSERT INTO public.pipeline_members (user_id, pipeline_id, role, source, active)
  VALUES (v_finance, v_pipeline, 'head', 'manual', true)
  ON CONFLICT (user_id, pipeline_id, role) DO UPDATE
    SET active = true;

  -- Create a Finance activity pipeline only for launches whose plan includes
  -- the Finance module. This scopes Amit's task creation to those clients.
  INSERT INTO public.client_pipelines (client_id, pipeline_id, manager_id, status)
  SELECT DISTINCT l.client_id, v_pipeline, v_finance,
         CASE WHEN l.status = 'on_hold' THEN 'on_hold'
              WHEN l.status IN ('draft', 'awaiting_day0') THEN 'onboarding'
              ELSE 'active' END
  FROM public.client_launches l
  JOIN public.plan_modules pm ON pm.plan_id = l.plan_id AND pm.module_code = 'FIN'
  WHERE l.status IN ('draft', 'awaiting_day0', 'active', 'live', 'on_hold')
  ON CONFLICT (client_id, pipeline_id) DO UPDATE
    SET manager_id = EXCLUDED.manager_id,
        status = CASE
          WHEN public.client_pipelines.status = 'ended' THEN public.client_pipelines.status
          ELSE EXCLUDED.status
        END;

  INSERT INTO public.client_staff_assignments (
    client_id, user_id, pipeline_id, role, source, excluded,
    matched_service, source_launch_id, last_calculated_at
  )
  SELECT DISTINCT l.client_id, v_finance, v_pipeline, 'head', 'manual', false,
         'Finance', l.id, now()
  FROM public.client_launches l
  JOIN public.plan_modules pm ON pm.plan_id = l.plan_id AND pm.module_code = 'FIN'
  WHERE l.status IN ('draft', 'awaiting_day0', 'active', 'live', 'on_hold')
  ON CONFLICT (client_id, user_id, pipeline_id) DO UPDATE
    SET role = 'head', source = 'manual', excluded = false,
        matched_service = 'Finance', source_launch_id = EXCLUDED.source_launch_id,
        last_calculated_at = now();
END
$finance_head$;

-- Finance can read the activity workspace only for client/pipeline pairs where
-- it has an explicit Finance-head assignment. Existing staff and client rules
-- retain their current behavior.
CREATE OR REPLACE FUNCTION public.activity_can_read(_cp uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1
    FROM public.client_pipelines cp
    JOIN public.clients c ON c.id = cp.client_id
    WHERE cp.id = _cp
      AND (
        public.is_manager(auth.uid())
        OR (public.has_role(auth.uid(), 'client')
            AND (public.my_client_id() = c.id OR public.my_client_id() = c.parent_client_id))
        OR (public.is_staff(auth.uid()) AND EXISTS (
          SELECT 1 FROM public.client_staff_assignments a
          WHERE a.client_id = c.id AND a.pipeline_id = cp.pipeline_id
            AND a.user_id = auth.uid() AND NOT a.excluded
        ))
        OR (public.has_role(auth.uid(), 'finance') AND EXISTS (
          SELECT 1 FROM public.client_staff_assignments a
          JOIN public.pipelines p ON p.id = a.pipeline_id AND p.code = 'finance'
          WHERE a.client_id = c.id AND a.pipeline_id = cp.pipeline_id
            AND a.user_id = auth.uid() AND a.role = 'head' AND NOT a.excluded
        ))
      )
  );
$$;

-- Scope Gate A signing to either BD management or the Finance head assigned
-- to the FIN module on this same launch. The readiness checks remain intact.
DO $gate_sign$
DECLARE
  v_def text;
  v_updated text;
BEGIN
  SELECT pg_get_functiondef('public.sign_gate(uuid,text,text)'::regprocedure) INTO v_def;
  v_updated := replace(
    v_def,
    'IF g.gate_code=''gate_a'' THEN allowed:=has_role(auth.uid(),''bd_manager'');',
    'IF g.gate_code=''gate_a'' THEN allowed:=has_role(auth.uid(),''bd_manager'') OR (has_role(auth.uid(),''finance'') AND EXISTS(SELECT 1 FROM client_module_assignments a WHERE a.launch_id=g.launch_id AND a.module_code=''FIN'' AND auth.uid() IN(a.primary_user_id,a.backup_user_id)));'
  );
  IF v_updated = v_def THEN
    RAISE EXCEPTION 'Could not safely extend sign_gate(uuid,text,text) Finance authorization';
  END IF;
  EXECUTE v_updated;

  SELECT pg_get_functiondef('public.gate_approval_guard()'::regprocedure) INTO v_def;
  v_updated := replace(
    v_def,
    'IF NEW.status=''signed'' AND OLD.status<>''signed'' AND NEW.gate_code=''gate_a'' AND (auth.uid() IS NULL OR NOT has_role(auth.uid(),''bd_manager'')) THEN',
    'IF NEW.status=''signed'' AND OLD.status<>''signed'' AND NEW.gate_code=''gate_a'' AND (auth.uid() IS NULL OR NOT (has_role(auth.uid(),''bd_manager'') OR (has_role(auth.uid(),''finance'') AND EXISTS(SELECT 1 FROM client_module_assignments a WHERE a.launch_id=NEW.launch_id AND a.module_code=''FIN'' AND auth.uid() IN(a.primary_user_id,a.backup_user_id))))) THEN'
  );
  IF v_updated = v_def THEN
    RAISE EXCEPTION 'Could not safely extend gate_approval_guard() Finance authorization';
  END IF;
  v_updated := replace(v_updated, 'Only the BD Manager can sign Gate A', 'Only the BD Manager or assigned Finance lead can sign Gate A');
  EXECUTE v_updated;
END
$gate_sign$;

COMMIT;

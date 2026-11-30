-- Let the assigned Finance pipeline owner set only the contract dates from
-- FIN.ONB.05. Keep the change in the commercial-term history and apply it
-- through the canonical term-change function.
CREATE OR REPLACE FUNCTION public.set_finance_onboarding_contract_dates(
  _launch_id uuid,
  _contract_start date,
  _contract_end date
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  l public.client_launches%ROWTYPE;
  v_change_id uuid;
  v_terms jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'finance') THEN
    RAISE EXCEPTION 'Finance role required';
  END IF;
  IF _contract_start IS NOT NULL AND _contract_end IS NOT NULL AND _contract_end < _contract_start THEN
    RAISE EXCEPTION 'Contract end date must be on or after the start date';
  END IF;

  SELECT * INTO l FROM public.client_launches WHERE id = _launch_id FOR UPDATE;
  IF l.id IS NULL THEN RAISE EXCEPTION 'Launch not found'; END IF;
  IF l.status NOT IN ('active','live','on_hold','draft','proposed','awaiting_day0') THEN
    RAISE EXCEPTION 'Closed launches keep their terms as history and cannot be edited';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM public.client_module_assignments a
    JOIN public.client_tasks t ON t.launch_id = a.launch_id AND t.client_id = a.client_id
    WHERE a.launch_id = _launch_id AND a.client_id = l.client_id AND a.module_code = 'FIN'
      AND (a.primary_user_id = auth.uid() OR a.backup_user_id = auth.uid())
      AND t.module_code = 'FIN' AND t.phase = 'onboarding' AND t.code = 'FIN.ONB.05'
  ) THEN
    RAISE EXCEPTION 'You must be assigned to this launch’s Finance pipeline';
  END IF;
  IF EXISTS (SELECT 1 FROM public.commercial_term_changes WHERE launch_id = _launch_id AND status = 'pending') THEN
    RAISE EXCEPTION 'A commercial terms change is already waiting for management approval';
  END IF;

  v_terms := jsonb_build_object('contract_start', _contract_start, 'contract_end', _contract_end);
  INSERT INTO public.commercial_term_changes (
    launch_id, client_id, old_terms, new_terms, reason, status, requested_by,
    decided_by, decided_at, decision_note
  )
  VALUES (
    l.id, l.client_id, public._launch_terms(l.id), v_terms,
    'Contract dates entered from FIN.ONB.05', 'applied', auth.uid(),
    auth.uid(), now(), 'Updated by assigned Finance pipeline owner'
  )
  RETURNING id INTO v_change_id;

  PERFORM public._apply_term_change(v_change_id);
  PERFORM public.log_admin_action(auth.uid(), 'finance_contract_dates_updated', 'client_launch', l.id::text, 'ok',
    jsonb_build_object('contract_start', _contract_start, 'contract_end', _contract_end));
END;
$$;

REVOKE ALL ON FUNCTION public.set_finance_onboarding_contract_dates(uuid, date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_finance_onboarding_contract_dates(uuid, date, date) TO authenticated;

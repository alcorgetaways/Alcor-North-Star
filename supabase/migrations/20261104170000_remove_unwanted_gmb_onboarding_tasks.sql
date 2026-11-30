-- Retire only the three explicitly unwanted GMB onboarding tasks.
-- Existing task rows remain available for audit/history; application views and
-- launch calculations exclude these exact GMB task identities.
UPDATE public.checklist_templates
SET active = false
WHERE module_code = 'GMB'
  AND pipeline_code = 'gbp'
  AND (
    code IN ('GMB.N15', 'N15', 'GMB.N20', 'N20', 'GMB.N21', 'N21')
    OR name IN (
      'Seed the Q&A section with the top guest questions',
      'Complete the onboarding report and share it with the client',
      'Hand over to the monthly GBP routine'
    )
  );

DO $migration$
DECLARE
  fn text;
  excluded_clause constant text :=
    'NOT (module_code = ''GMB'' AND name IN (''Seed the Q&A section with the top guest questions'', ''Complete the onboarding report and share it with the client'', ''Hand over to the monthly GBP routine'')) AND';
BEGIN
  -- Exclude retired items from client launch progress, waiting/approval lists,
  -- and per-module progress returned by the client-facing launch RPC.
  SELECT pg_get_functiondef('public.get_my_launch()'::regprocedure) INTO fn;
  IF fn IS NULL OR position('FROM client_tasks' in fn) = 0 THEN
    RAISE EXCEPTION 'Unexpected get_my_launch() definition; refusing partial task exclusion';
  END IF;
  fn := regexp_replace(
    fn,
    '(FROM[[:space:]]+client_tasks[[:space:]]+WHERE[[:space:]]+launch_id[[:space:]]*=[[:space:]]*l.id[[:space:]]+AND)',
    E'\\1 ' || excluded_clause,
    'gi'
  );
  EXECUTE fn;

  -- Keep retired onboarding rows out of the shared blocked/escalated queue.
  SELECT pg_get_functiondef('public.blocked_workspace()'::regprocedure) INTO fn;
  IF fn IS NULL OR position('blocker_can_manage(t.client_id,p.id)' in fn) = 0 THEN
    RAISE EXCEPTION 'Unexpected blocked_workspace() definition; refusing partial task exclusion';
  END IF;
  fn := replace(
    fn,
    'WHERE t.status IN(''blocked'',''waiting_client'') AND blocker_can_manage(t.client_id,p.id)',
    'WHERE t.status IN(''blocked'',''waiting_client'') AND NOT (t.module_code = ''GMB'' AND t.name IN (''Seed the Q&A section with the top guest questions'', ''Complete the onboarding report and share it with the client'', ''Hand over to the monthly GBP routine'')) AND blocker_can_manage(t.client_id,p.id)'
  );
  IF position('t.module_code = ''GMB''' in fn) = 0 THEN
    RAISE EXCEPTION 'Could not add GMB exclusions to blocked_workspace()';
  END IF;
  EXECUTE fn;

  -- Retired tasks no longer hold an unsigned launch gate open.
  SELECT pg_get_functiondef('public.refresh_gate_status(uuid)'::regprocedure) INTO fn;
  IF fn IS NULL OR position('t.status NOT IN' in fn) = 0 THEN
    RAISE EXCEPTION 'Unexpected refresh_gate_status(uuid) definition; refusing partial gate update';
  END IF;
  fn := replace(
    fn,
    'AND t.status NOT IN (''done'',''not_applicable'')',
    'AND NOT (t.module_code = ''GMB'' AND t.name IN (''Seed the Q&A section with the top guest questions'', ''Complete the onboarding report and share it with the client'', ''Hand over to the monthly GBP routine'')) AND t.status NOT IN (''done'',''not_applicable'')'
  );
  IF position('t.module_code = ''GMB''' in fn) = 0 THEN
    RAISE EXCEPTION 'Could not add GMB exclusions to refresh_gate_status(uuid)';
  END IF;
  EXECUTE fn;
END
$migration$;

DO $refresh$
DECLARE launch_row record;
BEGIN
  FOR launch_row IN
    SELECT DISTINCT launch_id FROM public.client_tasks
    WHERE module_code = 'GMB'
      AND (
        code IN ('GMB.N15', 'N15', 'GMB.N20', 'N20', 'GMB.N21', 'N21')
        OR name IN (
          'Seed the Q&A section with the top guest questions',
          'Complete the onboarding report and share it with the client',
          'Hand over to the monthly GBP routine'
        )
      )
      AND phase = 'onboarding'
  LOOP
    PERFORM public.refresh_gate_status(launch_row.launch_id);
  END LOOP;
END
$refresh$;

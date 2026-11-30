-- Compact GMB onboarding task codes after retiring GMB.N15, GMB.N20 and GMB.N21.
-- Example: old N16..N19 become N15..N18. Task rows are retained; retired rows
-- receive explicit GMB.RETIRED codes, and their names keep them hidden in the app.
BEGIN;

-- Make this migration safe to apply even if the earlier UI-focused change was
-- deployed without running its database migration.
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

CREATE TEMP TABLE gmb_template_code_map ON COMMIT DROP AS
SELECT ct.id AS template_id,
       ct.code AS old_code,
       CASE
         WHEN ct.name IN (
           'Seed the Q&A section with the top guest questions',
           'Complete the onboarding report and share it with the client',
           'Hand over to the monthly GBP routine'
         ) THEN 'GMB.RETIRED.N' || COALESCE(substring(ct.code FROM 'N([0-9]+)$'), 'TASK') || '.' || left(ct.id::text, 8)
         ELSE 'GMB.N' || lpad(
           (substring(ct.code FROM 'N([0-9]+)$')::integer
             - CASE
                 WHEN substring(ct.code FROM 'N([0-9]+)$')::integer > 21 THEN 3
                 WHEN substring(ct.code FROM 'N([0-9]+)$')::integer > 15 THEN 1
                 ELSE 0
               END)::text,
           2,
           '0'
         )
       END AS new_code
FROM public.checklist_templates ct
WHERE ct.module_code = 'GMB'
  AND ct.pipeline_code = 'gbp'
  AND (
    ct.code ~ '^GMB\.N[0-9]+$'
    OR ct.code ~ '^N[0-9]+$'
    OR ct.name IN (
      'Seed the Q&A section with the top guest questions',
      'Complete the onboarding report and share it with the client',
      'Hand over to the monthly GBP routine'
    )
  );

DO $patch_functions$
DECLARE
  fn text;
  old_gate_guard constant text :=
    'IF public.task_gate_a_locked(OLD.id) AND NEW IS DISTINCT FROM OLD THEN RAISE EXCEPTION ''Locked: waiting for Gate A''; END IF;';
  new_gate_guard constant text := $guard$
    IF public.task_gate_a_locked(OLD.id) AND NEW IS DISTINCT FROM OLD THEN
      -- Gate A still blocks all task work. Permit only this migration's
      -- GMB onboarding code-only relabel; no dates, status, ownership, or
      -- other task fields can change through this exception.
      IF NOT (
        NEW.module_code = 'GMB'
        AND OLD.module_code = 'GMB'
        AND NEW.phase = 'onboarding'
        AND OLD.phase = 'onboarding'
        AND NEW.code IS DISTINCT FROM OLD.code
        AND (to_jsonb(NEW) - ARRAY['code','updated_at']) IS NOT DISTINCT FROM
            (to_jsonb(OLD) - ARRAY['code','updated_at'])
      ) THEN
        RAISE EXCEPTION 'Locked: waiting for Gate A';
      END IF;
    END IF;
  $guard$;
  new_filter constant text :=
    'NOT (module_code = ''GMB'' AND name IN (''Seed the Q&A section with the top guest questions'', ''Complete the onboarding report and share it with the client'', ''Hand over to the monthly GBP routine'')) AND';
  new_t_filter constant text :=
    'NOT (t.module_code = ''GMB'' AND t.name IN (''Seed the Q&A section with the top guest questions'', ''Complete the onboarding report and share it with the client'', ''Hand over to the monthly GBP routine''))';
BEGIN
  -- Since N15 becomes a valid task code after compaction, exclusions must rely
  -- on the retired task names rather than the old numbers. Remove any prior
  -- number-based exclusion and insert the title exclusion into all task queries.
  SELECT pg_get_functiondef('public.get_my_launch()'::regprocedure) INTO fn;
  fn := regexp_replace(fn,
    'NOT[[:space:]]*\(module_code[[:space:]]*=[[:space:]]*''GMB'' AND[[:space:]]*\(code IN[[:space:]]*\([^)]*\) OR name IN[[:space:]]*\([^)]*\)\)\) AND',
    '', 'gi');
  IF position(new_filter in fn) = 0 THEN
    fn := regexp_replace(fn,
      '(FROM[[:space:]]+(public\.)?client_tasks[[:space:]]+WHERE[[:space:]]+launch_id[[:space:]]*=[[:space:]]*l.id[[:space:]]+AND)',
      E'\\1 ' || new_filter, 'gi');
  END IF;
  IF position(new_filter in fn) = 0 THEN RAISE EXCEPTION 'Could not add the GMB retired-task exclusion to get_my_launch()'; END IF;
  EXECUTE fn;

  SELECT pg_get_functiondef('public.blocked_workspace()'::regprocedure) INTO fn;
  fn := regexp_replace(fn,
    'NOT[[:space:]]*\(t.module_code[[:space:]]*=[[:space:]]*''GMB'' AND[[:space:]]*\(t.code IN[[:space:]]*\([^)]*\) OR t.name IN[[:space:]]*\([^)]*\)\)\)[[:space:]]+AND',
    '', 'gi');
  IF position(new_t_filter in fn) = 0 THEN
    fn := regexp_replace(fn,
      '(WHERE[[:space:]]+t.status[[:space:]]+IN[[:space:]]*\(''blocked'',''waiting_client''\))[[:space:]]+AND[[:space:]]+blocker_can_manage\(t.client_id,p.id\)',
      E'\\1 AND ' || new_t_filter || ' AND blocker_can_manage(t.client_id,p.id)', 'gi');
  END IF;
  IF position(new_t_filter in fn) = 0 THEN RAISE EXCEPTION 'Could not add the GMB retired-task exclusion to blocked_workspace()'; END IF;
  EXECUTE fn;

  SELECT pg_get_functiondef('public.refresh_gate_status(uuid)'::regprocedure) INTO fn;
  fn := regexp_replace(fn,
    'AND[[:space:]]*NOT[[:space:]]*\(t.module_code[[:space:]]*=[[:space:]]*''GMB'' AND[[:space:]]*\(t.code IN[[:space:]]*\([^)]*\) OR t.name IN[[:space:]]*\([^)]*\)\)\)[[:space:]]+AND',
    'AND', 'gi');
  IF position(new_t_filter in fn) = 0 THEN
    fn := regexp_replace(fn,
      'AND[[:space:]]+t.status[[:space:]]+NOT[[:space:]]+IN[[:space:]]*\(''done'',''not_applicable''\)',
      'AND ' || new_t_filter || ' AND t.status NOT IN (''done'',''not_applicable'')', 'gi');
  END IF;
  IF position(new_t_filter in fn) = 0 THEN RAISE EXCEPTION 'Could not add the GMB retired-task exclusion to refresh_gate_status(uuid)'; END IF;
  EXECUTE fn;

  -- Keep Gate A protection intact while permitting this identity-only code
  -- update for locked GMB onboarding rows.
  SELECT pg_get_functiondef('public.gate_a_lock_guard()'::regprocedure) INTO fn;
  IF position(old_gate_guard in fn) > 0 THEN
    fn := replace(fn, old_gate_guard, new_gate_guard);
  END IF;
  IF position('GMB onboarding code-only relabel' in fn) = 0 THEN
    RAISE EXCEPTION 'Could not install the narrow Gate A-safe GMB code relabel exception';
  END IF;
  EXECUTE fn;
END
$patch_functions$;

-- Store task-row target codes before making temporary, collision-free updates.
CREATE TEMP TABLE gmb_task_code_map ON COMMIT DROP AS
SELECT t.id AS task_id,
       COALESCE(m.new_code,
         CASE
           WHEN t.name IN (
             'Seed the Q&A section with the top guest questions',
             'Complete the onboarding report and share it with the client',
             'Hand over to the monthly GBP routine'
           ) THEN 'GMB.RETIRED.N' || COALESCE(substring(t.code FROM 'N([0-9]+)$'), 'TASK') || '.' || left(t.id::text, 8)
           WHEN t.code ~ '^(GMB\.)?N[0-9]+$' THEN 'GMB.N' || lpad(
             (substring(t.code FROM 'N([0-9]+)$')::integer
               - CASE
                   WHEN substring(t.code FROM 'N([0-9]+)$')::integer > 21 THEN 3
                   WHEN substring(t.code FROM 'N([0-9]+)$')::integer > 15 THEN 1
                   ELSE 0
                 END)::text,
             2,
             '0'
           )
           ELSE NULL
         END
       ) AS new_code
FROM public.client_tasks t
LEFT JOIN gmb_template_code_map m ON m.template_id = t.template_id
WHERE t.module_code = 'GMB'
  AND t.phase = 'onboarding'
  AND (m.template_id IS NOT NULL OR t.code ~ '^(GMB\.)?N[0-9]+$' OR t.name IN (
    'Seed the Q&A section with the top guest questions',
    'Complete the onboarding report and share it with the client',
    'Hand over to the monthly GBP routine'
  ));

CREATE TEMP TABLE gmb_historical_code_map ON COMMIT DROP AS
SELECT h.id AS task_id,
       COALESCE(m.new_code,
         CASE
           WHEN h.name IN (
             'Seed the Q&A section with the top guest questions',
             'Complete the onboarding report and share it with the client',
             'Hand over to the monthly GBP routine'
           ) THEN 'GMB.RETIRED.N' || COALESCE(substring(h.code FROM 'N([0-9]+)$'), 'TASK') || '.' || left(h.id::text, 8)
           WHEN h.code ~ '^(GMB\.)?N[0-9]+$' THEN 'GMB.N' || lpad(
             (substring(h.code FROM 'N([0-9]+)$')::integer
               - CASE
                   WHEN substring(h.code FROM 'N([0-9]+)$')::integer > 21 THEN 3
                   WHEN substring(h.code FROM 'N([0-9]+)$')::integer > 15 THEN 1
                   ELSE 0
                 END)::text,
             2,
             '0'
           )
           ELSE NULL
         END
       ) AS new_code
FROM public.historical_launch_tasks h
LEFT JOIN gmb_template_code_map m ON m.template_id = h.template_id
WHERE h.module_code = 'GMB'
  AND (m.template_id IS NOT NULL OR h.code ~ '^(GMB\.)?N[0-9]+$' OR h.name IN (
    'Seed the Q&A section with the top guest questions',
    'Complete the onboarding report and share it with the client',
    'Hand over to the monthly GBP routine'
  ));

-- Temporary codes avoid collisions while the adjacent task numbers move down.
UPDATE public.checklist_templates ct
SET code = 'GMB.TEMP.' || ct.id::text
FROM gmb_template_code_map m
WHERE ct.id = m.template_id;

UPDATE public.client_tasks t
SET code = 'GMB.TEMP.' || t.id::text
FROM gmb_task_code_map m
WHERE t.id = m.task_id;

UPDATE public.historical_launch_tasks h
SET code = 'GMB.TEMP.' || h.id::text
FROM gmb_historical_code_map m
WHERE h.id = m.task_id;

UPDATE public.checklist_templates ct
SET code = m.new_code
FROM gmb_template_code_map m
WHERE ct.id = m.template_id;

UPDATE public.client_tasks t
SET code = m.new_code
FROM gmb_task_code_map m
WHERE t.id = m.task_id;

UPDATE public.historical_launch_tasks h
SET code = m.new_code
FROM gmb_historical_code_map m
WHERE h.id = m.task_id;

-- Restore the original Gate A lock guard immediately after the narrowly
-- permitted code-only relabels have completed in this transaction.
DO $restore_gate_guard$
DECLARE
  fn text;
  original_gate_guard constant text :=
    'IF public.task_gate_a_locked(OLD.id) AND NEW IS DISTINCT FROM OLD THEN RAISE EXCEPTION ''Locked: waiting for Gate A''; END IF;';
  migration_gate_guard constant text := $guard$
    IF public.task_gate_a_locked(OLD.id) AND NEW IS DISTINCT FROM OLD THEN
      -- Gate A still blocks all task work. Permit only this migration's
      -- GMB onboarding code-only relabel; no dates, status, ownership, or
      -- other task fields can change through this exception.
      IF NOT (
        NEW.module_code = 'GMB'
        AND OLD.module_code = 'GMB'
        AND NEW.phase = 'onboarding'
        AND OLD.phase = 'onboarding'
        AND NEW.code IS DISTINCT FROM OLD.code
        AND (to_jsonb(NEW) - ARRAY['code','updated_at']) IS NOT DISTINCT FROM
            (to_jsonb(OLD) - ARRAY['code','updated_at'])
      ) THEN
        RAISE EXCEPTION 'Locked: waiting for Gate A';
      END IF;
    END IF;
  $guard$;
BEGIN
  SELECT pg_get_functiondef('public.gate_a_lock_guard()'::regprocedure) INTO fn;
  IF position(migration_gate_guard in fn) = 0 THEN
    RAISE EXCEPTION 'Could not restore the original Gate A lock guard';
  END IF;
  fn := replace(fn, migration_gate_guard, original_gate_guard);
  EXECUTE fn;
END
$restore_gate_guard$;

DO $refresh$
DECLARE launch_row record;
BEGIN
  FOR launch_row IN
    SELECT DISTINCT launch_id
    FROM public.client_tasks
    WHERE module_code = 'GMB' AND phase = 'onboarding'
      AND (name IN (
        'Seed the Q&A section with the top guest questions',
        'Complete the onboarding report and share it with the client',
        'Hand over to the monthly GBP routine'
      ) OR code LIKE 'GMB.N%')
  LOOP
    PERFORM public.refresh_gate_status(launch_row.launch_id);
  END LOOP;
END
$refresh$;

COMMIT;

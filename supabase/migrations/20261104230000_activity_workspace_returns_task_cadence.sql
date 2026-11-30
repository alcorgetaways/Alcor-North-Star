-- Expose the saved staff-duty cadence to the recurring task UI. This allows
-- Daily, Weekly, and Monthly tabs to filter by the template's actual frequency
-- instead of showing the same occurrence under multiple date-range tabs.
DO $migration$
DECLARE
  v_definition text;
  v_updated text;
BEGIN
  SELECT pg_get_functiondef(
    'public.activity_workspace(date,uuid,text,boolean)'::regprocedure
  ) INTO v_definition;

  -- Make this safe to rerun if Supabase committed an earlier attempt.
  IF position('''cadence''' IN v_definition) > 0 THEN
    RETURN;
  END IF;

  -- pg_get_functiondef() can format the JSON arguments with different
  -- whitespace, so match the task name/quantity pair with a whitespace-tolerant
  -- regular expression instead of a literal string replacement.
  v_updated := regexp_replace(
    v_definition,
    $pattern$'name'[[:space:]]*,[[:space:]]*i\.name([[:space:]]*,[[:space:]]*'quantity'[[:space:]]*,[[:space:]]*i\.quantity)$pattern$,
    $replacement$'name',i.name,'cadence',(SELECT sdt.frequency FROM public.staff_duty_templates sdt WHERE i.occurrence_key = md5('staffduty-item:' || sdt.id::text)::uuid ORDER BY sdt.active DESC, sdt.created_at LIMIT 1)\1$replacement$
  );

  IF v_updated = v_definition THEN
    RAISE EXCEPTION 'Could not find the task name/quantity fields in activity_workspace(date,uuid,text,boolean). No database changes were made.';
  END IF;

  EXECUTE v_updated;
END
$migration$;

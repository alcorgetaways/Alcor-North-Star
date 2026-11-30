-- Fix Finance evidence storage scope. The policy checks a path through a
-- SECURITY DEFINER helper so task.name cannot shadow storage.objects.name in
-- the nested lookup.
CREATE OR REPLACE FUNCTION public.finance_task_evidence_access(_path text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_client_id uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'finance') THEN
    RETURN false;
  END IF;

  IF split_part(_path, '/', 2) <> 'task-evidence' THEN
    RETURN false;
  END IF;

  BEGIN
    v_client_id := split_part(_path, '/', 1)::uuid;
  EXCEPTION WHEN invalid_text_representation THEN
    RETURN false;
  END;

  RETURN EXISTS (
    SELECT 1
    FROM public.client_tasks t
    JOIN public.client_module_assignments a
      ON a.launch_id = t.launch_id
     AND a.client_id = t.client_id
     AND a.module_code = 'FIN'
    WHERE t.client_id = v_client_id
      AND t.module_code = 'FIN'
      AND t.phase = 'onboarding'
      AND t.code IN (
        'FIN.ONB.01', 'FIN.ONB.02', 'FIN.ONB.03',
        'FIN.ONB.04', 'FIN.ONB.05'
      )
      AND (a.primary_user_id = auth.uid() OR a.backup_user_id = auth.uid())
  );
END;
$$;

REVOKE ALL ON FUNCTION public.finance_task_evidence_access(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.finance_task_evidence_access(text) TO authenticated;

DROP POLICY IF EXISTS finance_task_evidence_read ON storage.objects;
CREATE POLICY finance_task_evidence_read ON storage.objects
FOR SELECT TO authenticated
USING (
  bucket_id = 'client-files'
  AND public.finance_task_evidence_access(storage.objects.name)
);

DROP POLICY IF EXISTS finance_task_evidence_write ON storage.objects;
CREATE POLICY finance_task_evidence_write ON storage.objects
FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'client-files'
  AND public.finance_task_evidence_access(storage.objects.name)
);

DROP POLICY IF EXISTS finance_task_evidence_delete ON storage.objects;
CREATE POLICY finance_task_evidence_delete ON storage.objects
FOR DELETE TO authenticated
USING (
  bucket_id = 'client-files'
  AND public.finance_task_evidence_access(storage.objects.name)
);

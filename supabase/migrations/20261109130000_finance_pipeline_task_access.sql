-- Give the dedicated Finance pipeline owner full working access to the five
-- Core Onboarding FIN tasks, plus evidence upload/read access for those tasks.
-- Scope remains limited to Finance onboarding tasks in launches assigned to FIN.
BEGIN;

DROP POLICY IF EXISTS finance_core_onboarding_update ON public.client_tasks;
CREATE POLICY finance_core_onboarding_update ON public.client_tasks
FOR UPDATE TO authenticated
USING (
  public.has_role(auth.uid(), 'finance')
  AND module_code = 'FIN'
  AND phase = 'onboarding'
  AND EXISTS (
    SELECT 1 FROM public.client_module_assignments a
    WHERE a.launch_id = client_tasks.launch_id
      AND a.client_id = client_tasks.client_id
      AND a.module_code = 'FIN'
      AND (a.primary_user_id = auth.uid() OR a.backup_user_id = auth.uid())
  )
)
WITH CHECK (
  public.has_role(auth.uid(), 'finance')
  AND module_code = 'FIN'
  AND phase = 'onboarding'
  AND EXISTS (
    SELECT 1 FROM public.client_module_assignments a
    WHERE a.launch_id = client_tasks.launch_id
      AND a.client_id = client_tasks.client_id
      AND a.module_code = 'FIN'
      AND (a.primary_user_id = auth.uid() OR a.backup_user_id = auth.uid())
  )
);

DROP POLICY IF EXISTS finance_task_evidence_read ON storage.objects;
CREATE POLICY finance_task_evidence_read ON storage.objects
FOR SELECT TO authenticated
USING (
  bucket_id = 'client-files'
  AND EXISTS (
    SELECT 1 FROM public.client_tasks t
    JOIN public.client_module_assignments a
      ON a.launch_id = t.launch_id AND a.client_id = t.client_id AND a.module_code = 'FIN'
    WHERE t.module_code = 'FIN' AND t.phase = 'onboarding'
      AND (a.primary_user_id = auth.uid() OR a.backup_user_id = auth.uid())
      AND name LIKE t.client_id::text || '/task-evidence/%'
  )
);

DROP POLICY IF EXISTS finance_task_evidence_write ON storage.objects;
CREATE POLICY finance_task_evidence_write ON storage.objects
FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'client-files'
  AND EXISTS (
    SELECT 1 FROM public.client_tasks t
    JOIN public.client_module_assignments a
      ON a.launch_id = t.launch_id AND a.client_id = t.client_id AND a.module_code = 'FIN'
    WHERE t.module_code = 'FIN' AND t.phase = 'onboarding'
      AND (a.primary_user_id = auth.uid() OR a.backup_user_id = auth.uid())
      AND name LIKE t.client_id::text || '/task-evidence/%'
  )
);

COMMIT;

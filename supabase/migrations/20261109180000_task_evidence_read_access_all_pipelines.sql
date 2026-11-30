-- Let a signed-in user open task evidence only when they can view that task.
-- Manager (admin/management) and BD-manager access is preserved; GBP file
-- access remains unchanged. New task evidence paths include the task UUID for
-- task-level scoping. Legacy task-evidence paths remain readable within the
-- user's existing task scope for that client.
CREATE OR REPLACE FUNCTION public.can_read_client_file(_name text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _parts text[] := storage.foldername(_name);
  _client_id uuid;
  _task_id uuid;
BEGIN
  IF public.is_manager(auth.uid()) OR public.has_role(auth.uid(), 'bd_manager') THEN
    RETURN true;
  END IF;

  IF _parts[2] = 'task-evidence' THEN
    BEGIN
      _client_id := _parts[1]::uuid;
    EXCEPTION WHEN invalid_text_representation THEN
      RETURN false;
    END;

    -- Current layout: <client>/<task-evidence>/<task UUID>/<file>.
    BEGIN
      _task_id := _parts[3]::uuid;
    EXCEPTION WHEN invalid_text_representation THEN
      _task_id := NULL;
    END;

    IF _task_id IS NOT NULL THEN
      RETURN EXISTS (
        SELECT 1
        FROM public.client_tasks t
        WHERE t.id = _task_id
          AND t.client_id = _client_id
          AND public.can_view_task(t.id)
      );
    END IF;

    -- Backward compatibility for files uploaded before task UUIDs were added
    -- to their storage path. Restrict access to users who can view a task for
    -- that same client.
    RETURN EXISTS (
      SELECT 1
      FROM public.client_tasks t
      WHERE t.client_id = _client_id
        AND public.can_view_task(t.id)
    );
  END IF;

  -- Preserve the existing GBP-specific file access rules.
  IF _parts[1] <> 'gbp' THEN
    RETURN false;
  END IF;

  BEGIN
    _client_id := _parts[2]::uuid;
  EXCEPTION WHEN invalid_text_representation THEN
    RETURN false;
  END;

  RETURN public.my_client_id() = _client_id
    OR public.can_view_client_full(_client_id)
    OR EXISTS (
      SELECT 1
      FROM public.client_pipelines cp
      JOIN public.pipelines pl ON pl.id = cp.pipeline_id
      WHERE cp.client_id = _client_id
        AND pl.code = 'gbp'
        AND public.is_staff(auth.uid())
        AND (cp.manager_id = auth.uid() OR cp.backup_manager_id = auth.uid())
    );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.can_read_client_file(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_read_client_file(text) TO authenticated;

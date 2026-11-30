CREATE OR REPLACE FUNCTION public.pending_login_emails()
RETURNS TABLE (id uuid, user_id uuid, to_address text, attempts integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT l.id, l.user_id, l.to_address, l.attempts
  FROM public.login_emails l
  WHERE l.sent_at IS NULL AND l.failed_at IS NULL AND l.attempts < 3
    AND public.login_email_send_allowed(l.user_id)
  ORDER BY l.created_at, l.id
  LIMIT 10;
$$;
COMMENT ON FUNCTION public.pending_login_emails() IS 'Service-role-only eligible login batch: switch gate before LIMIT prevents held owner invites starving staff. Read-only; per-row send gate remains required.';
REVOKE ALL ON FUNCTION public.pending_login_emails() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pending_login_emails() TO service_role;
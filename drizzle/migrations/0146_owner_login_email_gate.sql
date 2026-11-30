CREATE OR REPLACE FUNCTION public.login_email_send_allowed(_user_id uuid) RETURNS boolean
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT COALESCE((SELECT value = 'true'::jsonb FROM app_settings WHERE key = 'email_sending_enabled'), false)
     AND (NOT EXISTS (SELECT 1 FROM user_roles WHERE user_id = _user_id AND role = 'client')
          OR COALESCE((SELECT value = 'true'::jsonb FROM app_settings WHERE key = 'owner_emails_enabled'), false));
$$;
COMMENT ON FUNCTION public.login_email_send_allowed(uuid) IS 'Login emails: main switch must be on; hotel-owner logins additionally need owner_emails_enabled. Service-role only.';
REVOKE ALL ON FUNCTION public.login_email_send_allowed(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.login_email_send_allowed(uuid) TO service_role;
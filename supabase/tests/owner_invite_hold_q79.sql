-- Q79: owner login emails stay held unless BOTH switches are on; staff need the main switch only.
DO $$
DECLARE owner_id uuid; staff_id uuid; n int;
BEGIN
  SELECT ur.user_id INTO owner_id FROM user_roles ur WHERE ur.role='client' LIMIT 1;
  SELECT ur.user_id INTO staff_id FROM user_roles ur WHERE ur.role='team_member'
    AND NOT EXISTS (SELECT 1 FROM user_roles c WHERE c.user_id=ur.user_id AND c.role='client') LIMIT 1;
  ALTER TABLE app_settings DISABLE TRIGGER USER; -- rolled back with the suite
  UPDATE app_settings SET value='false'::jsonb WHERE key IN ('email_sending_enabled','owner_emails_enabled');
  IF public.login_email_send_allowed(owner_id) THEN RAISE EXCEPTION 'FAIL 1 owner allowed with switches off'; END IF;
  IF public.login_email_send_allowed(staff_id) THEN RAISE EXCEPTION 'FAIL 2 staff allowed with main off'; END IF;
  UPDATE app_settings SET value='true'::jsonb WHERE key='email_sending_enabled';
  IF public.login_email_send_allowed(owner_id) THEN RAISE EXCEPTION 'FAIL 3 owner allowed with owner switch off'; END IF;
  IF NOT public.login_email_send_allowed(staff_id) THEN RAISE EXCEPTION 'FAIL 4 staff held with main on'; END IF;
  UPDATE app_settings SET value='true'::jsonb WHERE key='owner_emails_enabled';
  IF NOT public.login_email_send_allowed(owner_id) THEN RAISE EXCEPTION 'FAIL 5 owner held with both on'; END IF;
  IF has_function_privilege('anon','public.login_email_send_allowed(uuid)','EXECUTE')
     OR has_function_privilege('authenticated','public.login_email_send_allowed(uuid)','EXECUTE') THEN
    RAISE EXCEPTION 'FAIL 6 gate callable by app users'; END IF;
  RAISE EXCEPTION 'PASS owner_invite_hold_q79 6/6';
END $$;

-- Mixed queue regression: all fixtures and switch changes roll back; no sender is called.
DO $$
DECLARE
  owner_id uuid;
  staff_id uuid;
  owner_rows uuid[];
  staff_row uuid := gen_random_uuid();
  complete_row uuid := gen_random_uuid();
  failed_row uuid := gen_random_uuid();
  exhausted_row uuid := gen_random_uuid();
  batch uuid[];
  before_rows jsonb;
  after_rows jsonb;
BEGIN
  SELECT user_id INTO owner_id FROM public.user_roles WHERE role = 'client' LIMIT 1;
  SELECT ur.user_id INTO staff_id FROM public.user_roles ur WHERE ur.role = 'team_member'
    AND NOT EXISTS (SELECT 1 FROM public.user_roles c WHERE c.user_id = ur.user_id AND c.role = 'client') LIMIT 1;
  IF owner_id IS NULL OR staff_id IS NULL THEN RAISE EXCEPTION 'FAIL missing owner/staff fixtures'; END IF;
  ALTER TABLE public.app_settings DISABLE TRIGGER USER;
  UPDATE public.app_settings SET value = 'false'::jsonb WHERE key IN ('email_sending_enabled', 'owner_emails_enabled');

  INSERT INTO public.login_emails (user_id, to_address, source, created_at)
  SELECT owner_id, 'queue-owner@example.invalid', 'manual', '1900-01-01'::timestamptz + i * interval '1 second'
  FROM generate_series(1, 12) i;
  SELECT array_agg(id) INTO owner_rows FROM public.login_emails WHERE to_address = 'queue-owner@example.invalid';
  INSERT INTO public.login_emails (id, user_id, to_address, source, created_at, attempts, sent_at, failed_at) VALUES
    (staff_row, staff_id, 'queue-staff@example.invalid', 'manual', '1900-01-02', 0, NULL, NULL),
    (complete_row, staff_id, 'queue-sent@example.invalid', 'manual', '1899-01-01', 0, now(), NULL),
    (failed_row, staff_id, 'queue-failed@example.invalid', 'manual', '1899-01-01', 0, NULL, now()),
    (exhausted_row, staff_id, 'queue-exhausted@example.invalid', 'manual', '1899-01-01', 3, NULL, NULL);
  SELECT jsonb_agg(to_jsonb(l) ORDER BY l.id) INTO before_rows FROM public.login_emails l WHERE l.id = ANY(owner_rows);
  IF EXISTS (SELECT 1 FROM public.pending_login_emails()) THEN RAISE EXCEPTION 'FAIL 1 main switch off must return no rows'; END IF;

  UPDATE public.app_settings SET value = 'true'::jsonb WHERE key = 'email_sending_enabled';
  SELECT array_agg(id) INTO batch FROM public.pending_login_emails();
  IF batch[1] IS DISTINCT FROM staff_row THEN RAISE EXCEPTION 'FAIL 2 twelve older held owners block newer staff'; END IF;
  IF batch && owner_rows THEN RAISE EXCEPTION 'FAIL 3 held owner row selected'; END IF;
  IF batch && ARRAY[complete_row, failed_row, exhausted_row] THEN RAISE EXCEPTION 'FAIL 4 terminal/retry-exhausted rows selected'; END IF;
  SELECT jsonb_agg(to_jsonb(l) ORDER BY l.id) INTO after_rows FROM public.login_emails l WHERE l.id = ANY(owner_rows);
  IF before_rows IS DISTINCT FROM after_rows THEN RAISE EXCEPTION 'FAIL 5 held rows mutated'; END IF;

  UPDATE public.app_settings SET value = 'true'::jsonb WHERE key = 'owner_emails_enabled';
  SELECT array_agg(id) INTO batch FROM public.pending_login_emails();
  IF cardinality(batch) <> 10 OR NOT batch <@ owner_rows THEN RAISE EXCEPTION 'FAIL 6 released owners must resume oldest-first within ten-row limit'; END IF;
  IF has_function_privilege('anon', 'public.pending_login_emails()', 'EXECUTE')
    OR has_function_privilege('authenticated', 'public.pending_login_emails()', 'EXECUTE')
    OR NOT has_function_privilege('service_role', 'public.pending_login_emails()', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL 7 queue must remain service-role-only';
  END IF;
  RAISE EXCEPTION 'PASS login_email_queue_q80 7/7';
END $$;
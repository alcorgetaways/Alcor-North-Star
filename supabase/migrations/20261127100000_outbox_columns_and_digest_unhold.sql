-- Migration: Add missing outbox columns and unhold digests when email sending is enabled
-- Impact: Fixes outbox-sender 500 errors; dispatches staff digests at 9:30 AM IST Mon-Sat.

-- 1. Add missing columns expected by src/routes/api/public/hooks/outbox-sender.ts
ALTER TABLE public.client_message_outbox
  ADD COLUMN IF NOT EXISTS invoice_name text,
  ADD COLUMN IF NOT EXISTS payment_email_draft_id uuid;

-- 2. Update queue_overdue_digest to unhold emails when email_sending_enabled is true
CREATE OR REPLACE FUNCTION public.queue_overdue_digest(_at timestamp with time zone DEFAULT now())
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE 
  r record; 
  i uuid; 
  n int := 0;
  is_enabled boolean;
BEGIN
  -- Check if global email sending is enabled in app_settings
  SELECT coalesce((value)::boolean, false) INTO is_enabled
  FROM public.app_settings 
  WHERE key = 'email_sending_enabled';

  FOR r IN SELECT * FROM public.build_task_digests(_at) LOOP
    i := NULL;
    INSERT INTO public.staff_digest_outbox(
      user_id,
      slot_at,
      to_address,
      subject,
      body,
      items,
      held,
      email_skipped
    )
    VALUES (
      r.user_id,
      _at,
      r.email,
      r.subject,
      r.body,
      r.items,
      NOT coalesce(is_enabled, false),
      CASE 
        WHEN r.email IS NULL THEN 'no_email' 
        WHEN NOT r.wants_email THEN 'opted_out' 
      END
    )
    ON CONFLICT (user_id, slot_at) DO NOTHING 
    RETURNING id INTO i;

    IF i IS NOT NULL THEN
      INSERT INTO public.notifications(user_id, title, body, link, kind) 
      VALUES (r.user_id, r.subject, r.body, '/my-tasks', 'overdue_digest');
      n := n + 1;
    END IF;
  END LOOP;
  RETURN n;
END $function$;

REVOKE ALL ON FUNCTION public.queue_overdue_digest(timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.queue_overdue_digest(timestamptz) TO service_role;

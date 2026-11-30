BEGIN;

-- 1. Register staff_emails_enabled setting (default: false, stays held until Manu approves)
INSERT INTO public.app_settings (key, value)
VALUES ('staff_emails_enabled', 'false'::jsonb)
ON CONFLICT (key) DO NOTHING;

-- 2. Update build_task_digests to support 09:30 AM IST (Monday to Saturday)
CREATE OR REPLACE FUNCTION public.build_task_digests(_at timestamp with time zone)
 RETURNS TABLE(user_id uuid, email text, wants_email boolean, subject text, body text, items jsonb, overdue_n integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  local_at timestamp := _at AT TIME ZONE 'Asia/Kolkata';
  d date := local_at::date;
  morning boolean := local_at::time IN ('09:30'::time, '11:00'::time);
  r record;
  b text;
  sec record;
BEGIN
  -- Monday-Saturday check (ISO DOW 7 is Sunday), exclude company holidays, check valid slot
  IF extract(isodow FROM local_at) = 7
     OR EXISTS (SELECT 1 FROM activity_holidays WHERE day = d)
     OR local_at::time NOT IN ('09:30'::time, '11:00'::time, '15:00'::time, '18:00'::time) THEN
    RETURN;
  END IF;

  FOR r IN SELECT x.user_id uid, p.email em, p.email_task_reminders wr,
      jsonb_agg(x.item ORDER BY x.item->>'due', x.item->>'hotel', x.item->>'name') its,
      count(*) FILTER (WHERE x.item->>'section'='overdue')::int ov,
      count(*) FILTER (WHERE x.item->>'section'='today')::int td,
      count(*) FILTER (WHERE x.item->>'section'='upcoming')::int up
    FROM task_digest_items(d) x
    JOIN profiles p ON p.id = x.user_id AND p.status = 'active'
    WHERE public.is_staff(p.id) AND NOT has_role(p.id, 'client')
    GROUP BY x.user_id, p.email, p.email_task_reminders LOOP

    CONTINUE WHEN NOT morning AND r.ov = 0;

    b := '';
    FOR sec IN SELECT * FROM (VALUES ('overdue','Overdue',1),('today','Due today',2),('upcoming','Due in the next 2 working days',3)) s(k,title,o) ORDER BY o LOOP
      IF EXISTS (SELECT 1 FROM jsonb_array_elements(r.its) v WHERE v->>'section' = sec.k) THEN
        b := b || CASE WHEN b = '' THEN '' ELSE E'\n\n' END || sec.title || E'\n' ||
          (SELECT string_agg((v->>'hotel')||' · '||(v->>'name')||CASE WHEN (v->>'backup')::boolean THEN ' (as backup)' ELSE '' END
            ||' · due '||to_char((v->>'due')::date,'DD Mon')
            ||CASE WHEN (v->>'days_overdue')::int > 0 THEN ' · '||(v->>'days_overdue')||' day'||CASE WHEN (v->>'days_overdue')::int=1 THEN '' ELSE 's' END||' overdue' ELSE '' END
            ||' · https://northstar.alcorgetaways.com'||(v->>'link'), E'\n' ORDER BY v->>'due', v->>'hotel', v->>'name')
           FROM jsonb_array_elements(r.its) v WHERE v->>'section' = sec.k);
      END IF;
    END LOOP;

    user_id := r.uid;
    email := r.em;
    wants_email := r.wr AND r.em IS NOT NULL;
    items := r.its;
    overdue_n := r.ov;
    body := b;
    subject := 'Your tasks · ' || concat_ws(' · ', CASE WHEN r.ov > 0 THEN r.ov || ' overdue' END, CASE WHEN r.td > 0 THEN r.td || ' due today' END, CASE WHEN r.up > 0 THEN r.up || ' coming up' END) || ' · ' || to_char(local_at, 'DD Mon HH24:MI');

    RETURN NEXT;
  END LOOP;
END $function$;

-- 3. Reschedule the daily digest pg_cron job to 9:30 AM IST (04:00 UTC), Mon–Sat
DO $cron$
BEGIN
  PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'north-star-overdue-digest';
  -- 04:00 UTC = 09:30 AM IST (UTC+5:30)
  PERFORM cron.schedule('north-star-overdue-digest', '0 4 * * 1-6', 'SELECT public.run_overdue_digest();');
END $cron$;

-- 4. Update outbox-sender cron job (Job 6) to trigger when unheld staff digests exist
DO $cron$
BEGIN
  PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'north-star-outbox-sender';
  PERFORM cron.schedule('north-star-outbox-sender', '*/5 * * * *', $cmd$
    SELECT net.http_post(
      url := 'https://project--2b7cb367-d0e4-44b0-82d8-df3e72ee37ee.lovable.app/api/public/hooks/outbox-sender',
      headers := jsonb_build_object('Content-Type','application/json','x-cron-secret',(SELECT secret FROM public.cron_secrets WHERE name='outbox_sender')),
      body := '{}'::jsonb
    ) WHERE EXISTS (
      SELECT 1 FROM public.client_message_outbox
      WHERE channel = 'email' AND sent_at IS NULL AND failed_at IS NULL AND attempts < 3
    ) OR EXISTS (
      SELECT 1 FROM public.staff_digest_outbox
      WHERE held = false AND sent_at IS NULL AND failed_at IS NULL AND email_skipped IS NULL AND attempts < 3
    );
  $cmd$);
END $cron$;

COMMIT;

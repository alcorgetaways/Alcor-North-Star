-- Leave & Attendance master build (owner approval 19 Nov 2026), modelled on Automate Business HRMS.
-- Defaults approved by the owner: CL 12 · SL 8 · EL 15 paid, LWP 6 unpaid; backdated 30 / advance 90
-- days; shift 10:00 IST with 15-min grace; selfie + geofence punches (no face match — DPDP consent
-- needed first); office location(s) and radius entered by admin in Settings.
-- Reuses: activity_holidays (company holidays), staff_week_offs + is_off_day (from TD master),
-- profiles.reporting_manager_id + reports_to() (approver chain), notifications, staff_digest_outbox.
-- Impact (code + live DB 19 Nov): new tables/RPCs below, profiles.attendance_mode (+guard trigger),
-- storage bucket attendance-selfies. Screens: /attendance (new), sidebar, access.ts. Nothing existing
-- reads these tables; HR page untouched. All writes go through the RPCs (tables are read-only to users).
-- Re-runnable.

-- ───────────────────────── 0. Who may see / approve someone's leave & attendance ─────────────────────────
CREATE OR REPLACE FUNCTION public.la_can_view(_user uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT auth.uid() IS NOT NULL AND NOT public.has_role(auth.uid(), 'client') AND (
    _user = auth.uid() OR public.is_manager(auth.uid()) OR public.has_role(auth.uid(), 'hr') OR public.reports_to(auth.uid(), _user));
$$;
CREATE OR REPLACE FUNCTION public.la_can_approve(_user uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT auth.uid() IS NOT NULL AND _user <> auth.uid() AND NOT public.has_role(auth.uid(), 'client') AND (
    public.is_manager(auth.uid()) OR public.has_role(auth.uid(), 'hr') OR public.reports_to(auth.uid(), _user));
$$;
CREATE OR REPLACE FUNCTION public.la_is_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT auth.uid() IS NOT NULL AND (public.is_manager(auth.uid()) OR public.has_role(auth.uid(), 'hr'));
$$;
REVOKE ALL ON FUNCTION public.la_can_view(uuid), public.la_can_approve(uuid), public.la_is_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.la_can_view(uuid), public.la_can_approve(uuid), public.la_is_admin() TO authenticated, service_role;

-- Tell the people who decide (reporting manager, else admin/management/HR).
CREATE OR REPLACE FUNCTION public.la_notify_approvers(_user uuid, _title text, _body text, _link text, _kind text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE mgr uuid := (SELECT reporting_manager_id FROM profiles WHERE id = _user);
BEGIN
  IF mgr IS NOT NULL AND EXISTS (SELECT 1 FROM profiles WHERE id = mgr AND status = 'active') THEN
    INSERT INTO notifications(user_id, title, body, link, kind) VALUES (mgr, _title, _body, _link, _kind);
  ELSE
    INSERT INTO notifications(user_id, title, body, link, kind)
    SELECT DISTINCT r.user_id, _title, _body, _link, _kind FROM user_roles r JOIN profiles p ON p.id = r.user_id AND p.status = 'active'
    WHERE r.role IN ('admin','management','hr') AND r.user_id <> _user;
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.la_notify_approvers(uuid, text, text, text, text) FROM PUBLIC, anon, authenticated;

-- ───────────────────────── 1. Leave types & allotments ─────────────────────────
CREATE TABLE IF NOT EXISTS public.leave_types (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE CHECK (code ~ '^[A-Z]{2,6}$'),
  name text NOT NULL CHECK (btrim(name) <> ''),
  description text,
  allotted_per_year numeric(5,2) NOT NULL DEFAULT 0 CHECK (allotted_per_year BETWEEN 0 AND 365),
  paid boolean NOT NULL DEFAULT true,
  backdated_days integer NOT NULL DEFAULT 30 CHECK (backdated_days BETWEEN 0 AND 365),
  advance_days integer NOT NULL DEFAULT 90 CHECK (advance_days BETWEEN 0 AND 365),
  include_holidays boolean NOT NULL DEFAULT false,
  include_week_offs boolean NOT NULL DEFAULT false,
  allow_half boolean NOT NULL DEFAULT true,
  allow_quarter boolean NOT NULL DEFAULT false,
  active boolean NOT NULL DEFAULT true,
  sort integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.leave_types(code, name, description, allotted_per_year, paid, sort) VALUES
  ('CL', 'Casual leave', 'Short personal needs', 12, true, 1),
  ('SL', 'Sick leave', 'Illness or medical appointments', 8, true, 2),
  ('EL', 'Earned leave', 'Planned holidays', 15, true, 3),
  ('LWP', 'Leave without pay', 'Unpaid leave beyond paid balances', 6, false, 4)
ON CONFLICT (code) DO NOTHING;

-- Optional per-person override of a year's allotment (else the type's allotted_per_year).
CREATE TABLE IF NOT EXISTS public.leave_allotments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id),
  leave_type_id uuid NOT NULL REFERENCES public.leave_types(id),
  year integer NOT NULL CHECK (year BETWEEN 2020 AND 2100),
  days numeric(5,2) NOT NULL CHECK (days BETWEEN 0 AND 365),
  UNIQUE (user_id, leave_type_id, year)
);

-- ───────────────────────── 2. Leave requests (one row per day) ─────────────────────────
CREATE TABLE IF NOT EXISTS public.leave_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id),
  leave_type_id uuid NOT NULL REFERENCES public.leave_types(id),
  from_date date NOT NULL,
  to_date date NOT NULL,
  reason text NOT NULL CHECK (btrim(reason) <> ''),
  attachment_path text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','partial','cancelled')),
  approver_id uuid REFERENCES public.profiles(id),
  decided_by uuid REFERENCES public.profiles(id),
  decided_at timestamptz,
  decision_remark text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (to_date >= from_date)
);
CREATE INDEX IF NOT EXISTS leave_requests_user_idx ON public.leave_requests(user_id, from_date);
CREATE INDEX IF NOT EXISTS leave_requests_pending_idx ON public.leave_requests(status) WHERE status = 'pending';

CREATE TABLE IF NOT EXISTS public.leave_request_days (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES public.leave_requests(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id),
  day date NOT NULL,
  unit text NOT NULL CHECK (unit IN ('full','h1','h2','q1','q2','q3','q4')),
  amount numeric(3,2) NOT NULL CHECK (amount IN (1, 0.5, 0.25)),
  counted boolean NOT NULL DEFAULT true,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','cancelled')),
  UNIQUE (request_id, day)
);
CREATE INDEX IF NOT EXISTS leave_request_days_user_day_idx ON public.leave_request_days(user_id, day);

-- ───────────────────────── 3. Attendance ─────────────────────────
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS attendance_mode text NOT NULL DEFAULT 'office_geofence';
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='profiles_attendance_mode_check') THEN
    ALTER TABLE public.profiles ADD CONSTRAINT profiles_attendance_mode_check CHECK (attendance_mode IN ('office_geofence','remote_allowed','field'));
  END IF;
END $c$;

CREATE OR REPLACE FUNCTION public.guard_profile_self_update()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
BEGIN
  IF coalesce(auth.role(),'') = 'service_role' OR auth.uid() IS NULL OR public.is_manager(auth.uid()) THEN
    RETURN NEW;
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.client_id IS DISTINCT FROM OLD.client_id
     OR NEW.status IS DISTINCT FROM OLD.status
     OR NEW.department IS DISTINCT FROM OLD.department
     OR NEW.email IS DISTINCT FROM OLD.email
     OR NEW.launch_roles IS DISTINCT FROM OLD.launch_roles
     OR NEW.joined_on IS DISTINCT FROM OLD.joined_on
     OR NEW.source_sheet_status IS DISTINCT FROM OLD.source_sheet_status
     OR NEW.reporting_manager_id IS DISTINCT FROM OLD.reporting_manager_id
     OR NEW.attendance_mode IS DISTINCT FROM OLD.attendance_mode THEN
    RAISE EXCEPTION 'You can only update your name, mobile and photo';
  END IF;
  RETURN NEW;
END;
$function$;

-- Admin sets attendance modes through this (HR is not a "manager" for the profile guard).
CREATE OR REPLACE FUNCTION public.set_attendance_mode(_user uuid, _mode text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.la_is_admin() THEN RAISE EXCEPTION 'Admin, management or HR only'; END IF;
  IF _mode NOT IN ('office_geofence','remote_allowed','field') THEN RAISE EXCEPTION 'Unknown attendance mode'; END IF;
  UPDATE profiles SET attendance_mode = _mode WHERE id = _user AND client_id IS NULL;
END $$;
REVOKE ALL ON FUNCTION public.set_attendance_mode(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_attendance_mode(uuid, text) TO authenticated;

CREATE TABLE IF NOT EXISTS public.attendance_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  shift_start time NOT NULL DEFAULT '10:00',
  grace_minutes integer NOT NULL DEFAULT 15 CHECK (grace_minutes BETWEEN 0 AND 240),
  selfie_required boolean NOT NULL DEFAULT true,
  max_accuracy_m integer NOT NULL DEFAULT 150 CHECK (max_accuracy_m BETWEEN 10 AND 5000),
  updated_by uuid REFERENCES public.profiles(id),
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.attendance_settings(id) VALUES (true) ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.work_locations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (btrim(name) <> ''),
  lat double precision NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng double precision NOT NULL CHECK (lng BETWEEN -180 AND 180),
  radius_m integer NOT NULL DEFAULT 200 CHECK (radius_m BETWEEN 25 AND 5000),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.attendance_punches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id),
  kind text NOT NULL CHECK (kind IN ('in','out')),
  at timestamptz NOT NULL DEFAULT now(),
  day date NOT NULL,
  lat double precision, lng double precision, accuracy_m double precision,
  selfie_path text,
  location_id uuid REFERENCES public.work_locations(id),
  distance_m integer,
  within_fence boolean,
  mode text NOT NULL,
  source text NOT NULL DEFAULT 'app' CHECK (source IN ('app','regularization')),
  regularization_id uuid
);
CREATE INDEX IF NOT EXISTS attendance_punches_user_day_idx ON public.attendance_punches(user_id, day, at);

CREATE TABLE IF NOT EXISTS public.attendance_regularizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id),
  day date NOT NULL,
  login_time time NOT NULL,
  logout_time time NOT NULL,
  reason text NOT NULL CHECK (btrim(reason) <> ''),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','cancelled')),
  decided_by uuid REFERENCES public.profiles(id),
  decided_at timestamptz,
  decision_remark text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (logout_time > login_time)
);
CREATE UNIQUE INDEX IF NOT EXISTS attendance_regularizations_open_day ON public.attendance_regularizations(user_id, day) WHERE status IN ('pending','approved');

-- ───────────────────────── 4. Grants & read policies (writes only through RPCs) ─────────────────────────
REVOKE ALL ON public.leave_types, public.leave_allotments, public.leave_requests, public.leave_request_days,
  public.attendance_settings, public.work_locations, public.attendance_punches, public.attendance_regularizations
  FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.leave_types, public.leave_allotments, public.leave_requests, public.leave_request_days,
  public.attendance_settings, public.work_locations, public.attendance_punches, public.attendance_regularizations TO authenticated;
GRANT INSERT, UPDATE ON public.leave_types, public.attendance_settings, public.work_locations, public.leave_allotments TO authenticated;
GRANT DELETE ON public.leave_allotments, public.work_locations TO authenticated;
GRANT ALL ON public.leave_types, public.leave_allotments, public.leave_requests, public.leave_request_days,
  public.attendance_settings, public.work_locations, public.attendance_punches, public.attendance_regularizations TO service_role;
ALTER TABLE public.leave_types ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leave_allotments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leave_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leave_request_days ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.work_locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_punches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_regularizations ENABLE ROW LEVEL SECURITY;

DO $p$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['leave_types','attendance_settings','work_locations'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS %1$s_read ON public.%1$s', t);
    EXECUTE format('DROP POLICY IF EXISTS %1$s_admin ON public.%1$s', t);
    EXECUTE format('CREATE POLICY %1$s_read ON public.%1$s FOR SELECT TO authenticated USING (NOT public.has_role(auth.uid(), ''client''))', t);
    EXECUTE format('CREATE POLICY %1$s_admin ON public.%1$s FOR ALL TO authenticated USING (public.la_is_admin()) WITH CHECK (public.la_is_admin())', t);
  END LOOP;
END $p$;
DROP POLICY IF EXISTS leave_allotments_read ON public.leave_allotments;
DROP POLICY IF EXISTS leave_allotments_admin ON public.leave_allotments;
CREATE POLICY leave_allotments_read ON public.leave_allotments FOR SELECT TO authenticated USING (public.la_can_view(user_id));
CREATE POLICY leave_allotments_admin ON public.leave_allotments FOR ALL TO authenticated USING (public.la_is_admin()) WITH CHECK (public.la_is_admin());
DROP POLICY IF EXISTS leave_requests_read ON public.leave_requests;
CREATE POLICY leave_requests_read ON public.leave_requests FOR SELECT TO authenticated USING (public.la_can_view(user_id));
DROP POLICY IF EXISTS leave_request_days_read ON public.leave_request_days;
CREATE POLICY leave_request_days_read ON public.leave_request_days FOR SELECT TO authenticated USING (public.la_can_view(user_id));
DROP POLICY IF EXISTS attendance_punches_read ON public.attendance_punches;
CREATE POLICY attendance_punches_read ON public.attendance_punches FOR SELECT TO authenticated USING (public.la_can_view(user_id));
DROP POLICY IF EXISTS attendance_regularizations_read ON public.attendance_regularizations;
CREATE POLICY attendance_regularizations_read ON public.attendance_regularizations FOR SELECT TO authenticated USING (public.la_can_view(user_id));

-- ───────────────────────── 5. Leave balance ─────────────────────────
CREATE OR REPLACE FUNCTION public.leave_balances(_user uuid DEFAULT NULL, _year integer DEFAULT NULL)
RETURNS TABLE(leave_type_id uuid, code text, name text, paid boolean, allotted numeric, used numeric, pending numeric, balance numeric)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE u uuid := coalesce(_user, auth.uid()); y int := coalesce(_year, extract(year FROM (now() AT TIME ZONE 'Asia/Kolkata'))::int);
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.la_can_view(u) THEN RAISE EXCEPTION 'Not allowed'; END IF;
  RETURN QUERY
  SELECT t.id, t.code, t.name, t.paid,
    coalesce(a.days, t.allotted_per_year),
    coalesce(sum(d.amount) FILTER (WHERE d.status = 'approved' AND d.counted), 0),
    coalesce(sum(d.amount) FILTER (WHERE d.status = 'pending' AND d.counted), 0),
    coalesce(a.days, t.allotted_per_year)
      - coalesce(sum(d.amount) FILTER (WHERE d.status IN ('approved','pending') AND d.counted), 0)
  FROM leave_types t
  LEFT JOIN leave_allotments a ON a.leave_type_id = t.id AND a.user_id = u AND a.year = y
  LEFT JOIN leave_requests r ON r.leave_type_id = t.id AND r.user_id = u
  LEFT JOIN leave_request_days d ON d.request_id = r.id AND extract(year FROM d.day) = y
  WHERE t.active
  GROUP BY t.id, t.code, t.name, t.paid, a.days, t.allotted_per_year, t.sort
  ORDER BY t.sort, t.name;
END $$;
REVOKE ALL ON FUNCTION public.leave_balances(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.leave_balances(uuid, integer) TO authenticated, service_role;

-- ───────────────────────── 6. Apply / decide / cancel leave ─────────────────────────
-- _days: [{"day":"2026-11-20","unit":"full"|"h1"|"h2"|"q1".."q4"}, …]
CREATE OR REPLACE FUNCTION public.apply_leave(_leave_type uuid, _days jsonb, _reason text, _attachment_path text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  me uuid := auth.uid(); t leave_types; today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  req uuid; d record; amt numeric; counted_total numeric := 0; bal numeric; first_day date; last_day date; n int;
BEGIN
  IF me IS NULL OR NOT public.is_active_internal_staff(me) THEN RAISE EXCEPTION 'Only active team members can apply for leave'; END IF;
  SELECT * INTO t FROM leave_types WHERE id = _leave_type AND active;
  IF t.id IS NULL THEN RAISE EXCEPTION 'Choose a leave type'; END IF;
  IF coalesce(btrim(_reason), '') = '' THEN RAISE EXCEPTION 'A reason is required'; END IF;
  IF jsonb_typeof(_days) <> 'array' OR jsonb_array_length(_days) = 0 THEN RAISE EXCEPTION 'Pick at least one day'; END IF;
  IF jsonb_array_length(_days) > 60 THEN RAISE EXCEPTION 'Apply for at most 60 days at a time'; END IF;
  IF _attachment_path IS NOT NULL AND split_part(_attachment_path, '/', 1) <> me::text THEN RAISE EXCEPTION 'Invalid attachment'; END IF;

  SELECT min((x->>'day')::date), max((x->>'day')::date), count(DISTINCT x->>'day') INTO first_day, last_day, n FROM jsonb_array_elements(_days) x;
  IF n <> jsonb_array_length(_days) THEN RAISE EXCEPTION 'Each day can appear only once'; END IF;
  IF first_day < today - t.backdated_days THEN RAISE EXCEPTION '% can be applied at most % days back', t.name, t.backdated_days; END IF;
  IF last_day > today + t.advance_days THEN RAISE EXCEPTION '% can be applied at most % days ahead', t.name, t.advance_days; END IF;
  IF EXISTS (SELECT 1 FROM leave_request_days ld JOIN jsonb_array_elements(_days) x ON (x->>'day')::date = ld.day
             WHERE ld.user_id = me AND ld.status IN ('pending','approved')) THEN
    RAISE EXCEPTION 'You already have leave on one of these days';
  END IF;

  INSERT INTO leave_requests(user_id, leave_type_id, from_date, to_date, reason, attachment_path, approver_id)
  VALUES (me, t.id, first_day, last_day, btrim(_reason), _attachment_path, (SELECT reporting_manager_id FROM profiles WHERE id = me))
  RETURNING id INTO req;

  FOR d IN SELECT (x->>'day')::date AS day, coalesce(x->>'unit', 'full') AS unit FROM jsonb_array_elements(_days) x LOOP
    IF d.unit NOT IN ('full','h1','h2','q1','q2','q3','q4') THEN RAISE EXCEPTION 'Unknown leave unit %', d.unit; END IF;
    IF d.unit IN ('h1','h2') AND NOT t.allow_half THEN RAISE EXCEPTION '% does not allow half days', t.name; END IF;
    IF d.unit LIKE 'q%' AND NOT t.allow_quarter THEN RAISE EXCEPTION '% does not allow quarter days', t.name; END IF;
    amt := CASE WHEN d.unit = 'full' THEN 1 WHEN d.unit LIKE 'h%' THEN 0.5 ELSE 0.25 END;
    INSERT INTO leave_request_days(request_id, user_id, day, unit, amount, counted)
    VALUES (req, me, d.day, d.unit, amt,
      NOT ((EXISTS (SELECT 1 FROM activity_holidays h WHERE h.day = d.day) AND NOT t.include_holidays)
        OR (extract(dow FROM d.day)::smallint = ANY (coalesce((SELECT w.weekdays FROM staff_week_offs w WHERE w.user_id = me),
              (SELECT w.weekdays FROM staff_week_offs w WHERE w.user_id IS NULL), '{0}'::smallint[])) AND NOT t.include_week_offs)));
  END LOOP;

  SELECT coalesce(sum(amount), 0) INTO counted_total FROM leave_request_days WHERE request_id = req AND counted;
  IF counted_total = 0 THEN RAISE EXCEPTION 'Every chosen day is a holiday or weekly off — nothing to apply'; END IF;
  SELECT b.balance INTO bal FROM public.leave_balances(me, extract(year FROM first_day)::int) b WHERE b.leave_type_id = t.id;
  IF bal < 0 THEN RAISE EXCEPTION 'Not enough % balance (short by % day(s))', t.name, -bal; END IF;

  PERFORM la_notify_approvers(me, 'Leave request: ' || (SELECT full_name FROM profiles WHERE id = me),
    t.name || ' · ' || counted_total || ' day(s) · ' || to_char(first_day, 'DD Mon') || CASE WHEN last_day > first_day THEN ' – ' || to_char(last_day, 'DD Mon') ELSE '' END,
    '/attendance?view=approvals', 'leave_request');
  RETURN req;
END $$;
REVOKE ALL ON FUNCTION public.apply_leave(uuid, jsonb, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apply_leave(uuid, jsonb, text, text) TO authenticated;

-- _decision: 'approve' | 'reject'; _rejected_days: day ids to reject while approving the rest (partial).
CREATE OR REPLACE FUNCTION public.decide_leave(_request uuid, _decision text, _remark text, _rejected_days uuid[] DEFAULT '{}')
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r leave_requests; st text; ok int; bad int;
BEGIN
  SELECT * INTO r FROM leave_requests WHERE id = _request FOR UPDATE;
  IF r.id IS NULL THEN RAISE EXCEPTION 'Leave request not found'; END IF;
  IF NOT public.la_can_approve(r.user_id) THEN RAISE EXCEPTION 'Only the reporting manager, HR or management can decide (never your own leave)'; END IF;
  IF r.status <> 'pending' THEN RAISE EXCEPTION 'This request is already %', r.status; END IF;
  IF coalesce(btrim(_remark), '') = '' THEN RAISE EXCEPTION 'A remark is required'; END IF;
  IF _decision = 'reject' THEN
    UPDATE leave_request_days SET status = 'rejected' WHERE request_id = r.id;
  ELSIF _decision = 'approve' THEN
    UPDATE leave_request_days SET status = CASE WHEN id = ANY (coalesce(_rejected_days, '{}')) THEN 'rejected' ELSE 'approved' END WHERE request_id = r.id;
  ELSE RAISE EXCEPTION 'Decision must be approve or reject'; END IF;
  SELECT count(*) FILTER (WHERE status = 'approved'), count(*) FILTER (WHERE status = 'rejected') INTO ok, bad FROM leave_request_days WHERE request_id = r.id;
  st := CASE WHEN ok = 0 THEN 'rejected' WHEN bad = 0 THEN 'approved' ELSE 'partial' END;
  UPDATE leave_requests SET status = st, decided_by = auth.uid(), decided_at = now(), decision_remark = btrim(_remark) WHERE id = r.id;
  INSERT INTO notifications(user_id, title, body, link, kind)
  VALUES (r.user_id, 'Leave ' || CASE st WHEN 'partial' THEN 'partly approved' ELSE st END, btrim(_remark), '/attendance?view=leave', 'leave_decision');
  RETURN st;
END $$;
REVOKE ALL ON FUNCTION public.decide_leave(uuid, text, text, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.decide_leave(uuid, text, text, uuid[]) TO authenticated;

CREATE OR REPLACE FUNCTION public.cancel_leave(_request uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r leave_requests;
BEGIN
  SELECT * INTO r FROM leave_requests WHERE id = _request FOR UPDATE;
  IF r.id IS NULL OR r.user_id <> auth.uid() THEN RAISE EXCEPTION 'Leave request not found'; END IF;
  IF r.status <> 'pending' THEN RAISE EXCEPTION 'Only pending requests can be withdrawn; ask your manager to change a decided one'; END IF;
  UPDATE leave_request_days SET status = 'cancelled' WHERE request_id = r.id;
  UPDATE leave_requests SET status = 'cancelled', decided_at = now() WHERE id = r.id;
END $$;
REVOKE ALL ON FUNCTION public.cancel_leave(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_leave(uuid) TO authenticated;

-- ───────────────────────── 7. Punch in / out (server time, geofence, selfie) ─────────────────────────
CREATE OR REPLACE FUNCTION public.distance_m(_lat1 double precision, _lng1 double precision, _lat2 double precision, _lng2 double precision)
RETURNS integer LANGUAGE sql IMMUTABLE AS $$
  SELECT round(2 * 6371000 * asin(sqrt(power(sin(radians(_lat2 - _lat1) / 2), 2)
    + cos(radians(_lat1)) * cos(radians(_lat2)) * power(sin(radians(_lng2 - _lng1) / 2), 2))))::int;
$$;

CREATE OR REPLACE FUNCTION public.attendance_punch(_kind text, _lat double precision, _lng double precision, _accuracy double precision, _selfie_path text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  me uuid := auth.uid(); s attendance_settings; mode text; today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  last_kind text; loc record; inside boolean; slack double precision; pid uuid;
BEGIN
  IF me IS NULL OR NOT public.is_active_internal_staff(me) THEN RAISE EXCEPTION 'Only active team members can punch'; END IF;
  IF _kind NOT IN ('in','out') THEN RAISE EXCEPTION 'Punch must be in or out'; END IF;
  SELECT * INTO s FROM attendance_settings WHERE id;
  SELECT attendance_mode INTO mode FROM profiles WHERE id = me;
  -- in / out must alternate; the day's first punch is a login.
  SELECT kind INTO last_kind FROM attendance_punches WHERE user_id = me AND day = today ORDER BY at DESC LIMIT 1;
  IF _kind = 'in' AND last_kind = 'in' THEN RAISE EXCEPTION 'You are already logged in — log out first'; END IF;
  IF _kind = 'out' AND coalesce(last_kind, 'out') = 'out' THEN RAISE EXCEPTION 'Log in before logging out'; END IF;
  IF s.selfie_required THEN
    IF _selfie_path IS NULL OR split_part(_selfie_path, '/', 1) <> me::text
       OR NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'attendance-selfies' AND o.name = _selfie_path) THEN
      RAISE EXCEPTION 'Take a selfie to punch';
    END IF;
  END IF;
  IF _lat IS NULL OR _lng IS NULL THEN
    IF mode <> 'field' THEN RAISE EXCEPTION 'Turn on location to punch'; END IF;
  END IF;
  SELECT NULL::uuid AS id, NULL::int AS dist, NULL::int AS radius_m, NULL::text AS name INTO loc;
  IF _lat IS NOT NULL THEN
    SELECT w.id, public.distance_m(_lat, _lng, w.lat, w.lng) AS dist, w.radius_m, w.name INTO loc
    FROM work_locations w WHERE w.active ORDER BY public.distance_m(_lat, _lng, w.lat, w.lng) LIMIT 1;
  END IF;
  slack := least(coalesce(_accuracy, s.max_accuracy_m), s.max_accuracy_m);
  inside := loc.id IS NOT NULL AND loc.dist <= loc.radius_m + slack;
  IF mode = 'office_geofence' THEN
    IF loc.id IS NULL THEN RAISE EXCEPTION 'The office location is not set yet — ask admin to add it in Leave & Attendance settings'; END IF;
    IF NOT inside THEN RAISE EXCEPTION 'You are % m from % — punch from the office or ask for regularization', loc.dist, loc.name; END IF;
  END IF;
  INSERT INTO attendance_punches(user_id, kind, day, lat, lng, accuracy_m, selfie_path, location_id, distance_m, within_fence, mode)
  VALUES (me, _kind, today, _lat, _lng, _accuracy, _selfie_path, loc.id, loc.dist, inside, mode)
  RETURNING id INTO pid;
  RETURN jsonb_build_object('id', pid, 'at', now(), 'within_fence', inside, 'distance_m', loc.dist, 'location', loc.name);
END $$;
REVOKE ALL ON FUNCTION public.attendance_punch(text, double precision, double precision, double precision, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.attendance_punch(text, double precision, double precision, double precision, text) TO authenticated;

-- ───────────────────────── 8. Regularization ─────────────────────────
CREATE OR REPLACE FUNCTION public.request_regularization(_day date, _login time, _logout time, _reason text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE me uuid := auth.uid(); today date := (now() AT TIME ZONE 'Asia/Kolkata')::date; rid uuid;
BEGIN
  IF me IS NULL OR NOT public.is_active_internal_staff(me) THEN RAISE EXCEPTION 'Only active team members can regularize'; END IF;
  IF _day > today THEN RAISE EXCEPTION 'You cannot regularize a future day'; END IF;
  IF _day < today - 30 THEN RAISE EXCEPTION 'Regularize within 30 days'; END IF;
  IF _logout <= _login THEN RAISE EXCEPTION 'Logout must be after login'; END IF;
  IF coalesce(btrim(_reason), '') = '' THEN RAISE EXCEPTION 'A reason is required'; END IF;
  INSERT INTO attendance_regularizations(user_id, day, login_time, logout_time, reason) VALUES (me, _day, _login, _logout, btrim(_reason)) RETURNING id INTO rid;
  PERFORM la_notify_approvers(me, 'Attendance regularization: ' || (SELECT full_name FROM profiles WHERE id = me),
    to_char(_day, 'DD Mon') || ' · ' || to_char(_login, 'HH24:MI') || '–' || to_char(_logout, 'HH24:MI'), '/attendance?view=approvals', 'regularization_request');
  RETURN rid;
EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION 'You already have a regularization for this day';
END $$;
REVOKE ALL ON FUNCTION public.request_regularization(date, time, time, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_regularization(date, time, time, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.decide_regularization(_id uuid, _approve boolean, _remark text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r attendance_regularizations; m text;
BEGIN
  SELECT * INTO r FROM attendance_regularizations WHERE id = _id FOR UPDATE;
  IF r.id IS NULL THEN RAISE EXCEPTION 'Request not found'; END IF;
  IF NOT public.la_can_approve(r.user_id) THEN RAISE EXCEPTION 'Only the reporting manager, HR or management can decide (never your own)'; END IF;
  IF r.status <> 'pending' THEN RAISE EXCEPTION 'Already %', r.status; END IF;
  IF coalesce(btrim(_remark), '') = '' THEN RAISE EXCEPTION 'A remark is required'; END IF;
  UPDATE attendance_regularizations SET status = CASE WHEN _approve THEN 'approved' ELSE 'rejected' END,
    decided_by = auth.uid(), decided_at = now(), decision_remark = btrim(_remark) WHERE id = r.id;
  IF _approve THEN
    SELECT attendance_mode INTO m FROM profiles WHERE id = r.user_id;
    INSERT INTO attendance_punches(user_id, kind, at, day, mode, source, regularization_id) VALUES
      (r.user_id, 'in', (r.day + r.login_time) AT TIME ZONE 'Asia/Kolkata', r.day, m, 'regularization', r.id),
      (r.user_id, 'out', (r.day + r.logout_time) AT TIME ZONE 'Asia/Kolkata', r.day, m, 'regularization', r.id);
  END IF;
  INSERT INTO notifications(user_id, title, body, link, kind)
  VALUES (r.user_id, 'Regularization ' || CASE WHEN _approve THEN 'approved' ELSE 'rejected' END || ' · ' || to_char(r.day, 'DD Mon'), btrim(_remark), '/attendance', 'regularization_decision');
END $$;
REVOKE ALL ON FUNCTION public.decide_regularization(uuid, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.decide_regularization(uuid, boolean, text) TO authenticated;

-- ───────────────────────── 9. Daily summary (report) ─────────────────────────
-- status: present | regularized | leave | half_leave | holiday | week_off | absent | upcoming
CREATE OR REPLACE FUNCTION public.attendance_summary(_from date, _to date, _user uuid DEFAULT NULL)
RETURNS TABLE(user_id uuid, full_name text, day date, first_in timestamptz, last_out timestamptz, worked_minutes integer,
  late boolean, verified boolean, regularized boolean, leave_amount numeric, status text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE s attendance_settings; today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
BEGIN
  IF _to < _from OR _to - _from > 62 THEN RAISE EXCEPTION 'Choose a range of at most 62 days'; END IF;
  SELECT * INTO s FROM attendance_settings WHERE id;
  RETURN QUERY
  WITH people AS (
    SELECT p.id, p.full_name FROM profiles p
    WHERE p.status = 'active' AND p.client_id IS NULL AND public.is_active_internal_staff(p.id)
      AND (_user IS NULL OR p.id = _user) AND public.la_can_view(p.id)
  ), days AS (SELECT g::date AS d FROM generate_series(_from, _to, interval '1 day') g),
  pun AS (
    SELECT a.user_id, a.day, min(a.at) FILTER (WHERE a.kind = 'in') fi, max(a.at) FILTER (WHERE a.kind = 'out') lo,
      bool_or(a.source = 'regularization') reg, bool_and(a.source = 'app') app_only
    FROM attendance_punches a WHERE a.day BETWEEN _from AND _to GROUP BY a.user_id, a.day
  ), lv AS (
    SELECT ld.user_id, ld.day, sum(ld.amount) amt FROM leave_request_days ld
    WHERE ld.day BETWEEN _from AND _to AND ld.status = 'approved' AND ld.counted GROUP BY ld.user_id, ld.day
  )
  SELECT pe.id, pe.full_name, dd.d, pu.fi, pu.lo,
    CASE WHEN pu.fi IS NOT NULL AND pu.lo IS NOT NULL AND pu.lo > pu.fi THEN (extract(epoch FROM pu.lo - pu.fi) / 60)::int END,
    coalesce(pu.fi IS NOT NULL AND (pu.fi AT TIME ZONE 'Asia/Kolkata')::time > s.shift_start + make_interval(mins => s.grace_minutes), false),
    coalesce(pu.app_only, false), coalesce(pu.reg, false), coalesce(l.amt, 0),
    CASE
      WHEN pu.fi IS NOT NULL AND coalesce(pu.reg, false) THEN 'regularized'
      WHEN pu.fi IS NOT NULL THEN CASE WHEN coalesce(l.amt, 0) > 0 THEN 'half_leave' ELSE 'present' END
      WHEN coalesce(l.amt, 0) >= 1 THEN 'leave'
      WHEN coalesce(l.amt, 0) > 0 THEN 'half_leave'
      WHEN EXISTS (SELECT 1 FROM activity_holidays h WHERE h.day = dd.d) THEN 'holiday'
      WHEN public.is_off_day(pe.id, dd.d) THEN 'week_off'
      WHEN dd.d >= today THEN 'upcoming'
      ELSE 'absent' END
  FROM people pe CROSS JOIN days dd
  LEFT JOIN pun pu ON pu.user_id = pe.id AND pu.day = dd.d
  LEFT JOIN lv l ON l.user_id = pe.id AND l.day = dd.d
  ORDER BY pe.full_name, dd.d;
END $$;
REVOKE ALL ON FUNCTION public.attendance_summary(date, date, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.attendance_summary(date, date, uuid) TO authenticated, service_role;

-- ───────────────────────── 10. Private storage for selfies and leave attachments ─────────────────────────
INSERT INTO storage.buckets(id, name, public, file_size_limit)
VALUES ('attendance-selfies', 'attendance-selfies', false, 5242880)
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = 5242880;
DROP POLICY IF EXISTS attendance_files_read ON storage.objects;
DROP POLICY IF EXISTS attendance_files_add ON storage.objects;
-- Folder = the person's id. They upload only into their own folder; they, their managers and HR read.
CREATE OR REPLACE FUNCTION public.la_can_view_folder(_folder text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT _folder ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' AND public.la_can_view(_folder::uuid);
$$;
REVOKE ALL ON FUNCTION public.la_can_view_folder(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.la_can_view_folder(text) TO authenticated;
CREATE POLICY attendance_files_read ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'attendance-selfies' AND public.la_can_view_folder((storage.foldername(name))[1]));
CREATE POLICY attendance_files_add ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'attendance-selfies' AND (storage.foldername(name))[1] = auth.uid()::text);

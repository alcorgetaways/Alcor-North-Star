-- 1. Create storage bucket for reference photos (if not exists)
INSERT INTO storage.buckets (id, name, public)
VALUES ('attendance-references', 'attendance-references', false)
ON CONFLICT (id) DO NOTHING;

-- 2. Storage policies for attendance-references bucket
DROP POLICY IF EXISTS "Staff and HR can read reference photos" ON storage.objects;
CREATE POLICY "Staff and HR can read reference photos" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'attendance-references');

DROP POLICY IF EXISTS "HR and staff can upload reference photos" ON storage.objects;
CREATE POLICY "HR and staff can upload reference photos" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'attendance-references');

-- 3. Create table for 3 master face references per staff
CREATE TABLE IF NOT EXISTS public.profile_face_references (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  photo_path text NOT NULL,
  slot_number smallint NOT NULL CHECK (slot_number BETWEEN 1 AND 3),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, slot_number)
);

ALTER TABLE public.profile_face_references ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.profile_face_references TO authenticated;
GRANT ALL ON public.profile_face_references TO service_role;

DROP POLICY IF EXISTS "Anyone authenticated can view face references" ON public.profile_face_references;
CREATE POLICY "Anyone authenticated can view face references" ON public.profile_face_references
  FOR SELECT TO authenticated USING (true);

-- Uses the official Leave & Attendance admin function (Management / HR / Admins)
DROP POLICY IF EXISTS "HR and management can manage face references" ON public.profile_face_references;
CREATE POLICY "HR and management can manage face references" ON public.profile_face_references
  FOR ALL TO authenticated
  USING (public.la_is_admin())
  WITH CHECK (public.la_is_admin());

-- 4. Add face_verified column to attendance_punches (if not already added)
ALTER TABLE public.attendance_punches
ADD COLUMN IF NOT EXISTS face_verified boolean DEFAULT NULL;

-- 5. Update attendance_punch RPC to record face_verified
CREATE OR REPLACE FUNCTION public.attendance_punch(
  _kind text, 
  _lat double precision, 
  _lng double precision, 
  _accuracy double precision, 
  _selfie_path text,
  _face_verified boolean DEFAULT NULL
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  me uuid := auth.uid(); s attendance_settings; mode text; today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  last_kind text; loc record; inside boolean; slack double precision; pid uuid;
  has_refs boolean;
BEGIN
  IF me IS NULL OR NOT public.is_active_internal_staff(me) THEN RAISE EXCEPTION 'Only active team members can punch'; END IF;
  IF _kind NOT IN ('in','out') THEN RAISE EXCEPTION 'Punch must be in or out'; END IF;
  SELECT * INTO s FROM attendance_settings WHERE id;
  SELECT attendance_mode INTO mode FROM profiles WHERE id = me;
  
  -- In / out must alternate
  SELECT kind INTO last_kind FROM attendance_punches WHERE user_id = me AND day = today ORDER BY at DESC LIMIT 1;
  IF _kind = 'in' AND last_kind = 'in' THEN RAISE EXCEPTION 'You are already logged in — log out first'; END IF;
  IF _kind = 'out' AND coalesce(last_kind, 'out') = 'out' THEN RAISE EXCEPTION 'Log in before logging out'; END IF;

  -- Selfie verification check
  IF s.selfie_required THEN
    IF _selfie_path IS NULL OR split_part(_selfie_path, '/', 1) <> me::text
       OR NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'attendance-selfies' AND o.name = _selfie_path) THEN
      RAISE EXCEPTION 'Take a selfie to punch';
    END IF;
  END IF;

  -- Check if user has registered master faces
  SELECT EXISTS(SELECT 1 FROM public.profile_face_references WHERE user_id = me) INTO has_refs;
  IF has_refs AND _face_verified IS FALSE THEN
    RAISE EXCEPTION 'Face verification failed: selfie does not match registered profile photos.';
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

  INSERT INTO attendance_punches(user_id, kind, day, lat, lng, accuracy_m, selfie_path, location_id, distance_m, within_fence, mode, face_verified)
  VALUES (me, _kind, today, _lat, _lng, _accuracy, _selfie_path, loc.id, loc.dist, inside, mode, _face_verified)
  RETURNING id INTO pid;

  RETURN jsonb_build_object('id', pid, 'at', now(), 'within_fence', inside, 'distance_m', loc.dist, 'location', loc.name, 'face_verified', _face_verified);
END $$;

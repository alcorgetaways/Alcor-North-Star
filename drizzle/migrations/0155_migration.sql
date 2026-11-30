DROP POLICY IF EXISTS "Anyone authenticated can view face references" ON public.profile_face_references;
CREATE POLICY "Staff view own face references" ON public.profile_face_references
  FOR SELECT TO authenticated USING (user_id = auth.uid() OR public.la_is_admin());

DROP POLICY IF EXISTS "HR and staff can upload reference photos" ON storage.objects;
CREATE POLICY "HR can upload reference photos" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'attendance-references' AND public.la_is_admin());

DROP POLICY IF EXISTS "Staff and HR can read reference photos" ON storage.objects;
CREATE POLICY "Staff read own reference photos" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'attendance-references' AND (
    (storage.foldername(name))[1] = (select auth.uid()::text) OR public.la_is_admin()));
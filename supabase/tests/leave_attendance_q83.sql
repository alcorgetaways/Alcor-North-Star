-- Q83: Leave & Attendance — balances, sandwich rule, overlaps, approval chain (never self), partial
-- approval, punches (alternation, selfie, geofence, remote), regularization, summary, visibility.
-- Always aborts with "PASS q83 …" (nothing is kept).
DO $$
DECLARE adm uuid:=gen_random_uuid(); mgr uuid:=gen_random_uuid(); emp uuid:=gen_random_uuid(); other uuid:=gen_random_uuid(); hr uuid:=gen_random_uuid(); owner uuid:=gen_random_uuid(); c uuid:=gen_random_uuid();
 cl uuid; lwp uuid; req uuid; req2 uuid; day_ids uuid[]; st text; n int; pass int:=0; b numeric; rid uuid; j jsonb;
 mon date; sat date; sun date; today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
BEGIN
 INSERT INTO auth.users(id,instance_id,aud,role,email,raw_user_meta_data,created_at,updated_at)
 SELECT id,'00000000-0000-0000-0000-000000000000','authenticated','authenticated',email,'{}',now(),now()
 FROM (VALUES(adm,'q83-adm@t.local'),(mgr,'q83-mgr@t.local'),(emp,'q83-emp@t.local'),(other,'q83-oth@t.local'),(hr,'q83-hr@t.local'),(owner,'q83-own@t.local')) v(id,email);
 UPDATE profiles SET status='active',must_change_password=false WHERE id IN(adm,mgr,emp,other,hr,owner);
 DELETE FROM user_roles WHERE user_id IN(adm,mgr,emp,other,hr,owner);
 INSERT INTO user_roles(user_id,role) VALUES(adm,'admin'),(mgr,'team_member'),(emp,'team_member'),(other,'team_member'),(hr,'hr'),(owner,'client');
 INSERT INTO clients(id,hotel_name) VALUES(c,'Q83'); UPDATE profiles SET client_id=c WHERE id=owner;
 UPDATE profiles SET reporting_manager_id=mgr WHERE id=emp;
 UPDATE staff_week_offs SET weekdays='{0}' WHERE user_id IS NULL;
 SELECT id INTO cl FROM leave_types WHERE code='CL'; SELECT id INTO lwp FROM leave_types WHERE code='LWP';
 -- next Saturday/Sunday/Monday at least 2 days out
 sat := today + ((6 - extract(dow FROM today)::int + 7) % 7) + 7; sun := sat + 1; mon := sat + 2;

 EXECUTE 'SET LOCAL ROLE authenticated';
 PERFORM set_config('request.jwt.claims',json_build_object('sub',emp,'role','authenticated')::text,true);
 -- 1. Sandwich rule: Sat full + Sun (week off, not counted) + Mon half = 1.5 counted.
 req := apply_leave(cl, jsonb_build_array(jsonb_build_object('day',sat,'unit','full'),jsonb_build_object('day',sun,'unit','full'),jsonb_build_object('day',mon,'unit','h1')), 'Family function');
 SELECT pending, balance INTO b, n FROM leave_balances() WHERE leave_type_id=cl;
 IF b<>1.5 THEN RAISE EXCEPTION 'pending should be 1.5, got %', b; END IF; pass:=pass+1;
 -- 2. Overlap, unit and window guards; no direct table writes.
 BEGIN PERFORM apply_leave(cl, jsonb_build_array(jsonb_build_object('day',sat)), 'again'); RAISE EXCEPTION 'overlap allowed';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM='overlap allowed' THEN RAISE; END IF; END;
 BEGIN PERFORM apply_leave(cl, jsonb_build_array(jsonb_build_object('day',today+200)), 'far'); RAISE EXCEPTION 'advance window ignored';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM='advance window ignored' THEN RAISE; END IF; END;
 BEGIN PERFORM apply_leave(cl, jsonb_build_array(jsonb_build_object('day',mon+7,'unit','q1')), 'quarter'); RAISE EXCEPTION 'quarter allowed on CL';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM='quarter allowed on CL' THEN RAISE; END IF; END;
 BEGIN PERFORM apply_leave(cl, jsonb_build_array(jsonb_build_object('day',mon+7)), '  '); RAISE EXCEPTION 'blank reason allowed';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM='blank reason allowed' THEN RAISE; END IF; END;
 BEGIN INSERT INTO leave_requests(user_id,leave_type_id,from_date,to_date,reason) VALUES(emp,cl,today,today,'x'); RAISE EXCEPTION 'direct insert allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END; pass:=pass+1;
 -- 3. Balance cap: 12 CL, 1.5 held → 11 more days fails.
 BEGIN PERFORM apply_leave(cl, (SELECT jsonb_agg(jsonb_build_object('day',d)) FROM generate_series(mon+7, mon+7+13, interval '1 day') d), 'long trip'); RAISE EXCEPTION 'balance not enforced';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM='balance not enforced' THEN RAISE; END IF; END; pass:=pass+1;
 -- 4. Self-approval blocked; unrelated teammate cannot see or decide.
 BEGIN PERFORM decide_leave(req,'approve','ok'); RAISE EXCEPTION 'self approval';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM='self approval' THEN RAISE; END IF; END;
 PERFORM set_config('request.jwt.claims',json_build_object('sub',other,'role','authenticated')::text,true);
 SELECT count(*) INTO n FROM leave_requests WHERE id=req; IF n<>0 THEN RAISE EXCEPTION 'other teammate sees leave'; END IF;
 BEGIN PERFORM decide_leave(req,'approve','ok'); RAISE EXCEPTION 'outsider approved';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM='outsider approved' THEN RAISE; END IF; END;
 PERFORM set_config('request.jwt.claims',json_build_object('sub',owner,'role','authenticated')::text,true);
 SELECT count(*) INTO n FROM leave_requests; IF n<>0 THEN RAISE EXCEPTION 'client sees leave'; END IF; pass:=pass+1;
 -- 5. Manager partially approves (rejects Monday half) with a remark.
 PERFORM set_config('request.jwt.claims',json_build_object('sub',mgr,'role','authenticated')::text,true);
 SELECT count(*) INTO n FROM notifications WHERE user_id=mgr AND kind='leave_request'; -- notifications not readable via RLS stub; checked below as backend
 SELECT array_agg(id) INTO day_ids FROM leave_request_days WHERE request_id=req AND day=mon;
 BEGIN PERFORM decide_leave(req,'approve',''); RAISE EXCEPTION 'blank remark';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM='blank remark' THEN RAISE; END IF; END;
 st := decide_leave(req,'approve','Enjoy — Monday needed in office',day_ids);
 IF st<>'partial' THEN RAISE EXCEPTION 'expected partial, got %', st; END IF;
 SELECT used INTO b FROM leave_balances(emp) WHERE leave_type_id=cl; IF b<>1 THEN RAISE EXCEPTION 'used should be 1, got %', b; END IF; pass:=pass+1;
 -- 6. HR can see; employee withdraws a pending LWP; decided requests cannot be withdrawn.
 PERFORM set_config('request.jwt.claims',json_build_object('sub',emp,'role','authenticated')::text,true);
 req2 := apply_leave(lwp, jsonb_build_array(jsonb_build_object('day',mon+7)), 'Personal');
 PERFORM cancel_leave(req2);
 BEGIN PERFORM cancel_leave(req); RAISE EXCEPTION 'decided withdrawn';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM='decided withdrawn' THEN RAISE; END IF; END;
 PERFORM set_config('request.jwt.claims',json_build_object('sub',hr,'role','authenticated')::text,true);
 SELECT count(*) INTO n FROM leave_requests WHERE user_id=emp; IF n<>2 THEN RAISE EXCEPTION 'HR cannot see'; END IF; pass:=pass+1;

 -- 7. Punches: no office set → geofence user blocked; selfie required; alternation; remote allowed.
 PERFORM set_config('request.jwt.claims',json_build_object('sub',emp,'role','authenticated')::text,true);
 BEGIN PERFORM attendance_punch('in', 27.98, 76.38, 20, NULL); RAISE EXCEPTION 'no selfie allowed';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM='no selfie allowed' THEN RAISE; END IF; END;
 RESET ROLE;
 INSERT INTO storage.objects(bucket_id,name,owner) VALUES('attendance-selfies',emp||'/in.jpg',emp),('attendance-selfies',emp||'/out.jpg',emp),('attendance-selfies',other||'/x.jpg',other);
 EXECUTE 'SET LOCAL ROLE authenticated';
 BEGIN PERFORM attendance_punch('in', 27.98, 76.38, 20, emp||'/in.jpg'); RAISE EXCEPTION 'no office check';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM='no office check' THEN RAISE; END IF; END;
 PERFORM set_config('request.jwt.claims',json_build_object('sub',adm,'role','authenticated')::text,true);
 INSERT INTO work_locations(name,lat,lng,radius_m) VALUES('Neemrana office',27.9870,76.3870,200);
 PERFORM set_config('request.jwt.claims',json_build_object('sub',emp,'role','authenticated')::text,true);
 BEGIN PERFORM attendance_punch('in', 28.10, 76.38, 20, emp||'/in.jpg'); RAISE EXCEPTION 'outside fence allowed';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM='outside fence allowed' THEN RAISE; END IF; END;
 BEGIN PERFORM attendance_punch('in', 27.9871, 76.3871, 15, other||'/x.jpg'); RAISE EXCEPTION 'someone else selfie allowed';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM='someone else selfie allowed' THEN RAISE; END IF; END;
 BEGIN PERFORM attendance_punch('out', 27.9871, 76.3871, 15, emp||'/in.jpg'); RAISE EXCEPTION 'out before in';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM='out before in' THEN RAISE; END IF; END;
 j := attendance_punch('in', 27.9871, 76.3871, 15, emp||'/in.jpg');
 IF NOT (j->>'within_fence')::boolean THEN RAISE EXCEPTION 'inside not detected'; END IF;
 BEGIN PERFORM attendance_punch('in', 27.9871, 76.3871, 15, emp||'/in.jpg'); RAISE EXCEPTION 'double in';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM='double in' THEN RAISE; END IF; END;
 PERFORM attendance_punch('out', 27.9871, 76.3871, 15, emp||'/out.jpg');
 BEGIN INSERT INTO attendance_punches(user_id,kind,day,mode) VALUES(emp,'in',today,'x'); RAISE EXCEPTION 'direct punch allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('request.jwt.claims',json_build_object('sub',hr,'role','authenticated')::text,true);
 PERFORM set_attendance_mode(other,'remote_allowed');
 PERFORM set_config('request.jwt.claims',json_build_object('sub',other,'role','authenticated')::text,true);
 j := attendance_punch('in', 19.07, 72.87, 30, other||'/x.jpg');
 IF (j->>'within_fence')::boolean THEN RAISE EXCEPTION 'remote marked inside'; END IF; pass:=pass+1;

 -- 8. Regularization: request, self-decide blocked, manager approves → regularized day in summary.
 PERFORM set_config('request.jwt.claims',json_build_object('sub',emp,'role','authenticated')::text,true);
 rid := request_regularization(today-1, '10:05', '18:30', 'Forgot to punch');
 BEGIN PERFORM decide_regularization(rid,true,'ok'); RAISE EXCEPTION 'self regularized';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM='self regularized' THEN RAISE; END IF; END;
 PERFORM set_config('request.jwt.claims',json_build_object('sub',mgr,'role','authenticated')::text,true);
 PERFORM decide_regularization(rid,true,'Seen in office');
 SELECT status INTO st FROM attendance_summary(today-1, today, emp) WHERE day=today-1;
 IF st<>'regularized' AND NOT is_off_day(emp,today-1) THEN RAISE EXCEPTION 'regularized day status %', st; END IF;
 SELECT status INTO st FROM attendance_summary(today, today, emp) WHERE day=today;
 IF st<>'present' THEN RAISE EXCEPTION 'today should be present, got %', st; END IF;
 SELECT count(*) INTO n FROM attendance_summary(today, today) ; IF n<>2 THEN RAISE EXCEPTION 'manager should see himself + his reportee, got %', n; END IF; pass:=pass+1;

 -- 9. Notifications reached the manager and the employee.
 RESET ROLE; PERFORM set_config('request.jwt.claims','{}',true);
 SELECT count(*) INTO n FROM notifications WHERE user_id=mgr AND kind IN('leave_request','regularization_request'); IF n<2 THEN RAISE EXCEPTION 'manager not notified (%)', n; END IF;
 SELECT count(*) INTO n FROM notifications WHERE user_id=emp AND kind IN('leave_decision','regularization_decision'); IF n<2 THEN RAISE EXCEPTION 'employee not notified (%)', n; END IF; pass:=pass+1;

 RAISE EXCEPTION 'PASS q83 % checks', pass;
END $$;

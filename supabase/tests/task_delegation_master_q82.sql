-- Q82: Task Delegation master build — reporting manager, remarks, checklist/subtask/photo gates,
-- reopen/cancel rules, reminders, recurring KRAs, notifications, templates, week-offs, files.
-- Always aborts with "PASS q82 …" (nothing is kept).
DO $$
DECLARE adm uuid:=gen_random_uuid(); mgr uuid:=gen_random_uuid(); tm uuid:=gen_random_uuid();
 peer uuid:=gen_random_uuid(); owner uuid:=gen_random_uuid(); c uuid:=gen_random_uuid();
 t1 uuid; sub uuid; rec uuid; n int; pass int:=0; d date;
BEGIN
 INSERT INTO auth.users(id,instance_id,aud,role,email,raw_user_meta_data,created_at,updated_at)
 SELECT id,'00000000-0000-0000-0000-000000000000','authenticated','authenticated',email,'{}',now(),now()
 FROM (VALUES(adm,'q82-adm@test.local'),(mgr,'q82-mgr@test.local'),(tm,'q82-tm@test.local'),(peer,'q82-peer@test.local'),(owner,'q82-owner@test.local')) v(id,email);
 UPDATE profiles SET status='active',must_change_password=false WHERE id IN(adm,mgr,tm,peer,owner);
 DELETE FROM user_roles WHERE user_id IN(adm,mgr,tm,peer,owner);
 INSERT INTO user_roles(user_id,role) VALUES(adm,'admin'),(mgr,'team_member'),(tm,'team_member'),(peer,'team_member'),(owner,'client');
 INSERT INTO clients(id,hotel_name,is_demo) VALUES(c,'Q82 hotel',false);
 UPDATE profiles SET client_id=c WHERE id=owner;
 UPDATE profiles SET reporting_manager_id=mgr WHERE id=tm;

 EXECUTE 'SET LOCAL ROLE authenticated';
 -- 1. Peer assigns tm a task; tm's reporting manager sees it, an unrelated colleague does not.
 PERFORM set_config('request.jwt.claims',json_build_object('sub',peer,'role','authenticated')::text,true);
 INSERT INTO manual_tasks(title,assignee_id,assigned_by,due_date) VALUES('Q82 main',tm,peer,current_date) RETURNING id INTO t1;
 INSERT INTO manual_task_checklist_items(task_id,label,sort) VALUES(t1,'Step A',1);
 PERFORM set_config('request.jwt.claims',json_build_object('sub',mgr,'role','authenticated')::text,true);
 SELECT count(*) INTO n FROM manual_tasks WHERE id=t1; IF n<>1 THEN RAISE EXCEPTION 'reporting manager cannot see'; END IF;
 PERFORM set_config('request.jwt.claims',json_build_object('sub',owner,'role','authenticated')::text,true);
 SELECT count(*) INTO n FROM manual_tasks WHERE id=t1; IF n<>0 THEN RAISE EXCEPTION 'client sees task'; END IF; pass:=pass+1;

 -- 2. Assignee: status change needs a remark; plain UPDATE of status is refused.
 PERFORM set_config('request.jwt.claims',json_build_object('sub',tm,'role','authenticated')::text,true);
 BEGIN UPDATE manual_tasks SET status='in_progress' WHERE id=t1; RAISE EXCEPTION 'remark not enforced';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM='remark not enforced' THEN RAISE; END IF; END;
 BEGIN PERFORM manual_task_set_status(t1,'in_progress','  '); RAISE EXCEPTION 'blank remark allowed';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM='blank remark allowed' THEN RAISE; END IF; END;
 PERFORM manual_task_set_status(t1,'in_progress','Started');
 IF (SELECT completion_note FROM manual_tasks WHERE id=t1)<>'Started' THEN RAISE EXCEPTION 'remark not stored'; END IF; pass:=pass+1;

 -- 3. Assignee adds a subtask for a peer; open checklist and open subtask both block completion.
 INSERT INTO manual_tasks(title,assignee_id,assigned_by,due_date,parent_task_id) VALUES('Q82 sub',peer,tm,current_date,t1) RETURNING id INTO sub;
 BEGIN INSERT INTO manual_tasks(title,assignee_id,assigned_by,due_date,parent_task_id) VALUES('x',peer,tm,current_date,sub); RAISE EXCEPTION 'nested subtask allowed';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM='nested subtask allowed' THEN RAISE; END IF; END;
 BEGIN PERFORM manual_task_set_status(t1,'done','Finished'); RAISE EXCEPTION 'checklist gate missing';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM='checklist gate missing' THEN RAISE; END IF; END;
 -- assignee may tick but not rename
 BEGIN UPDATE manual_task_checklist_items SET label='renamed' WHERE task_id=t1; RAISE EXCEPTION 'assignee renamed item';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM='assignee renamed item' THEN RAISE; END IF; END;
 UPDATE manual_task_checklist_items SET done=true WHERE task_id=t1;
 IF (SELECT done_by FROM manual_task_checklist_items WHERE task_id=t1)<>tm THEN RAISE EXCEPTION 'done_by not stamped'; END IF;
 BEGIN PERFORM manual_task_set_status(t1,'done','Finished'); RAISE EXCEPTION 'subtask gate missing';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM='subtask gate missing' THEN RAISE; END IF; END;
 PERFORM set_config('request.jwt.claims',json_build_object('sub',peer,'role','authenticated')::text,true);
 PERFORM manual_task_set_status(sub,'done','Sub done');
 PERFORM set_config('request.jwt.claims',json_build_object('sub',tm,'role','authenticated')::text,true);
 -- 4. Assignee cannot cancel; can complete; cannot reopen.
 BEGIN PERFORM manual_task_set_status(t1,'cancelled','no'); RAISE EXCEPTION 'assignee cancelled';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM='assignee cancelled' THEN RAISE; END IF; END;
 PERFORM manual_task_set_status(t1,'done','Finished'); pass:=pass+1;
 BEGIN PERFORM manual_task_set_status(t1,'in_progress','oops'); RAISE EXCEPTION 'assignee reopened';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM='assignee reopened' THEN RAISE; END IF; END;
 PERFORM set_config('request.jwt.claims',json_build_object('sub',peer,'role','authenticated')::text,true);
 PERFORM manual_task_set_status(t1,'not_started','Redo the step');
 IF (SELECT reopened_count FROM manual_tasks WHERE id=t1)<>1 THEN RAISE EXCEPTION 'reopen not counted'; END IF; pass:=pass+1;

 -- 5. Photo proof required.
 UPDATE manual_tasks SET requires_photo=true WHERE id=t1;
 PERFORM set_config('request.jwt.claims',json_build_object('sub',tm,'role','authenticated')::text,true);
 BEGIN PERFORM manual_task_set_status(t1,'done','Done again'); RAISE EXCEPTION 'photo gate missing';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM='photo gate missing' THEN RAISE; END IF; END;
 INSERT INTO manual_task_files(task_id,path,file_name,kind,uploaded_by) VALUES(t1,t1||'/proof.jpg','proof.jpg','proof',tm);
 PERFORM manual_task_set_status(t1,'done','Done again'); pass:=pass+1;

 -- 6. Reminders: only assigner sets them, max 5.
 BEGIN INSERT INTO manual_task_reminders(task_id,offset_minutes) VALUES(t1,-60); RAISE EXCEPTION 'assignee set reminder';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('request.jwt.claims',json_build_object('sub',peer,'role','authenticated')::text,true);
 INSERT INTO manual_task_reminders(task_id,offset_minutes) SELECT t1, g FROM generate_series(1,5) g;
 BEGIN INSERT INTO manual_task_reminders(task_id,offset_minutes) VALUES(t1,99); RAISE EXCEPTION 'sixth reminder allowed';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM='sixth reminder allowed' THEN RAISE; END IF; END; pass:=pass+1;

 -- 7. Notifications: assignee told about the new task, actor never notified.
 RESET ROLE; PERFORM set_config('request.jwt.claims','{}',true);
 SELECT count(*) INTO n FROM notifications WHERE user_id=tm AND kind='manual_task' AND link='/tasks?task='||t1;
 IF n<1 THEN RAISE EXCEPTION 'assignee not notified'; END IF;
 SELECT count(*) INTO n FROM notifications WHERE user_id=peer AND title='New task: Q82 main'; IF n<>0 THEN RAISE EXCEPTION 'actor notified'; END IF; pass:=pass+1;

 -- 8. Reminder sender (as backend) sends open-task reminders only; t1 is done → nothing.
 UPDATE manual_tasks SET status='in_progress' WHERE id=t1; -- system path (no auth.uid) allowed without remark
 UPDATE staff_week_offs SET weekdays='{}' WHERE user_id IS NULL;
 n := send_manual_task_reminders(now()+interval '3 days');
 IF n<>5 THEN RAISE EXCEPTION 'expected 5 reminders sent, got %', n; END IF;
 IF send_manual_task_reminders(now()+interval '3 days')<>0 THEN RAISE EXCEPTION 'reminders re-sent'; END IF; pass:=pass+1;

 -- 9. Recurring KRAs: weekly rule generates once per matching day; monthly 31 → last day; week-off skips daily.
 EXECUTE 'SET LOCAL ROLE authenticated';
 PERFORM set_config('request.jwt.claims',json_build_object('sub',peer,'role','authenticated')::text,true);
 INSERT INTO manual_task_recurrences(title,assignee_id,assigned_by,kind,weekdays,start_date,checklist,active)
 VALUES('Q82 weekly',tm,peer,'weekly','{1}',date '2026-11-02','{"Check A","Check B"}',false) RETURNING id INTO rec;
 RESET ROLE; PERFORM set_config('request.jwt.claims','{}',true);
 IF generate_manual_task_occurrences(date '2026-11-23',rec)<>0 THEN RAISE EXCEPTION 'inactive rule generated'; END IF;
 UPDATE manual_task_recurrences SET active=true WHERE id=rec;
 IF generate_manual_task_occurrences(date '2026-11-23',rec)<>1 THEN RAISE EXCEPTION 'Monday not generated'; END IF;
 IF generate_manual_task_occurrences(date '2026-11-23',rec)<>0 THEN RAISE EXCEPTION 'not idempotent'; END IF;
 IF generate_manual_task_occurrences(date '2026-11-24',rec)<>0 THEN RAISE EXCEPTION 'Tuesday generated'; END IF;
 SELECT count(*) INTO n FROM manual_task_checklist_items i JOIN manual_tasks t ON t.id=i.task_id WHERE t.recurrence_id=rec AND t.due_date='2026-11-23';
 IF n<>2 THEN RAISE EXCEPTION 'checklist not copied'; END IF;
 UPDATE manual_task_recurrences SET kind='monthly', month_days='{31}', weekdays='{}' WHERE id=rec;
 IF generate_manual_task_occurrences(date '2027-02-28',rec)<>1 THEN RAISE EXCEPTION 'month-end not generated'; END IF;
 UPDATE manual_task_recurrences SET kind='daily', month_days='{}' WHERE id=rec;
 UPDATE staff_week_offs SET weekdays='{0}' WHERE user_id IS NULL;
 IF generate_manual_task_occurrences(date '2026-11-29',rec)<>0 THEN RAISE EXCEPTION 'Sunday week-off generated'; END IF;
 IF NOT is_off_day(tm, date '2026-11-29') THEN RAISE EXCEPTION 'week-off not detected'; END IF; pass:=pass+1;

 -- 10. Templates: shared visible to team, private only to creator; reporting manager edit is admin-only.
 EXECUTE 'SET LOCAL ROLE authenticated';
 PERFORM set_config('request.jwt.claims',json_build_object('sub',tm,'role','authenticated')::text,true);
 INSERT INTO manual_task_templates(title,created_by,shared) VALUES('Q82 shared',tm,true),('Q82 private',tm,false);
 PERFORM set_config('request.jwt.claims',json_build_object('sub',peer,'role','authenticated')::text,true);
 SELECT count(*) INTO n FROM manual_task_templates WHERE title LIKE 'Q82%'; IF n<>1 THEN RAISE EXCEPTION 'template visibility wrong: %', n; END IF;
 SELECT count(*) INTO n FROM staff_week_offs; IF n<1 THEN RAISE EXCEPTION 'week-offs not readable'; END IF;
 BEGIN UPDATE staff_week_offs SET weekdays='{6}' WHERE user_id IS NULL; GET DIAGNOSTICS n=ROW_COUNT; IF n>0 THEN RAISE EXCEPTION 'teammate edited week-offs'; END IF; END;
 pass:=pass+1;

 RAISE EXCEPTION 'PASS q82 % checks', pass;
END $$;

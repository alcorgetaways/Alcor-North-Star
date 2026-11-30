-- Q81: Task Delegation points 1+2 — anyone assigns to anyone; internal (no-hotel) tasks.
-- Always aborts with "PASS q81 …" (nothing is kept).
DO $$
DECLARE c uuid:=gen_random_uuid(); cp uuid; pid uuid; dept uuid;
 adm uuid:=gen_random_uuid(); head uuid:=gen_random_uuid(); tm uuid:=gen_random_uuid();
 peer uuid:=gen_random_uuid(); outsider uuid:=gen_random_uuid(); owner uuid:=gen_random_uuid(); gone uuid:=gen_random_uuid();
 t_int uuid; t_hotel uuid; n int; pass int:=0; ok boolean;
BEGIN
 INSERT INTO auth.users(id,instance_id,aud,role,email,raw_user_meta_data,created_at,updated_at)
 SELECT id,'00000000-0000-0000-0000-000000000000','authenticated','authenticated',email,'{}',now(),now()
 FROM (VALUES(adm,'q81-adm@test.local'),(head,'q81-head@test.local'),(tm,'q81-tm@test.local'),(peer,'q81-peer@test.local'),
              (outsider,'q81-out@test.local'),(owner,'q81-owner@test.local'),(gone,'q81-gone@test.local')) v(id,email);
 UPDATE profiles SET status='active',must_change_password=false WHERE id IN(adm,head,tm,peer,outsider,owner,gone);
 UPDATE profiles SET status='inactive' WHERE id=gone;
 DELETE FROM user_roles WHERE user_id IN(adm,head,tm,peer,outsider,owner,gone);
 INSERT INTO user_roles(user_id,role) VALUES(adm,'admin'),(head,'pipeline_manager'),(tm,'team_member'),(peer,'team_member'),
   (outsider,'finance'),(owner,'client'),(gone,'team_member');
 SELECT id INTO pid FROM pipelines WHERE code='social_media'; dept:=pid;
 INSERT INTO pipeline_members(user_id,pipeline_id,role,source) VALUES(head,pid,'head','manual');
 INSERT INTO clients(id,hotel_name,is_demo) VALUES(c,'Q81 hotel',false);
 UPDATE profiles SET client_id=c WHERE id=owner;
 SELECT id INTO cp FROM client_pipelines WHERE client_id=c AND pipeline_id=pid;
 IF cp IS NULL THEN INSERT INTO client_pipelines(client_id,pipeline_id) VALUES(c,pid) RETURNING id INTO cp; END IF;
 INSERT INTO client_staff_assignments(client_id,user_id,pipeline_id,role,source) VALUES(c,head,pid,'head','manual'),(c,tm,pid,'team_member','manual');

 EXECUTE 'SET LOCAL ROLE authenticated';
 -- 1. Teammate assigns an internal task to a peer, with a finance colleague in the loop and self in loop (stripped).
 PERFORM set_config('request.jwt.claims',json_build_object('sub',tm,'role','authenticated')::text,true);
 INSERT INTO manual_tasks(title,assignee_id,assigned_by,subscriber_ids,due_date,department_pipeline_id)
 VALUES('Q81 internal',peer,tm,ARRAY[outsider,tm],current_date+1,dept) RETURNING id INTO t_int;
 IF (SELECT subscriber_ids FROM manual_tasks WHERE id=t_int)<>ARRAY[outsider] THEN RAISE EXCEPTION 'Assigner not stripped from loop'; END IF; pass:=pass+1;
 -- 2. Teammate can create a hotel task on their own hotel (previously head/management only).
 INSERT INTO manual_tasks(client_pipeline_id,title,assignee_id,assigned_by,due_date) VALUES(cp,'Q81 hotel',tm,tm,current_date+1) RETURNING id INTO t_hotel; pass:=pass+1;
 -- 3. Hotel task to someone not on that hotel is still blocked.
 BEGIN INSERT INTO manual_tasks(client_pipeline_id,title,assignee_id,assigned_by,due_date) VALUES(cp,'x',peer,tm,current_date); RAISE EXCEPTION 'hotel guard missing';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM='hotel guard missing' THEN RAISE; END IF; END; pass:=pass+1;
 -- 4. Internal task to inactive person / client blocked; department + hotel together blocked.
 BEGIN INSERT INTO manual_tasks(title,assignee_id,assigned_by,due_date) VALUES('x',gone,tm,current_date); RAISE EXCEPTION 'inactive guard missing';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM='inactive guard missing' THEN RAISE; END IF; END;
 BEGIN INSERT INTO manual_tasks(title,assignee_id,assigned_by,due_date) VALUES('x',owner,tm,current_date); RAISE EXCEPTION 'client guard missing';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM='client guard missing' THEN RAISE; END IF; END;
 BEGIN INSERT INTO manual_tasks(client_pipeline_id,department_pipeline_id,title,assignee_id,assigned_by,due_date) VALUES(cp,dept,'x',tm,tm,current_date); RAISE EXCEPTION 'dept guard missing';
 EXCEPTION WHEN raise_exception OR check_violation THEN IF SQLERRM='dept guard missing' THEN RAISE; END IF; END; pass:=pass+1;
 -- 5. Cannot assign on someone else's behalf.
 BEGIN INSERT INTO manual_tasks(title,assignee_id,assigned_by,due_date) VALUES('x',peer,adm,current_date); RAISE EXCEPTION 'impersonation allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END; pass:=pass+1;

 -- 6. Visibility of the internal task.
 SELECT count(*) INTO n FROM manual_tasks WHERE id=t_int; IF n<>1 THEN RAISE EXCEPTION 'assigner cannot see'; END IF;
 PERFORM set_config('request.jwt.claims',json_build_object('sub',peer,'role','authenticated')::text,true);
 SELECT count(*) INTO n FROM manual_tasks WHERE id=t_int; IF n<>1 THEN RAISE EXCEPTION 'assignee cannot see'; END IF;
 PERFORM set_config('request.jwt.claims',json_build_object('sub',outsider,'role','authenticated')::text,true);
 SELECT count(*) INTO n FROM manual_tasks WHERE id=t_int; IF n<>1 THEN RAISE EXCEPTION 'in-loop cannot see'; END IF;
 PERFORM set_config('request.jwt.claims',json_build_object('sub',head,'role','authenticated')::text,true);
 SELECT count(*) INTO n FROM manual_tasks WHERE id=t_int; IF n<>1 THEN RAISE EXCEPTION 'department head cannot see'; END IF;
 PERFORM set_config('request.jwt.claims',json_build_object('sub',adm,'role','authenticated')::text,true);
 SELECT count(*) INTO n FROM manual_tasks WHERE id=t_int; IF n<>1 THEN RAISE EXCEPTION 'admin cannot see'; END IF;
 PERFORM set_config('request.jwt.claims',json_build_object('sub',owner,'role','authenticated')::text,true);
 SELECT count(*) INTO n FROM manual_tasks; IF n<>0 THEN RAISE EXCEPTION 'client sees tasks'; END IF;
 SELECT count(*) INTO n FROM manual_task_history WHERE task_id IN(t_int,t_hotel); IF n<>0 THEN RAISE EXCEPTION 'client sees history'; END IF; pass:=pass+1;
 -- 7. A teammate outside the loop does not see it (tm sees own only; a fresh check via gone is inactive → use outsider for hotel task).
 PERFORM set_config('request.jwt.claims',json_build_object('sub',outsider,'role','authenticated')::text,true);
 SELECT count(*) INTO n FROM manual_tasks WHERE id=t_hotel; IF n<>0 THEN RAISE EXCEPTION 'outsider sees hotel task'; END IF; pass:=pass+1;

 -- 8. Assignee may move status only; assigner may edit details.
 PERFORM set_config('request.jwt.claims',json_build_object('sub',peer,'role','authenticated')::text,true);
 PERFORM manual_task_set_status(t_int,'in_progress','Started'); -- Q82: status moves need a remark
 IF (SELECT status FROM manual_tasks WHERE id=t_int)<>'in_progress' THEN RAISE EXCEPTION 'assignee status blocked'; END IF;
 BEGIN UPDATE manual_tasks SET title='hijack' WHERE id=t_int; RAISE EXCEPTION 'assignee edited details';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM='assignee edited details' THEN RAISE; END IF; END;
 PERFORM set_config('request.jwt.claims',json_build_object('sub',tm,'role','authenticated')::text,true);
 UPDATE manual_tasks SET due_date=current_date+5 WHERE id=t_int;
 IF (SELECT due_date FROM manual_tasks WHERE id=t_int)<>current_date+5 THEN RAISE EXCEPTION 'assigner edit blocked'; END IF;
 BEGIN UPDATE manual_tasks SET assigned_by=adm WHERE id=t_int; RAISE EXCEPTION 'assigner changed';
 EXCEPTION WHEN raise_exception OR insufficient_privilege THEN IF SQLERRM='assigner changed' THEN RAISE; END IF; END; pass:=pass+1;
 -- 9. History records create + status + edit.
 SELECT count(*) INTO n FROM manual_task_history WHERE task_id=t_int; IF n<3 THEN RAISE EXCEPTION 'history missing (%)',n; END IF; pass:=pass+1;

 RAISE EXCEPTION 'PASS q81 % checks', pass;
END $$;

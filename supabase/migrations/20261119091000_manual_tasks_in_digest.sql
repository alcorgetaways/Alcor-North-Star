-- Manual (delegated) tasks join the 11:00 / 15:00 / 18:00 IST task digest (owner approval 19 Nov 2026).
-- task_digest_items exists only in the live DB (not in earlier git migrations); this is its live body
-- captured 19 Nov 2026, verbatim, with manual tasks appended (same item shape, same 2-working-day horizon).
-- Impact: build_task_digests -> queue_overdue_digest (in-app + held email outbox) now list delegated tasks.
CREATE OR REPLACE FUNCTION public.task_digest_items(_on date)
 RETURNS TABLE(user_id uuid, item jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
WITH lim AS (SELECT public._working_days_after(_on, 2) AS upto),
raw AS (
  SELECT u.uid, u.backup, 'launch'::text kind, t.id, t.name, c.id client_id, c.hotel_name, t.due_date, '/launches/'||t.launch_id link
  FROM client_tasks t JOIN clients c ON c.id=t.client_id JOIN client_launches l ON l.id=t.launch_id
  CROSS JOIN LATERAL (VALUES (t.assignee_id,false),(t.backup_id,true)) u(uid,backup)
  WHERE u.uid IS NOT NULL AND t.due_date IS NOT NULL AND t.status NOT IN ('done','not_applicable') AND NOT coalesce(t.exit_withdrawn,false)
    AND l.status IN ('active','live','offboarding') AND NOT task_gate_a_locked(t.id)
  UNION ALL
  SELECT u.uid, u.backup, 'monthly', r.id, a.name, c.id, c.hotel_name, r.due_date, '/my-tasks'
  FROM recurring_tasks r JOIN activity_items a ON a.id=r.item_id JOIN activity_plans ap ON ap.id=r.plan_id
  JOIN client_pipelines cp ON cp.id=ap.client_pipeline_id JOIN clients c ON c.id=cp.client_id
  CROSS JOIN LATERAL (VALUES (r.owner_id,false),(r.backup_id,true)) u(uid,backup)
  WHERE u.uid IS NOT NULL AND r.due_date IS NOT NULL AND r.status NOT IN ('done','closed','not_applicable','missed') AND NOT client_on_hold(c.id)
  UNION ALL
  SELECT ai.responsible_id, false, 'action', ai.id, ai.issue, c.id, c.hotel_name, ai.due_date, '/actions'
  FROM action_items ai JOIN clients c ON c.id=ai.client_id
  WHERE ai.responsible_id IS NOT NULL AND ai.due_date IS NOT NULL AND ai.status NOT IN ('completed','dropped')
)
SELECT r.uid, jsonb_build_object('kind',r.kind,'id',r.id,'name',r.name,'hotel',r.hotel_name,'due',r.due_date,'link',r.link,'backup',r.backup,
  'section', CASE WHEN r.due_date < _on THEN 'overdue' WHEN r.due_date = _on THEN 'today' ELSE 'upcoming' END,
  'days_overdue', GREATEST(_on - r.due_date, 0))
FROM raw r, lim
WHERE r.due_date <= lim.upto AND public.is_real_client(r.client_id) AND public.can_view_client_as(r.uid, r.client_id)
UNION ALL
SELECT m.user_id, m.item FROM public.manual_task_digest_items(_on) m, lim
WHERE (m.item->>'due')::date <= lim.upto
$function$;

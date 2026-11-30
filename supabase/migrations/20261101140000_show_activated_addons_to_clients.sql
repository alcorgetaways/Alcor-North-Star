-- Make BD-approved pipeline add-ons visible on the client's Home and MY GROWTH
-- pages once onboarding and task assignment have completed.
CREATE OR REPLACE FUNCTION public.my_pipeline_status()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
      'code', p.code,
      'name', p.name,
      'active', coalesce(svc.included, false) OR coalesce(addon.activated, false),
      'pending', coalesce(req.pending, false)
    ) ORDER BY p.sort_order), '[]'::jsonb)
  FROM public.pipelines p
  LEFT JOIN LATERAL (
    SELECT true AS included
    FROM public.client_launches l
    WHERE l.client_id = public.my_client_id()
      AND l.status IN ('active', 'live')
      AND (
        EXISTS (
          SELECT 1
          FROM public.plan_services ps
          WHERE ps.plan_version_id = l.plan_version_id
            AND ps.pipeline_code = p.code
            AND ps.included
        )
        OR EXISTS (
          SELECT 1
          FROM public.custom_plan_services cps
          WHERE cps.custom_plan_id = l.custom_plan_id
            AND cps.pipeline_code = p.code
            AND cps.included
        )
      )
    LIMIT 1
  ) svc ON true
  LEFT JOIN LATERAL (
    SELECT true AS activated
    FROM public.pipeline_activation_requests r
    WHERE r.client_id = public.my_client_id()
      AND r.pipeline_id = p.id
      AND r.status = 'activated'
    LIMIT 1
  ) addon ON true
  LEFT JOIN LATERAL (
    SELECT true AS pending
    FROM public.pipeline_activation_requests r
    WHERE r.client_id = public.my_client_id()
      AND r.pipeline_id = p.id
      AND r.status = 'pending'
    LIMIT 1
  ) req ON true
  WHERE p.active
    AND p.client_facing
    AND public.my_client_id() IS NOT NULL;
$$;

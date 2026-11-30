-- These finance-owned onboarding items now have dedicated FIN templates.
-- Deactivate only the overlapping BD templates; preserve their existing task
-- rows for audit/history and hide those legacy rows in launch/task views.
UPDATE public.checklist_templates
SET active = false
WHERE module_code = 'BD'
  AND phase_code = 'P0'
  AND code IN ('BD.01', 'BD.04', 'BD.08', 'BD.09')
  AND active;

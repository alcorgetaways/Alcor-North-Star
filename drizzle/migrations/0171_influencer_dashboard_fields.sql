ALTER FUNCTION public.validate_influencer_report(jsonb)
  RENAME TO validate_influencer_report_legacy;

CREATE FUNCTION public.validate_influencer_report(_payload jsonb)
RETURNS void
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  legacy_payload jsonb;
  creator jsonb;
  step jsonb;
  creator_rows jsonb;
  step_key text;
BEGIN
  IF jsonb_typeof(_payload) IS DISTINCT FROM 'object' OR pg_column_size(_payload) > 250000 THEN
    RAISE EXCEPTION 'Invalid report';
  END IF;

  IF _payload ? 'setup_steps' THEN
    IF jsonb_typeof(_payload->'setup_steps') IS DISTINCT FROM 'object' THEN
      RAISE EXCEPTION 'Invalid influencer setup steps';
    END IF;
    IF EXISTS (
      SELECT 1
      FROM jsonb_object_keys(_payload->'setup_steps') AS keys(key)
      WHERE key NOT IN ('campaign_brief', 'creator_shortlist', 'creator_outreach', 'hotel_review')
    ) THEN
      RAISE EXCEPTION 'Invalid influencer setup steps';
    END IF;

    FOREACH step_key IN ARRAY ARRAY['campaign_brief', 'creator_shortlist', 'creator_outreach', 'hotel_review'] LOOP
      step := _payload->'setup_steps'->step_key;
      IF jsonb_typeof(step) IS DISTINCT FROM 'object' THEN
        RAISE EXCEPTION 'Invalid influencer setup step: %', step_key;
      END IF;
      IF EXISTS (
        SELECT 1 FROM jsonb_object_keys(step) AS keys(key) WHERE key NOT IN ('status', 'detail')
      )
        OR jsonb_typeof(step->'status') IS DISTINCT FROM 'string'
        OR step->>'status' NOT IN ('awaiting_update', 'not_started', 'in_progress', 'complete', 'awaiting_hotel')
        OR jsonb_typeof(step->'detail') IS DISTINCT FROM 'string'
        OR length(step->>'detail') > 10000
      THEN
        RAISE EXCEPTION 'Invalid influencer setup step: %', step_key;
      END IF;
    END LOOP;
  END IF;

  IF jsonb_typeof(_payload->'creators') = 'array' THEN
    FOR creator IN SELECT value FROM jsonb_array_elements(_payload->'creators') LOOP
      IF creator ? 'outreach_status' AND (
        jsonb_typeof(creator->'outreach_status') IS DISTINCT FROM 'string'
        OR creator->>'outreach_status' NOT IN ('awaiting_update', 'shortlisted', 'contacted', 'in_discussion', 'confirmed', 'not_proceeding')
      ) THEN
        RAISE EXCEPTION 'Invalid creator outreach status';
      END IF;
      IF creator ? 'agreement_status' AND (
        jsonb_typeof(creator->'agreement_status') IS DISTINCT FROM 'string'
        OR creator->>'agreement_status' NOT IN ('awaiting_update', 'not_started', 'terms_shared', 'awaiting_hotel_approval', 'approved', 'declined')
      ) THEN
        RAISE EXCEPTION 'Invalid creator agreement status';
      END IF;
    END LOOP;

    SELECT coalesce(
      jsonb_agg(value - 'outreach_status' - 'agreement_status'),
      '[]'::jsonb
    ) INTO creator_rows
    FROM jsonb_array_elements(_payload->'creators');
    legacy_payload := jsonb_set(_payload - 'setup_steps', '{creators}', creator_rows, false);
  ELSE
    legacy_payload := _payload - 'setup_steps';
  END IF;

  PERFORM public.validate_influencer_report_legacy(legacy_payload);
END;
$$;

REVOKE ALL ON FUNCTION public.validate_influencer_report(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.validate_influencer_report(jsonb) TO service_role;

COMMENT ON FUNCTION public.validate_influencer_report(jsonb) IS
  'Validates influencer monthly reports, including the client dashboard setup-step and creator-stage fields; legacy report payloads remain valid.';

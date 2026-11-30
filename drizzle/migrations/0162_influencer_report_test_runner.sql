CREATE FUNCTION public._q85_run_suite(_script text) RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$ BEGIN EXECUTE _script; RETURN 'FAIL: no rollback signal'; EXCEPTION WHEN OTHERS THEN RETURN SQLERRM; END; $$;
REVOKE ALL ON FUNCTION public._q85_run_suite(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public._q85_run_suite(text) TO service_role;
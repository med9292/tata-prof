CREATE INDEX IF NOT EXISTS results_user_created_idx ON public.results (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS course_ledger_session_created_idx ON public.course_ledger (session_id, created_at DESC);

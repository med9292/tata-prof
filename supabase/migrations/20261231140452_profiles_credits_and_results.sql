-- Tata Prof: profils, progression, crédits prépayés et commandes
-- Migration additive; aucun prestataire de paiement n’est présumé.

CREATE TABLE IF NOT EXISTS public.results (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  score integer NOT NULL CHECK (score BETWEEN 0 AND 100),
  weak text,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.results ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "lire mes resultats" ON public.results;
DROP POLICY IF EXISTS "ajouter mes resultats" ON public.results;
CREATE POLICY "lire mes resultats" ON public.results FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id);
CREATE POLICY "ajouter mes resultats" ON public.results FOR INSERT TO authenticated WITH CHECK ((SELECT auth.uid()) = user_id);
GRANT SELECT, INSERT ON public.results TO authenticated;

CREATE TABLE IF NOT EXISTS public.profiles (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name text NOT NULL DEFAULT '' CHECK (char_length(display_name) <= 80),
  language text NOT NULL DEFAULT 'Français' CHECK (char_length(language) <= 40),
  country text NOT NULL DEFAULT 'Sénégal' CHECK (char_length(country) <= 80),
  curriculum text NOT NULL DEFAULT '' CHECK (char_length(curriculum) <= 120),
  level text NOT NULL DEFAULT 'Lycée' CHECK (char_length(level) <= 40),
  class_name text NOT NULL DEFAULT '' CHECK (char_length(class_name) <= 80),
  track text NOT NULL DEFAULT '' CHECK (char_length(track) <= 80),
  voice_preferences jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "profiles_select_own" ON public.profiles;
DROP POLICY IF EXISTS "profiles_insert_own" ON public.profiles;
DROP POLICY IF EXISTS "profiles_update_own" ON public.profiles;
CREATE POLICY "profiles_select_own" ON public.profiles FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id);
CREATE POLICY "profiles_insert_own" ON public.profiles FOR INSERT TO authenticated WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY "profiles_update_own" ON public.profiles FOR UPDATE TO authenticated USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);
GRANT SELECT, INSERT, UPDATE ON public.profiles TO authenticated;

CREATE TABLE IF NOT EXISTS public.course_wallets (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  credits_balance integer NOT NULL DEFAULT 0 CHECK (credits_balance >= 0),
  free_experience_used boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.course_wallets ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "course_wallets_select_own" ON public.course_wallets;
CREATE POLICY "course_wallets_select_own" ON public.course_wallets FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id);
GRANT SELECT ON public.course_wallets TO authenticated;

CREATE TABLE IF NOT EXISTS public.course_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  courses_count integer NOT NULL CHECK (courses_count BETWEEN 1 AND 100),
  unit_price_fcfa integer NOT NULL DEFAULT 300 CHECK (unit_price_fcfa = 300),
  amount_fcfa integer NOT NULL CHECK (amount_fcfa = courses_count * unit_price_fcfa),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','paid','failed','cancelled','refunded')),
  payment_provider text,
  payment_reference text,
  idempotency_key text NOT NULL CHECK (char_length(idempotency_key) BETWEEN 8 AND 120),
  created_at timestamptz NOT NULL DEFAULT now(),
  paid_at timestamptz,
  UNIQUE (user_id, idempotency_key)
);
CREATE UNIQUE INDEX IF NOT EXISTS course_orders_payment_reference_uidx ON public.course_orders(payment_provider, payment_reference) WHERE payment_reference IS NOT NULL;
CREATE INDEX IF NOT EXISTS course_orders_user_created_idx ON public.course_orders(user_id, created_at DESC);
ALTER TABLE public.course_orders ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "course_orders_select_own" ON public.course_orders;
CREATE POLICY "course_orders_select_own" ON public.course_orders FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id);
GRANT SELECT ON public.course_orders TO authenticated;

ALTER TABLE public.study_sessions
  ADD COLUMN IF NOT EXISTS session_mode text NOT NULL DEFAULT 'legacy' CHECK (session_mode IN ('legacy','topic','document','photo')),
  ADD COLUMN IF NOT EXISTS profile_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS question_count smallint NOT NULL DEFAULT 0 CHECK (question_count BETWEEN 0 AND 15),
  ADD COLUMN IF NOT EXISTS questions jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS current_question smallint NOT NULL DEFAULT 0 CHECK (current_question BETWEEN 0 AND 15),
  ADD COLUMN IF NOT EXISTS score_points numeric NOT NULL DEFAULT 0 CHECK (score_points >= 0),
  ADD COLUMN IF NOT EXISTS weak_topics text[] NOT NULL DEFAULT ARRAY[]::text[],
  ADD COLUMN IF NOT EXISTS session_status text NOT NULL DEFAULT 'legacy' CHECK (session_status IN ('legacy','preparing','active','completed','failed')),
  ADD COLUMN IF NOT EXISTS billing_state text NOT NULL DEFAULT 'legacy' CHECK (billing_state IN ('legacy','pending','free','paid','failed'));

CREATE OR REPLACE FUNCTION public.protect_session_billing_state()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF current_user IN ('anon','authenticated') THEN
    IF TG_OP = 'INSERT' AND NEW.billing_state <> 'legacy' THEN
      RAISE EXCEPTION 'billing_state is server managed' USING ERRCODE = '42501';
    END IF;
    IF TG_OP = 'UPDATE' AND NEW.billing_state IS DISTINCT FROM OLD.billing_state THEN
      RAISE EXCEPTION 'billing_state is server managed' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.protect_session_billing_state() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS protect_study_session_billing_state ON public.study_sessions;
CREATE TRIGGER protect_study_session_billing_state
BEFORE INSERT OR UPDATE OF billing_state ON public.study_sessions
FOR EACH ROW EXECUTE FUNCTION public.protect_session_billing_state();

CREATE TABLE IF NOT EXISTS public.course_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  delta integer NOT NULL,
  entry_type text NOT NULL CHECK (entry_type IN ('free_experience','course_consumption','purchase','refund','adjustment')),
  session_id uuid REFERENCES public.study_sessions(id) ON DELETE SET NULL,
  order_id uuid REFERENCES public.course_orders(id) ON DELETE SET NULL,
  idempotency_key text NOT NULL CHECK (char_length(idempotency_key) BETWEEN 8 AND 160),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, idempotency_key)
);
CREATE UNIQUE INDEX IF NOT EXISTS course_ledger_start_once_uidx ON public.course_ledger(user_id, session_id) WHERE session_id IS NOT NULL AND entry_type IN ('free_experience','course_consumption');
CREATE UNIQUE INDEX IF NOT EXISTS course_ledger_order_once_uidx ON public.course_ledger(order_id) WHERE order_id IS NOT NULL AND entry_type = 'purchase';
CREATE INDEX IF NOT EXISTS course_ledger_user_created_idx ON public.course_ledger(user_id, created_at DESC);
ALTER TABLE public.course_ledger ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "course_ledger_select_own" ON public.course_ledger;
CREATE POLICY "course_ledger_select_own" ON public.course_ledger FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id);
GRANT SELECT ON public.course_ledger TO authenticated;

CREATE OR REPLACE FUNCTION public.handle_new_tata_prof_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.profiles (user_id, display_name)
  VALUES (NEW.id, LEFT(COALESCE(NEW.raw_user_meta_data ->> 'display_name', NEW.raw_user_meta_data ->> 'full_name', ''), 80))
  ON CONFLICT (user_id) DO NOTHING;
  INSERT INTO public.course_wallets (user_id) VALUES (NEW.id)
  ON CONFLICT (user_id) DO NOTHING;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.handle_new_tata_prof_user() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS on_auth_user_created_tata_prof ON auth.users;
CREATE TRIGGER on_auth_user_created_tata_prof
AFTER INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.handle_new_tata_prof_user();

INSERT INTO public.profiles (user_id, display_name)
SELECT id, LEFT(COALESCE(raw_user_meta_data ->> 'display_name', raw_user_meta_data ->> 'full_name', ''), 80)
FROM auth.users
ON CONFLICT (user_id) DO NOTHING;
INSERT INTO public.course_wallets (user_id)
SELECT id FROM auth.users
ON CONFLICT (user_id) DO NOTHING;

CREATE OR REPLACE FUNCTION public.create_course_order(p_courses_count integer, p_idempotency_key text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_order public.course_orders%ROWTYPE;
BEGIN
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'authentication required' USING ERRCODE = '42501'; END IF;
  IF p_courses_count IS NULL OR p_courses_count NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'invalid course quantity' USING ERRCODE = '22023'; END IF;
  IF p_idempotency_key IS NULL OR char_length(p_idempotency_key) NOT BETWEEN 8 AND 120 THEN RAISE EXCEPTION 'invalid idempotency key' USING ERRCODE = '22023'; END IF;

  SELECT * INTO v_order FROM public.course_orders
  WHERE user_id = v_user_id AND idempotency_key = p_idempotency_key;
  IF FOUND THEN
    IF v_order.courses_count <> p_courses_count THEN RAISE EXCEPTION 'idempotency key reused with different quantity' USING ERRCODE = '22023'; END IF;
    RETURN jsonb_build_object('order_id', v_order.id, 'courses_count', v_order.courses_count, 'amount_fcfa', v_order.amount_fcfa, 'status', v_order.status);
  END IF;

  INSERT INTO public.course_orders (user_id, courses_count, unit_price_fcfa, amount_fcfa, idempotency_key)
  VALUES (v_user_id, p_courses_count, 300, p_courses_count * 300, p_idempotency_key)
  ON CONFLICT (user_id, idempotency_key) DO NOTHING;
  SELECT * INTO v_order FROM public.course_orders
  WHERE user_id = v_user_id AND idempotency_key = p_idempotency_key;
  IF v_order.courses_count <> p_courses_count THEN RAISE EXCEPTION 'idempotency key reused with different quantity' USING ERRCODE = '22023'; END IF;
  RETURN jsonb_build_object('order_id', v_order.id, 'courses_count', v_order.courses_count, 'amount_fcfa', v_order.amount_fcfa, 'status', v_order.status);
END;
$$;
REVOKE ALL ON FUNCTION public.create_course_order(integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_course_order(integer, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.start_course(p_session_id uuid, p_idempotency_key text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_wallet public.course_wallets%ROWTYPE;
  v_session public.study_sessions%ROWTYPE;
  v_entry public.course_ledger%ROWTYPE;
  v_type text;
  v_delta integer;
  v_balance integer;
  v_is_free boolean;
BEGIN
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'authentication required' USING ERRCODE = '42501'; END IF;
  IF p_session_id IS NULL OR p_idempotency_key IS NULL OR char_length(p_idempotency_key) NOT BETWEEN 8 AND 160 THEN
    RAISE EXCEPTION 'invalid session or idempotency key' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_user_id::text || ':' || p_idempotency_key, 0));

  SELECT * INTO v_session FROM public.study_sessions
  WHERE id = p_session_id AND user_id = v_user_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('allowed', false, 'reason', 'session_not_found'); END IF;

  SELECT * INTO v_entry FROM public.course_ledger
  WHERE user_id = v_user_id AND idempotency_key = p_idempotency_key;
  IF FOUND THEN
    IF v_entry.session_id IS DISTINCT FROM p_session_id THEN RAISE EXCEPTION 'idempotency key reused for another session' USING ERRCODE = '22023'; END IF;
    SELECT credits_balance INTO v_balance FROM public.course_wallets WHERE user_id = v_user_id;
    RETURN jsonb_build_object('allowed', true, 'already_started', true, 'is_free', v_entry.entry_type = 'free_experience', 'credits_remaining', COALESCE(v_balance, 0));
  END IF;

  SELECT * INTO v_entry FROM public.course_ledger
  WHERE user_id = v_user_id AND session_id = p_session_id AND entry_type IN ('free_experience','course_consumption');
  IF FOUND THEN
    SELECT credits_balance INTO v_balance FROM public.course_wallets WHERE user_id = v_user_id;
    RETURN jsonb_build_object('allowed', true, 'already_started', true, 'is_free', v_entry.entry_type = 'free_experience', 'credits_remaining', COALESCE(v_balance, 0));
  END IF;
  IF v_session.session_status NOT IN ('legacy','preparing') THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'session_not_startable');
  END IF;
  IF v_session.billing_state <> 'legacy' AND v_session.billing_state <> 'pending' THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'session_not_chargeable');
  END IF;

  INSERT INTO public.course_wallets (user_id) VALUES (v_user_id) ON CONFLICT (user_id) DO NOTHING;
  SELECT * INTO v_wallet FROM public.course_wallets WHERE user_id = v_user_id FOR UPDATE;
  IF NOT v_wallet.free_experience_used THEN
    v_type := 'free_experience'; v_delta := 0; v_is_free := true;
    UPDATE public.course_wallets SET free_experience_used = true, updated_at = now() WHERE user_id = v_user_id RETURNING credits_balance INTO v_balance;
  ELSIF v_wallet.credits_balance > 0 THEN
    v_type := 'course_consumption'; v_delta := -1; v_is_free := false;
    UPDATE public.course_wallets SET credits_balance = credits_balance - 1, updated_at = now() WHERE user_id = v_user_id RETURNING credits_balance INTO v_balance;
  ELSE
    RETURN jsonb_build_object('allowed', false, 'reason', 'insufficient_credits', 'credits_remaining', v_wallet.credits_balance);
  END IF;

  INSERT INTO public.course_ledger (user_id, delta, entry_type, session_id, idempotency_key)
  VALUES (v_user_id, v_delta, v_type, p_session_id, p_idempotency_key);
  UPDATE public.study_sessions SET billing_state = CASE WHEN v_is_free THEN 'free' ELSE 'paid' END,
    session_status = CASE WHEN session_status IN ('legacy','preparing') THEN 'active' ELSE session_status END,
    updated_at = now()
  WHERE id = p_session_id AND user_id = v_user_id;
  RETURN jsonb_build_object('allowed', true, 'already_started', false, 'is_free', v_is_free, 'credits_remaining', v_balance);
END;
$$;
REVOKE ALL ON FUNCTION public.start_course(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.start_course(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.confirm_course_purchase(p_order_id uuid, p_payment_provider text, p_payment_reference text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_order public.course_orders%ROWTYPE;
  v_balance integer;
BEGIN
  IF auth.role() <> 'service_role' THEN RAISE EXCEPTION 'service role required' USING ERRCODE = '42501'; END IF;
  IF p_payment_provider IS NULL OR char_length(trim(p_payment_provider)) < 2 OR p_payment_reference IS NULL OR char_length(trim(p_payment_reference)) < 4 THEN
    RAISE EXCEPTION 'verified payment provider and reference required' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_order FROM public.course_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'order not found' USING ERRCODE = 'P0002'; END IF;
  IF v_order.status = 'paid' THEN
    IF v_order.payment_provider IS DISTINCT FROM trim(p_payment_provider)
      OR v_order.payment_reference IS DISTINCT FROM trim(p_payment_reference) THEN
      RAISE EXCEPTION 'payment confirmation does not match paid order' USING ERRCODE = '22023';
    END IF;
    SELECT credits_balance INTO v_balance FROM public.course_wallets WHERE user_id = v_order.user_id;
    RETURN jsonb_build_object('paid', true, 'already_confirmed', true, 'credits_remaining', COALESCE(v_balance, 0));
  END IF;
  IF v_order.status <> 'pending' THEN RAISE EXCEPTION 'order is not pending' USING ERRCODE = '22023'; END IF;

  INSERT INTO public.course_wallets (user_id) VALUES (v_order.user_id) ON CONFLICT (user_id) DO NOTHING;
  PERFORM 1 FROM public.course_wallets WHERE user_id = v_order.user_id FOR UPDATE;
  UPDATE public.course_orders SET status = 'paid', payment_provider = trim(p_payment_provider), payment_reference = trim(p_payment_reference), paid_at = now()
  WHERE id = v_order.id;
  UPDATE public.course_wallets SET credits_balance = credits_balance + v_order.courses_count, updated_at = now()
  WHERE user_id = v_order.user_id RETURNING credits_balance INTO v_balance;
  INSERT INTO public.course_ledger (user_id, delta, entry_type, order_id, idempotency_key, metadata)
  VALUES (v_order.user_id, v_order.courses_count, 'purchase', v_order.id, 'purchase:' || v_order.id::text,
    jsonb_build_object('amount_fcfa', v_order.amount_fcfa, 'payment_provider', trim(p_payment_provider)));
  RETURN jsonb_build_object('paid', true, 'already_confirmed', false, 'credits_added', v_order.courses_count, 'credits_remaining', v_balance);
END;
$$;
REVOKE ALL ON FUNCTION public.confirm_course_purchase(uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_course_purchase(uuid, text, text) TO service_role;

-- Re-apply owner-scoped policies with an initplan-friendly auth.uid() call.
ALTER TABLE public.study_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conversation_messages ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "élève voit ses sessions" ON public.study_sessions;
DROP POLICY IF EXISTS "élève crée ses sessions" ON public.study_sessions;
DROP POLICY IF EXISTS "élève modifie ses sessions" ON public.study_sessions;
DROP POLICY IF EXISTS "élève voit ses messages" ON public.conversation_messages;
DROP POLICY IF EXISTS "élève crée ses messages" ON public.conversation_messages;
CREATE POLICY "élève voit ses sessions" ON public.study_sessions FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id);
CREATE POLICY "élève crée ses sessions" ON public.study_sessions FOR INSERT TO authenticated WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY "élève modifie ses sessions" ON public.study_sessions FOR UPDATE TO authenticated USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY "élève voit ses messages" ON public.conversation_messages FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id);
CREATE POLICY "élève crée ses messages" ON public.conversation_messages FOR INSERT TO authenticated
WITH CHECK ((SELECT auth.uid()) = user_id AND EXISTS (
  SELECT 1 FROM public.study_sessions s WHERE s.id = session_id AND s.user_id = (SELECT auth.uid())
));

-- The event trigger remains active; its handler is no longer callable over the public API.
REVOKE ALL ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated;

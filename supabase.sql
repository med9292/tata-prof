create extension if not exists pgcrypto;

create table if not exists public.results (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  score int not null check (score between 0 and 100),
  weak text,
  created_at timestamptz not null default now()
);
alter table public.results enable row level security;
drop policy if exists "lire mes resultats" on public.results;
drop policy if exists "ajouter mes resultats" on public.results;
create policy "lire mes resultats" on public.results for select to authenticated using (auth.uid() = user_id);
create policy "ajouter mes resultats" on public.results for insert to authenticated with check (auth.uid() = user_id);
grant select, insert on public.results to authenticated;

create table if not exists public.usage (user_id uuid references auth.users on delete cascade, day date, n int not null default 0, primary key (user_id, day));
alter table public.usage enable row level security;
create or replace function public.consume_quota() returns boolean language plpgsql security definer set search_path = '' as $$
declare c int;
begin
  if auth.uid() is null then return false; end if;
  insert into public.usage values (auth.uid(), current_date, 1)
  on conflict (user_id, day) do update set n = public.usage.n + 1
  returning n into c;
  return c <= 100;
end $$;
revoke execute on function public.consume_quota() from public, anon;
grant execute on function public.consume_quota() to authenticated;

create table if not exists public.study_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null default 'Révision', level text not null default 'Lycée', course_text text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists public.conversation_messages (
  id bigint generated always as identity primary key,
  session_id uuid not null references public.study_sessions(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  role text not null check (role in ('user','assistant','system')),
  content text not null check (char_length(content) <= 12000), created_at timestamptz not null default now()
);
create index if not exists study_sessions_user_created_idx on public.study_sessions(user_id, created_at desc);
create index if not exists conversation_messages_user_created_idx on public.conversation_messages(user_id, created_at desc);
create index if not exists conversation_messages_session_created_idx on public.conversation_messages(session_id, created_at asc);
alter table public.study_sessions enable row level security;
alter table public.conversation_messages enable row level security;
drop policy if exists "élève voit ses sessions" on public.study_sessions;
drop policy if exists "élève crée ses sessions" on public.study_sessions;
drop policy if exists "élève modifie ses sessions" on public.study_sessions;
drop policy if exists "élève voit ses messages" on public.conversation_messages;
drop policy if exists "élève crée ses messages" on public.conversation_messages;
create policy "élève voit ses sessions" on public.study_sessions for select to authenticated using (auth.uid() = user_id);
create policy "élève crée ses sessions" on public.study_sessions for insert to authenticated with check (auth.uid() = user_id);
create policy "élève modifie ses sessions" on public.study_sessions for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "élève voit ses messages" on public.conversation_messages for select to authenticated using (auth.uid() = user_id);
create policy "élève crée ses messages" on public.conversation_messages for insert to authenticated with check (auth.uid() = user_id and exists (select 1 from public.study_sessions s where s.id = session_id and s.user_id = auth.uid()));
grant select, insert, update on public.study_sessions to authenticated;
grant select, insert on public.conversation_messages to authenticated;

-- Compléments du schéma profil, portefeuille, achats et reprise (migration 20261231140452)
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
  gender text NOT NULL DEFAULT '' CHECK (gender IN ('', 'homme', 'femme')),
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
  v_is_exempt boolean := false;
BEGIN
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'authentication required' USING ERRCODE = '42501'; END IF;
  IF p_session_id IS NULL OR p_idempotency_key IS NULL OR char_length(p_idempotency_key) NOT BETWEEN 8 AND 160 THEN
    RAISE EXCEPTION 'invalid session or idempotency key' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_user_id::text || ':' || p_idempotency_key, 0));

  -- Compte de test du propriétaire (wlhabib92@gmail.com) : exempté de la limite
  -- « 1 séance gratuite puis paiement ». Les autres comptes gardent la règle.
  SELECT EXISTS (
    SELECT 1 FROM auth.users
    WHERE id = v_user_id AND lower(email) = 'wlhabib92@gmail.com'
  ) INTO v_is_exempt;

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
  IF v_is_exempt THEN
    -- Accès libre et illimité pour le compte de test : aucune consommation.
    v_type := 'free_experience'; v_delta := 0; v_is_free := true;
    SELECT credits_balance INTO v_balance FROM public.course_wallets WHERE user_id = v_user_id;
  ELSIF NOT v_wallet.free_experience_used THEN
    v_type := 'free_experience'; v_delta := 0; v_is_free := true;
    UPDATE public.course_wallets SET free_experience_used = true, direct_questions_remaining = direct_questions_remaining + 3, updated_at = now() WHERE user_id = v_user_id RETURNING credits_balance INTO v_balance;
  ELSIF v_wallet.credits_balance > 0 THEN
    v_type := 'course_consumption'; v_delta := -1; v_is_free := false;
    UPDATE public.course_wallets SET credits_balance = credits_balance - 1, direct_questions_remaining = direct_questions_remaining + 3, updated_at = now() WHERE user_id = v_user_id RETURNING credits_balance INTO v_balance;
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
  v_direct integer;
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
    SELECT credits_balance, direct_questions_remaining INTO v_balance, v_direct FROM public.course_wallets WHERE user_id = v_order.user_id;
    RETURN jsonb_build_object('paid', true, 'already_confirmed', true, 'credits_remaining', COALESCE(v_balance, 0), 'direct_questions_remaining', COALESCE(v_direct, 0));
  END IF;
  IF v_order.status <> 'pending' THEN RAISE EXCEPTION 'order is not pending' USING ERRCODE = '22023'; END IF;

  INSERT INTO public.course_wallets (user_id) VALUES (v_order.user_id) ON CONFLICT (user_id) DO NOTHING;
  PERFORM 1 FROM public.course_wallets WHERE user_id = v_order.user_id FOR UPDATE;
  UPDATE public.course_orders SET status = 'paid', payment_provider = trim(p_payment_provider), payment_reference = trim(p_payment_reference), paid_at = now()
  WHERE id = v_order.id;
  UPDATE public.course_wallets SET credits_balance = credits_balance + v_order.courses_count, direct_questions_remaining = direct_questions_remaining + (v_order.courses_count * 3), updated_at = now()
  WHERE user_id = v_order.user_id RETURNING credits_balance, direct_questions_remaining INTO v_balance, v_direct;
  INSERT INTO public.course_ledger (user_id, delta, entry_type, order_id, idempotency_key, metadata)
  VALUES (v_order.user_id, v_order.courses_count, 'purchase', v_order.id, 'purchase:' || v_order.id::text,
    jsonb_build_object('amount_fcfa', v_order.amount_fcfa, 'payment_provider', trim(p_payment_provider), 'direct_questions_offered', v_order.courses_count * 3));
  RETURN jsonb_build_object('paid', true, 'already_confirmed', false, 'credits_added', v_order.courses_count, 'direct_questions_added', v_order.courses_count * 3, 'credits_remaining', v_balance, 'direct_questions_remaining', v_direct);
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

-- Indexes de résultats et de journal (migration 20261231140743)
CREATE INDEX IF NOT EXISTS results_user_created_idx ON public.results (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS course_ledger_session_created_idx ON public.course_ledger (session_id, created_at DESC);

-- Questions directes : 3 questions libres OFFERTES par crédit, ADDITIONNEES
-- au solde non utilise (1 credit = 1 cours complet + 3 questions ; 2 credits
-- = 6 questions). Elles ne creent ni ne consomment jamais un credit seules.
-- Les précisions sur une réponse déjà fournie (p_clarification = true) ne consomment rien.
-- Le compte de test du propriétaire reste exempté, comme pour start_course.
ALTER TABLE public.course_wallets
  ADD COLUMN IF NOT EXISTS direct_questions_remaining integer NOT NULL DEFAULT 0 CHECK (direct_questions_remaining >= 0);

CREATE OR REPLACE FUNCTION public.consume_direct_question(p_clarification boolean DEFAULT false)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_wallet public.course_wallets%ROWTYPE;
  v_is_exempt boolean := false;
  v_balance integer;
BEGIN
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'authentication required' USING ERRCODE = '42501'; END IF;
  SELECT EXISTS (SELECT 1 FROM auth.users WHERE id = v_user_id AND lower(email) = 'wlhabib92@gmail.com') INTO v_is_exempt;
  INSERT INTO public.course_wallets (user_id) VALUES (v_user_id) ON CONFLICT (user_id) DO NOTHING;
  SELECT * INTO v_wallet FROM public.course_wallets WHERE user_id = v_user_id FOR UPDATE;
  IF v_is_exempt THEN
    RETURN jsonb_build_object('allowed', true, 'kind', CASE WHEN COALESCE(p_clarification,false) THEN 'clarification' ELSE 'question' END, 'remaining', 999, 'credits_remaining', v_wallet.credits_balance);
  END IF;
  IF COALESCE(p_clarification,false) THEN
    RETURN jsonb_build_object('allowed', true, 'kind', 'clarification', 'remaining', v_wallet.direct_questions_remaining, 'credits_remaining', v_wallet.credits_balance);
  END IF;
  -- Les questions libres consomment UNIQUEMENT le compteur offert avec les credits.
  -- Elles ne creent ni ne consomment jamais un credit a elles seules.
  IF v_wallet.direct_questions_remaining > 0 THEN
    UPDATE public.course_wallets SET direct_questions_remaining = direct_questions_remaining - 1, updated_at = now() WHERE user_id = v_user_id RETURNING direct_questions_remaining, credits_balance INTO v_balance, v_wallet.credits_balance;
    RETURN jsonb_build_object('allowed', true, 'kind', 'question', 'remaining', v_balance, 'credits_remaining', v_wallet.credits_balance);
  END IF;
  RETURN jsonb_build_object('allowed', false, 'reason', 'insufficient_direct_questions', 'remaining', 0, 'credits_remaining', v_wallet.credits_balance);
END;
$$;
REVOKE ALL ON FUNCTION public.consume_direct_question(boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.consume_direct_question(boolean) TO authenticated;

-- Mes cours : bibliothèque personnelle durable (migration mes_cours_library)
-- Chaque séance PDF/photo est reliée à son propriétaire (user_id + RLS).
-- La consultation/suppression ne consomme aucun crédit : start_course n'est
-- appelé que pour démarrer une NOUVELLE séance de quiz.
ALTER TABLE public.study_sessions
  ADD COLUMN IF NOT EXISTS subject text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS summary text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS source_label text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS source_kind text NOT NULL DEFAULT '' CHECK (source_kind IN ('', 'pdf', 'photo', 'document', 'theme')),
  ADD COLUMN IF NOT EXISTS final_score integer CHECK (final_score IS NULL OR final_score BETWEEN 0 AND 100);

CREATE INDEX IF NOT EXISTS study_sessions_subject_idx ON public.study_sessions (user_id, subject, created_at DESC);

DROP POLICY IF EXISTS "eleve supprime ses sessions" ON public.study_sessions;
CREATE POLICY "eleve supprime ses sessions" ON public.study_sessions FOR DELETE TO authenticated USING ((SELECT auth.uid()) = user_id);

CREATE OR REPLACE FUNCTION public.my_course_summary(p_session_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_session public.study_sessions%ROWTYPE;
  v_questions jsonb;
  v_weak text[];
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'authentication required' USING ERRCODE = '42501'; END IF;
  SELECT * INTO v_session FROM public.study_sessions WHERE id = p_session_id AND user_id = auth.uid();
  IF NOT FOUND THEN RETURN jsonb_build_object('allowed', false, 'reason', 'not_found_or_forbidden'); END IF;
  IF v_session.session_mode = 'direct' OR v_session.source_kind = 'direct' THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'direct_questions_not_stored');
  END IF;
  SELECT COALESCE(jsonb_agg(q ORDER BY ord), '[]'::jsonb) INTO v_questions
  FROM jsonb_array_elements(COALESCE(v_session.questions, '[]'::jsonb)) WITH ORDINALITY AS t(q, ord);
  v_weak := COALESCE(v_session.weak_topics, ARRAY[]::text[]);
  RETURN jsonb_build_object(
    'allowed', true,
    'session_id', v_session.id,
    'title', v_session.title,
    'subject', v_session.subject,
    'level', v_session.level,
    'created_at', v_session.created_at,
    'updated_at', v_session.updated_at,
    'session_status', v_session.session_status,
    'source_kind', v_session.source_kind,
    'source_label', v_session.source_label,
    'score_percent', v_session.final_score,
    'validated', CASE WHEN v_session.final_score IS NULL THEN NULL ELSE v_session.final_score >= 70 END,
    'question_count', COALESCE(v_session.question_count, 0),
    'score_points', COALESCE(v_session.score_points, 0),
    'weak_topics', to_jsonb(v_weak),
    'summary', v_session.summary,
    'course_text', v_session.course_text,
    'questions', COALESCE(v_questions, '[]'::jsonb)
  );
END;
$$;
REVOKE ALL ON FUNCTION public.my_course_summary(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_course_summary(uuid) TO authenticated;

-- Mes cours : audio stocké pour la réécoute (migration mes_cours_audio_stocke)
-- Uniquement pour les séances TERMINÉES, dans « Mes cours » : l'explication
-- (synthèse + explications, même texte que courseListenText) est synthétisée
-- une fois via Deepgram, stockée dans le bucket PRIVÉ « course-audio » sous
-- <user_id>/<session_id>.mp3, puis réécoutée sans nouvelle génération.
-- Sécurité : chaque fichier est sous le dossier de son propriétaire
-- (auth.uid()), la table course_audio est en RLS par user_id, et la ligne
-- est supprimée en cascade quand la séance est supprimée. La génération
-- ne consomme aucun crédit (start_course sert uniquement aux nouveaux quiz).
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('course-audio', 'course-audio', false, 10485760, ARRAY['audio/mpeg', 'audio/mp4', 'audio/x-m4a', 'audio/webm', 'audio/ogg'])
ON CONFLICT (id) DO UPDATE SET public = EXCLUDED.public, file_size_limit = EXCLUDED.file_size_limit, allowed_mime_types = EXCLUDED.allowed_mime_types;

CREATE TABLE IF NOT EXISTS public.course_audio (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES public.study_sessions(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  storage_path text NOT NULL,
  emotion text NOT NULL DEFAULT 'encouragement',
  language text NOT NULL DEFAULT 'Français',
  char_count integer NOT NULL DEFAULT 0,
  byte_size integer NOT NULL DEFAULT 0,
  audio_text text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS course_audio_session_idx ON public.course_audio (session_id);
CREATE INDEX IF NOT EXISTS course_audio_user_idx ON public.course_audio (user_id, created_at DESC);

ALTER TABLE public.course_audio ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "eleve voit ses audios" ON public.course_audio;
CREATE POLICY "eleve voit ses audios" ON public.course_audio FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id);
DROP POLICY IF EXISTS "eleve cree ses audios" ON public.course_audio;
CREATE POLICY "eleve cree ses audios" ON public.course_audio FOR INSERT TO authenticated WITH CHECK ((SELECT auth.uid()) = user_id);
DROP POLICY IF EXISTS "eleve met a jour ses audios" ON public.course_audio;
CREATE POLICY "eleve met a jour ses audios" ON public.course_audio FOR UPDATE TO authenticated USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);
DROP POLICY IF EXISTS "eleve supprime ses audios" ON public.course_audio;
CREATE POLICY "eleve supprime ses audios" ON public.course_audio FOR DELETE TO authenticated USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "eleve voit ses fichiers audio" ON storage.objects;
CREATE POLICY "eleve voit ses fichiers audio" ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'course-audio' AND (storage.foldername(name))[1] = (SELECT auth.uid())::text);
DROP POLICY IF EXISTS "eleve depose ses fichiers audio" ON storage.objects;
CREATE POLICY "eleve depose ses fichiers audio" ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'course-audio' AND (storage.foldername(name))[1] = (SELECT auth.uid())::text);
DROP POLICY IF EXISTS "eleve remplace ses fichiers audio" ON storage.objects;
CREATE POLICY "eleve remplace ses fichiers audio" ON storage.objects FOR UPDATE TO authenticated USING (bucket_id = 'course-audio' AND (storage.foldername(name))[1] = (SELECT auth.uid())::text) WITH CHECK (bucket_id = 'course-audio' AND (storage.foldername(name))[1] = (SELECT auth.uid())::text);
DROP POLICY IF EXISTS "eleve supprime ses fichiers audio" ON storage.objects;
CREATE POLICY "eleve supprime ses fichiers audio" ON storage.objects FOR DELETE TO authenticated USING (bucket_id = 'course-audio' AND (storage.foldername(name))[1] = (SELECT auth.uid())::text);

-- Séance « professeur particulier » : plan, explications et avancement.
-- NULL pour les cours créés avant ce mode : ils gardent leur fonctionnement.
ALTER TABLE public.study_sessions ADD COLUMN IF NOT EXISTS lesson jsonb;

-- Barème : 1 point du premier coup, 0,5 au deuxième essai, 0 sinon.
-- Le score enregistré vient toujours de ce calcul, jamais d'un texte de l'IA.
CREATE OR REPLACE FUNCTION public.score_lesson_session()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_total integer := 0;
  v_points numeric := 0;
BEGIN
  IF NEW.lesson IS NULL THEN RETURN NEW; END IF;
  IF jsonb_typeof(NEW.questions) = 'array' THEN
    SELECT count(*), COALESCE(sum(CASE
      WHEN q -> 'correct' IS DISTINCT FROM 'true'::jsonb THEN 0
      WHEN COALESCE(q ->> 'tries', '0') = '0' THEN 1
      WHEN q ->> 'tries' = '1' THEN 0.5
      ELSE 0 END), 0)
    INTO v_total, v_points
    FROM jsonb_array_elements(NEW.questions) AS q;
  END IF;
  NEW.question_count := v_total;
  NEW.score_points := v_points;
  IF NEW.session_status = 'completed' THEN
    NEW.final_score := CASE WHEN v_total > 0 THEN round(v_points / v_total * 100) END;
  ELSIF TG_OP = 'UPDATE' THEN
    NEW.final_score := OLD.final_score;
  ELSE
    NEW.final_score := NULL;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.score_lesson_session() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS score_lesson_session ON public.study_sessions;
CREATE TRIGGER score_lesson_session
BEFORE INSERT OR UPDATE ON public.study_sessions
FOR EACH ROW EXECUTE FUNCTION public.score_lesson_session();

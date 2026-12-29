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

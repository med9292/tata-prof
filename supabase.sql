create table public.results (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  score int not null check (score between 0 and 100),
  weak text,
  created_at timestamptz not null default now()
);
alter table public.results enable row level security;
create policy "lire mes resultats" on public.results for select to authenticated using (auth.uid() = user_id);
create policy "ajouter mes resultats" on public.results for insert to authenticated with check (auth.uid() = user_id);
grant select, insert on public.results to authenticated;

create table public.usage (user_id uuid references auth.users on delete cascade, day date, n int not null default 0, primary key (user_id, day));
alter table public.usage enable row level security;

-- Limite : 100 appels IA par élève et par jour
create function public.consume_quota() returns boolean language plpgsql security definer set search_path = '' as $$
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

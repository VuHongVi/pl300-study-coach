-- PL-300 Study Coach - admin role, question reports and admin reporting functions
-- Run once in Supabase -> SQL Editor. Safe to re-run.
--
-- Security model: being an admin is a row in public.admins, checked inside the database by public.is_admin().
-- Every admin read goes through RLS policies or SECURITY DEFINER functions that call is_admin() first, so a
-- non-admin who opens the admin page in the browser only gets "forbidden". The browser never holds a secret key.
-- Anonymous (trial) accounts from before v0.5.0 are left out of every admin figure.

-- ------------------------------------------------------------------ admins
create table if not exists public.admins (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.admins enable row level security;
revoke all on public.admins from anon, authenticated;   -- only reachable through is_admin()

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.admins where user_id = (select auth.uid()));
$$;
revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

-- the owner's Google account
insert into public.admins (user_id)
select id from auth.users where email = 'vuhongvi2211@gmail.com' and not coalesce(is_anonymous, false)
on conflict do nothing;

-- ------------------------------------------------------------------ question reports ("this question looks wrong")
create table if not exists public.question_reports (
  id          bigint generated always as identity primary key,
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  question_id text not null,
  reason      text not null check (reason in ('wrong_answer', 'unclear', 'typo', 'outdated', 'other')),
  note        text check (char_length(note) <= 1000),
  status      text not null default 'open' check (status in ('open', 'fixed', 'dismissed')),
  created_at  timestamptz not null default now(),
  resolved_at timestamptz
);
create index if not exists question_reports_status on public.question_reports (status, created_at desc);
alter table public.question_reports enable row level security;

drop policy if exists "reports - insert own" on public.question_reports;
drop policy if exists "reports - read own or admin" on public.question_reports;
drop policy if exists "reports - admin update" on public.question_reports;
drop policy if exists "reports - delete own or admin" on public.question_reports;
create policy "reports - insert own" on public.question_reports for insert to authenticated
  with check ((select auth.uid()) = user_id and status = 'open');
create policy "reports - read own or admin" on public.question_reports for select to authenticated
  using ((select auth.uid()) = user_id or (select public.is_admin()));
create policy "reports - admin update" on public.question_reports for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "reports - delete own or admin" on public.question_reports for delete to authenticated
  using ((select auth.uid()) = user_id or (select public.is_admin()));
grant select, insert, update, delete on public.question_reports to authenticated;
revoke all on public.question_reports from anon;

-- ------------------------------------------------------------------ admin reporting functions
-- All return JSON or rows for the admin page and refuse anyone who is not an admin.

create or replace function public.admin_overview()
returns json language plpgsql stable security definer set search_path = '' as $$
declare result json;
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  with learners as (
    select id, created_at from auth.users where not coalesce(is_anonymous, false)
  ), att as (
    select a.* from public.quiz_attempts a join learners l on l.id = a.user_id
  ), days as (
    select generate_series((now() at time zone 'Asia/Ho_Chi_Minh')::date - 29,
                           (now() at time zone 'Asia/Ho_Chi_Minh')::date, interval '1 day')::date as d
  ), active_days as (
    select user_id, count(distinct (created_at at time zone 'Asia/Ho_Chi_Minh')::date) as n from att group by user_id
  )
  select json_build_object(
    'users_total',    (select count(*) from learners),
    'users_new_7d',   (select count(*) from learners where created_at >= now() - interval '7 days'),
    'active_today',   (select count(distinct user_id) from att where (created_at at time zone 'Asia/Ho_Chi_Minh')::date = (now() at time zone 'Asia/Ho_Chi_Minh')::date),
    'active_7d',      (select count(distinct user_id) from att where created_at >= now() - interval '7 days'),
    'active_30d',     (select count(distinct user_id) from att where created_at >= now() - interval '30 days'),
    'answers_total',  (select count(*) from att),
    'answers_today',  (select count(*) from att where (created_at at time zone 'Asia/Ho_Chi_Minh')::date = (now() at time zone 'Asia/Ho_Chi_Minh')::date),
    'accuracy_pct',   (select round(avg(is_correct::int) * 100, 1) from att),
    'learners_with_answers', (select count(*) from active_days),
    'returning_users',(select count(*) from active_days where n >= 2),
    'open_reports',   (select count(*) from public.question_reports where status = 'open'),
    'daily', (select json_agg(json_build_object(
                'day', d,
                'answers', (select count(*) from att where (created_at at time zone 'Asia/Ho_Chi_Minh')::date = d),
                'users',   (select count(distinct user_id) from att where (created_at at time zone 'Asia/Ho_Chi_Minh')::date = d),
                'signups', (select count(*) from learners where (created_at at time zone 'Asia/Ho_Chi_Minh')::date = d))
              order by d) from days),
    'by_domain', (select json_agg(json_build_object('skill_area', skill_area, 'answers', n, 'accuracy_pct', acc) order by skill_area)
                  from (select skill_area, count(*) n, round(avg(is_correct::int) * 100, 1) acc from att group by skill_area) x)
  ) into result;
  return result;
end $$;

create or replace function public.admin_users()
returns table (user_id uuid, name text, email text, avatar_url text, joined_at timestamptz, last_sign_in_at timestamptz,
               last_active_at timestamptz, answers bigint, questions_seen bigint, accuracy_pct numeric, active_days bigint, is_admin boolean)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  return query
  select u.id,
         coalesce(u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name'),
         u.email::text,
         u.raw_user_meta_data ->> 'avatar_url',
         u.created_at, u.last_sign_in_at,
         max(a.created_at), count(a.id), count(distinct a.question_id),
         round(avg(a.is_correct::int) * 100, 1),
         count(distinct (a.created_at at time zone 'Asia/Ho_Chi_Minh')::date),
         exists (select 1 from public.admins ad where ad.user_id = u.id)
  from auth.users u
  left join public.quiz_attempts a on a.user_id = u.id
  where not coalesce(u.is_anonymous, false)
  group by u.id
  order by max(a.created_at) desc nulls last, u.created_at desc;
end $$;

create or replace function public.admin_question_stats()
returns table (question_id text, attempts bigint, learners bigint, accuracy_pct numeric, flags bigint, open_reports bigint, last_answered_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  return query
  with learners as (select id from auth.users where not coalesce(is_anonymous, false)),
  q as (
    select a.question_id from public.quiz_attempts a join learners l on l.id = a.user_id
    union select f.question_id from public.flags f join learners l on l.id = f.user_id
    union select r.question_id from public.question_reports r
  )
  select q.question_id,
         (select count(*) from public.quiz_attempts a join learners l on l.id = a.user_id where a.question_id = q.question_id),
         (select count(distinct a.user_id) from public.quiz_attempts a join learners l on l.id = a.user_id where a.question_id = q.question_id),
         (select round(avg(a.is_correct::int) * 100, 1) from public.quiz_attempts a join learners l on l.id = a.user_id where a.question_id = q.question_id),
         (select count(*) from public.flags f join learners l on l.id = f.user_id where f.question_id = q.question_id),
         (select count(*) from public.question_reports r where r.question_id = q.question_id and r.status = 'open'),
         (select max(a.created_at) from public.quiz_attempts a join learners l on l.id = a.user_id where a.question_id = q.question_id)
  from q;
end $$;

create or replace function public.admin_reports()
returns table (id bigint, question_id text, reason text, note text, status text, created_at timestamptz, resolved_at timestamptz,
               reporter_name text, reporter_email text)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  return query
  select r.id, r.question_id, r.reason, r.note, r.status, r.created_at, r.resolved_at,
         coalesce(u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name'), u.email::text
  from public.question_reports r left join auth.users u on u.id = r.user_id
  order by (r.status = 'open') desc, r.created_at desc;
end $$;

revoke all on function public.admin_overview(), public.admin_users(), public.admin_question_stats(), public.admin_reports() from public, anon;
grant execute on function public.admin_overview(), public.admin_users(), public.admin_question_stats(), public.admin_reports() to authenticated;

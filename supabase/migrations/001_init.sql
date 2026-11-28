-- PL-300 Study Coach - application database (Supabase / PostgreSQL)
-- Run once: Supabase dashboard -> SQL Editor -> New query -> paste -> Run.
--
-- Every table holds one user's own rows. Row Level Security makes sure a signed-in user
-- (Google or anonymous trial) can only read and write rows where user_id = their own id.

-- ------------------------------------------------------------------ quiz attempts: one row per answered question
create table if not exists public.quiz_attempts (
  id                 bigint generated always as identity primary key,
  user_id            uuid not null default auth.uid() references auth.users (id) on delete cascade,
  session_id         uuid not null,                 -- one quiz session (practice or exam)
  question_id        text not null,                 -- id from the question bank
  skill_area         text not null check (skill_area in ('prepare_data','model_data','visualize_analyze','manage_secure','other')),
  module             text,
  question_type      text check (question_type in ('single','multi','order','yesno','dropdown')),
  mode               text not null default 'practice' check (mode in ('practice','exam')),
  is_correct         boolean not null,
  time_to_answer_ms  integer check (time_to_answer_ms >= 0),
  created_at         timestamptz not null default now()
);
create index if not exists quiz_attempts_user_time on public.quiz_attempts (user_id, created_at desc);
create index if not exists quiz_attempts_user_question on public.quiz_attempts (user_id, question_id);

-- ------------------------------------------------------------------ flagged questions (to review later)
create table if not exists public.flags (
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  question_id  text not null,
  created_at   timestamptz not null default now(),
  primary key (user_id, question_id)
);

-- ------------------------------------------------------------------ questions asked to the AI coach
-- The text stays in this database (the owner's own); it is never sent to GA4.
create table if not exists public.chat_messages (
  id             bigint generated always as identity primary key,
  user_id        uuid not null default auth.uid() references auth.users (id) on delete cascade,
  question       text not null check (char_length(question) <= 2000),
  answer         text,
  skill_area     text,
  provider       text,
  model          text,
  latency_ms     integer,
  input_tokens   integer,
  output_tokens  integer,
  rating         text check (rating in ('helpful','not_helpful')),
  related_question_id text,                          -- set when asked from a quiz question ("ask the coach about this")
  created_at     timestamptz not null default now()
);
create index if not exists chat_messages_user_time on public.chat_messages (user_id, created_at desc);

-- ------------------------------------------------------------------ row level security: own rows only
alter table public.quiz_attempts enable row level security;
alter table public.flags         enable row level security;
alter table public.chat_messages enable row level security;

create policy "own attempts - read"   on public.quiz_attempts for select to authenticated using ((select auth.uid()) = user_id);
create policy "own attempts - insert" on public.quiz_attempts for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "own attempts - delete" on public.quiz_attempts for delete to authenticated using ((select auth.uid()) = user_id);

create policy "own flags - read"   on public.flags for select to authenticated using ((select auth.uid()) = user_id);
create policy "own flags - insert" on public.flags for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "own flags - delete" on public.flags for delete to authenticated using ((select auth.uid()) = user_id);

create policy "own chats - read"   on public.chat_messages for select to authenticated using ((select auth.uid()) = user_id);
create policy "own chats - insert" on public.chat_messages for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "own chats - rate"   on public.chat_messages for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "own chats - delete" on public.chat_messages for delete to authenticated using ((select auth.uid()) = user_id);

grant select, insert, delete         on public.quiz_attempts to authenticated;
grant select, insert, delete         on public.flags         to authenticated;
grant select, insert, update, delete on public.chat_messages to authenticated;
revoke all on public.quiz_attempts, public.flags, public.chat_messages from anon;

-- ------------------------------------------------------------------ progress view for the Progress page
-- security_invoker = the view runs with the caller's rights, so RLS still limits it to their own rows.
create or replace view public.v_progress_by_skill
with (security_invoker = true) as
select
  user_id,
  skill_area,
  count(*)                                              as attempts,
  count(distinct question_id)                           as questions_seen,
  round(avg(is_correct::int) * 100, 1)                  as accuracy_pct,
  round(avg(is_correct::int) filter (where created_at >= now() - interval '7 days') * 100, 1) as accuracy_7d_pct,
  max(created_at)                                       as last_practised
from public.quiz_attempts
group by user_id, skill_area;

grant select on public.v_progress_by_skill to authenticated;

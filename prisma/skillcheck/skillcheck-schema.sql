-- ============================================================================
-- Gohyred SkillCheck — SECONDARY Supabase schema (v1)
-- Applies ONLY to the secondary (GOV_) Supabase project. NEVER the primary DB.
-- Idempotent: safe to re-run. All objects created with IF NOT EXISTS.
-- ============================================================================

-- ── Extensions ──────────────────────────────────────────────────────────────
create extension if not exists "pgcrypto";

-- ── Skills ──────────────────────────────────────────────────────────────────
create table if not exists public.skillcheck_skills (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  description text,
  category text not null default 'Programming',
  icon text,
  status text not null default 'active' check (status in ('active','inactive')),
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ── Tests ───────────────────────────────────────────────────────────────────
create table if not exists public.skillcheck_tests (
  id uuid primary key default gen_random_uuid(),
  skill_id uuid not null references public.skillcheck_skills(id) on delete restrict,
  title text not null,
  slug text not null unique,
  description text,
  difficulty text not null default 'Intermediate'
    check (difficulty in ('Beginner','Intermediate','Advanced')),
  duration_seconds int not null default 1200,
  question_count int not null default 20,
  passing_score int not null default 70,
  max_attempts int not null default 3,
  retake_cooldown_hours int not null default 24,
  auto_submit boolean not null default true,
  leaderboard_enabled boolean not null default true,
  certificate_enabled boolean not null default true,
  instructions text,
  topics jsonb not null default '[]'::jsonb,
  status text not null default 'draft' check (status in ('draft','published','archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_skillcheck_tests_skill
  on public.skillcheck_tests (skill_id) where status = 'published';
create index if not exists idx_skillcheck_tests_status
  on public.skillcheck_tests (status);

-- ── Questions ───────────────────────────────────────────────────────────────
create table if not exists public.skillcheck_questions (
  id uuid primary key default gen_random_uuid(),
  test_id uuid not null references public.skillcheck_tests(id) on delete cascade,
  question_text text not null,
  question_type text not null default 'mcq_single' check (question_type in ('mcq_single')),
  difficulty text not null default 'Intermediate'
    check (difficulty in ('Beginner','Intermediate','Advanced')),
  topic text,
  options jsonb not null,               -- [{ key: 'A', text: '...' }, ...]
  correct_key text not null,            -- 'A' | 'B' | 'C' | 'D'
  explanation text,
  status text not null default 'active' check (status in ('active','inactive','archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint chk_correct_key check (correct_key in ('A','B','C','D'))
);

create index if not exists idx_skillcheck_questions_test_active
  on public.skillcheck_questions (test_id) where status = 'active';
create index if not exists idx_skillcheck_questions_topic
  on public.skillcheck_questions (test_id, topic);

-- ── Attempts ────────────────────────────────────────────────────────────────
create table if not exists public.skillcheck_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id text not null,                -- Clerk userId
  test_id uuid not null references public.skillcheck_tests(id) on delete restrict,
  status text not null default 'in_progress'
    check (status in ('in_progress','submitted','expired','abandoned')),
  started_at timestamptz not null default now(),
  expires_at timestamptz not null,      -- started_at + duration (server-authoritative)
  submitted_at timestamptz,
  time_taken_seconds int,
  score int,                            -- correct count
  total_questions int not null,
  percentage numeric(5,2),
  passed boolean
  -- one active attempt per (user, test) is enforced by the partial unique
  -- index uq_skillcheck_attempts_active created below
);
create unique index if not exists uq_skillcheck_attempts_active
  on public.skillcheck_attempts (user_id, test_id) where status = 'in_progress';
create index if not exists idx_skillcheck_attempts_user
  on public.skillcheck_attempts (user_id, started_at desc);
create index if not exists idx_skillcheck_attempts_test_status
  on public.skillcheck_attempts (test_id, status);

-- ── Attempt Questions (fixed per-attempt assignment) ────────────────────────
create table if not exists public.skillcheck_attempt_questions (
  attempt_id uuid not null references public.skillcheck_attempts(id) on delete cascade,
  question_id uuid not null references public.skillcheck_questions(id) on delete restrict,
  question_order int not null,
  -- snapshot so later admin edits never change historical attempts
  snapshot jsonb not null,              -- { text, options[{key,text}], topic, difficulty, version }
  primary key (attempt_id, question_id)
);
create index if not exists idx_skillcheck_attempt_questions_order
  on public.skillcheck_attempt_questions (attempt_id, question_order);

-- ── Attempt Answers ─────────────────────────────────────────────────────────
create table if not exists public.skillcheck_attempt_answers (
  attempt_id uuid not null references public.skillcheck_attempts(id) on delete cascade,
  question_id uuid not null references public.skillcheck_questions(id) on delete restrict,
  selected_key text check (selected_key in ('A','B','C','D') or selected_key is null),
  is_correct boolean,
  primary key (attempt_id, question_id)
);

-- ── Certificates ────────────────────────────────────────────────────────────
create table if not exists public.skillcheck_certificates (
  id uuid primary key default gen_random_uuid(),
  certificate_number text not null unique,   -- GH-SC-XXXXXX
  verification_token text not null unique,   -- public /verify/<token>
  user_id text not null,
  attempt_id uuid not null references public.skillcheck_attempts(id) on delete restrict,
  test_id uuid not null references public.skillcheck_tests(id) on delete restrict,
  skill_id uuid not null references public.skillcheck_skills(id) on delete restrict,
  score int not null,
  percentage numeric(5,2) not null,
  level text not null,
  candidate_name text not null,
  skill_name text not null,
  template_version text not null default 'v1',
  issued_at timestamptz not null default now(),
  storage_path text,
  status text not null default 'active' check (status in ('active','revoked')),
  email_status text not null default 'pending'
    check (email_status in ('pending','sent','failed','skipped')),
  email_sent_at timestamptz
);
create unique index if not exists uq_skillcheck_certificates_attempt
  on public.skillcheck_certificates (attempt_id);  -- one cert per qualifying attempt

-- ── Certificate Templates (admin-managed, versioned) ────────────────────────
create table if not exists public.skillcheck_certificate_templates (
  id uuid primary key default gen_random_uuid(),
  version text not null unique,             -- 'v1','v2',...
  storage_path text not null,               -- certificates/templates/v1/...
  file_name text,
  file_size_bytes bigint,
  is_active boolean not null default false,
  uploaded_at timestamptz not null default now()
);

-- ── User Skill Results (best verified score per skill) ──────────────────────
create table if not exists public.skillcheck_user_skill_results (
  user_id text not null,
  skill_id uuid not null references public.skillcheck_skills(id) on delete cascade,
  best_percentage numeric(5,2) not null,
  best_attempt_id uuid references public.skillcheck_attempts(id) on delete set null,
  certificate_id uuid references public.skillcheck_certificates(id) on delete set null,
  verified boolean not null default false,
  last_completed_at timestamptz,
  primary key (user_id, skill_id)
);
create index if not exists idx_skillcheck_usr_user
  on public.skillcheck_user_skill_results (user_id);

-- ── Local profile mirror (real candidate name for certificates/leaderboard) ─
-- Populated opportunistically from Clerk on first SkillCheck interaction.
create table if not exists public.gohyred_profiles (
  user_id text primary key,
  full_name text,
  avatar_url text,
  updated_at timestamptz not null default now()
);

-- ── Admin Settings (single row) ─────────────────────────────────────────────
create table if not exists public.skillcheck_settings (
  id text primary key default 'global',
  leaderboard_enabled boolean not null default true,
  certificates_enabled boolean not null default true,
  updated_at timestamptz not null default now()
);
insert into public.skillcheck_settings (id) values ('global')
  on conflict (id) do nothing;

-- ── updated_at triggers ─────────────────────────────────────────────────────
create or replace function public.skillcheck_touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

drop trigger if exists trg_skillcheck_skills_updated on public.skillcheck_skills;
create trigger trg_skillcheck_skills_updated before update
  on public.skillcheck_skills for each row execute function skillcheck_touch_updated_at();

drop trigger if exists trg_skillcheck_tests_updated on public.skillcheck_tests;
create trigger trg_skillcheck_tests_updated before update
  on public.skillcheck_tests for each row execute function skillcheck_touch_updated_at();

drop trigger if exists trg_skillcheck_questions_updated on public.skillcheck_questions;
create trigger trg_skillcheck_questions_updated before update
  on public.skillcheck_questions for each row execute function skillcheck_touch_updated_at();

-- ── Atomic best-score upsert (only ever raises the verified score) ─────────
create or replace function public.skillcheck_upsert_best_result(
  p_user_id text,
  p_skill_id uuid,
  p_percentage numeric,
  p_attempt_id uuid,
  p_passed boolean
) returns void language sql as $$
  insert into public.skillcheck_user_skill_results
    (user_id, skill_id, best_percentage, best_attempt_id, verified, last_completed_at)
  values
    (p_user_id, p_skill_id, p_percentage, p_attempt_id, p_passed, now())
  on conflict (user_id, skill_id) do update
    set best_percentage   = greatest(skillcheck_user_skill_results.best_percentage,
                                    excluded.best_percentage),
        best_attempt_id   = case when excluded.best_percentage > skillcheck_user_skill_results.best_percentage
                                 then excluded.best_attempt_id
                                 else skillcheck_user_skill_results.best_attempt_id end,
        verified          = skillcheck_user_skill_results.verified or excluded.verified,
        last_completed_at = now();
$$;

-- ============================================================================
-- RLS: enable on all tables. Service role bypasses RLS; anon key is locked out.
-- All user data flows through Next.js API routes with Clerk auth + service
-- role server-side, so anon gets NO direct table access.
-- ============================================================================
alter table public.skillcheck_skills enable row level security;
alter table public.skillcheck_tests enable row level security;
alter table public.skillcheck_questions enable row level security;
alter table public.skillcheck_attempts enable row level security;
alter table public.skillcheck_attempt_questions enable row level security;
alter table public.skillcheck_attempt_answers enable row level security;
alter table public.skillcheck_certificates enable row level security;
alter table public.skillcheck_certificate_templates enable row level security;
alter table public.skillcheck_user_skill_results enable row level security;
alter table public.skillcheck_settings enable row level security;
alter table public.gohyred_profiles enable row level security;

-- ============================================================================
-- Storage bucket + policies (certificates). Idempotent via DO block.
-- NOTE: bucket creation needs the storage schema; run in Supabase SQL editor.
-- ============================================================================
do $$
begin
  if not exists (select 1 from storage.buckets where id = 'gohyred-skillcheck-certificates') then
    insert into storage.buckets (id, name, public)
    values ('gohyred-skillcheck-certificates', 'gohyred-skillcheck-certificates', false);
  end if;
end $$;

-- Templates: public read (needed to render certificate background), write via service role only.
drop policy if exists "skillcheck templates public read" on storage.objects;
create policy "skillcheck templates public read"
  on storage.objects for select
  using (bucket_id = 'gohyred-skillcheck-certificates');

-- Issued certs: private by default. Service role manages all writes/reads.
-- (Only the templates/* prefix is meant for public reads; issued/* is fetched
-- through signed URLs generated server-side.)

-- GDG on Campus AASTU — Live QR Attendance Schema (Supabase Postgres)
-- Paste & run once in Supabase SQL Editor, then run seed.sql.

create extension if not exists pgcrypto;

-- 1. Cohort Student Roster
create table if not exists public.students (
  id uuid primary key default gen_random_uuid(),
  full_name text not null,
  student_id text not null,
  student_id_norm text not null unique,
  group_num integer not null check (group_num between 1 and 5),
  sheet_row integer,
  telegram text,
  phone text,
  is_walkin boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_students_group on public.students(group_num);
create index if not exists idx_students_name_lower on public.students(lower(full_name));

-- 2. Weekly Attendance Sessions (Weeks 1 - 11)
create table if not exists public.sessions (
  week_num integer primary key check (week_num between 1 and 11),
  topic text not null,
  is_open boolean not null default false,
  opened_at timestamptz,
  closed_at timestamptz,
  updated_at timestamptz not null default now()
);

-- 3. Check-In Logs (1 per student per week, plus 1 per self-check-in device per week)
create table if not exists public.attendance_logs (
  id uuid primary key default gen_random_uuid(),
  week_num integer not null references public.sessions(week_num) on delete cascade,
  student_id_fk uuid not null references public.students(id) on delete cascade,
  device_hash text,
  source text not null default 'qr' check (source in ('qr', 'pin', 'mentor', 'sheet_seed')),
  checked_in_at timestamptz not null default now(),
  synced_to_sheet boolean not null default false,
  constraint uq_attendance_student_week unique (week_num, student_id_fk)
);

-- Enforce max 1 self-check-in per phone/browser per week while allowing mentor/walkin adds (device_hash IS NULL)
create unique index if not exists idx_unique_device_week
  on public.attendance_logs(week_num, device_hash)
  where device_hash is not null;

create index if not exists idx_attendance_week_synced
  on public.attendance_logs(week_num, synced_to_sheet);

-- Lock down Row Level Security completely for anon/authenticated clients:
-- All reads & writes go through verified Next.js server routes using SERVICE_ROLE_KEY.
alter table public.students enable row level security;
alter table public.sessions enable row level security;
alter table public.attendance_logs enable row level security;

-- Ensure server-side service_role has explicit privileges on newer Supabase projects
grant usage on schema public to service_role;
grant all privileges on table public.students, public.sessions, public.attendance_logs to service_role;
revoke all privileges on table public.students, public.sessions, public.attendance_logs from anon, authenticated;

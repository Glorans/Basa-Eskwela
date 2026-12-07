-- PROPOSAL ONLY. NOT APPLIED. Do not execute against staging or production without review and approval.
-- Additive cross-device read-state persistence for Module 4 Student In-App Notifications.
--
-- Notifications themselves continue to be derived from authorized assignment records
-- (room_modules, room_module_recipients, reading_activity_assignments, enrollments, rooms).
-- This table stores ONLY which notification keys an authenticated Student has marked as read,
-- enabling read/unread status to synchronize across browsers and devices without touching
-- Module 7 teacher support notifications or existing Module 4 assignment tables.
--
-- Security model:
--   * RLS restricts SELECT to student_id = auth.uid().
--   * No direct client INSERT/UPDATE/DELETE grants; writes happen strictly through
--     security-definer RPCs that check role = 'student' and auth.uid().
--   * No existing tables, policies, triggers, or functions are altered.
begin;
set local lock_timeout = '5s';

create table if not exists public.m4_student_notification_reads (
  student_id uuid not null references public.profiles(id) on delete cascade,
  notification_key text not null check (
    notification_key ~ '^(module|activity):[0-9a-fA-F-]{36}$'
  ),
  read_at timestamptz not null default now(),
  constraint m4_student_notification_reads_pkey primary key (student_id, notification_key)
);

comment on table public.m4_student_notification_reads is
  'Cross-device read markers for Module 4 Student in-app assignment notifications. Scoped per student_id.';

create index if not exists m4_student_notification_reads_read_at_idx
  on public.m4_student_notification_reads (student_id, read_at desc);

alter table public.m4_student_notification_reads enable row level security;
revoke all on table public.m4_student_notification_reads from public, anon, authenticated;
grant select on table public.m4_student_notification_reads to authenticated;
grant all on table public.m4_student_notification_reads to service_role;

drop policy if exists m4_student_notification_reads_select_own on public.m4_student_notification_reads;
create policy m4_student_notification_reads_select_own on public.m4_student_notification_reads
  for select to authenticated
  using (student_id = auth.uid());

create or replace function public.m4_mark_student_notifications_read(p_keys text[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_student uuid := auth.uid();
  v_role text;
  v_inserted integer := 0;
begin
  if v_student is null then
    raise exception using errcode = '42501', message = 'Authentication is required.';
  end if;

  select role into v_role from public.profiles where id = v_student;
  if v_role is distinct from 'student' then
    raise exception using errcode = '42501', message = 'Student access is required.';
  end if;

  if p_keys is null or cardinality(p_keys) = 0 then
    return 0;
  end if;

  insert into public.m4_student_notification_reads (student_id, notification_key)
  select v_student, key_item
  from unnest(p_keys) as key_item
  where key_item ~ '^(module|activity):[0-9a-fA-F-]{36}$'
  on conflict (student_id, notification_key) do nothing;

  get diagnostics v_inserted = row_count;
  return v_inserted;
end;
$$;

revoke all on function public.m4_mark_student_notifications_read(text[]) from public, anon, authenticated;
grant execute on function public.m4_mark_student_notifications_read(text[]) to authenticated;

notify pgrst, 'reload schema';
commit;

-- PROPOSAL ONLY. Read-only verification queries for m4_student_notifications_PROPOSED.sql.
select
  to_regclass('public.m4_student_notification_reads') is not null as table_exists,
  exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'm4_mark_student_notifications_read'
  ) as rpc_exists;

select schemaname, tablename, policyname, cmd, permissive
from pg_policies
where schemaname = 'public'
  and tablename = 'm4_student_notification_reads';

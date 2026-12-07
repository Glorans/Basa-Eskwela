-- PROPOSAL ONLY. NOT APPLIED.
-- Rollback for supabase/proposed/m4_student_notifications_PROPOSED.sql.
begin;
set local lock_timeout = '5s';

drop function if exists public.m4_mark_student_notifications_read(text[]);
drop table if exists public.m4_student_notification_reads;

notify pgrst, 'reload schema';
commit;

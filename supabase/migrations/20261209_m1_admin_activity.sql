begin;

-- All three M1 workflows write their own transactional audit events. Keep those writers.
-- Older status reconciliations remain in history. Suppress future unchanged-status attempts.
create function public.m1_skip_unchanged_status_event() returns trigger
language plpgsql set search_path = '' as $$
begin
  return null;
end $$;
create trigger m1_skip_unchanged_status_event before insert on public.m1_account_status_events
  for each row when (new.status_changed is false) execute function public.m1_skip_unchanged_status_event();

create function public.m1_protect_activity_history() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'Activity history is read-only' using errcode = '42501';
end $$;
create trigger m1_account_history_readonly before update or delete or truncate on public.m1_account_status_events
  for each statement execute function public.m1_protect_activity_history();
-- The original school delete guard and both invitation history guards remain installed.
create trigger m1_school_history_readonly before update or truncate on public.m1_school_events
  for each statement execute function public.m1_protect_activity_history();

revoke all on function public.m1_skip_unchanged_status_event(), public.m1_protect_activity_history()
  from public, anon, authenticated, service_role;
revoke all on public.m1_account_status_events, public.m1_school_events, public.m1_school_admin_invitation_events
  from public, anon, authenticated, service_role;
grant select on public.m1_account_status_events, public.m1_school_events, public.m1_school_admin_invitation_events to service_role;
-- m1_set_account_status is SECURITY INVOKER. School and invitation writers are SECURITY DEFINER.
grant insert on public.m1_account_status_events to service_role;

create view public.m1_admin_activity with (security_invoker = true) as
  select acted_at, actor_id, action, 'Account'::text as record_type, target_id as record_id,
         'a:' || id::text as event_key from public.m1_account_status_events where status_changed
  union all
  select created_at, actor_id, action, 'School', school_id, 's:' || id::text from public.m1_school_events
  union all
  select acted_at, actor_id, action, 'Invitation', invitation_id, 'i:' || lpad(id::text, 20, '0')
    from public.m1_school_admin_invitation_events;
revoke all on public.m1_admin_activity from public, anon, authenticated, service_role;
grant select on public.m1_admin_activity to service_role;
notify pgrst, 'reload schema';
commit;

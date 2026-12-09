-- Run before and after rollout in the ReadFlow-Staging SQL Editor. No user rows read.
begin transaction read only;
select current_database(), current_user, version();

with objects(name) as (values ('m1_account_status_events'), ('m1_school_events'),
  ('m1_school_admin_invitation_events'), ('m1_admin_activity'))
select o.name, c.relkind, c.relrowsecurity, c.reloptions,
       r.role_name, p.privilege, has_table_privilege(r.role_name, c.oid, p.privilege) as permitted
from objects o left join pg_class c on c.oid = to_regclass('public.' || o.name)
cross join (values ('anon'),('authenticated'),('service_role')) r(role_name)
cross join (values ('SELECT'),('INSERT'),('UPDATE'),('DELETE'),('TRUNCATE'),('TRIGGER'),('REFERENCES')) p(privilege)
order by 1,5,6;

select table_name, grantee, column_name, privilege_type from information_schema.column_privileges
where table_schema='public' and table_name in ('m1_account_status_events','m1_school_events',
'm1_school_admin_invitation_events','m1_admin_activity') order by 1,2,3,4;

select n.nspname, c.relname, t.tgname, t.tgenabled, pg_get_triggerdef(t.oid) as definition,
       f.oid::regprocedure as handler, md5(f.prosrc) as handler_fingerprint
from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace
join pg_proc f on f.oid=t.tgfoid
where not t.tgisinternal and n.nspname in ('public','auth','storage')
order by 1,2,3;

select p.oid::regprocedure as writer, p.prosecdef as security_definer,
       has_function_privilege('anon',p.oid,'EXECUTE') as anon_exec,
       has_function_privilege('authenticated',p.oid,'EXECUTE') as signed_in_exec,
       has_function_privilege('service_role',p.oid,'EXECUTE') as service_exec,
       pg_get_functiondef(p.oid) as definition
from pg_proc p where p.pronamespace='public'::regnamespace and p.proname in
('m1_set_account_status','m1_create_school','m1_update_school','m1_create_school_admin_invitation',
'm1_record_school_admin_invitation_email','m1_cancel_school_admin_invitation','m1_accept_school_admin_invitation')
order by 1;
select pg_get_viewdef(to_regclass('public.m1_admin_activity'),true) as activity_projection;
rollback;

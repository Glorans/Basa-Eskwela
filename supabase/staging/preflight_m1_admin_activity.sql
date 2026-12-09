-- ReadFlow-Staging BEFORE the 20261209 migration. One SELECT, one row, metadata only.
-- Empty collision/ACL lists are expected. Review any extra source trigger against its definition.
with sources(name) as (values ('m1_account_status_events'), ('m1_school_events'),
  ('m1_school_admin_invitation_events')),
relations as (
  select c.oid, c.relname, c.relowner from pg_class c join sources s on s.name=c.relname
  where c.relnamespace='public'::regnamespace
),
app_roles(role_name) as (values ('anon'),('authenticated'),('service_role')),
objects_in_use(name) as (
  select 'public.m1_admin_activity' where to_regclass('public.m1_admin_activity') is not null
  union all select p.oid::regprocedure::text from pg_proc p
    where p.oid in (to_regprocedure('public.m1_skip_unchanged_status_event()'),
                    to_regprocedure('public.m1_protect_activity_history()'))
  union all select c.relname||'.'||t.tgname from pg_trigger t join relations c on c.oid=t.tgrelid
    where (c.relname,t.tgname) in (('m1_account_status_events','m1_skip_unchanged_status_event'),
    ('m1_account_status_events','m1_account_history_readonly'),('m1_school_events','m1_school_history_readonly'))
),
-- Direct table ACLs on the four named grantees are replaced by the migration.
-- Other inherited grants and ownership could survive that REVOKE.
inherited_access as (
  select c.relname, r.role_name, pg_get_userbyid(c.relowner) as via, 'OWNER' as privilege
  from relations c cross join app_roles r where pg_has_role(r.role_name,c.relowner,'USAGE')
  union all
  select c.relname, r.role_name, pg_get_userbyid(a.grantee), a.privilege_type
  from relations c join pg_class src on src.oid=c.oid
  cross join lateral aclexplode(src.relacl) a cross join app_roles r
  where a.grantee<>0 and a.grantee not in (select oid from pg_roles where rolname in ('anon','authenticated','service_role'))
    and pg_has_role(r.role_name,nullif(a.grantee,0),'USAGE')
),
column_grants as (
  select c.relname, att.attname, a.privilege_type,
    case when a.grantee=0 then 'PUBLIC' else pg_get_userbyid(a.grantee) end as granted_to
  from relations c join pg_attribute att on att.attrelid=c.oid and att.attnum>0 and not att.attisdropped
  cross join lateral aclexplode(att.attacl) a
  where a.grantee=0 or exists (select from app_roles r where pg_has_role(r.role_name,nullif(a.grantee,0),'USAGE'))
),
guards as (
  select c.relname,t.tgname,t.tgenabled,pg_get_triggerdef(t.oid) as definition,md5(p.prosrc) as handler_md5
  from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_proc p on p.oid=t.tgfoid
  where c.relnamespace='public'::regnamespace and not t.tgisinternal and
    (c.relname in (select name from sources) or c.relname in ('schools','m1_school_admin_invitations')
      or (c.relname='profiles' and t.tgname='m1_guard_school_admin_role'))
)
select
  (select count(*) from relations) as source_tables_expect_3,
  array(select name from objects_in_use order by name) as collisions_expect_empty,
  coalesce((select jsonb_agg(to_jsonb(i)) from inherited_access i),'[]') as inherited_access_review,
  coalesce((select jsonb_agg(to_jsonb(g)) from column_grants g),'[]') as explicit_column_grants_review,
  (select bool_and(has_column_privilege('service_role','public.profiles',col,'SELECT'))
    from unnest(array['id','role','status','school_id']) col) as invoker_can_read_profile_fields,
  has_column_privilege('service_role','public.profiles','status','UPDATE') as invoker_can_update_status,
  (select jsonb_agg(to_jsonb(g) order by relname,tgname) from guards g) as relevant_triggers;

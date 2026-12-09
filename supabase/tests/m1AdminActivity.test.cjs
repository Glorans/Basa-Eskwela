const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { PGlite } = require('../../server/node_modules/@electric-sql/pglite');
const read = path => readFileSync(resolve(__dirname,'..',path),'utf8');
const tenancy = read('proposed/m1_multi_tenancy_PROPOSED.sql');
function section(sql, start, end) {
  const from = sql.indexOf(start), to = sql.indexOf(end, from + start.length);
  assert.ok(from >= 0 && to > from, start);
  return sql.slice(from,to);
}

test('real M1 writers feed one protected history per transition, including no-op and rollback cases', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  const account = read('proposed/m1_account_deactivation_PROPOSED.sql');
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    alter default privileges in schema public grant all on tables to service_role, authenticated, anon;
    create schema auth;
    create table auth.users(id uuid, email text, email_confirmed_at timestamptz, encrypted_password text, banned_until timestamptz);
    create table profiles(id uuid primary key, role text,status text,school_id uuid,full_name text,teacher_status text);`);
  await db.exec(section(account,'create table public.m1_account_status_events','-- 3.'));
  await db.exec(section(tenancy,'create table public.schools','-- 2.'));
  await db.exec(section(tenancy,'create or replace function public.m1_set_account_status','-- 12.'));
  await db.exec(read('proposed/m1_school_admin_invitations_PROPOSED.sql'));
  await db.exec('alter table m1_school_admin_invitations add column school_id uuid;');
  await db.exec(section(tenancy,'drop function public.m1_create_school_admin_invitation','-- 11.'));
  await db.exec(section(tenancy,'create function public.m1_create_school(p_actor','revoke all on function public.m1_create_school('));
  // An older reconciliation attempt must survive the migration without appearing in the feed.
  await db.exec(`insert into m1_account_status_events(target_id,actor_id,actor_role,action,status_changed)
    values(gen_random_uuid(),gen_random_uuid(),'system_admin','reactivate',false)`);
  await db.exec(read('migrations/20261209_m1_admin_activity.sql'));
  await db.exec(read('staging/verify_m1_admin_activity.sql'));
  const actor='11111111-1111-4111-8111-111111111111', user='22222222-2222-4222-8222-222222222222';
  const query=(sql,args=[]) => db.query(sql,args).then(r=>r.rows);
  await query("insert into profiles(id,role,status) values ($1,'system_admin','active'),($2,null,'active')",[actor,user]);
  await query("insert into auth.users values ($1,'test@example.invalid',now(),'fixture',null)",[user]);
  await db.exec('set role service_role');
  const [{id:school}] = await query("select m1_create_school($1,'Demo School','DEMO','active') as id",[actor]);
  const [{id:invite}] = await query("select m1_create_school_admin_invitation($1,$2,'test@example.invalid','Demo','Approval','signed_letter','Principal',null,7,$3) as id",[actor,user,school]);
  await query("select m1_record_school_admin_invitation_email($1,$2,'sent',7)",[actor,invite]);
  await query("select m1_record_school_admin_invitation_email($1,$2,'resent',7)",[actor,invite]);
  await query("select m1_record_school_admin_invitation_email($1,$2,'failed',7)",[actor,invite]);
  await db.exec('begin');
  await query("select m1_cancel_school_admin_invitation($1,$2,'fixture')",[actor,invite]);
  assert.equal((await query("select action from m1_admin_activity where action='cancelled'")).length,1);
  await db.exec('rollback');
  await query("select m1_accept_school_admin_invitation($1,now())",[user]);
  await assert.rejects(query("select m1_accept_school_admin_invitation($1,now())",[user]),/already_accepted/);
  for(const status of ['inactive','inactive','active']) await query('select m1_set_account_status($1,$2,$3)',[actor,user,status]);
  for(const status of ['inactive','inactive','active']) await query("select m1_update_school($1,$2,'Demo Renamed',$3)",[actor,school,status]);
  await db.exec('begin');
  await query("select m1_set_account_status($1,$2,'inactive')",[actor,user]);
  await query("select m1_update_school($1,$2,null,'inactive')",[actor,school]);
  await db.exec('rollback');
  const history=await query('select * from m1_admin_activity');
  assert.deepEqual(history.map(e=>e.action).sort(), ['created','renamed','activated','deactivated','authorized','invitation_sent','invitation_resent','invitation_send_failed','accepted','role_activated','reactivate','deactivate'].sort());
  for(const row of history) {
    assert.equal(row.actor_id,row.action==='role_activated'?null:row.action==='accepted'?user:actor);
    assert.equal(row.record_id,{Account:user,School:school,Invitation:invite}[row.record_type]);
  }
  assert.equal((await query('select * from m1_account_status_events where status_changed')).length,2);
  assert.equal((await query('select * from m1_account_status_events where not status_changed')).length,1);
  assert.deepEqual(Object.keys(history[0]).sort(), ['acted_at','action','actor_id','event_key','record_id','record_type']);
  for(const table of ['m1_account_status_events','m1_school_events','m1_school_admin_invitation_events']) {
    for(const op of ['update '+table+' set action=action','delete from '+table,'truncate '+table])
      await assert.rejects(query(op),/permission denied/);
  }
  await db.exec('reset role');
  for (const table of ['m1_account_status_events','m1_school_events','m1_school_admin_invitation_events']) {
    for (const op of ['update '+table+' set action=action','delete from '+table,'truncate '+table])
      await assert.rejects(query(op), e => e.code === '42501');
  }
  for(const role of ['anon','authenticated']){
    await db.exec('reset role; set role '+role);
    await assert.rejects(query('select * from m1_admin_activity'),/permission denied/);
  }
});

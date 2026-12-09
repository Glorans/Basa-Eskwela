const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const { createAdminActivityRouter } = require("../routes/adminActivity");
const { getAuthenticatedSupabaseUser } = require("../services/supabaseAdmin");

test("activity endpoint checks verified role before reading history and bounds ordered pages", async (t) => {
  let role = "teacher";
  let reads = 0;
  let range;
  const rows = Array.from({ length: 26 }, (_, event_key) => ({ event_key }));
  const db = { from(table) {
    if (table === "profiles") return { select: () => ({ eq: () => ({ single: () => ({ data: { role } }) }) }) };
    assert.equal(table, "m1_admin_activity");
    reads++;
    const orders = [];
    return { select(columns) {
      assert.equal(columns, "acted_at,actor_id,action,record_type,record_id,event_key");
      return this;
    }, order(column, options) {
      orders.push([column, options.ascending]);
      return this;
    }, range(first,last) {
      assert.deepEqual(orders, [["acted_at",false],["event_key",false]]);
      range = [first,last];
      return { data: first === 0 ? rows : [] };
    } };
  } };
  const app = express();
  app.use("/log", createAdminActivityRouter({
    getAuthenticatedSupabaseUser: req => req.get("authorization") ? { id: "verified-user" } : getAuthenticatedSupabaseUser(req),
    getSupabaseAdmin: () => db,
  }));
  const server = await new Promise(resolve => { const s = app.listen(0, "127.0.0.1", () => resolve(s)); });
  t.after(() => server.close());
  const url = "http://127.0.0.1:" + server.address().port + "/log";
  const get = (query = "") => fetch(url + query, { headers: { Authorization: "Bearer fixture" } });
  assert.equal((await fetch(url)).status, 401);
  for (role of ["teacher","admin","student","general_user",null]) assert.equal((await get()).status, 403);
  role = "system_admin";
  assert.equal((await get("?page=0")).status,400);
  assert.equal(reads,0);
  const response = await get();
  assert.equal(response.headers.get("cache-control"),"no-store");
  assert.deepEqual(await response.json(), { entries: rows.slice(0,25), hasNext:true });
  assert.deepEqual(range,[0,25]);
  assert.deepEqual(await (await get("?page=2")).json(), { entries: [], hasNext:false });
  assert.deepEqual(range,[25,50]);
});

const express = require("express");
const { authorizeSystemAdminRequest, AdminAuthorizationError } = require("../services/adminUserService");
const { getSupabaseAdmin, SupabaseAuthenticationError } = require("../services/supabaseAdmin");

const pageSize = 25;

function createAdminActivityRouter(deps = {}) {
  const router = express.Router();
  router.get("/", async (req, res) => {
    res.set("Cache-Control", "no-store");
    try {
      await authorizeSystemAdminRequest(req, deps);
      const raw = req.query.page ?? "1";
      if (typeof raw !== "string" || !/^[1-9]\d{0,6}$/.test(raw)) {
        return res.status(400).json({ message: "Invalid page." });
      }
      const start = (Number(raw) - 1) * pageSize;
      const db = (deps.getSupabaseAdmin ?? getSupabaseAdmin)();
      const { data, error } = await db.from("m1_admin_activity")
        .select("acted_at,actor_id,action,record_type,record_id,event_key")
        .order("acted_at", { ascending: false }).order("event_key", { ascending: false })
        .range(start, start + pageSize);
      if (error) throw error;
      res.json({ entries: data.slice(0, pageSize), hasNext: data.length > pageSize });
    } catch (error) {
      if (error instanceof SupabaseAuthenticationError) return res.status(401).json({ message: error.message });
      if (error instanceof AdminAuthorizationError) return res.status(403).json({ message: error.message });
      res.status(503).json({ message: "Activity history is unavailable." });
    }
  });
  return router;
}
module.exports = { createAdminActivityRouter };

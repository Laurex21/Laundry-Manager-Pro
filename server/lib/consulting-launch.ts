import express, { type Express, type RequestHandler } from "express";
import type { Pool } from "pg";
import { attemptsTable, courseMode } from "./consulting-course-payments";

type DB = Pick<Pool, "query">;
const projectApi = "/api/consulting-pilot/launch/project";
const adminApi = "/api/platform-admin/consulting-launch-projects";

// Mounted after the learner and deferred-organisation checks.
export function registerLaunchProject(app: Express, db: DB) {
  const mode = courseMode();
  if (!mode) return;
  const table = attemptsTable(mode, "launch");
  app.get(projectApi, async (req, res) => {
    try {
      const result = await db.query(`SELECT project_city, project_budget, project_stage, submitted_at, delivered_at
        FROM ${table} WHERE learner_id=$1 AND status='COMPLETED'`, [(req.session as {userId?: string}).userId]);
      if (!result.rows.length) return res.sendStatus(403);
      res.json(result.rows[0]);
    } catch { res.sendStatus(503); }
  });
  app.post(projectApi, async (req, res) => {
    const { city, budget, stage } = req.body ?? {};
    if (typeof city !== "string" || !city.trim() || city.length > 120 || typeof stage !== "string" ||
        !stage.trim() || stage.length > 2000 || !Number.isInteger(budget) || budget < 0 || budget > 2147483647) return res.sendStatus(400);
    try {
      const result = await db.query(`UPDATE ${table} SET project_city=$2, project_budget=$3, project_stage=$4, submitted_at=now()
        WHERE learner_id=$1 AND status='COMPLETED' AND submitted_at IS NULL RETURNING checkout_id`,
        [(req.session as {userId?: string}).userId, city.trim(), budget, stage.trim()]);
      res.sendStatus(result.rowCount ? 201 : 409);
    } catch { res.sendStatus(503); }
  });
  app.get(projectApi + "/document", async (req, res) => {
    try {
      const result = await db.query(`SELECT plan_pdf FROM ${table} WHERE learner_id=$1 AND status='COMPLETED' AND delivered_at IS NOT NULL`, [(req.session as {userId?: string}).userId]);
      if (!result.rows.length) return res.sendStatus(404);
      res.attachment("Plan-de-lancement.pdf").type("application/pdf").set("X-Content-Type-Options","nosniff").send(Buffer.from(result.rows[0].plan_pdf));
    } catch { res.sendStatus(503); }
  });
}

export function registerLaunchAdmin(app: Express, auth: RequestHandler, db: DB) {
  const mode = courseMode();
  if (!mode) return;
  const table = attemptsTable(mode,"launch");
  app.use(adminApi, auth, (_req,res,next) => { res.set("Cache-Control","private, no-store"); next(); });
  app.get(adminApi, async (_req,res) => {
    try {
      const result = await db.query(`SELECT p.checkout_id, u.email, p.project_city, p.project_budget, p.project_stage, p.submitted_at
        FROM ${table} p JOIN users u ON u.id=p.learner_id
        WHERE p.status='COMPLETED' AND p.submitted_at IS NOT NULL AND p.delivered_at IS NULL ORDER BY p.submitted_at`);
      res.json(result.rows);
    } catch { res.sendStatus(503); }
  });
  app.put(adminApi + "/:id/document", express.raw({type:"application/pdf",limit:"8mb"}), async (req,res) => {
    if (typeof req.params.id !== "string" || !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(req.params.id)) return res.sendStatus(400);
    const pdf = req.body;
    if (!Buffer.isBuffer(pdf) || pdf.subarray(0,5).toString() !== "%PDF-" || !pdf.subarray(-1024).includes("%%EOF")) return res.sendStatus(400);
    try {
      const result = await db.query(`UPDATE ${table} SET plan_pdf=$2, delivered_at=now()
        WHERE checkout_id=$1 AND status='COMPLETED' AND submitted_at IS NOT NULL AND delivered_at IS NULL RETURNING checkout_id`, [req.params.id,pdf]);
      res.sendStatus(result.rowCount ? 204 : 409);
    } catch { res.sendStatus(503); }
  });
}

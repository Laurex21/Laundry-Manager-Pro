import type { Express, RequestHandler } from "express";
import type { Pool } from "pg";
import { attemptsTable, courseMode } from "./consulting-course-payments";
import { consultingProductNames, consultingStatuses } from "../../shared/consulting-offers";

export function registerConsultingPurchasesAdmin(app: Express, auth: RequestHandler, db: Pick<Pool,"query">) {
  const mode = courseMode();
  if (!mode) return;
  app.get("/api/platform-admin/consulting-purchases", auth, async (req, res) => {
    res.set("Cache-Control","private, no-store");
    const { product = "", status = "", search = "", page = "1" } = req.query;
    if (typeof product !== "string" || (product && !Object.hasOwn(consultingProductNames, product)) ||
        typeof status !== "string" || (status && !Object.hasOwn(consultingStatuses, status)) ||
        typeof search !== "string" || search.length > 150 || typeof page !== "string" || !/^[1-9]\d{0,6}$/.test(page))
      return res.sendStatus(400);
    const products = Object.keys(consultingProductNames) as (keyof typeof consultingProductNames)[];
    const union = products.filter(name => !product || name === product).map(name =>
      `SELECT '${name}' AS product, checkout_id, learner_id, status, amount_xaf, COALESCE(original_amount_xaf,amount_xaf) AS original_amount_xaf, discount_xaf, promo_code, created_at, confirmed_at,
        COALESCE(settled_payment, CASE WHEN status='COMPLETED' AND payment_conversion IS NULL THEN
          jsonb_build_object('country','CMR','currency','XAF','amount',amount_xaf::text) END) AS settlement
       FROM ${attemptsTable(mode,name)}`).join(" UNION ALL ");
    try {
      const { rows } = await db.query(`SELECT p.product,p.checkout_id,p.status,p.amount_xaf,p.original_amount_xaf,p.discount_xaf,p.promo_code,p.created_at,p.confirmed_at,p.settlement,u.email
        FROM (${union}) p JOIN users u ON u.id=p.learner_id
        WHERE ($1='' OR p.status=$1) AND ($2='' OR strpos(lower(u.email),lower($2))>0 OR strpos(p.checkout_id::text,lower($2))>0)
        ORDER BY p.created_at DESC, p.checkout_id, p.product LIMIT 26 OFFSET $3`, [status,search.trim(),(Number(page)-1)*25]);
      res.json({items:rows.slice(0,25),hasNext:rows.length>25,mode});
    } catch { res.sendStatus(503); }
  });
}

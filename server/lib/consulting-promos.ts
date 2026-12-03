import type { Express, RequestHandler } from "express";
import type { Pool } from "pg";
import { z } from "zod";
import { consultingPrices, consultingPromoCode, createConsultingPromo,
  type ConsultingPromo, type ConsultingQuote, type PromoProduct } from "../../shared/consulting-promos";
import type { SaasMode } from "./saas-environment";

type DB = Pick<Pool, "query">;
export class ConsultingPromoError extends Error {
  constructor(public code: string, message: string, public status = 400) { super(message); }
}
export function consultingError(error: unknown, res: Parameters<RequestHandler>[1]) {
  if (error instanceof ConsultingPromoError) return res.status(error.status).json({ code: error.code, message: error.message });
  if (error instanceof z.ZodError) return res.status(400).json({ code: "PROMO_INVALID", message: error.issues[0]?.message ?? "Vérifiez les informations saisies." });
  if ((error as { code?: string })?.code === "23505") return res.status(409).json({ code: "PROMO_DUPLICATE", message: "Ce code existe déjà. Choisissez un autre code." });
  return res.status(503).json({ code: "CONSULTING_UNAVAILABLE", message: "Le service est momentanément indisponible. Réessayez." });
}
export async function consultingQuote(db: DB, mode: SaasMode, product: PromoProduct, code?: string): Promise<ConsultingQuote> {
  const originalAmount = consultingPrices[product];
  if (!code) return { code: null, originalAmount, discountAmount: 0, totalAmount: originalAmount };
  const normalized = consultingPromoCode.parse(code);
  const promo = (await db.query<ConsultingPromo>(`SELECT code,kind,value,products,active FROM consulting_promos
    WHERE environment=$1 AND code=$2`, [mode, normalized])).rows[0];
  if (!promo?.active || !promo.products.includes(product))
    throw new ConsultingPromoError("PROMO_UNAVAILABLE", "Ce code est invalide, désactivé ou ne s’applique pas à cette offre.");
  const discountAmount = promo.kind === "fixed" ? promo.value : Math.floor(originalAmount * promo.value / 100);
  if (!Number.isInteger(discountAmount) || discountAmount <= 0 || discountAmount >= originalAmount)
    throw new ConsultingPromoError("PROMO_UNAVAILABLE", "Ce code ne peut pas être appliqué à cette offre.");
  return { code: normalized, originalAmount, discountAmount, totalAmount: originalAmount - discountAmount };
}

export function registerConsultingPromosAdmin(app: Express, auth: RequestHandler, db: DB, mode: SaasMode,
  mutationGuard: RequestHandler) {
  const api = "/api/platform-admin/consulting-promos";
  app.use(api, auth, (_req, res, next) => { res.set("Cache-Control", "private, no-store"); next(); });
  app.get(api, async (req, res) => {
    const page = z.coerce.number().int().min(1).max(100000).safeParse(req.query.page ?? 1);
    if (!page.success) return res.sendStatus(400);
    try {
      const { rows } = await db.query(`SELECT id,code,kind,value,products,active,version,created_at,updated_at
        FROM consulting_promos WHERE environment=$1 ORDER BY created_at DESC,id LIMIT 26 OFFSET $2`, [mode,(page.data-1)*25]);
      res.json({ items: rows.slice(0,25), hasNext: rows.length > 25, mode });
    } catch (error) { consultingError(error, res); }
  });
  app.post(api, mutationGuard, async (req, res) => {
    try {
      const v = createConsultingPromo.parse(req.body);
      const actor = (req.session as {userId?:string}).userId!;
      // Creation and audit are one statement: either both commit, or neither does.
      const { rows } = await db.query(`WITH changed AS (
        INSERT INTO consulting_promos(environment,code,kind,value,products,active,created_by,updated_by)
        VALUES($1,$2,$3,$4,$5,$6,$7,$7) RETURNING *
      ), audit AS (
        INSERT INTO consulting_promo_events(promo_id,actor_id,action,active,version)
        SELECT id,$7,'created',active,version FROM changed RETURNING id
      ) SELECT changed.id,code,kind,value,products,changed.active,changed.version,created_at,updated_at FROM changed CROSS JOIN audit`,
      [mode,v.code,v.kind,v.value,v.products,v.active,actor]);
      res.status(201).json(rows[0]);
    } catch (error) { consultingError(error, res); }
  });
  app.patch(api + "/:id", mutationGuard, async (req, res) => {
    try {
      const id = z.string().uuid().parse(req.params.id);
      const v = z.object({active:z.boolean(),version:z.number().int().positive()}).strict().parse(req.body);
      const { rows } = await db.query(`WITH changed AS (
        UPDATE consulting_promos SET active=$3,version=version+1,updated_at=now(),updated_by=$4
        WHERE id=$1 AND environment=$2 AND version=$5 RETURNING *
      ), audit AS (
        INSERT INTO consulting_promo_events(promo_id,actor_id,action,active,version)
        SELECT id,$4,CASE WHEN active THEN 'activated' ELSE 'disabled' END,active,version FROM changed RETURNING id
      ) SELECT changed.id,code,kind,value,products,changed.active,changed.version,created_at,updated_at FROM changed CROSS JOIN audit`,
      [id,mode,v.active,(req.session as {userId?:string}).userId!,v.version]);
      if (!rows.length) throw new ConsultingPromoError("PROMO_CHANGED", "Le code a été modifié. Actualisez la liste avant de réessayer.", 409);
      res.json(rows[0]);
    } catch (error) { consultingError(error, res); }
  });
}

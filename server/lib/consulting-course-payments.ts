import { buildPaymentConversion, samePaymentAmount, type PaymentConversion } from "./consulting-currencies";
import { advisoryOffers, coachingPrice, coursePrice } from "../../shared/consulting-offers";
import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { consultingQuote, ConsultingPromoError } from "./consulting-promos";
import { consultingCheckoutInput } from "../../shared/consulting-promos";

import { PAWAPAY_ENDPOINTS, saasEnvironment, type SaasMode } from "./saas-environment";

export function courseMode(env: NodeJS.ProcessEnv = process.env): SaasMode | null {
  if (env.NODE_ENV === "development" && !env.REPLIT_DEPLOYMENT) return "sandbox";
  if (env.NODE_ENV === "production" && env.REPLIT_DEPLOYMENT === "1") return "live";
  return null;
}

export type ConsultingProduct = "course" | "coaching" | keyof typeof advisoryOffers;
const offers = {
  consultation: { ...advisoryOffers.consultation, reason: { fr: "Consultation", en: "Consultation" } },
  launch: { ...advisoryOffers.launch, reason: { fr: "Plan de lancement", en: "Launch plan" } },
  course: { price: coursePrice, path: "/mes-formations", reason: {fr:"Formation pressing", en:"Pressing course"} },
  coaching: { price: coachingPrice, path: "/formation/accompagnement", reason: {fr:"Accompagnement", en:"Coaching"} },
};

// These table names come exclusively from the server-selected environment.
export function attemptsTable(mode: SaasMode, product: ConsultingProduct = "course") {
  if (product === "consultation" || product === "launch") return `consulting_${product}_${mode}_attempts`;
  if (product === "coaching") return mode === "live" ? "consulting_coaching_live_attempts" : "consulting_coaching_sandbox_attempts";
  return mode === "live" ? "consulting_course_live_attempts" : "consulting_course_sandbox_attempts";
}
function provider(mode: SaasMode) {
  if (mode !== courseMode()) throw Error("Course payment environment mismatch");
  if (mode === "live") {
    const billing = saasEnvironment();
    if (billing?.mode !== "live" || !billing.token || billing.returnOrigin !== "https://app.xpressclean.cm")
      throw Error("Live course payments unavailable");
    return { origin: billing.returnOrigin, token: billing.token };
  }
  const host = process.env.REPLIT_DEV_DOMAIN;
  const token = process.env.PAWAPAY_SANDBOX_API_TOKEN;
  if (!host || !/^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.replit\.dev$/i.test(host) || !token)
    throw Error("Development course payments unavailable");
  return { origin: "https://" + host, token };
}
const openStatus = "PENDING";
export { coursePrice };

type Attempt = { payment_conversion: PaymentConversion | null; amount_xaf: number; original_amount_xaf: number; discount_xaf: number; promo_code: string | null; checkout_id: string; status: string; checkout_code: string | null; redirect_url: string | null; lastAttemptFailed?: boolean };
const paymentFields = "payment_conversion, amount_xaf, COALESCE(original_amount_xaf,amount_xaf) AS original_amount_xaf, discount_xaf, promo_code, checkout_id, status, checkout_code, redirect_url";
type DB = Pick<Pool, "query">;
type Amount = { country?: string; currency?: string; amount?: string };
type Checkout = {
  checkoutId?: string; checkoutCode?: string; redirectUrl?: string; clientReferenceId?: string;
  status?: string; amounts?: Amount[]; deposit?: Amount & { status?: string };
};

function offeredAmounts(baseAmount: number, conversion?: PaymentConversion | null) {
  if (!conversion) return [{country:"CMR", currency:"XAF", amount:String(baseAmount)}]; // Previously issued links.
  if (conversion.base !== "XAF" || conversion.baseAmount !== baseAmount || !conversion.amounts.length)
    throw Error("Invalid saved checkout amounts");
  return conversion.amounts.map(({country,currency,amount}) => ({country,currency,amount}));
}

export function checkedStatus(id: string, code: string | null, data: Checkout, expectedAmount: number, conversion?: PaymentConversion | null) {
  const offered = offeredAmounts(expectedAmount, conversion);
  const matches = (item?: Amount) => offered.some(a => item?.country === a.country &&
    item.currency === a.currency && samePaymentAmount(item.amount, a.amount));
  if (data.checkoutId !== id || data.clientReferenceId !== id || !data.checkoutCode ||
      (code && code !== data.checkoutCode) || !Array.isArray(data.amounts) ||
      data.amounts.length !== offered.length || new Set(data.amounts.map(a => a.country)).size !== offered.length ||
      !data.amounts.every(matches)) throw Error("Course checkout mismatch");
  if (data.status === "COMPLETED") {
    if (data.deposit?.status !== "COMPLETED" || !matches(data.deposit)) throw Error("Course deposit mismatch");
    return "COMPLETED";
  }
  if (["FAILED","EXPIRED","CANCELLED"].includes(data.status ?? "")) return data.status!;
  return openStatus;
}

function redirectUrl(mode: SaasMode, value?: string) {
  const url = new URL(value ?? "");
  if (url.origin !== PAWAPAY_ENDPOINTS[mode].checkout || url.username || url.password) throw Error("Invalid checkout URL");
  return url.href;
}

async function call(mode: SaasMode, path: string, body?: object) {
  const { token } = provider(mode);
  const response = await fetch(PAWAPAY_ENDPOINTS[mode].api + "/v2/" + path, {
    method: body ? "POST" : "GET", redirect: "error", signal: AbortSignal.timeout(12000),
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: body && JSON.stringify(body),
  });
  if (!response.ok) throw Error("Course payment service unavailable");
  return response.json();
}

export async function latestAttempt(db: DB, user: string, mode: SaasMode, product: ConsultingProduct = "course") {
  const result = await db.query<Attempt>(`SELECT ${paymentFields} FROM ${attemptsTable(mode, product)} WHERE learner_id=$1 ORDER BY created_at DESC LIMIT 1`, [user]);
  return result.rows[0];
}

// A delayed response cannot replace a terminal result or update another attempt.
async function save(db: DB, mode: SaasMode, attempt: Attempt, status: string, code: string, redirect: string | null, product: ConsultingProduct, settled?: Amount) {
  const result = await db.query<Attempt>(`UPDATE ${attemptsTable(mode, product)}
    SET status=$2, checkout_code=$3, redirect_url=COALESCE($4,redirect_url),
        settled_payment=$5::jsonb, confirmed_at=CASE WHEN $2='COMPLETED' THEN now() END
    WHERE checkout_id=$1 AND status='PENDING' AND (checkout_code IS NULL OR checkout_code=$3)
    RETURNING ${paymentFields}`, [attempt.checkout_id, status, code, redirect, settled ? JSON.stringify({country:settled.country,currency:settled.currency,amount:String(settled.amount)}) : null]);
  if (result.rows[0]) return result.rows[0];
  const current = await db.query<Attempt>(`SELECT ${paymentFields} FROM ${attemptsTable(mode, product)} WHERE checkout_id=$1`, [attempt.checkout_id]);
  if (!current.rows[0] || current.rows[0].checkout_code !== code) throw Error("Course attempt changed");
  return current.rows[0];
}

export async function refreshAttempt(db: DB, attempt: Attempt, mode: SaasMode, product: ConsultingProduct = "course") {
  if (attempt.status !== openStatus) return attempt;
  const result = await call(mode, "checkouts/" + attempt.checkout_id);
  if (result.status === "NOT_FOUND") return attempt;
  if (result.status !== "FOUND" || !result.data) throw Error("Unknown checkout");
  const data = result.data as Checkout;
  const status = checkedStatus(attempt.checkout_id, attempt.checkout_code, data, attempt.amount_xaf, attempt.payment_conversion);
  const redirect = data.redirectUrl ? redirectUrl(mode,data.redirectUrl) : null;
  const unchanged = status === attempt.status && data.checkoutCode === attempt.checkout_code &&
    (!redirect || redirect === attempt.redirect_url);
  const updated = unchanged ? attempt : await save(db, mode, attempt, status, data.checkoutCode!, redirect, product, status === "COMPLETED" ? data.deposit : undefined);
  return { ...updated, lastAttemptFailed: updated.status === openStatus && data.deposit?.status === "FAILED" };
}

export async function startAttempt(db: DB, user: string, mode: SaasMode, product: ConsultingProduct = "course", input: unknown = {}) {
  const options = consultingCheckoutInput.parse(input);
  const { origin } = provider(mode);
  const table = attemptsTable(mode, product);
  let attempt = await latestAttempt(db, user, mode, product);
  let created = false;
  if (!attempt || !["PENDING", "COMPLETED"].includes(attempt.status)) {
    const discount = await consultingQuote(db, mode, product, options.promoCode);
    if (options.expectedAmount !== undefined && options.expectedAmount !== discount.totalAmount)
      throw new ConsultingPromoError("PRICE_CHANGED", "Le montant a changé. Vérifiez à nouveau le récapitulatif avant de payer.", 409);
    const quote = await buildPaymentConversion(discount.totalAmount, await call(mode, "active-conf"));
    const values: unknown[] = [randomUUID(), user, discount.totalAmount, JSON.stringify(quote), discount.originalAmount, discount.discountAmount, discount.code];
    // Recheck activation after the network quote. The shared row lock serializes
    // reservation against deactivation; already-issued checkout prices stay fixed.
    const source = discount.code
      ? `SELECT $1::uuid,$2::varchar,'PENDING',$3::integer,$4::jsonb,$5::integer,$6::integer,$7::varchar FROM consulting_promos
         WHERE environment=$8 AND code=$7::varchar AND active AND $9=ANY(products) FOR SHARE`
      : "VALUES ($1,$2,'PENDING',$3,$4::jsonb,$5,$6,$7)";
    if (discount.code) values.push(mode,product);
    const inserted = await db.query<Attempt>(`INSERT INTO ${table}(checkout_id,learner_id,status,amount_xaf,payment_conversion,original_amount_xaf,discount_xaf,promo_code)
      ${source} ON CONFLICT DO NOTHING RETURNING ${paymentFields}`, values);
    created = !!inserted.rows.length;
    attempt = inserted.rows[0] ?? await latestAttempt(db,user,mode,product);
    if (!created && (!attempt || !["PENDING","COMPLETED"].includes(attempt.status)))
      throw new ConsultingPromoError("PROMO_UNAVAILABLE", "Ce code vient d’être désactivé. Vérifiez votre récapitulatif.", 409);
  }
  if (!attempt) throw Error("No course attempt");
  if (attempt.status !== openStatus) return attempt;
  if ((options.promoCode ?? null) !== attempt.promo_code ||
      (options.expectedAmount !== undefined && options.expectedAmount !== attempt.amount_xaf))
    throw new ConsultingPromoError("CHECKOUT_PENDING", "Un paiement est déjà en cours avec un autre tarif. Actualisez la page pour le reprendre ou attendez son expiration.", 409);
  if (!created) {
    const current = await refreshAttempt(db,attempt,mode,product);
    if (current.status !== openStatus || current.redirect_url) return current;
  }
  const id = attempt.checkout_id;
  const amounts = offeredAmounts(attempt.amount_xaf, attempt.payment_conversion);
  const data = await call(mode, "checkouts", { checkoutId:id, clientReferenceId:id, returnUrl:origin + offers[product].path,
    defaultLanguage:"fr", countries:amounts.map(a => a.country), expiresAfter:15, amounts,
    reason:offers[product].reason });
  if (data.status === "REJECTED" && data.checkoutId === id) {
    const rejected = await db.query<Attempt>(`UPDATE ${attemptsTable(mode, product)} SET status='FAILED'
      WHERE checkout_id=$1 AND status='PENDING' AND checkout_code IS NULL RETURNING ${paymentFields}`, [id]);
    if (rejected.rows[0]) return rejected.rows[0];
  }
  if (data.status !== "ACCEPTED" || data.checkoutId !== id || !data.checkoutCode) throw Error("Checkout not accepted");
  return save(db,mode,attempt,openStatus,data.checkoutCode,redirectUrl(mode,data.redirectUrl),product);
}

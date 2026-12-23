import type { AutomationPage } from "../../shared/automations";
import type { AgencyAlert } from "../../shared/agency-alerts";
import { saasEffective, saasQuotas, type SaasState } from "../../shared/saas-plans";
import { automaticMaintenanceSuspended } from "./automatic-maintenance";
import { evaluateAutomations } from "./automation-feed";
import { readPolicy, recordRuns } from "./automation-rules";
import { notificationRights, type Db } from "./notification-centre";
import { validReportingTimeZone } from "./reporting-date";

type Dependencies = {
  saas: (org: number) => boolean;
  storefront: boolean;
  shop: (site: number, org: number) => Promise<AgencyAlert[]>;
};
export function automationPaused() {
  // Production may explicitly enable signed agency checks while unrelated
  // maintenance (billing, loyalty, schema repairs) stays suspended.
  if (process.env.XPRESSPRO_AUTOMATIONS_PAUSED === "true") return true;
  return automaticMaintenanceSuspended() &&
    !(process.env.NODE_ENV === "production" && process.env.XPRESSPRO_AGENCY_CHECKS_ENABLED === "true");
}

export async function automationHealth(db: Db, site: number): Promise<AutomationPage["background"]> {
  try {
    const { rows: [row] } = await db.query(
      `SELECT outcome, succeeded_at, succeeded_at < now() - interval '20 minutes' AS late
       FROM agency_automation_checks WHERE site_id=$1`, [site]);
    return {
      lastSuccess: row?.succeeded_at?.toISOString() ?? null,
      status: automationPaused() ? "paused" : !row?.outcome ? "waiting" :
        row.outcome !== "ok" ? row.outcome : row.late ? "late" : "ok",
    };
  } catch {
    // A pending rollout of this table must not interrupt foreground checks.
    return { status: "unavailable", lastSuccess: null };
  }
}

// Read entitlements without starting trials, renewing, changing billing or impersonating an employee.
async function entitlement(db: Db, site: number, org: number, saas: boolean, now: Date) {
  if (saas) {
    const { rows } = await db.query("SELECT state FROM saas_accounts WHERE organisation_id=$1", [org]);
    if (rows.length) {
      const state = saasEffective(rows[0].state as SaasState, now);
      if (!(state.launchBusiness && state.phase === "trialing") &&
          !state.activeSiteIds.slice(0, saasQuotas(state).sites).includes(site)) return null;
      return { plan: state.plan, zone: state.timeZone };
    }
  }
  const { rows } = await db.query(
    `SELECT p.slug FROM organisations o JOIN subscriptions sub ON sub.user_id=o.owner_id
     JOIN plans p ON p.id=sub.plan_id WHERE o.id=$1 AND sub.status='active'
       AND (sub.end_date IS NULL OR sub.end_date AT TIME ZONE 'UTC' > $2)
     ORDER BY sub.created_at DESC,sub.id DESC LIMIT 1`, [org, now]);
  // A new SaaS account without an initialised trial has no background entitlement yet.
  if (saas && !rows.length) return null;
  return { plan: rows[0]?.slug ?? "starter", zone: undefined };
}

async function evaluateSite(db: Db, deps: Dependencies, site: number, org: number, now: Date, books: boolean) {
  const access = await entitlement(db, site, org, deps.saas(org), now);
  if (!access) return "inactive";
  const book = books ? (await db.query(
    "SELECT reporting_timezone FROM site_treasury_books WHERE site_id=$1", [site])).rows[0] : null;
  const zone = validReportingTimeZone(book?.reporting_timezone || access.zone || "Africa/Douala");
  const scope = { site, org, zone, now, rights: notificationRights("owner", null, access.plan, true, true) };
  const policy = await readPolicy(db, scope, deps.storefront);
  if (policy.missing) throw new Error("AUTOMATIONS_NOT_MIGRATED");
  scope.zone = policy.zone;
  const { feed, failures } = await evaluateAutomations(db, scope, policy, deps.storefront,
    () => policy.rules.request?.active && deps.storefront ? deps.shop(site, org) : Promise.resolve([]),
    async () => []); // Requester names are needed only for an authorised viewer.
  if (feed.unavailable) throw new Error("NOTIFICATIONS_NOT_MIGRATED");
  await recordRuns(db, scope, policy, feed.items, failures);
  return failures.length ? "failed" : "ok";
}

// One dedicated PostgreSQL connection. Commit the journal and heartbeat together.
// Another replica can claim a different agency, never the same in-flight check.
export async function runAutomationBatch(db: Db, deps: Dependencies, now = new Date(), budgetMs = 25_000) {
  const result = { checked: 0, failed: 0, inactive: 0, more: false };
  if (automationPaused()) return result;
  const deadline = Date.now() + budgetMs;
  const { rows: [tables] } = await db.query(
    "SELECT to_regclass('public.site_treasury_books') IS NOT NULL AS books", []);
  await db.query(`INSERT INTO agency_automation_checks(site_id)
    SELECT s.id FROM sites s LEFT JOIN agency_automation_checks c ON c.site_id=s.id
    WHERE s.is_active AND c.site_id IS NULL ORDER BY s.id ON CONFLICT DO NOTHING`, []);
  while (!automationPaused()) {
    if (Date.now() >= deadline) { result.more = true; break; }
    await db.query("BEGIN", []);
    try {
      await db.query("SET LOCAL statement_timeout = '6s'", []);
      await db.query("SET LOCAL lock_timeout = '1s'", []);
      const { rows: [row] } = await db.query(
        `SELECT c.site_id,s.organisation_id FROM agency_automation_checks c JOIN sites s ON s.id=c.site_id
         WHERE s.is_active AND (c.attempted_at IS NULL OR c.attempted_at <= $1::timestamptz - interval '4 minutes')
         ORDER BY c.attempted_at NULLS FIRST,c.site_id LIMIT 1 FOR UPDATE OF c SKIP LOCKED`, [now]);
      if (!row) { await db.query("COMMIT", []); break; }
      await db.query("SAVEPOINT agency", []);
      let outcome;
      try {
        outcome = await evaluateSite(db, deps, row.site_id, row.organisation_id, now, tables.books);
      } catch (error) {
        await db.query("ROLLBACK TO SAVEPOINT agency", []);
        console.warn("[automations] agency evaluation failed", row.site_id, (error as {code?:string}).code);
        outcome = "failed";
      }
      await db.query(
        `UPDATE agency_automation_checks SET attempted_at=$2, outcome=$3,
         succeeded_at=CASE WHEN $3='ok' THEN $2 ELSE succeeded_at END WHERE site_id=$1`,
        [row.site_id, now, outcome]);
      await db.query("COMMIT", []);
      if (outcome === "failed") result.failed++;
      else if (outcome === "inactive") result.inactive++;
      else result.checked++;
    } catch (error) {
      await db.query("ROLLBACK", []);
      throw error;
    }
  }
  return result;
}

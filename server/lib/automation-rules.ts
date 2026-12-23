import {
  ruleKinds,
  ruleSchema,
  defaults,
  newRule,
  type Rule,
  type RuleKind,
  type RuleSet,
  type Run,
  type AutomationPage,
} from "../../shared/automations";
import { pendingAlert, type AgencyAlert } from "../../shared/agency-alerts";
import { reportingDateString, shiftReportingDate } from "./reporting-date";
import type { Scope, Db } from "./notification-centre";

export type Policy = {
  allowed: RuleKind[];
  rules: RuleSet;
  started: Partial<Record<RuleKind, Date>>;
  canEdit: boolean;
  missing: boolean;
  zone: string;
};
export function allowedRules(r: Scope["rights"], shop: boolean) {
  return ruleKinds.filter((k) => {
    switch (k) {
      case "cancel":
      case "expense":
      case "cash":
        return r.manage;
      case "request":
        return r.manage && shop;
      case "rework":
        return r.quality;
      case "late":
        return r.orders;
      case "ready":
      case "available":
      case "review":
      case "sleep":
        return r.customers && r.orders;
      case "welcome":
        return r.customers;
      case "balance":
        return r.balance;
      case "renew":
        return r.renew;
      case "stock":
        return r.stock;
      case "machine":
      case "load":
        return r.equipment;
    }
  });
}
export async function readPolicy(db: Db, scope: Scope, shop: boolean): Promise<Policy> {
  const allowed = allowedRules(scope.rights, shop);
  const rules: RuleSet = {};
  for (const k of [...defaults, "sleep" as const])
    if (allowed.includes(k)) rules[k] = { ...newRule(k), active: k !== "sleep" };
  const policy: Policy = {
    rules,
    allowed,
    started: {},
    canEdit: scope.rights.manage,
    missing: false,
    zone: scope.zone,
  };
  try {
    const { rows } = await db.query(
      `SELECT r.kind,r.config,r.revision,r.created_at,r.time_zone FROM agency_automation_rules r JOIN sites s ON s.id=r.site_id
 WHERE s.id=$1 AND s.organisation_id=$2 AND s.is_active ORDER BY r.updated_at DESC`,
      [scope.site, scope.org],
    );
    if (rows.length) policy.zone = rows[0].time_zone;
    for (const row of rows) {
      if (!allowed.includes(row.kind)) continue;
      const parsed = ruleSchema.safeParse({ ...row.config, kind: row.kind, revision: row.revision });
      if (parsed.success) {
        policy.rules[parsed.data.kind] = parsed.data;
        policy.started[parsed.data.kind] = new Date(row.created_at);
      }
    }
  } catch (e: any) {
    if (e.code !== "42P01") throw e;
    policy.missing = true;
    policy.canEdit = false;
  }
  return policy;
}
export async function saveRule(db: Db, scope: Scope, policy: Policy, user: string, body: unknown) {
  if (policy.missing) return 503;
  if (!scope.rights.manage || !policy.canEdit) return 403;
  const parsed = ruleSchema.safeParse(body);
  if (!parsed.success) return 400;
  const { kind, revision, ...rest } = parsed.data;
  if (!policy.allowed.includes(kind)) return 403;
  if ((policy.rules[kind]?.revision ?? 0) !== revision) return 409;
  const args = [scope.site, kind, JSON.stringify(rest), user, policy.zone, scope.org, revision];
  const { rows } = await db.query(
    `INSERT INTO agency_automation_rules(site_id,kind,config,actor_user_id,time_zone)
 SELECT s.id,$2,$3::jsonb,$4,$5 FROM sites s WHERE s.id=$1 AND s.organisation_id=$6 AND s.is_active
 AND ($7::integer=0 OR EXISTS(SELECT 1 FROM agency_automation_rules WHERE site_id=$1 AND kind=$2))
 ON CONFLICT(site_id,kind) DO UPDATE SET config=excluded.config,actor_user_id=excluded.actor_user_id,
 revision=agency_automation_rules.revision+1,updated_at=now()
 WHERE agency_automation_rules.revision=$7 RETURNING revision`,
    args,
  );
  return rows.length ? 200 : 409;
}
export function localClock(d: Date, zone: string) {
  return d.toLocaleTimeString("en-GB", {
    timeZone: zone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
}
export function due(r: Rule, start: Date, scope: Scope, days = r.days) {
  if (!r.at) return start.getTime() + days * 86400000 <= scope.now.getTime();
  const date = shiftReportingDate(reportingDateString(start, scope.zone), days);
  return (
    date + "T" + r.at <= reportingDateString(scope.now, scope.zone) + "T" + localClock(scope.now, scope.zone)
  );
}
export function operationalRule(item: AgencyAlert, scope: Scope, p: Policy) {
  if (!["late", "rework", "cancel", "request"].includes(item.kind)) return true;
  const r = p.rules[item.kind as RuleKind];
  if (!r) return true;
  if (!r.active) return false;
  if (item.kind === "late" && item.due) {
    const day = shiftReportingDate(item.due.slice(0, 10), r.days);
    if (
      day + "T" + (r.at || item.due.slice(11) || "00:00") >
      reportingDateString(scope.now, scope.zone) + "T" + localClock(scope.now, scope.zone)
    )
      return false;
  } else if (item.triggeredAt && !due(r, new Date(item.triggeredAt), scope)) return false;
  item.automation = { name: r.name, mode: r.mode };
  return true;
}

// Each optional source is queried only when configured and readable.
// Identifiers represent episodes, never individual polling attempts.
export async function extraAlerts(db: Db, s: Scope, p: Policy) {
  const items: AgencyAlert[] = [],
    failures: RuleKind[] = [];
  const today = reportingDateString(s.now, s.zone);
  async function read(k: RuleKind, href: string, sql: string) {
    const rule = p.rules[k];
    if (!rule?.active || !p.allowed.includes(k)) return;
    try {
      const { rows } = await db.query(
        `WITH ctx AS (SELECT id,organisation_id,$3::date AS day,$4::integer AS lim,$5::timestamptz AS started
 FROM sites WHERE id=$1 AND organisation_id=$2 AND is_active) ` + sql,
        [s.site, s.org, today, rule.threshold, p.started[k] || s.now],
      );
      for (const row of rows) {
        const time = row.when_at ? new Date(row.when_at) : null;
        if (k === "cash" && localClock(s.now, s.zone) < rule.at) continue;
        if (
          k === "machine" &&
          shiftReportingDate(row.day, -rule.days) + "T" + (rule.at || "00:00") >
            today + "T" + localClock(s.now, s.zone)
        )
          continue;
        if (time && !due(rule, time, s)) continue;
        items.push({
          kind: k,
          key: k + "/" + row.event_id,
          href,
          reference: row.label,
          canManage: k === "stock" ? s.rights.manageStock : s.rights.manage,
          automation: { name: rule.name, mode: rule.mode },
        });
      }
    } catch (e) {
      console.error("[automations] source unavailable", k, (e as any).code);
      failures.push(k);
    }
  }
  await read(
    "stock",
    "/inventory",
    `SELECT p.id||'/'||extract(epoch from p.updated_at) AS event_id,p.name AS label,p.updated_at AT TIME ZONE 'UTC' AS when_at
 FROM inventory_products p JOIN ctx ON p.site_id=ctx.id AND p.organisation_id=ctx.organisation_id
 WHERE p.is_active AND p.current_quantity<=p.reorder_level`,
  );
  await read(
    "machine",
    "/machines",
    `SELECT m.id||'/'||coalesce(m.last_maintenance_date,m.purchase_date,m.created_at)::date AS event_id,m.name AS label,
 (coalesce(m.last_maintenance_date,m.purchase_date,m.created_at)::date+m.maintenance_interval_days)::text AS day
 FROM machines m JOIN ctx ON m.site_id=ctx.id WHERE m.status='active' AND m.maintenance_interval_days>0 AND coalesce(m.last_maintenance_date,m.purchase_date,m.created_at) IS NOT NULL`,
  );
  await read(
    "cash",
    "/pilotage?view=daily",
    `SELECT ctx.day::text AS event_id,'Clôture · '||to_char(ctx.day,'DD/MM/YYYY') AS label FROM ctx WHERE NOT EXISTS
 (SELECT 1 FROM daily_site_reports d WHERE d.site_id=ctx.id AND d.organisation_id=ctx.organisation_id AND d.report_date=ctx.day AND d.status<>'draft')`,
  );
  await read(
    "expense",
    "/expenses",
    `SELECT e.id AS event_id,e.category AS label,e.date AT TIME ZONE 'UTC' AS when_at FROM expenditures e JOIN ctx ON e.site_id=ctx.id WHERE e.amount>ctx.lim AND e.date::date>=ctx.started::date`,
  );
  await read(
    "load",
    "/atelier",
    `, current_jobs AS (SELECT DISTINCT ON (a.order_id) a.id,a.employee_id,a.assigned_at,ctx.lim,a.site_id
 FROM workshop_assignments a JOIN ctx ON a.site_id=ctx.id JOIN orders o ON o.id=a.order_id AND o.site_id=a.site_id
 WHERE o.status NOT IN ('delivered','cancelled','canceled','ready','cancellation_requested') ORDER BY a.order_id,a.id DESC)
 SELECT e.id||'/'||max(j.id) AS event_id,e.name||' · '||count(*)||' commandes' AS label, max(j.assigned_at) AT TIME ZONE 'UTC' AS when_at
 FROM current_jobs j JOIN employees e ON e.id=j.employee_id AND e.site_id=j.site_id
 GROUP BY e.id,j.lim HAVING count(*)>j.lim`,
  );
  return { items, failures };
}
function runState(item: AgencyAlert): RunState {
  if (item.handled) return "handled";
  if (item.automation?.mode === "manual") return "task";
  if (item.automation?.mode === "internal") return "internal";
  return item.contact === "invalid" ? "blocked" : "pending";
}
type RunState = Run["state"];
export async function recordRuns(db: Db, s: Scope, p: Policy, items: AgencyAlert[], failures: RuleKind[]) {
  if (p.missing || !s.rights.active) return;
  const rows = items.flatMap((item) => {
    const r = p.rules[item.kind as RuleKind];
    if (!r?.active || !item.automation || item.handled) return [];
    // A read-only viewer must never classify a phone or log a message on behalf of another user.
    if (r.mode === "validate" && !item.contact) return [];
    return [[item.key, r.kind, r.name, r.revision, r.mode, runState(item)]];
  });
  for (const k of failures) {
    const r = p.rules[k]!;
    rows.push([
      "error/" + k + "/" + reportingDateString(s.now, s.zone),
      k,
      r.name,
      r.revision,
      r.mode,
      "error",
    ]);
  }
  if (!rows.length) return;
  await db.query(
    `INSERT INTO agency_automation_runs(site_id,event_key,kind,rule_name,rule_revision,mode,result,created_at)
 SELECT $1,entry->>0,entry->>1,entry->>2,(entry->>3)::integer,entry->>4,entry->>5,$3
 FROM jsonb_array_elements($2::jsonb) AS entry WHERE NOT EXISTS(SELECT 1 FROM agency_automation_runs h WHERE h.site_id=$1 AND h.event_key=entry->>0)
 ON CONFLICT(site_id,event_key) DO NOTHING`,
    [s.site, JSON.stringify(rows), s.now],
  );
}
export async function automationPage(
  db: Db,
  s: Scope,
  p: Policy,
  items: AgencyAlert[],
  failures: RuleKind[] = [],
): Promise<AutomationPage> {
  const base = {
    siteId: s.site,
    zone: s.zone,
    canEdit: p.canEdit,
    allowed: p.allowed,
    rules: Object.values(p.rules).map((r) => (p.canEdit ? r : { ...r, message: "" })),
    runs: [],
    today: 0,
    truncated: false,
  };
  if (p.missing) return { ...base, unavailable: true };
  const current = new Map(items.map((a) => [a.key, a]));
  const { rows } = await db.query(
    `WITH visible AS (
 SELECT h.*,row_number() OVER(ORDER BY h.created_at DESC,h.event_key) AS position,
 (h.created_at AT TIME ZONE $3)::date=$4::date AS today FROM agency_automation_runs h
 WHERE h.site_id=$1 AND h.kind=ANY($2::text[]) AND (h.mode<>'validate' OR $5::boolean))
 SELECT v.*,a.handled, count(*) FILTER (WHERE v.today) OVER() AS day_count
 FROM visible v LEFT JOIN agency_notification_actions a ON a.site_id=v.site_id AND a.event_key=v.event_key
 WHERE v.position<=201 OR v.today OR v.event_key=ANY($6::text[])
 ORDER BY v.position`,
    [
      s.site,
      p.allowed,
      s.zone,
      reportingDateString(s.now, s.zone),
      s.rights.contact,
      Array.from(current.keys()),
    ],
  );
  const runs: Run[] = rows
    .filter((row) => row.position <= 200 || row.today || current.has(row.event_key))
    .map((row) => {
      const item = current.get(row.event_key);
      const unresolved = row.today && failures.includes(row.kind);
      const state: RunState =
        row.result === "error"
          ? unresolved
            ? "error"
            : "expired"
          : row.handled
            ? "handled"
            : !item
              ? "expired"
              : !pendingAlert(item, s.now.getTime())
                ? "deferred"
                : runState(item);
      return {
        key: row.event_key,
        kind: row.kind,
        name: row.rule_name,
        mode: row.mode,
        time: new Date(row.created_at).toISOString(),
        state,
        item,
      };
    });
  return { ...base, today: Number(rows[0]?.day_count || 0), truncated: rows.length > 200, runs };
}

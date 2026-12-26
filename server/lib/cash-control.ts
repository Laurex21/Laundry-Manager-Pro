import { createHash } from "node:crypto";
import type { Express, Request, RequestHandler } from "express";
import { z } from "zod";
import { permits } from "@shared/team-access";
import {
  billTotal,
  cashAction,
  cashDay,
  difference,
  hasGap,
  needsMobile,
  type CashAction,
  type CashCount,
  type CashEvent,
  type CashSnapshot,
  type CashStatus,
} from "@shared/cash-control";
import { treasuryEntries, type TreasuryDb, type TreasuryTransaction } from "./site-treasury";

// Aggregate only cash and mobile. No bank balance, customer names, expense notes
// or loan references are returned to the person doing the count.
export async function cashSnapshot(
  db: TreasuryDb,
  site: number,
  org: number,
  day: string,
): Promise<CashSnapshot> {
  const { rows } = await db.query(
    `
    WITH ${treasuryEntries},
    bounds AS (
      SELECT b.*, $3::date::timestamp AT TIME ZONE reporting_timezone AS start_at,
        ($3::date+1)::timestamp AT TIME ZONE reporting_timezone AS end_at FROM book b
    ),
    flows AS (
      SELECT e.*,e."occurredAt" >= b.start_at AS during
      FROM entries e CROSS JOIN bounds b WHERE e."occurredAt"<b.end_at
        AND (e.unallocated OR e.credit IN ('cash','mobile') OR e.debit IN ('cash','mobile'))
    ),
    totals AS (
      SELECT a.account,a.base+coalesce(sum(CASE WHEN f.credit=a.account THEN f.amount ELSE -f.amount END)
        FILTER (WHERE NOT f.during),0) AS opening,
        coalesce(sum(f.amount) FILTER (WHERE f.during AND f.credit=a.account),0) AS incoming,
        coalesce(sum(f.amount) FILTER (WHERE f.during AND f.debit=a.account),0) AS outgoing
      FROM bounds b CROSS JOIN LATERAL (VALUES ('cash',b.cash_opening),('mobile',b.mobile_opening)) a(account,base)
      LEFT JOIN flows f ON f.credit=a.account OR f.debit=a.account GROUP BY a.account,a.base
    ),
    groups AS (
      SELECT kind,source,debit,credit,sum(amount)::text amount,count(*)::int AS count
      FROM flows WHERE during AND NOT unallocated GROUP BY kind,source,debit,credit
    )
    SELECT currency,reporting_timezone AS zone,
      (SELECT json_object_agg(account,json_build_object('opening',opening::text,'incoming',incoming::text,
        'outgoing',outgoing::text,'expected',(opening+incoming-outgoing)::text)) FROM totals) AS amounts,
      (SELECT count(*)::int FROM flows WHERE unallocated) AS unallocated,
      (SELECT count(*)::int FROM public.orders o JOIN public.payments p ON p.order_id=o.id
        WHERE o.site_id=b.site_id AND o.status='cancelled' AND p.date>=b.cutoff
        AND p.date>=b.start_at AT TIME ZONE 'UTC' AND p.date<b.end_at AT TIME ZONE 'UTC'
        AND p.date<=now() AT TIME ZONE 'UTC' AND lower(trim(p.method)) IS DISTINCT FROM 'client credit') AS cancelled,
      (SELECT json_agg(g ORDER BY kind,source,debit,credit) FROM groups g) AS movements,
      (SELECT string_agg(json_build_array(id,debit,credit,amount,extract(epoch from "occurredAt"))::text,
         ',' ORDER BY id) FROM flows WHERE during) AS sources
    FROM bounds b`,
    [site, org, day],
  );
  const row = rows[0];
  if (!row) throw new Failure(403, "FORBIDDEN");
  const { amounts, sources, movements, ...meta } = row;
  const stamp = createHash("sha256")
    .update(JSON.stringify([site, day, amounts, sources, meta]))
    .digest("hex");
  return { ...meta, ...amounts, stamp, movements: movements ?? [] };
}

class Failure extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}
const conflict = () => new Failure(409, "CHANGED");
type Scope = { site: number; org: number; user: string; supervisor: boolean; owner: boolean; write: boolean };
const columns = `business_day::text AS day,revision,status,counter_name AS counter,counter_id=$2 AS mine,
  counted->>'cashGap' AS "cashGap",counted->>'mobileGap' AS "mobileGap",
  counted->>'cash' AS cash,counted->>'mobile' AS mobile,snapshot->>'currency' AS currency`;

async function eventsFor(db: TreasuryDb, scope: Scope, day: string) {
  const { rows } = await db.query(
    `SELECT ${columns},actor_name AS actor,recorded_at AS at,action,note,counted,snapshot,counter_id
    FROM public.daily_cash_controls WHERE site_id=$1 AND business_day=$3 ORDER BY revision DESC`,
    [scope.site, scope.user, day],
  );
  return rows as (CashEvent & { counter_id: string })[];
}

async function append(
  db: TreasuryDb,
  scope: Scope,
  input: CashAction,
  today: string,
  live: CashSnapshot,
  last?: CashEvent & { counter_id: string },
) {
  const { user, supervisor, owner, site } = scope;
  const { day, action, revision } = input;
  if ((last?.revision ?? 0) !== revision || input.stamp !== live.stamp) throw conflict();
  const { rows } = await db.query(
    `SELECT nullif(trim(concat_ws(' ',first_name,last_name)),'') AS name
    FROM public.users WHERE id=$1`,
    [user],
  );
  const name = rows[0]?.name || "ID " + user;
  let status: CashStatus,
    counted: CashCount | null = last?.counted ?? null;
  let counter = last?.counter ?? name,
    counterId = last?.counter_id ?? user;
  let snapshot = last?.snapshot ?? live;
  switch (input.action) {
    case "open":
      if (last || day !== today) throw conflict();
      status = "open";
      break;
    case "submit": {
      if (!last || (!supervisor && !last.mine)) throw new Failure(403, "FORBIDDEN");
      const supplemental = ["approved", "resolved"].includes(last.status) && last.snapshot.stamp !== live.stamp;
      if (!["open", "returned"].includes(last.status) && !supplemental) throw conflict();
      if (live.unallocated) throw new Failure(409, "UNALLOCATED");
      if (
        input.bills &&
        (!["XAF", "XOF"].includes(live.currency) ||
          difference(input.cash, String(billTotal(input.bills))) !== "0")
      )
        throw new Failure(400, "BILLS");
      if ((needsMobile(live) || Number(input.mobile)) && input.reference.length < 3)
        throw new Failure(400, "REFERENCE");
      counted = {
        cash: input.cash,
        mobile: input.mobile,
        reference: input.reference,
        bills: input.bills,
        cashGap: difference(input.cash, live.cash.expected),
        mobileGap: difference(input.mobile, live.mobile.expected),
      };
      if ((hasGap(counted) || supplemental) && input.note.length < 3) throw new Failure(400, "NOTE");
      snapshot = live;
      counter = name;
      counterId = user;
      status = "pending";
      break;
    }
    case "approve":
    case "return":
      if (!supervisor || last?.mine) throw new Failure(403, "SEPARATION");
      if (last?.status !== "pending" || !counted) throw conflict();
      if (action === "return") {
        status = "returned";
        break;
      }
      if (snapshot.stamp !== live.stamp || live.unallocated) throw new Failure(409, "RECOUNT");
      if (hasGap(counted) && input.note.length < 3) throw new Failure(400, "NOTE");
      status = hasGap(counted) ? "anomaly" : "approved";
      break;
    case "resolve":
      if (!owner) throw new Failure(403, "FORBIDDEN");
      if (last?.status !== "anomaly") throw conflict();
      status = "resolved";
      break;
  }
  await db.query(
    `INSERT INTO public.daily_cash_controls
    (site_id,business_day,revision,action,status,actor_id,actor_name,counter_id,counter_name,note,counted,snapshot)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
    [
      site,
      day,
      revision + 1,
      action,
      status,
      user,
      name,
      counterId,
      counter,
      "note" in input ? input.note : "",
      counted ? JSON.stringify(counted) : null,
      JSON.stringify(snapshot),
    ],
  );
  return { status, revision: revision + 1 };
}

type Options = {
  auth: RequestHandler;
  transaction: TreasuryTransaction;
  role: (req: Request, site: number) => Promise<string | null>;
  siteIds: (req: Request) => number[];
  reports: (req: Request) => Promise<boolean>;
};
const query = z.strictObject({ day: cashDay.optional(), history: z.literal("1").optional() });
export function registerCashControl(app: Express, options: Options) {
  const path = "/api/reports/cash-control/:siteId";
  const handle: RequestHandler = async (req, res) => {
    res.set("Cache-Control", "private, no-store");
    try {
      const site = z.coerce.number().int().positive().max(2147483647).parse(req.params.siteId);
      const ctx = req as any;
      const user = ctx.session?.userId,
        org = Number(ctx.organisationId);
      const forbidden = new Failure(403, "FORBIDDEN");
      if (
        !user ||
        !Number.isSafeInteger(org) ||
        org <= 0 ||
        !options.siteIds(req).includes(site) ||
        (ctx.saas && !ctx.saas.activeSiteIds.includes(site)) ||
        !(await options.reports(req))
      )
        throw forbidden;
      const role = await options.role(req, site);
      const owner = role === "owner",
        supervisor = owner || role === "manager";
      if (
        !supervisor &&
        !(role === "custom" && ctx.customTeamSite === site && permits(ctx.teamProfile, "cashControl"))
      )
        throw forbidden;
      const write = supervisor || permits(ctx.teamProfile, "cashControl", true);
      const scope = { site, org, user, supervisor, owner, write };
      const input = req.method === "POST" ? cashAction.parse(req.body) : null;
      const params = query.parse(req.query);
      if (input && (!write || (!supervisor && !["open", "submit"].includes(input.action)))) throw forbidden;
      const response = await options.transaction(async (db) => {
        // Serialize all state changes per book. A second click with the same
        // revision cannot append another decision or consume another count.
        const { rows } = await db.query(
          `SELECT (now() AT TIME ZONE b.reporting_timezone)::date::text AS today,
          (b.opened_at AT TIME ZONE b.reporting_timezone)::date::text AS first
          FROM public.site_treasury_books b JOIN public.sites s ON s.id=b.site_id
          WHERE b.site_id=$1 AND s.organisation_id=$2 ${input ? "FOR UPDATE OF b" : ""}`,
          [site, org],
        );
        if (!rows.length) {
          if (input) throw conflict();
          return params.history ? [] : null;
        }
        if (params.history && !input) {
          const history = await db.query(
            `SELECT * FROM (
            SELECT DISTINCT ON (business_day) ${columns} FROM public.daily_cash_controls
            WHERE site_id=$1 ORDER BY business_day DESC,revision DESC
          ) h WHERE mine OR $3::boolean ORDER BY day DESC`,
            [site, user, supervisor],
          );
          return history.rows;
        }
        const { today, first } = rows[0];
        const day = input?.day ?? params.day ?? today;
        if (day < first || day > today) throw new Failure(400, "DATE");
        const events = await eventsFor(db, scope, day);
        const busy = !supervisor && !!events.length && !events[0].mine;
        if (!supervisor && day !== today && (busy || !events.length)) throw forbidden;
        const live = await cashSnapshot(db, site, org, day);
        if (input) return append(db, scope, input, today, live, events[0]);
        return {
          today,
          day,
          first,
          supervisor,
          owner,
          write,
          busy,
          live,
          events: events.filter((e) => supervisor || e.mine).map(({ counter_id, ...e }) => e),
        };
      });
      res.json(response);
    } catch (error) {
      if (error instanceof Failure) res.status(error.status).json({ code: error.code });
      else if (error instanceof z.ZodError) res.status(400).json({ code: "INVALID" });
      else if ((error as any)?.code === "23505") res.status(409).json({ code: "CHANGED" });
      else {
        console.error("[cash-control]", (error as any)?.code ?? "unavailable");
        res.status(503).json({ code: "UNAVAILABLE" });
      }
    }
  };
  app.get(path, options.auth, handle);
  app.post(path, options.auth, handle);
}

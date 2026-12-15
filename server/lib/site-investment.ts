import type { Express, Request, RequestHandler } from "express";
import { z } from "zod";
import {
  investmentCostInput, investmentProjectInput,
  type InvestmentCost, type InvestmentReport,
} from "@shared/site-investment";
import { reportingDateString, validReportingTimeZone } from "./reporting-date";

type InvestmentDb = { query(sql: string, values: unknown[]): Promise<{ rows: any[] }> };
type Options = {
  db: InvestmentDb;
  auth: RequestHandler;
  siteIds: (req: Request) => number[];
  organisationId: (req: Request) => number;
  role: (req: Request, siteId: number) => Promise<string | null>;
};

const apiPath = "/api/reports/investment/:siteId";
const siteIdInput = z.coerce.number().int().positive().max(2147483647);
const monthScale = 1_000_000n;

function minorUnits(amount: string): bigint {
  const negative = amount.startsWith("-");
  const [integer, fraction = ""] = amount.replace(/^-/, "").split(".");
  const units = BigInt(integer) * monthScale + BigInt(fraction.padEnd(6, "0"));
  return negative ? -units : units;
}
const asAmount = (units: bigint) => Number(units) / Number(monthScale);

export async function readInvestment(
  db: InvestmentDb, siteId: number, organisationId: number, now: Date,
): Promise<InvestmentReport | null> {
  const { rows } = await db.query(`
    WITH project AS (
      SELECT p.*,
             ($3::timestamptz AT TIME ZONE p.reporting_timezone)::date AS today,
             (p.started_on::timestamp AT TIME ZONE p.reporting_timezone) AT TIME ZONE 'UTC' AS cutoff
      FROM public.site_investment_projects p
      JOIN public.sites s ON s.id=p.site_id
      WHERE p.site_id=$1 AND s.organisation_id=$2
    ),
    costs AS (
      SELECT c.id, c.category, c.label, c.expense_id AS "expenseId", c.document_reference AS "documentReference",
        COALESCE(c.amount,e.amount)::text AS amount,
        COALESCE(c.paid_on, (e.date AT TIME ZONE 'UTC' AT TIME ZONE p.reporting_timezone)::date)::text AS "paidOn"
      FROM project p JOIN public.site_investment_costs c ON c.site_id=p.site_id
      LEFT JOIN public.expenditures e ON e.id=c.expense_id AND e.site_id=p.site_id
      WHERE c.expense_id IS NULL OR (e.amount>0 AND e.date<=$3::timestamptz AT TIME ZONE 'UTC')
    ),
    movements AS (
      SELECT pmt.date AS occurred_at, pmt.amount AS receipts, 0::numeric AS expenses
      FROM project p
      JOIN public.orders o ON o.site_id=p.site_id AND o.status <> 'cancelled'
      JOIN public.payments pmt ON pmt.order_id=o.id AND pmt.date >= p.cutoff
      WHERE pmt.method IS DISTINCT FROM 'Client Credit'
      UNION ALL
      SELECT COALESCE(cash.date, tx.created_at), tx.amount, 0::numeric
      FROM project p
      JOIN public.credit_transactions tx ON tx.site_id=p.site_id AND tx.organisation_id=$2
      LEFT JOIN public.payments cash ON cash.id=tx.payment_id AND cash.method IS DISTINCT FROM 'Client Credit'
      WHERE tx.type='credit' AND tx.reason='overpayment' AND COALESCE(cash.date, tx.created_at)>=p.cutoff
      UNION ALL
      SELECT m.payment_date, m.amount, 0::numeric
      FROM project p
      JOIN public.customers c ON c.site_id=p.site_id
      JOIN public.customer_subscriptions sub ON sub.customer_id=c.id AND sub.organisation_id=$2
      JOIN public.membership_subscription_payments m ON m.subscription_id=sub.id AND m.organisation_id=$2 AND m.payment_date>=p.cutoff
      WHERE m.status IN ('completed','partial','renewal_partial','renewal_completed','advance_available','advance_applied')
        AND m.payment_method IS DISTINCT FROM 'Client Credit' AND m.amount>0
      UNION ALL
      SELECT e.date, 0::numeric, e.amount
      FROM project p JOIN public.expenditures e ON e.site_id=p.site_id AND e.date>=p.cutoff
      WHERE NOT EXISTS (SELECT FROM costs WHERE "expenseId"=e.id)
    ),
    monthly AS (
      SELECT to_char(m.occurred_at AT TIME ZONE 'UTC' AT TIME ZONE p.reporting_timezone, 'YYYY-MM') AS month,
             sum(m.receipts)::text AS receipts, sum(m.expenses)::text AS expenses,
             bool_or(m.receipts <> 0) AS "hasReceipts", bool_or(m.expenses <> 0) AS "hasExpenses"
      FROM project p CROSS JOIN movements m
      WHERE m.occurred_at<=$3::timestamptz AT TIME ZONE 'UTC'
      GROUP BY 1
    )
    SELECT p.started_on::text AS "startedOn", p.reporting_timezone AS "timeZone", p.today::text,
           COALESCE((SELECT json_agg(c ORDER BY c."paidOn",c.id) FROM costs c), '[]') AS costs,
           COALESCE((SELECT json_agg(m ORDER BY m.month) FROM monthly m), '[]') AS monthly
    FROM project p
  `, [siteId, organisationId, now.toISOString()]);
  if (rows.length === 0) return null;
  const { startedOn, timeZone, today, costs, monthly } = rows[0] as {
    startedOn: string;
    timeZone: string;
    today: string;
    costs: InvestmentCost[];
    monthly: {month: string; receipts: string; expenses: string; hasReceipts: boolean; hasExpenses: boolean}[];
  };
  const invested = costs.reduce((sum, cost) => sum + minorUnits(cost.amount), 0n);
  const byMonth = new Map(monthly.map(item => [item.month, item]));
  const currentMonth = today.slice(0, 7);
  const firstMonth = startedOn.slice(0, 7);
  const cursor = new Date(`${firstMonth}-01T00:00:00Z`);
  let balance = -invested;
  let recoveredMonth: string | null = null;
  const months = [];
  const completeMonths = [];
  for (let month = firstMonth; month <= currentMonth; month = cursor.toISOString().slice(0, 7)) {
    const row = byMonth.get(month);
    const receipts = minorUnits(row?.receipts ?? "0");
    const expenses = minorUnits(row?.expenses ?? "0");
    const net = receipts - expenses;
    balance += net;
    if (invested > 0n && balance >= 0n) recoveredMonth ??= month;
    if (balance < 0n) recoveredMonth = null;
    const partial = month === currentMonth || (month === firstMonth && !startedOn.endsWith("-01"));
    if (!partial) completeMonths.push({ net, usable: row?.hasReceipts && row.hasExpenses });
    months.push({ month, receipts: asAmount(receipts), expenses: asAmount(expenses), net: asAmount(net),
      balance: asAmount(balance), partial, hasData: !!row });
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }
  const cumulative = invested + balance;
  const recent = completeMonths.slice(-3);
  const recentNet = recent.reduce((sum, item) => sum + item.net, 0n);
  const projection = invested > 0n && balance < 0n && recent.length === 3 && recent.every(item => item.usable) && recentNet > 0n
    ? { monthlyAverage: asAmount(recentNet) / 3, monthsLeft: Number((-balance * 3n + recentNet - 1n) / recentNet) }
    : null;
  return {
    startedOn, timeZone, today, costs, months,
    invested: asAmount(invested), recovered: asAmount(cumulative > 0n ? (cumulative < invested ? cumulative : invested) : 0n),
    remaining: asAmount(invested > 0n && balance < 0n ? -balance : 0n),
    recoveryPercent: invested > 0n ? Math.min(100, Math.max(0, asAmount(cumulative) / asAmount(invested) * 100)) : 0,
    recoveredMonth, projection,
  };
}

export function registerSiteInvestmentRoutes(app: Express, {db, auth, siteIds, organisationId, role}: Options) {
  const handle = (action: (req: Request, res: Parameters<RequestHandler>[1], scope: {siteId: number; org: number}) => Promise<void>): RequestHandler =>
    async (req, res) => {
      res.set("Cache-Control", "private, no-store");
      try {
        const siteId = siteIdInput.parse(req.params.siteId);
        const org = organisationId(req);
        if (!Number.isSafeInteger(org) || org <= 0 || !siteIds(req).includes(siteId)) {
          res.status(403).json({code: "INVESTMENT_FORBIDDEN"});
          return;
        }
        const siteRole = await role(req, siteId);
        const site = await db.query("SELECT id FROM public.sites WHERE id=$1 AND organisation_id=$2", [siteId, org]);
        if (!site.rows.length || (siteRole !== "owner" && siteRole !== "manager")) {
          res.status(403).json({code: "INVESTMENT_FORBIDDEN"});
          return;
        }
        await action(req, res, {siteId, org});
      } catch (error) {
        const code = (error as {code?: string})?.code;
        if (error instanceof z.ZodError) res.status(400).json({code: "INVESTMENT_INVALID"});
        else if (code === "23505") res.status(409).json({code: "INVESTMENT_EXPENSE_LINKED"});
        else if (code === "23503") res.status(409).json({code: "INVESTMENT_RECORD_CHANGED"});
        else if (code === "42P01") res.status(503).json({code: "INVESTMENT_UNAVAILABLE"});
        else {
          console.error("[site-investment] request failed", code ?? "unknown error");
          res.status(500).json({code: "INVESTMENT_UNAVAILABLE"});
        }
      }
    };

  app.get(apiPath, auth, handle(async (_req, res, {siteId, org}) => {
    res.json(await readInvestment(db, siteId, org, new Date()));
  }));

  app.put(apiPath, auth, handle(async (req, res, {siteId, org}) => {
    const {startedOn} = investmentProjectInput.parse(req.body);
    const zone = validReportingTimeZone(req.get("X-Client-Timezone"));
    const result = await db.query(`
      INSERT INTO public.site_investment_projects (site_id,started_on,reporting_timezone)
      SELECT s.id,$3::date,$4 FROM public.sites s
      LEFT JOIN public.site_investment_projects p ON p.site_id=s.id
      WHERE s.id=$1 AND s.organisation_id=$2
        AND $3::date <= (now() AT TIME ZONE COALESCE(p.reporting_timezone,$4))::date
      ON CONFLICT (site_id) DO UPDATE SET started_on=EXCLUDED.started_on
        WHERE EXCLUDED.started_on <= (now() AT TIME ZONE site_investment_projects.reporting_timezone)::date
      RETURNING site_id
    `, [siteId, org, startedOn, zone]);
    if (!result.rows.length) { res.status(400).json({code: "INVESTMENT_INVALID_DATE"}); return; }
    res.sendStatus(204);
  }));

  app.get(`${apiPath}/expenses`, auth, handle(async (req, res, {siteId, org}) => {
    const search = z.string().trim().max(100).optional().parse(req.query.search) ?? "";
    const {rows} = await db.query(`
      SELECT e.id,e.description AS label,e.amount::text,
             (e.date AT TIME ZONE 'UTC' AT TIME ZONE p.reporting_timezone)::date::text AS "paidOn"
      FROM public.site_investment_projects p
      JOIN public.sites s ON s.id=p.site_id
      JOIN public.expenditures e ON e.site_id=p.site_id
      WHERE p.site_id=$1 AND s.organisation_id=$2 AND e.amount>0 AND e.date<=now() AT TIME ZONE 'UTC'
        AND (strpos(lower(e.description),lower($3))>0 OR strpos(lower(e.category),lower($3))>0)
        AND NOT EXISTS (SELECT FROM public.site_investment_costs c WHERE c.expense_id=e.id)
      ORDER BY e.date DESC,e.id DESC LIMIT 25
    `, [siteId, org, search]);
    res.json(rows);
  }));

  app.put(`${apiPath}/costs/:id`, auth, handle(async (req, res, {siteId, org}) => {
    const id = z.uuid().parse(req.params.id);
    const input = investmentCostInput.parse(req.body);
    const manual = input.source === "manual" ? input : null;
    const expenseId = input.source === "expense" ? input.expenseId : null;
    const result = await db.query(`
      INSERT INTO public.site_investment_costs(site_id,id,category,label,paid_on,amount,expense_id,document_reference)
      SELECT p.site_id,$3,$4,$5,$6,$7,$8,$9
      FROM public.site_investment_projects p JOIN public.sites s ON s.id=p.site_id
      WHERE p.site_id=$1 AND s.organisation_id=$2
        AND (
          ($8::integer IS NULL AND $6::date <= (now() AT TIME ZONE p.reporting_timezone)::date)
          OR EXISTS (SELECT FROM public.expenditures e WHERE e.id=$8 AND e.site_id=p.site_id
                     AND e.amount>0 AND e.date<=now() AT TIME ZONE 'UTC')
        )
      ON CONFLICT (site_id,id) DO UPDATE SET category=EXCLUDED.category,label=EXCLUDED.label,
        paid_on=EXCLUDED.paid_on,amount=EXCLUDED.amount,expense_id=EXCLUDED.expense_id,document_reference=EXCLUDED.document_reference
      RETURNING id
    `, [siteId, org, id, input.category, input.label, manual?.paidOn ?? null, manual?.amount ?? null, expenseId, input.documentReference || null]);
    if (!result.rows.length) { res.status(400).json({code: "INVESTMENT_INVALID_COST"}); return; }
    res.sendStatus(204);
  }));

  app.delete(`${apiPath}/costs/:id`, auth, handle(async (req, res, {siteId, org}) => {
    const id = z.uuid().parse(req.params.id);
    await db.query(`
      DELETE FROM public.site_investment_costs c USING public.sites s
      WHERE c.site_id=s.id AND c.site_id=$1 AND s.organisation_id=$2 AND c.id=$3
    `, [siteId, org, id]);
    res.sendStatus(204);
  }));
}

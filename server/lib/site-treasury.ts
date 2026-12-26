import type { Express, Request, RequestHandler, Response } from "express";
import { z } from "zod";
import {
  treasuryAllocationInput, treasuryHistoryQuery, treasuryMovementInput, treasuryOpeningInput, treasuryPageSize,
  type TreasuryHistoryQuery, type TreasuryReport,
} from "@shared/site-treasury";
import { validReportingTimeZone } from "./reporting-date";
import { registerSiteTreasuryLoanRoutes, TreasuryLoanError } from "./site-treasury-loans";

export type TreasuryDb = {query(sql: string, args: unknown[]): Promise<{rows: Record<string, any>[]}>};
export type TreasuryScope = {siteId: number; org: number; actor: string};
export type TreasuryTransaction = <T>(work: (db: TreasuryDb) => Promise<T>) => Promise<T>;
export type TreasuryHandler = (fn: (req: Request, res: Response, scope: TreasuryScope) => Promise<void>) => RequestHandler;
type TreasuryOptions = {
  db: TreasuryDb;
  transaction: TreasuryTransaction;
  auth: RequestHandler;
  siteIds(req: Request): number[];
  organisationId(req: Request): number;
  actor(req: Request): string | undefined;
  role(req: Request, siteId: number): Promise<string | null>;
};

const path = "/api/reports/treasury/:siteId";
const siteIdInput = z.coerce.number().int().positive().max(2147483647);

class TreasuryError extends Error {
  constructor(readonly code: string, readonly status = 400) { super(code); }
}

// Keep a single canonical reference for sales, subscriptions, overpayments and
// expenses. Allocating a source changes its account, never creates cash.
export const businessFlows = `
  business AS (
    SELECT 'order_payment'::text AS source, p.id AS source_id, 'receipt'::text AS kind, p.amount AS signed,
           p.date AS occurred_at, p.method, ''::text AS description
    FROM book b JOIN public.orders o ON o.site_id=b.site_id AND o.status <> 'cancelled'
    JOIN public.payments p ON p.order_id=o.id AND p.date>=b.cutoff
    WHERE lower(trim(p.method)) IS DISTINCT FROM 'client credit'
    UNION ALL
    SELECT 'overpayment', tx.id, 'receipt', tx.amount, COALESCE(p.date,tx.created_at), p.method, ''
    FROM book b JOIN public.credit_transactions tx ON tx.site_id=b.site_id AND tx.organisation_id=$2
    LEFT JOIN public.payments p ON p.id=tx.payment_id AND lower(trim(p.method)) IS DISTINCT FROM 'client credit'
    WHERE tx.type='credit' AND tx.reason='overpayment' AND COALESCE(p.date,tx.created_at)>=b.cutoff
    UNION ALL
    SELECT 'membership_payment', m.id, 'receipt', m.amount, m.payment_date, m.payment_method, ''
    FROM book b JOIN public.customers c ON c.site_id=b.site_id
    JOIN public.customer_subscriptions sub ON sub.customer_id=c.id AND sub.organisation_id=$2
    JOIN public.membership_subscription_payments m
      ON m.subscription_id=sub.id AND m.organisation_id=$2 AND m.payment_date>=b.cutoff
    WHERE m.status IN ('completed','partial','renewal_partial','renewal_completed','advance_available','advance_applied')
      AND lower(trim(m.payment_method)) IS DISTINCT FROM 'client credit'
    UNION ALL
    SELECT 'expense', e.id, 'expense', -e.amount, e.date, NULL::text, left(e.description,160)
    FROM book b JOIN public.expenditures e ON e.site_id=b.site_id AND e.date>=b.cutoff
  )`;

const sourceLedger = `
  book AS (
    SELECT t.*, (t.opened_at AT TIME ZONE 'UTC') AS cutoff
    FROM public.site_treasury_books t JOIN public.sites s ON s.id=t.site_id
    WHERE t.site_id=$1 AND s.organisation_id=$2
  ),
  ${businessFlows},
  allocated AS (
    SELECT v.*, COALESCE(a.account, CASE
      WHEN lower(trim(v.method)) IN ('cash','espèces','especes') THEN 'cash'
      WHEN lower(trim(v.method)) IN ('bank transfer','virement bancaire') THEN 'bank'
      WHEN lower(trim(v.method)) IN ('mobile money','mtn mobile money','orange money','airtel money',
        'm-pesa','tigo pesa','ecocash','wave','moov money','free money','opay','palmpay','chipper cash') THEN 'mobile'
      END) AS account
    FROM business v CROSS JOIN book b
    LEFT JOIN public.site_treasury_allocations a
      ON a.site_id=b.site_id AND a.source=v.source AND a.source_id=v.source_id
    WHERE v.signed<>0 AND v.occurred_at<=now() AT TIME ZONE 'UTC'
  )
`;

export const treasuryEntries = `${sourceLedger},
    entries AS (
      SELECT a.source||':'||a.source_id AS id, a.kind, a.source, a.source_id AS "sourceId",
             CASE WHEN a.signed<0 THEN a.account END AS debit,
             CASE WHEN a.signed>0 THEN a.account END AS credit,
             abs(a.signed) AS amount, a.occurred_at AT TIME ZONE 'UTC' AS "occurredAt",
             a.description, a.account IS NULL AS unallocated, a.signed AS net
      FROM allocated a
      UNION ALL
      SELECT m.id::text,m.kind,NULL::text,NULL::integer,m.debit,m.credit,m.amount,m.occurred_at,
             COALESCE(m.reference,''),false,CASE WHEN m.kind='contribution' THEN m.amount ELSE 0 END
      FROM public.site_treasury_movements m JOIN book b ON b.site_id=m.site_id
      WHERE m.occurred_at>=b.opened_at AND m.occurred_at<=now()
      UNION ALL
      SELECT 'loan:'||event.id::text,event.kind,NULL::text,NULL::integer,
             CASE WHEN event.kind='loan_repayment' THEN event.account END,
             CASE WHEN event.kind='loan_receipt' THEN event.account END,
             event.principal+event.interest,event.occurred_at,loan.label,false,
             CASE WHEN event.kind='loan_receipt' THEN event.principal ELSE -(event.principal+event.interest) END
      FROM book b JOIN public.site_treasury_loan_transactions event ON event.site_id=b.site_id
      JOIN public.site_treasury_loans loan ON loan.site_id=event.site_id AND loan.id=event.loan_id
      WHERE event.occurred_at>=b.opened_at AND event.occurred_at<=now()
    )`;

export async function readTreasury(
  db: TreasuryDb, siteId: number, org: number, {offset, filter, month, account, kind}: TreasuryHistoryQuery,
): Promise<TreasuryReport | null> {
  const {rows} = await db.query(`
    WITH ${treasuryEntries},
    balances AS (
      SELECT a.account,a.opening,
             a.opening + COALESCE((SELECT sum(CASE WHEN e.credit=a.account THEN e.amount ELSE -e.amount END)
                                   FROM entries e WHERE e.credit=a.account OR e.debit=a.account),0) AS balance
      FROM book b CROSS JOIN LATERAL (
        VALUES ('cash',b.cash_opening),('bank',b.bank_opening),('mobile',b.mobile_opening)
      ) a(account,opening)
    ),
    matching_entries AS (
      SELECT e.* FROM entries e CROSS JOIN book b
      WHERE ($6::date IS NULL OR (
        e."occurredAt" >= ($6::date::timestamp AT TIME ZONE b.reporting_timezone) AND
        e."occurredAt" < (($6::date + interval '1 month') AT TIME ZONE b.reporting_timezone)
      )) AND ($7::text IS NULL OR e.kind=$7)
    ),
    page AS (
      SELECT id,kind,source,"sourceId",debit,credit,amount::text,"occurredAt",description,net::text
      FROM matching_entries
      WHERE ($3::text='all' OR unallocated) AND ($8::text IS NULL OR debit=$8 OR credit=$8)
      ORDER BY "occurredAt" DESC,id LIMIT $4 OFFSET $5
    )
    SELECT b.opened_at AS "openedAt",b.currency,b.reporting_timezone AS "timeZone",
      (SELECT json_object_agg(account,json_build_object('opening',opening::text,'balance',balance::text)) FROM balances) AS accounts,
      (SELECT sum(balance)::text FROM balances) AS balance,
      (SELECT json_build_object('count',count(*)::int,'net',COALESCE(sum(net),0)::text) FROM matching_entries WHERE unallocated) AS unallocated,
      COALESCE((SELECT json_agg(page ORDER BY "occurredAt" DESC,id) FROM page),'[]') AS entries
    FROM book b
  `, [siteId, org, filter, treasuryPageSize + 1, offset, month ? `${month}-01` : null, kind ?? null, account ?? null]);
  const row = rows[0] as Omit<TreasuryReport, "hasMore"> | undefined;
  if (!row) return null;
  return {...row, entries: row.entries.slice(0, treasuryPageSize), hasMore: row.entries.length > treasuryPageSize};
}

export function registerSiteTreasuryRoutes(app: Express, {db, transaction, auth, siteIds, organisationId, actor, role}: TreasuryOptions) {
  const handle: TreasuryHandler = fn =>
    async (req, res) => {
      res.set("Cache-Control", "private, no-store");
      try {
        const siteId = siteIdInput.parse(req.params.siteId);
        const org = organisationId(req);
        const userId = actor(req);
        if (!userId || !Number.isSafeInteger(org) || org <= 0 || !siteIds(req).includes(siteId)) {
          throw new TreasuryError("TREASURY_FORBIDDEN", 403);
        }
        const siteRole = await role(req, siteId);
        if (siteRole !== "owner" && siteRole !== "manager") throw new TreasuryError("TREASURY_FORBIDDEN", 403);
        await fn(req, res, {siteId, org, actor: userId});
      } catch (error) {
        const code = (error as {code?: string})?.code;
        if (error instanceof TreasuryError || error instanceof TreasuryLoanError) res.status(error.status).json({code: error.code});
        else if (error instanceof z.ZodError) res.status(400).json({code: "TREASURY_INVALID"});
        else if (code === "42P01") res.status(503).json({code: "TREASURY_UNAVAILABLE"});
        else {
          console.error("[site-treasury] request failed", code ?? "unknown error");
          res.status(500).json({code: "TREASURY_UNAVAILABLE"});
        }
      }
    };

  registerSiteTreasuryLoanRoutes(app, `${path}/loans`, db, transaction, auth, handle);

  app.get(path, auth, handle(async (req, res, {siteId, org}) => {
    res.json(await readTreasury(db, siteId, org, treasuryHistoryQuery.parse(req.query)));
  }));

  app.put(path, auth, handle(async (req, res, {siteId, org, actor}) => {
    const {openedAt, currency, cash, bank, mobile} = treasuryOpeningInput.parse(req.body);
    if (Date.parse(openedAt) > Date.now()) throw new TreasuryError("TREASURY_FUTURE");
    try { new Intl.NumberFormat("en", {style: "currency", currency}); }
    catch { throw new TreasuryError("TREASURY_INVALID"); }
    const zone = validReportingTimeZone(req.get("X-Client-Timezone"));
    const values = [siteId, org, openedAt, zone, currency, cash, bank, mobile, actor];
    const created = await db.query(`
      INSERT INTO public.site_treasury_books
        (site_id,opened_at,reporting_timezone,currency,cash_opening,bank_opening,mobile_opening,created_by)
      SELECT s.id,$3,$4,$5,$6,$7,$8,$9 FROM public.sites s WHERE s.id=$1 AND s.organisation_id=$2
      ON CONFLICT (site_id) DO NOTHING RETURNING site_id
    `, values);
    if (created.rows.length) { res.sendStatus(201); return; }
    const existing = await db.query(`
      SELECT (b.opened_at=$3 AND b.reporting_timezone=$4 AND b.currency=$5 AND b.cash_opening=$6
        AND b.bank_opening=$7 AND b.mobile_opening=$8 AND b.created_by=$9) AS same
      FROM public.site_treasury_books b JOIN public.sites s ON s.id=b.site_id
      WHERE b.site_id=$1 AND s.organisation_id=$2
    `, values);
    if (!existing.rows.length) throw new TreasuryError("TREASURY_FORBIDDEN", 403);
    if (!existing.rows[0].same) throw new TreasuryError("TREASURY_ALREADY_OPEN", 409);
    res.sendStatus(204);
  }));

  app.put(`${path}/movements/:id`, auth, handle(async (req, res, {siteId, org, actor}) => {
    const id = z.uuid().parse(req.params.id);
    const input = treasuryMovementInput.parse(req.body);
    if (Date.parse(input.occurredAt) > Date.now()) throw new TreasuryError("TREASURY_FUTURE");
    const debit = input.kind === "transfer" ? input.debit : null;
    const values = [siteId, org, id, input.kind, debit, input.credit, input.amount, input.occurredAt, input.reference || null, actor];
    const inserted = await db.query(`
      INSERT INTO public.site_treasury_movements (site_id,id,kind,debit,credit,amount,occurred_at,reference,created_by)
      SELECT b.site_id,$3,$4,$5,$6,$7,$8,$9,$10
      FROM public.site_treasury_books b JOIN public.sites s ON s.id=b.site_id
      WHERE b.site_id=$1 AND s.organisation_id=$2 AND $8::timestamptz>=b.opened_at
      ON CONFLICT (site_id,id) DO NOTHING RETURNING id
    `, values);
    if (inserted.rows.length) { res.sendStatus(201); return; }
    const existing = await db.query(`
      SELECT (m.kind=$4 AND m.debit IS NOT DISTINCT FROM $5::text AND m.credit=$6 AND m.amount=$7
        AND m.occurred_at=$8 AND m.reference IS NOT DISTINCT FROM $9::varchar AND m.created_by=$10) AS same
      FROM public.site_treasury_movements m JOIN public.sites s ON s.id=m.site_id
      WHERE m.site_id=$1 AND s.organisation_id=$2 AND m.id=$3
    `, values);
    if (!existing.rows.length) throw new TreasuryError("TREASURY_BEFORE_OPENING");
    if (!existing.rows[0].same) throw new TreasuryError("TREASURY_CONFLICT", 409);
    res.sendStatus(204);
  }));

  app.put(`${path}/allocation`, auth, handle(async (req, res, {siteId, org, actor}) => {
    const {source, sourceId, account} = treasuryAllocationInput.parse(req.body);
    const result = await db.query(`
      WITH ${sourceLedger}
      INSERT INTO public.site_treasury_allocations(site_id,source,source_id,account,updated_by)
      SELECT b.site_id,a.source,a.source_id,$5,$6 FROM allocated a CROSS JOIN book b
      WHERE a.source=$3 AND a.source_id=$4
      ON CONFLICT (site_id,source,source_id) DO UPDATE
        SET account=EXCLUDED.account,updated_by=EXCLUDED.updated_by,updated_at=now()
      RETURNING source_id
    `, [siteId, org, source, sourceId, account, actor]);
    if (!result.rows.length) throw new TreasuryError("TREASURY_SOURCE_UNAVAILABLE", 404);
    res.sendStatus(204);
  }));
}

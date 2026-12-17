import type { Express, RequestHandler } from "express";
import { z } from "zod";
import { treasuryLoanInput, treasuryLoanTransactionInput } from "@shared/site-treasury-loans";
import { treasuryPageSize } from "@shared/site-treasury";
import type { TreasuryDb, TreasuryHandler, TreasuryTransaction } from "./site-treasury";

export class TreasuryLoanError extends Error {
  constructor(readonly code: string, readonly status: number) { super(code); }
}

const uuid = z.uuid();
const historyQuery = z.strictObject({offset: z.coerce.number().int().min(0).max(100000).default(0)});
const loanScope = `
  FROM public.site_treasury_loans loan JOIN public.sites s ON s.id=loan.site_id
  WHERE loan.site_id=$1 AND s.organisation_id=$2 AND loan.id=$3
`;

function checkOccurrence(occurredAt: string) {
  if (Date.parse(occurredAt) > Date.now()) throw new TreasuryLoanError("TREASURY_FUTURE", 400);
}

export function registerSiteTreasuryLoanRoutes(
  app: Express, path: string, db: TreasuryDb, transaction: TreasuryTransaction, auth: RequestHandler, handle: TreasuryHandler,
) {
  app.get(path, auth, handle(async (_req, res, {siteId, org}) => {
    const {rows} = await db.query(`
      WITH summaries AS (
        SELECT l.id,l.label,l.created_at,
          COALESCE(sum(e.principal) FILTER (WHERE e.kind='loan_receipt'),0) AS received,
          COALESCE(sum(e.principal) FILTER (WHERE e.kind='loan_repayment'),0) AS repaid,
          COALESCE(sum(e.interest),0) AS interest
        FROM public.site_treasury_loans l JOIN public.sites s ON s.id=l.site_id
        LEFT JOIN public.site_treasury_loan_transactions e ON e.site_id=l.site_id AND e.loan_id=l.id
        WHERE l.site_id=$1 AND s.organisation_id=$2
        GROUP BY l.site_id,l.id
      )
      SELECT b.opened_at AS "openedAt",b.reporting_timezone AS "timeZone",b.currency,
        (SELECT json_build_object('received',COALESCE(sum(received),0)::text,'repaid',COALESCE(sum(repaid),0)::text,
          'remaining',COALESCE(sum(received-repaid),0)::text,'interest',COALESCE(sum(interest),0)::text) FROM summaries) AS totals,
        COALESCE((SELECT json_agg(json_build_object('id',id,'label',label,'received',received::text,'repaid',repaid::text,
          'remaining',(received-repaid)::text,'interest',interest::text) ORDER BY created_at DESC,id) FROM summaries),'[]') AS loans
      FROM public.site_treasury_books b JOIN public.sites s ON s.id=b.site_id
      WHERE b.site_id=$1 AND s.organisation_id=$2
    `, [siteId, org]);
    res.json(rows[0] ?? null);
  }));

  app.put(`${path}/:loanId`, auth, handle(async (req, res, {siteId, org, actor}) => {
    const loanId = uuid.parse(req.params.loanId);
    const {label, account, principal, occurredAt, reference} = treasuryLoanInput.parse(req.body);
    checkOccurrence(occurredAt);
    const values = [siteId, org, loanId, label, account, principal, occurredAt, reference || null, actor];
    const {rows} = await db.query(`
      WITH created AS (
        INSERT INTO public.site_treasury_loans(site_id,id,label,created_by)
        SELECT b.site_id,$3,$4,$9 FROM public.site_treasury_books b JOIN public.sites s ON s.id=b.site_id
        WHERE b.site_id=$1 AND s.organisation_id=$2
        ON CONFLICT (site_id,id) DO NOTHING RETURNING site_id,id
      )
      INSERT INTO public.site_treasury_loan_transactions(site_id,loan_id,id,kind,account,principal,interest,occurred_at,reference,created_by)
      SELECT site_id,id,id,'loan_receipt',$5,$6,0,$7,$8,$9 FROM created RETURNING id
    `, values).catch(error => {
      if ((error as {code?: string}).code === "23505") throw new TreasuryLoanError("TREASURY_CONFLICT", 409);
      throw error;
    });
    if (rows.length) { res.sendStatus(201); return; }
    const existing = await db.query(`
      SELECT (loan.label=$4 AND loan.created_by=$9 AND e.account=$5 AND e.principal=$6 AND e.occurred_at=$7
        AND e.reference IS NOT DISTINCT FROM $8::varchar AND e.kind='loan_receipt') AS same
      FROM public.site_treasury_loans loan JOIN public.sites s ON s.id=loan.site_id
      JOIN public.site_treasury_loan_transactions e ON e.site_id=loan.site_id AND e.loan_id=loan.id AND e.id=loan.id
      WHERE loan.site_id=$1 AND s.organisation_id=$2 AND loan.id=$3
    `, values);
    if (!existing.rows.length) throw new TreasuryLoanError("TREASURY_LOAN_NO_BOOK", 409);
    if (!existing.rows[0].same) throw new TreasuryLoanError("TREASURY_CONFLICT", 409);
    res.sendStatus(204);
  }));

  app.get(`${path}/:loanId/transactions`, auth, handle(async (req, res, {siteId, org}) => {
    const loanId = uuid.parse(req.params.loanId);
    const {offset} = historyQuery.parse(req.query);
    const {rows} = await db.query(`
      SELECT COALESCE((SELECT json_agg(page ORDER BY "occurredAt" DESC,id) FROM (
        SELECT e.id,e.kind,e.account,e.principal::text,e.interest::text,(e.principal+e.interest)::text AS amount,
          e.occurred_at AS "occurredAt",COALESCE(e.reference,'') AS reference
        FROM public.site_treasury_loan_transactions e
        WHERE e.site_id=loan.site_id AND e.loan_id=loan.id
        ORDER BY e.occurred_at DESC,e.id LIMIT $4 OFFSET $5
      ) page),'[]') AS entries
      ${loanScope}
    `, [siteId, org, loanId, treasuryPageSize + 1, offset]);
    if (!rows.length) throw new TreasuryLoanError("TREASURY_LOAN_NOT_FOUND", 404);
    const entries = rows[0].entries;
    res.json({entries: entries.slice(0, treasuryPageSize), hasMore: entries.length > treasuryPageSize});
  }));

  app.put(`${path}/:loanId/transactions/:id`, auth, handle(async (req, res, {siteId, org, actor}) => {
    const loanId = uuid.parse(req.params.loanId);
    const id = uuid.parse(req.params.id);
    const input = treasuryLoanTransactionInput.parse(req.body);
    checkOccurrence(input.occurredAt);
    const {kind, account, principal, occurredAt, reference} = input;
    const interest = input.kind === "loan_repayment" ? input.interest : "0";

    const status = await transaction(async tx => {
      // Serialise writes for the same loan before checking the balance and idempotency.
      const loan = await tx.query(`SELECT loan.id ${loanScope} FOR UPDATE OF loan`, [siteId, org, loanId]);
      if (!loan.rows.length) throw new TreasuryLoanError("TREASURY_LOAN_NOT_FOUND", 404);
      const values = [siteId, loanId, id, kind, account, principal, interest, occurredAt, reference || null, actor];
      const existing = await tx.query(`
        SELECT (loan_id=$2 AND kind=$4 AND account=$5 AND principal=$6 AND interest=$7 AND occurred_at=$8
          AND reference IS NOT DISTINCT FROM $9::varchar AND created_by=$10) AS same
        FROM public.site_treasury_loan_transactions WHERE site_id=$1 AND id=$3
      `, values);
      if (existing.rows.length) {
        if (!existing.rows[0].same) throw new TreasuryLoanError("TREASURY_CONFLICT", 409);
        return 204;
      }

      if (kind === "loan_repayment") {
        const balance = await tx.query(`
          WITH events AS (
            SELECT occurred_at, CASE WHEN kind='loan_receipt' THEN principal ELSE -principal END AS change
            FROM public.site_treasury_loan_transactions WHERE site_id=$1 AND loan_id=$2
            UNION ALL SELECT $3::timestamptz, -($4::numeric)
          ), running AS (
            SELECT sum(sum(change)) OVER (ORDER BY occurred_at) AS balance
            FROM events GROUP BY occurred_at
          )
          SELECT min(balance)>=0 AS valid FROM running
        `, [siteId, loanId, occurredAt, principal]);
        if (!balance.rows[0].valid) throw new TreasuryLoanError("TREASURY_LOAN_EXCESS", 409);
      }

      const inserted = await tx.query(`
        INSERT INTO public.site_treasury_loan_transactions(site_id,loan_id,id,kind,account,principal,interest,occurred_at,reference,created_by)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT (site_id,id) DO NOTHING RETURNING id
      `, values);
      if (!inserted.rows.length) throw new TreasuryLoanError("TREASURY_CONFLICT", 409);
      return 201;
    });
    res.sendStatus(status);
  }));
}

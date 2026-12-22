import type { PoolClient } from "pg";
import { z } from "zod";
import { reportingDateRange, reportingDateString, shiftReportingDate } from "./reporting-date";

export const ledgerFilters = z.object({
  from: z.string().date().optional(),
  to: z.string().date().optional(),
  siteId: z.coerce.number().int().positive().optional(),
  method: z.string().trim().max(50).optional(),
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).max(2_147_483_647).default(1),
  format: z.enum(["json", "csv"]).default("json"),
  lang: z.enum(["fr", "en", "pt"]).default("fr"),
});

export const pageSize = 50;

export function ledgerPeriod(filters: Pick<z.infer<typeof ledgerFilters>, "from" | "to">, timeZone: string, now = new Date()) {
  const to = filters.to ?? reportingDateString(now, timeZone);
  const from = filters.from ?? `${to.slice(0, 7)}-01`;
  return { from, to, timeZone };
}

export function ledgerQuery(
  siteIds: number[], employeeUserId: string | null,
  { from, to, timeZone }: ReturnType<typeof ledgerPeriod>,
  { method, search }: Pick<z.infer<typeof ledgerFilters>, "method" | "search">,
) {
  // payments.date stores UTC in a timestamp without time zone. Keep its index usable.
  const { start } = reportingDateRange(from, from, timeZone);
  const next = shiftReportingDate(to, 1);
  const until = reportingDateRange(next, next, timeZone).start;
  const params: unknown[] = [siteIds, start.toISOString(), until.toISOString()];
  const clauses = ["o.site_id = ANY($1::int[])", "p.date >= $2::timestamp", "p.date < $3::timestamp"];
  if (employeeUserId !== null) clauses.push(`e.user_id = $${params.push(employeeUserId)}`);
  if (method) clauses.push(`p.method = $${params.push(method)}`);
  if (search) {
    const value = `$${params.push(`%${search}%`)}`;
    clauses.push(`(c.name ILIKE ${value} OR c.phone ILIKE ${value} OR o.order_reference ILIKE ${value}
      OR o."orderNumber"::text ILIKE ${value} OR COALESCE(p.reference, '') ILIKE ${value})`);
  }
  // Match dashboard revenue. A credit applied to a cancelled order must be
  // excluded only once, under cancellations. Pending cancellation still counts.
  const sql = `WITH numbered_orders AS (
    SELECT o.*, ROW_NUMBER() OVER (PARTITION BY o.site_id ORDER BY o.created_at, o.id) AS "orderNumber"
    FROM orders o WHERE o.site_id = ANY($1::int[])
  ), filtered AS (
    SELECT p.id, p.order_id AS "orderId", p.amount, p.method, p.reference, p.date AT TIME ZONE 'UTC' AS date,
           ((p.is_advance IS TRUE OR p.method='Client Credit') AND p.date=o.entry_date AND
             (o.intake->>'entryDayOnly' IS NOT NULL OR
              (o.intake->>'timeZone' IS NULL AND p.date::time='00:00:00'))) AS "dateOnly",
           o.site_id AS "siteId", o.payment_status AS "paymentStatus",
           CASE WHEN o.status = 'cancelled' THEN 'cancelled'
                WHEN p.method = 'Client Credit' THEN 'credit'
                ELSE 'revenue' END AS "revenueCategory",
           o."orderNumber" AS "legacyOrderNumber",
           COALESCE(o.order_reference, o."orderNumber"::text) AS "orderNumber",
           c.name AS "customerName", c.phone AS "customerPhone",
           e.name AS "employeeName", s.name AS "siteName"
    FROM payments p
    JOIN numbered_orders o ON o.id = p.order_id
    JOIN customers c ON c.id = o.customer_id
    JOIN sites s ON s.id = o.site_id
    LEFT JOIN employees e ON e.id = p.collected_by_employee_id
    WHERE ${clauses.join(" AND ")}
  )`;
  return { sql, params };
}

// One statement gives the page and every aggregate the same database snapshot.
export function ledgerPage({ sql, params }: ReturnType<typeof ledgerQuery>, page: number) {
  return {
    text: `${sql}, methods AS (
      SELECT method, SUM(amount) AS amount, COUNT(*) AS count,
             SUM(amount) FILTER (WHERE "revenueCategory" = 'revenue') AS revenue,
             SUM(amount) FILTER (WHERE "revenueCategory" = 'cancelled') AS cancelled_amount,
             COUNT(*) FILTER (WHERE "revenueCategory" = 'cancelled') AS cancelled_count,
             SUM(amount) FILTER (WHERE "revenueCategory" = 'credit') AS credit_amount,
             COUNT(*) FILTER (WHERE "revenueCategory" = 'credit') AS credit_count
      FROM filtered GROUP BY method
    ), visible AS (
      SELECT * FROM filtered ORDER BY date DESC, id DESC LIMIT ${pageSize} OFFSET $${params.length + 1}
    )
    SELECT COALESCE((SELECT json_agg(to_jsonb(v) || jsonb_build_object('amount', v.amount::text)
                                    ORDER BY v.date DESC, v.id DESC) FROM visible v), '[]') AS payments,
           json_build_object('amount', COALESCE(SUM(amount), 0), 'count', COALESCE(SUM(count), 0),
                             'revenue', COALESCE(SUM(revenue), 0),
                             'cancelledAmount', COALESCE(SUM(cancelled_amount), 0),
                             'cancelledCount', COALESCE(SUM(cancelled_count), 0),
                             'creditAmount', COALESCE(SUM(credit_amount), 0),
                             'creditCount', COALESCE(SUM(credit_count), 0),
                             'byMethod', COALESCE(json_object_agg(method, amount), '{}')) AS totals
    FROM methods`,
    values: [...params, (page - 1) * pageSize],
  };
}

const labels = {
  fr: {
    headers: ["Date", "Commande", "Client", "Site", "Mode de paiement", "Référence de transaction", "Statut actuel", "Employé", "Montant", "Traitement du paiement", "Chiffre d’affaires"],
    cancelled: "Commande annulée", credit: "Avoir client", revenue: "Inclus dans le chiffre d’affaires",
    paid: "Payé", partial: "Partiel", unpaid: "Impayé", cash: "Espèces", bank: "Virement bancaire",
  },
  en: {
    headers: ["Date", "Order", "Customer", "Site", "Payment Method", "Transaction Reference", "Current status", "Employee", "Amount", "Payment treatment", "Revenue"],
    cancelled: "Cancelled order", credit: "Customer credit", revenue: "Included in revenue",
    paid: "Paid", partial: "Partial", unpaid: "Unpaid", cash: "Cash", bank: "Bank transfer",
  },
  pt: {
    headers: ["Data", "Pedido", "Cliente", "Local", "Método de pagamento", "Referência da transação", "Estado atual", "Funcionário", "Valor", "Tratamento do pagamento", "Faturação"],
    cancelled: "Pedido cancelado", credit: "Crédito do cliente", revenue: "Incluído na faturação",
    paid: "Pago", partial: "Parcial", unpaid: "Não pago", cash: "Numerário", bank: "Transferência bancária",
  },
};

function csvLine(values: unknown[]) {
  return values.map(value => {
    const cell = String(value ?? "");
    const prefix = /^\s*[=+@-]|^[\t\r\n]/.test(cell) ? "'" : "";
    return `"${prefix}${cell.replaceAll('"', '""')}"`;
  }).join(",") + "\r\n";
}

// Stream a single read-only snapshot, even if new payments arrive mid-download.
export async function* ledgerCsv(
  client: Pick<PoolClient, "query">, { sql, params }: ReturnType<typeof ledgerQuery>,
  timeZone: string, lang: keyof typeof labels,
) {
  const t = labels[lang];
  await client.query("BEGIN READ ONLY");
  try {
    await client.query(`DECLARE ledger_export NO SCROLL CURSOR FOR ${sql}
      SELECT *, to_char(date AT TIME ZONE $${params.length + 1}, CASE WHEN "dateOnly" THEN 'YYYY-MM-DD' ELSE 'YYYY-MM-DD HH24:MI:SS' END) AS local_date
      FROM filtered ORDER BY date DESC, id DESC`, [...params, timeZone]);
    yield "\uFEFF" + csvLine([`${t.headers[0]} (${timeZone})`, ...t.headers.slice(1)]);
    while (true) {
      const { rows } = await client.query("FETCH FORWARD 500 FROM ledger_export");
      yield rows.map(p => csvLine([
        p.local_date, p.orderNumber, p.customerName, p.siteName,
        p.method === "Cash" ? t.cash : p.method === "Bank Transfer" ? t.bank : p.method === "Client Credit" ? t.credit : p.method,
        p.reference, p.paymentStatus === "paid" ? t.paid : p.paymentStatus === "partial" ? t.partial : t.unpaid,
        p.employeeName, p.amount,
        p.revenueCategory === "cancelled" ? t.cancelled : p.revenueCategory === "credit" ? t.credit : t.revenue,
        p.revenueCategory === "revenue" ? p.amount : 0,
      ])).join("");
      if (rows.length < 500) break;
    }
  } finally {
    // ROLLBACK also closes the cursor on client disconnect. This transaction never writes.
    await client.query("ROLLBACK");
  }
}

import { z } from "zod";
import { businessFlows, type TreasuryTransaction, type TreasuryDb } from "./site-treasury";
import { reportingDateString } from "./reporting-date";
import {
  planInput,
  monthKey,
  daysIn,
  activity,
  defaultSettings,
  type FinancialPlan,
  type CashDay,
  type Category,
} from "@shared/financial-plan";
import type { MarginOrder } from "@shared/production-margins";

const period = z.object({ month: monthKey.optional() }).strict();
// Use the same receipt sources as Treasury, even before the first book is opened.
// Accounting days are local to the site. A linked start-up cost is not a recurring expense.
const flows = `WITH book AS (
 SELECT $1::integer AS site_id, (($3::date)::timestamp AT TIME ZONE $4) AT TIME ZONE 'UTC' AS cutoff
), ${businessFlows},
month_flows AS (
 SELECT source,source_id,signed,extract(day from (occurred_at AT TIME ZONE 'UTC') AT TIME ZONE $4)::int AS day
 FROM business WHERE occurred_at < (($3::date + interval '1 month') AT TIME ZONE $4) AT TIME ZONE 'UTC'
 AND occurred_at <= now() AT TIME ZONE 'UTC'
), receipts AS (
 SELECT day,coalesce(sum(signed) FILTER(WHERE source='order_payment'),0) AS orders,
 coalesce(sum(signed) FILTER(WHERE source='membership_payment'),0) AS members,
 coalesce(sum(signed) FILTER(WHERE source='overpayment'),0) AS advances
 FROM month_flows WHERE source <> 'expense' GROUP BY day
), expenses AS (
 SELECT e.category, sum(-m.signed) AS amount FROM month_flows m
 JOIN expenditures e ON m.source='expense' AND e.id=m.source_id AND e.site_id=$1
 WHERE NOT EXISTS(SELECT 1 FROM site_investment_costs i WHERE i.site_id=$1 AND i.expense_id=e.id)
 GROUP BY e.category
)
SELECT (SELECT json_agg(r ORDER BY day) FROM receipts r) AS cash,
 (SELECT json_agg(e ORDER BY amount DESC,category) FROM expenses e) AS categories`;

// Compare the same local calendar days, even for a 31-day month after February.
// Only count recorded electricity expenses, never cycle estimates or initial equipment.
const energySql = `WITH span AS (
 SELECT ($2::date - interval '1 month')::date AS prev, $2::date AS first
), bills AS (
 SELECT ((e.date AT TIME ZONE 'UTC') AT TIME ZONE $3)::date AS day,e.amount
 FROM expenditures e CROSS JOIN span
 WHERE e.site_id=$1 AND e.date >= (prev::timestamp AT TIME ZONE $3) AT TIME ZONE 'UTC'
 AND e.date < ((first+$4::int)::timestamp AT TIME ZONE $3) AT TIME ZONE 'UTC'
 AND e.date <= now() AT TIME ZONE 'UTC'
 AND lower(trim(e.category)) IN ('electricity','electricite','électricité','eletricidade','energia elétrica')
 AND NOT EXISTS (SELECT 1 FROM site_investment_costs i WHERE i.site_id=$1 AND i.expense_id=e.id)
)
SELECT coalesce(sum(amount) FILTER(WHERE day>=first),0)::float8 AS current,
 coalesce(sum(amount) FILTER(WHERE day < prev+$4::int),0)::float8 AS previous
 FROM bills CROSS JOIN span`;

type Options = {
  transaction: TreasuryTransaction;
  site: number;
  org: number;
  zone: string;
  actor: string;
  canEdit: boolean;
  query: unknown;
  write: boolean;
  body: unknown;
  orders: (db: TreasuryDb, month: string) => Promise<MarginOrder[]>;
};

type Result = { error: 400 | 403 | 409; data?: never } | { data: FinancialPlan | { ok: true }; error?: never };
export async function financialPlanRequest(opt: Options): Promise<Result> {
  const { site, org, zone, canEdit } = opt;
  if (opt.write && !canEdit) return { error: 403 };
  const input = opt.write ? planInput.safeParse(opt.body) : null;
  const args = period.safeParse(opt.query);
  if (!args.success || (input && (!input.success || args.data.month))) return { error: 400 };
  const update = input?.success ? input.data : null;
  if (update && update.site !== site) return { error: 403 };
  const today = reportingDateString(new Date(), zone);
  const month = update?.month ?? args.data.month ?? today.slice(0, 7);
  return opt.transaction<Result>(async (db) => {
    await db.query(
      update
        ? "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ"
        : "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY",
      [],
    );
    if (
      !(await db.query("SELECT id FROM sites WHERE id=$1 AND organisation_id=$2 AND is_active=true", [site, org])).rows
        .length
    )
      return { error: 403 };
    const [saved] = (
      await db.query(
        "SELECT revision,settings FROM financial_plan_events WHERE site_id=$1 AND month_key=$2 ORDER BY revision DESC LIMIT 1",
        [site, month],
      )
    ).rows;
    const revision = saved?.revision ?? 0;
    if (update) {
      if (update.revision !== revision) return { error: 409 };
      // The unique revision also rejects simultaneous writes in the outer route.
      await db.query(
        "INSERT INTO financial_plan_events(site_id,month_key,revision,actor,settings) VALUES ($1,$2,$3,$4,$5::jsonb)",
        [site, month, revision + 1, opt.actor, JSON.stringify(update.settings)],
      );
      return { data: { ok: true } };
    }
    const orders = month > today.slice(0, 7) ? [] : await opt.orders(db, month);
    const [data] = (await db.query(flows, [site, org, month + "-01", zone])).rows;
    const stats = activity(month, today, orders, (data.cash ?? []) as CashDay[]);
    const previous = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5) - 2, 1)).toISOString().slice(0, 7);
    const days = Math.min(stats.elapsed, daysIn(previous));
    const [energy] = days ? (await db.query(energySql, [site, month + "-01", zone, days])).rows : [];
    return {
      data: {
        site,
        month,
        today,
        canEdit,
        revision,
        settings: saved?.settings ?? defaultSettings(month),
        activity: stats,
        energy: energy ? { current: energy.current, previous: energy.previous, days } : undefined,
        categories: (data.categories ?? []) as Category[],
      },
    };
  });
}

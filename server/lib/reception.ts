import type { Pool } from "pg";
import type { ReceptionOverview } from "../../shared/reception";
import { reportingDateRange, reportingDateString } from "./reporting-date";

// The queue is shared by the branch. Only the signed-in agent's actions
// contribute to "My day". No employee record is created by this read.
export async function getReception(
  pool: Pick<Pool, "query">, siteId: number, actor: string, timeZone: string,
  paymentsAllowed: boolean, now = new Date(),
): Promise<ReceptionOverview> {
  const today = reportingDateString(now, timeZone);
  const { start, end } = reportingDateRange(today, today, timeZone);
  const { rows: [row] } = await pool.query(`
    WITH branch AS (
      SELECT id, customer_id, status, pickup_date, total_amount, created_by_employee_id,
             created_at, delivered_at, order_reference,
             row_number() OVER (ORDER BY created_at, id) AS classic
      FROM orders WHERE site_id = $1
    ), agents AS (
      SELECT id FROM employees WHERE site_id = $1 AND auth_user_id = $2
    ), queue AS (
      SELECT * FROM branch WHERE status = 'ready' ORDER BY pickup_date NULLS LAST, id LIMIT 4
    ), quantities AS (
      SELECT i.order_id, sum(i.quantity) FILTER (WHERE s.unit <> 'kg') AS pieces,
             sum(i.quantity) FILTER (WHERE s.unit = 'kg') AS kg
      FROM order_items i JOIN queue q ON q.id = i.order_id JOIN services s ON s.id = i.service_id
      GROUP BY i.order_id
    ), balances AS (
      SELECT p.order_id, sum(p.amount) AS paid FROM payments p JOIN queue q ON q.id = p.order_id
      WHERE $6::boolean GROUP BY p.order_id
    )
    SELECT
      count(*) FILTER (WHERE status = 'ready')::int AS ready,
      count(*) FILTER (WHERE status NOT IN ('delivered','cancelled','cancellation_requested')
                         AND pickup_date < $4::timestamp)::int AS late,
      count(*) FILTER (WHERE status NOT IN ('cancelled','cancellation_requested')
        AND created_by_employee_id IN (SELECT id FROM agents)
        AND created_at >= $4::timestamp AND created_at < $5::timestamp)::int AS deposits,
      count(*) FILTER (WHERE status = 'delivered'
        AND delivered_at >= $4::timestamp AND delivered_at < $5::timestamp
        AND id IN (SELECT order_id FROM employee_activities WHERE site_id = $1
          AND actor_user_id = $2 AND action_type = 'order_delivered'
          AND action_date >= $4::timestamp AND action_date < $5::timestamp))::int AS withdrawals,
      CASE WHEN $6 THEN (
        SELECT coalesce(sum(p.amount),0)::text FROM payments p JOIN branch b ON b.id = p.order_id
        WHERE b.status <> 'cancelled' AND p.method <> 'Client Credit'
          AND p.collected_by_employee_id IN (SELECT id FROM agents)
          AND p.date >= $4::timestamp AND p.date < $5::timestamp
      ) END AS receipts,
      (SELECT coalesce(json_agg(json_build_object(
        'id', q.id, 'reference', coalesce(q.order_reference, q.classic::text), 'legacyOrderNumber', q.classic,
        'customer', c.name, 'pickupDay', to_char(q.pickup_date AT TIME ZONE 'UTC' AT TIME ZONE $3::text,'YYYY-MM-DD'),
        'pieces', coalesce(i.pieces,0)::text, 'kg', coalesce(i.kg,0)::text,
        'balance', CASE WHEN $6 THEN greatest(0,q.total_amount - coalesce(p.paid,0))::text END
      ) ORDER BY q.pickup_date NULLS LAST,q.id), '[]'::json)
      FROM queue q JOIN customers c ON c.id = q.customer_id
      LEFT JOIN quantities i ON i.order_id = q.id LEFT JOIN balances p ON p.order_id = q.id) AS queue
    FROM branch
  `, [siteId, actor, timeZone, start.toISOString(), new Date(+end + 1).toISOString(), paymentsAllowed]);
  return { ...row, siteId, timeZone, today, dayStart: start.getTime() };
}

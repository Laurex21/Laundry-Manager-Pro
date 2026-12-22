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
      SELECT id, customer_id, status, pickup_date, intake->>'pickupTime' AS pickup_time, total_amount, created_by_employee_id,
             created_at, delivered_at, order_reference,
             row_number() OVER (ORDER BY created_at, id) AS classic
      FROM orders WHERE site_id = $1
    ), agents AS (
      SELECT id FROM employees WHERE site_id = $1 AND auth_user_id = $2
    ), queue AS (
      SELECT * FROM branch WHERE status = 'ready' ORDER BY pickup_date NULLS LAST, pickup_time NULLS LAST, id LIMIT 4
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
        'customer', c.name, 'pickupTime', q.pickup_time, 'pickupDay',
        CASE WHEN q.pickup_date::time='00:00:00' THEN to_char(q.pickup_date,'YYYY-MM-DD')
             ELSE to_char(q.pickup_date AT TIME ZONE 'UTC' AT TIME ZONE $3::text,'YYYY-MM-DD') END,
        'pieces', coalesce(i.pieces,0)::text, 'kg', coalesce(i.kg,0)::text,
        'balance', CASE WHEN $6 THEN greatest(0,q.total_amount - coalesce(p.paid,0))::text END
      ) ORDER BY q.pickup_date NULLS LAST,q.pickup_time NULLS LAST,q.id), '[]'::json)
      FROM queue q JOIN customers c ON c.id = q.customer_id
      LEFT JOIN quantities i ON i.order_id = q.id LEFT JOIN balances p ON p.order_id = q.id) AS queue
    FROM branch
  `, [siteId, actor, timeZone, start.toISOString(), new Date(+end + 1).toISOString(), paymentsAllowed]);
  return { ...row, siteId, timeZone, today, dayStart: start.getTime() };
}

// Never ship the branch's full customer and order directories to the search box.
// The two result sets have independent caps, just like the expanded UI.
export async function searchReception(pool: Pick<Pool, "query">, site: number, query: string, contacts: boolean) {
  const text = query.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim().replace(/^#/, "");
  const reference = text.replace(/[\s-]/g, "");
  const phone = contacts && /^[+()\d .-]+$/.test(text) ? text.replace(/\D/g, "") : "";
  const person = `strpos(lower(regexp_replace(normalize(c.name, NFD), '[\u0300-\u036f]', '', 'g')), $2) > 0
    OR ($3::text <> '' AND strpos(regexp_replace(c.phone,'[^0-9]','','g'),$3)>0)`;
  const args = [site, text, phone.length >= 3 ? phone : ""];
  const [orders, customers] = await Promise.all([
    pool.query(`
      WITH ranked AS (
        SELECT id,customer_id,status,created_at,order_reference,
          lower(regexp_replace(order_reference,'[[:space:]-]','','g')) ref,
          row_number() OVER (ORDER BY created_at,id)::int classic
        FROM orders WHERE site_id=$1
      )
      SELECT o.id, o.status, o.order_reference AS "orderReference", o.classic AS "legacyOrderNumber",
        c.name, count(*) OVER()::int AS total
      FROM ranked o LEFT JOIN customers c ON c.id=o.customer_id
      WHERE ($4::text<>'' AND (strpos(o.ref,$4)>0 OR strpos(o.classic::text,$4)>0)) OR ${person}
      ORDER BY CASE WHEN o.ref=$4 OR o.classic::text=$4 THEN 0 WHEN o.status='ready' THEN 1 ELSE 2 END,
        o.created_at DESC,o.id DESC LIMIT 50
    `, [...args, reference]),
    contacts ? pool.query(`
      SELECT c.id, c.name, c.phone, count(*) OVER()::int AS total FROM customers c
      WHERE c.site_id=$1 AND (${person}) ORDER BY c.created_at DESC,c.id DESC LIMIT 50
    `, args) : { rows: [] },
  ]);
  return {
    orderCount: orders.rows[0]?.total ?? 0,
    customerCount: customers.rows[0]?.total ?? 0,
    orders: orders.rows.map(({ total, name, ...item }) => ({ ...item, siteId:site, customer:{name} })),
    customers: customers.rows.map(({ total, ...item }) => item),
  };
}

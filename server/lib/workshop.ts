import type { Pool, PoolClient } from "pg";
import type { z } from "zod";
import { acceptsLoad, compatibleMachine, type assignmentSchema, type WorkshopBoard, type WorkshopOrder } from "../../shared/workshop";

const loadStages = ["received","pending","processing","stain_treatment","sorting","washing","drying"];
const ongoing = [...loadStages,"ironing","packaging"];
// An old manual "drying" entry is not evidence that a wash just finished.
// The last status event must correspond to this order's completed wash.
export const waitingForDryerSql = `CASE WHEN o.status='drying' THEN EXISTS (
  SELECT 1 FROM production_cycle_orders p JOIN production_cycles pc ON p.cycle_id=pc.id
  WHERE p.order_id=o.id AND pc.site_id=o.site_id AND pc.stage='washing' AND pc.status='completed'
    AND 'Completed production cycle #' || pc.id::text = (
      SELECT h.notes FROM order_status_history h WHERE h.order_id=o.id
      ORDER BY h.changed_at DESC,h.id DESC LIMIT 1
    )
) ELSE false END`;
const inRework = `EXISTS (SELECT 1 FROM garment_items g WHERE g.order_id=o.id
  AND g.returned_for_treatment AND g.resolved_at IS NULL)`;

export async function workshopRows(pool: Pick<Pool,"query">, site: number, actor: string, team: boolean, canAssign: boolean): Promise<WorkshopBoard> {
  const staff = team ? await pool.query<WorkshopBoard["employees"][number]>(
    `SELECT id,name,coalesce(auth_user_id=$2,false) mine FROM employees
     WHERE site_id=$1 AND status='active' ORDER BY name, id`, [site,actor]) : { rows: [] };
  // Number all agency orders before restricting the queue. Project only production fields.
  const {rows} = await pool.query<WorkshopOrder>(`
    WITH ranked AS (
      SELECT id,row_number() OVER (ORDER BY created_at,id)::int AS classic FROM orders WHERE site_id=$1
    ), open_orders AS (
      SELECT o.* FROM orders o WHERE site_id=$1 AND status=ANY($2::text[])
    ), totals AS (
      SELECT i.order_id, sum(i.quantity) FILTER (WHERE s.unit='kg') kg,
        sum(i.quantity) FILTER (WHERE s.unit IS DISTINCT FROM 'kg') pieces
      FROM order_items i JOIN open_orders o ON o.id=i.order_id LEFT JOIN services s ON s.id=i.service_id
      GROUP BY i.order_id
    ), garments AS (
      SELECT g.order_id, sum(g.quantity)::int AS total,
        sum(g.quality_checked_quantity)::int AS checked, sum(g.handed_over_quantity)::int AS handed,
        (sum(g.quantity) FILTER(WHERE g.returned_for_treatment AND g.resolved_at IS NULL))::int AS flagged
      FROM garment_items g JOIN open_orders o ON o.id=g.order_id GROUP BY g.order_id
    ), active AS (
      SELECT p.order_id, pc.id FROM production_cycle_orders p JOIN production_cycles pc ON pc.id=p.cycle_id
      WHERE pc.site_id=$1 AND pc.status IN ('preparing','running')
    )
    SELECT o.id, o.site_id AS "siteId",o.status,r.classic AS "legacyOrderNumber",
      o.order_reference AS "orderReference",coalesce(c.name,'') name,
      o.pickup_date AS "pickupDate",jsonb_strip_nulls(jsonb_build_object(
        'pickupTime',o.intake->'pickupTime','timeZone',o.intake->'timeZone')) AS intake,
      coalesce(o.intake->'lines' @> '[{"express":true}]',false) AS express,
      coalesce(lines.kg,t.kg,0)::text kg, coalesce(lines.pieces,t.pieces,0)::text pieces,
      ${waitingForDryerSql} AS "waitingForDryer",a.id AS "cycleId",
      o.requires_garment_verification AS "requiresGarmentVerification",
      coalesce(g.total,0) AS "garmentCount", coalesce(g.checked,0) AS "qualityCount",
      coalesce(g.handed,0) AS "handoverCount", coalesce(g.flagged,0) AS "reworkCount",
      coalesce(g.flagged,0)>0 AS rework,
      ${team ? 'e.id AS "employeeId", w.id AS version' : 'null AS "employeeId", null AS version'}
    FROM open_orders o JOIN ranked r ON r.id=o.id
    LEFT JOIN customers c ON c.id=o.customer_id
    LEFT JOIN garments g ON g.order_id=o.id
    LEFT JOIN totals t ON t.order_id=o.id LEFT JOIN active a ON a.order_id=o.id
    LEFT JOIN LATERAL (
      SELECT sum(CASE WHEN x.unit='kg' THEN x.quantity ELSE 0 END) kg,
             sum(CASE WHEN x.unit='kg' THEN 0 ELSE x.quantity END) pieces
      FROM jsonb_to_recordset(CASE WHEN jsonb_typeof(o.intake->'lines')='array'
        THEN o.intake->'lines' ELSE '[]'::jsonb END) x(unit text, quantity numeric)
    ) lines ON true
    ${team ? `LEFT JOIN LATERAL (SELECT id,employee_id FROM workshop_assignments
      WHERE site_id=$1 AND order_id=o.id ORDER BY id DESC LIMIT 1) w ON true
      LEFT JOIN employees e ON e.id=w.employee_id AND e.site_id=o.site_id AND e.status='active'` : ''}
    ORDER BY o.pickup_date NULLS LAST,o.id`, [site,[...ongoing,"ready"]]);
  return {orders:rows,employees:staff.rows,canAssign};
}

export class AssignmentConflict extends Error {}
export async function assignOrders(pool: Pool, actor: string, input: z.infer<typeof assignmentSchema>) {
  const client = await pool.connect();
  const {siteId,employeeId,orders} = input;
  try {
    await client.query("BEGIN");
    if (employeeId !== null) {
      const employee = await client.query("SELECT id FROM employees WHERE id=$1 AND site_id=$2 AND status='active' FOR SHARE",[employeeId,siteId]);
      if (!employee.rowCount) throw new AssignmentConflict();
    }
    const ids = orders.map(o=>o.id);
    const locked = await client.query(`SELECT id FROM orders WHERE site_id=$1 AND id=ANY($2::int[])
      AND status=ANY($3::text[]) ORDER BY id FOR UPDATE`,[siteId,ids,ongoing]);
    if (locked.rows.length !== ids.length) throw new AssignmentConflict();
    // New statement after the lock so a concurrent supervisor's change is visible.
    const latest = await client.query(`SELECT DISTINCT ON (order_id) order_id,id,employee_id
      FROM workshop_assignments WHERE site_id=$1 AND order_id=ANY($2::int[]) ORDER BY order_id,id DESC`,[siteId,ids]);
    const changes = orders.filter(o=>{
      const last=latest.rows.find(row=>row.order_id===o.id);
      if ((last?.id ?? null)!==o.version) throw new AssignmentConflict();
      return (last?.employee_id ?? null)!==employeeId;
    });
    if (changes.length) await client.query(`INSERT INTO workshop_assignments (site_id,order_id,employee_id,actor_user_id)
      SELECT $1,x,$3,$4 FROM unnest($2::int[]) x`,[siteId,changes.map(o=>o.id),employeeId,actor]);
    await client.query("COMMIT");
    return {changed:changes.length};
  } catch(e) {
    await client.query("ROLLBACK");
    throw e;
  } finally { client.release(); }
}

export function machineAvailable(cycle: any) {
  return cycle.machine_status==="active" && cycle.machine_site===cycle.site_id
    && compatibleMachine(cycle.stage,cycle.machine_type) && Number(cycle.capacity_kg)>0
    && Number(cycle.live_capacity)>=Number(cycle.capacity_kg);
}

export async function cycleCandidates(pool: Pool, sites: number[]) {
  const {rows}=await pool.query(`WITH ranked AS (
    SELECT id,site_id,customer_id,status,order_reference,
      row_number() OVER (PARTITION BY site_id ORDER BY created_at,id)::int classic
    FROM orders WHERE site_id=ANY($1::int[]))
    SELECT o.id,o.site_id AS "siteId",o.status,o.order_reference AS "orderReference",
      o.classic AS "legacyOrderNumber",json_build_object('name',c.name) AS customer,
      ${waitingForDryerSql} AS "waitingForDryer"
    FROM ranked o JOIN customers c ON c.id=o.customer_id
    WHERE o.status=ANY($2::text[]) AND NOT ${inRework}
      AND NOT EXISTS (SELECT 1 FROM production_cycle_orders p JOIN production_cycles pc ON pc.id=p.cycle_id
        WHERE p.order_id=o.id AND pc.status IN ('preparing','running'))
    ORDER BY o.id DESC`,[sites,loadStages]);
  return rows.filter(o=>acceptsLoad("washing",o.status,false)||acceptsLoad("drying",o.status,o.waitingForDryer));
}

// Call with the cycle and machine locked. Re-read the orders under lock before starting.
export async function validLoad(client: PoolClient, cycle: any, orderId?: number) {
  if (!machineAvailable(cycle)) return false;
  const {rows} = await client.query(`SELECT o.id,o.site_id,o.status,${waitingForDryerSql} AS waiting,
    ${inRework} AS rework, p.weight_kg
    FROM orders o LEFT JOIN production_cycle_orders p ON p.order_id=o.id AND p.cycle_id=$1
    WHERE CASE WHEN $2::int IS NULL THEN p.id IS NOT NULL ELSE o.id=$2 END
    ORDER BY o.id FOR UPDATE OF o`,[cycle.id,orderId??null]);
  if (!rows.length || rows.some(o=>o.site_id!==cycle.site_id || o.rework ||
    !acceptsLoad(cycle.stage,o.status,o.waiting))) return false;
  if (orderId != null) return true;
  const grams = rows.reduce((total,o)=>total+Math.round(Number(o.weight_kg)*1000),0);
  return rows.every(o=>Number(o.weight_kg)>0) && grams===Math.round(Number(cycle.total_weight_kg)*1000)
    && grams<=Math.round(Number(cycle.capacity_kg)*1000);
}

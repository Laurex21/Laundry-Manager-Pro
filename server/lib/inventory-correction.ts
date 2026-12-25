import { z } from "zod";
import { unitCorrection, units } from "../../shared/inventory-units";
import { pool } from "../db";

const snapshot = z.string().regex(/^-?\d{1,8}(?:\.\d{1,6})?$/);
const approval = z.object({
  confirm: z.literal(true),
  unit: z.enum(units),
  applyDelta: z.boolean(),
  reason: z.string().trim().min(8).max(1000),
  expectedStock: snapshot,
  expectedQuantity: snapshot,
  expectedCost: snapshot,
  expectedUnit: z.enum(units),
}).strict();

export async function correctLegacyUnit(req: any, siteId: number) {
  const id = z.coerce.number().int().positive().max(2147483647).safeParse(req.params.id);
  const request = approval.safeParse(req.body);
  if (!id.success || !request.success) return { status: 400, message: "Invalid unit approval" };
  const data = request.data;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    async function reject(status: number, message: string) {
      await client.query("ROLLBACK");
      return { status, message };
    }
    // Verify ownership again inside the same transaction as the stock update.
    const { rows: [owner] } = await client.query(
      `SELECT o.owner_id, COALESCE(NULLIF(trim(concat_ws(' ',u.first_name,u.last_name)),''),o.owner_id) AS name
       FROM organisations o JOIN users u ON u.id=o.owner_id
       WHERE o.id=$1 AND o.owner_id=$2 FOR SHARE OF o`, [req.organisationId, req.userId],
    );
    if (!owner) return await reject(403, "Owner approval required");
    const { rows: [m] } = await client.query(
      `SELECT im.quantity, im.unit_cost, im.stock_unit, im.input_unit, im.input_quantity,
              p.id, p.unit, p.current_quantity
       FROM inventory_movements im
       JOIN inventory_products p ON p.id=im.product_id AND p.site_id=im.site_id AND p.organisation_id=im.organisation_id
       WHERE im.id=$1 AND im.site_id=$2 AND im.organisation_id=$3 FOR UPDATE OF p, im`,
      [id.data, siteId, req.organisationId],
    );
    if (!m) return await reject(404, "Movement not found");
    if (m.stock_unit != null || m.input_quantity != null || m.input_unit != null ||
        m.unit !== data.expectedUnit || +m.quantity !== +data.expectedQuantity ||
        +m.unit_cost !== +data.expectedCost || +m.current_quantity !== +data.expectedStock) {
      return await reject(409, "Review the movement and current stock again");
    }
    const change = unitCorrection(m.quantity, data.unit, m.unit, m.current_quantity);
    if (!change) return await reject(400, "Incompatible unit or invalid precision");
    if (data.applyDelta && !change.validBalance) return await reject(409, "Invalid stock balance");
    const after = data.applyDelta ? change.after : m.current_quantity;
    const saved = await client.query(
      `INSERT INTO inventory_unit_corrections
        (movement_id, input_unit, stock_unit, corrected_quantity, stock_before, stock_after,
         apply_delta, reason, approved_by, approver_name, approved_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,clock_timestamp())
       ON CONFLICT (movement_id) DO NOTHING RETURNING movement_id`,
      [id.data, data.unit, m.unit, change.quantity, m.current_quantity, after,
        data.applyDelta, data.reason, owner.owner_id, owner.name],
    );
    if (!saved.rowCount) return await reject(409, "Unit already confirmed");
    if (data.applyDelta && change.delta !== 0) {
      await client.query("UPDATE inventory_products SET current_quantity=$2, updated_at=now() WHERE id=$1", [m.id, after]);
    }
    await client.query("COMMIT");
    return { status: 201, movementId: id.data, currentQuantity: String(after) };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

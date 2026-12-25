import { pool } from "../server/db";
import { ensureAuthSchema } from "../server/replit_integrations/auth/replitAuth";
import { readFile } from "node:fs/promises";

async function runReviewedMigration(path: URL): Promise<void> {
  const sql = await readFile(path, "utf8");
  await pool.query(sql);
}

async function main() {
  await ensureAuthSchema();
  await runReviewedMigration(new URL("../migrations/20260912_platform_admin_mfa.sql", import.meta.url));
  await runReviewedMigration(new URL("../migrations/20260916_order_drafts.sql", import.meta.url));
  await runReviewedMigration(new URL("../migrations/20260916_garment_textile_reserve.sql", import.meta.url));
  await runReviewedMigration(new URL("../migrations/20260919_attendance_reliability.sql", import.meta.url));
  await runReviewedMigration(new URL("../migrations/20260922_quality_management_register.sql", import.meta.url));
  await runReviewedMigration(new URL("../migrations/20260922_inventory_consumption.sql", import.meta.url));
  await runReviewedMigration(new URL("../migrations/20261008_pawapay_sandbox_checkouts.sql", import.meta.url));
  await runReviewedMigration(new URL("../migrations/20261019_garment_order_checks.sql", import.meta.url));
  await runReviewedMigration(new URL("../migrations/20261025_order_references.sql", import.meta.url));
  await runReviewedMigration(new URL("../migrations/20261027-marketing-attribution.sql", import.meta.url));
  await runReviewedMigration(new URL("../migrations/20261101_sales_referrals.sql", import.meta.url));
  await runReviewedMigration(new URL("../migrations/20261101_sales_portal.sql", import.meta.url));
  await runReviewedMigration(new URL("../migrations/20261104_ambassador_user_access.sql", import.meta.url));
  await runReviewedMigration(new URL("../migrations/20261118_platform_contacts.sql", import.meta.url));
  await runReviewedMigration(new URL("../migrations/20261119_platform_contact_deliveries.sql", import.meta.url));
  await runReviewedMigration(new URL("../migrations/20261221_order_intake.sql", import.meta.url));
  await runReviewedMigration(new URL("../migrations/20261223_stock_workspace.sql", import.meta.url));
  await runReviewedMigration(new URL("../migrations/20261225_inventory_units.sql", import.meta.url));
  await runReviewedMigration(new URL("../migrations/20261226_inventory_unit_corrections.sql", import.meta.url));
  console.log("Reviewed application migrations completed.");
}

main()
  .then(() => pool.end())
  .catch(async (error) => {
    console.error("Reviewed application migrations failed:", error);
    await pool.end();
    process.exit(1);
  });

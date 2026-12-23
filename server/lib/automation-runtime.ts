import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "../../shared/schema";
import { pool } from "../db";
import { shopAlerts } from "./agency-alerts";
import { saasOrganisationAccessEnabled } from "./saas-runtime";
import { runAutomationBatch } from "./automation-worker";

export async function checkAgencies() {
  const client = await pool.connect();
  let discard = false;
  try {
    const database = drizzle(client, { schema });
    return await runAutomationBatch(client, {
      saas: saasOrganisationAccessEnabled,
      storefront: process.env.XPRESSPRO_STOREFRONT_ENABLED === "true",
      shop: (site, org) => shopAlerts(database, site, org, true),
    });
  } catch (error) {
    discard = true;
    throw error;
  } finally {
    client.release(discard);
  }
}

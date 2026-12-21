import { inArray, sql } from "drizzle-orm";
import { orders } from "@shared/schema";
import type { db } from "../db";

// Rank the complete site history first. Filtering by status, customer or period
// before row_number would change a ticket's number between screens.
export function siteOrderRanks(database: Pick<typeof db, "select">, siteIds: number[]) {
  return database.select({
    id: orders.id,
    legacyOrderNumber: sql<number>`(row_number() over (
      partition by ${orders.siteId} order by ${orders.createdAt}, ${orders.id}
    ))::int`.as("site_number"),
  }).from(orders).where(inArray(orders.siteId, siteIds)).as("site_ranks");
}

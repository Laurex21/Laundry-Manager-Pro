import { siteOrderRanks } from "./site-order-numbers";
import { and, asc, desc, eq, inArray, gte, lte, notInArray } from "drizzle-orm";
import type { db } from "../db";
import { orders, sites, storefrontRequests as requests } from "../../shared/schema";
import type { AgencyFeed, AgencyAlert } from "../../shared/agency-alerts";
import { reportingDateRange, reportingDateString } from "./reporting-date";

export async function readAgencyAlerts(database: typeof db, siteId: number, organisationId: number,
  storefront: boolean, timeZone: string, now = new Date()): Promise<AgencyFeed> {
  const today = reportingDateString(now, timeZone);
  const { start, end } = reportingDateRange(today, today, timeZone);
  const pending=shopAlerts(database,siteId,organisationId,storefront);
  const ranks = siteOrderRanks(database, [siteId]);
  const due = database.select({ id: orders.id, reference: orders.orderReference, legacyOrderNumber: ranks.legacyOrderNumber }).from(orders)
    .innerJoin(ranks, eq(ranks.id, orders.id))
    .innerJoin(sites, eq(sites.id, orders.siteId)).where(and(eq(sites.organisationId, organisationId),
      eq(sites.id, siteId), eq(sites.isActive, true), notInArray(orders.status, ["ready", "delivered", "cancelled"]),
      gte(orders.pickupDate, start), lte(orders.pickupDate, end))).orderBy(asc(orders.id));
  const [items, orderRows] = await Promise.all([pending, due]);
  for (const row of orderRows) items.push({ kind: "pickup", key: `pickup/${row.id}/${today}`,
    reference: row.reference ?? String(row.legacyOrderNumber), legacyOrderNumber: row.legacyOrderNumber, href: `/orders/${row.id}` });
  return { siteId, storefront, items };
}

export async function shopAlerts(database:Pick<typeof db, "select">,siteId:number,organisationId:number,storefront:boolean) {
  const shopRows = storefront ? await database.select({
    id: requests.id, reference: requests.reference, status: requests.status, version: requests.version, createdAt: requests.createdAt,
  }).from(requests).where(and(eq(requests.siteId, siteId), eq(requests.organisationId, organisationId),
    inArray(requests.status, ["submitted", "ready_to_convert"]))).orderBy(desc(requests.createdAt), asc(requests.id)) : [];
  const items: AgencyAlert[] = shopRows.map(row => ({
    kind: row.status === "submitted" ? "request" : "quote",
    key: `shop/${row.id}/${row.status}/${row.version}`, reference: row.reference,
    triggeredAt: row.createdAt.toISOString(), href: `/boutique?site=${siteId}&demande=${row.id}`,
  }));
 return items
}

import { and, asc, desc, eq, inArray, gte, lte, notInArray } from "drizzle-orm";
import type { db } from "../db";
import { orders, sites, storefrontRequests as requests } from "../../shared/schema";
import type { AgencyFeed, AgencyAlert } from "../../shared/agency-alerts";
import { reportingDateRange, reportingDateString } from "./reporting-date";

export async function readAgencyAlerts(database: typeof db, siteId: number, organisationId: number,
  storefront: boolean, timeZone: string, now = new Date()): Promise<AgencyFeed> {
  const today = reportingDateString(now, timeZone);
  const { start, end } = reportingDateRange(today, today, timeZone);
  const pending = storefront ? database.select({
    id: requests.id, reference: requests.reference, status: requests.status, version: requests.version,
  }).from(requests).where(and(eq(requests.siteId, siteId), eq(requests.organisationId, organisationId),
    inArray(requests.status, ["submitted", "ready_to_convert"]))).orderBy(desc(requests.createdAt), asc(requests.id)) : [];
  const due = database.select({ id: orders.id, reference: orders.orderReference }).from(orders)
    .innerJoin(sites, eq(sites.id, orders.siteId)).where(and(eq(sites.organisationId, organisationId),
      eq(sites.id, siteId), eq(sites.isActive, true), notInArray(orders.status, ["ready", "delivered", "cancelled"]),
      gte(orders.pickupDate, start), lte(orders.pickupDate, end))).orderBy(asc(orders.id));
  const [shopRows, orderRows] = await Promise.all([pending, due]);
  const items: AgencyAlert[] = shopRows.map(row => ({
    kind: row.status === "submitted" ? "request" : "quote",
    key: `shop/${row.id}/${row.status}/${row.version}`, reference: row.reference,
    href: `/boutique?site=${siteId}&demande=${row.id}`,
  }));
  for (const row of orderRows) items.push({ kind: "pickup", key: `pickup/${row.id}/${today}`,
    reference: row.reference ?? `#${row.id}`, href: `/orders/${row.id}` });
  return { siteId, storefront, items };
}

import { and, eq, inArray } from "drizzle-orm";
import { employees, siteMembers, users } from "@shared/schema";
import { db } from "../db";

type Event = { status: string; changedBy?: string|null; notes?: string|null };
type Review = {
  siteId?: number|null; cancellationRequestedBy?: string|null; cancellationReviewedBy?: string|null;
  statusHistory?: Event[];
};
const cancellationEvent = (event:Event) => event.status === "cancellation_requested" ||
  event.status === "cancelled" || event.notes?.startsWith("Cancellation rejected:");

// The creator of the order, the requester and the reviewer can be three different people.
// Resolve each account within the managed site, including former employees with a staff record.
export async function cancellationActors<T extends Review>(orders: T[], managed: number[]) {
  const sites = new Set(managed);
  const ids = new Set<string>();
  for (const order of orders) {
    if (!order.siteId || !sites.has(order.siteId)) continue;
    if (order.cancellationRequestedBy) ids.add(order.cancellationRequestedBy);
    if (order.cancellationReviewedBy) ids.add(order.cancellationReviewedBy);
    for (const event of order.statusHistory ?? [])
      if (cancellationEvent(event) && event.changedBy) ids.add(event.changedBy);
  }
  if (!ids.size) return orders;
  const userIds = [...ids];
  const [staff, members] = await Promise.all([
    db.select({site:employees.siteId, id:employees.authUserId, name:employees.name}).from(employees)
      .where(and(inArray(employees.siteId,managed),inArray(employees.authUserId,userIds))),
    db.select({site:siteMembers.siteId, id:users.id, first:users.firstName, last:users.lastName})
      .from(siteMembers).innerJoin(users,eq(siteMembers.userId,users.id))
      .where(and(inArray(siteMembers.siteId,managed),inArray(siteMembers.userId,userIds))),
  ]);
  const names = new Map<string,string>();
  for (const row of members) {
    const name = [row.first,row.last].filter(Boolean).join(" ").trim();
    if (name) names.set(row.site+":"+row.id,name);
  }
  for (const row of staff) {
    const name = row.name.trim();
    // Old employee records sometimes have an email or phone number as their default name.
    if (name && name !== "Employee" && !name.includes("@") && !/^[+\d ().-]+$/.test(name))
      names.set(row.site+":"+row.id,name);
  }
  return orders.map(order=>{
    if (!order.siteId || !sites.has(order.siteId)) return order;
    const name = (id?:string|null) => id ? names.get(order.siteId+":"+id) : undefined;
    const lastRequest = order.statusHistory?.filter(e=>e.status==="cancellation_requested").at(-1);
    return {...order,
      cancellationRequesterName:name(order.cancellationRequestedBy || lastRequest?.changedBy),
      cancellationReviewerName:name(order.cancellationReviewedBy),
      statusHistory:order.statusHistory?.map(e=>cancellationEvent(e) ? {...e, actorName:name(e.changedBy)} : e),
    };
  });
}

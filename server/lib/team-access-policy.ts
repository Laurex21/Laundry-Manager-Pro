import { permits, profileSchema, type TeamModule, type TeamProfile } from "../../shared/team-access";

type Membership = { siteId: number; role: string; accessProfile: TeamProfile | null };
export function selectedTeamSite(members: Membership[], current: number | null) {
  if (!members.some(m => m.role === "custom")) return undefined;
  return members.find(m => m.siteId === current) ?? [...members].sort((a,b) => a.siteId - b.siteId)[0];
}

export function teamSessionRoute(method: string, path: string) {
  if (method === "GET") return ["/api/auth/user", "/api/legal/current", "/api/legal/status"].includes(path);
  return method === "POST" && (["/api/auth/logout", "/api/auth/switch-site", "/api/legal/accept"].includes(path)
    || /^\/api\/invitations\/accept\/[a-f0-9]{64}$/.test(path));
}

const reads: [RegExp, TeamModule][] = [
  [/^\/api\/orders\/agency-alerts$/, "orders"],
  [/^\/api\/orders(?:\/\d+(?:\/(?:status-history|subscriber-receipt))?)?$/, "orders"],
  [/^\/api\/order-drafts\/current$/, "orders"],
  [/^\/api\/customers(?:\/\d+)?$/, "customers"],
  [/^\/api\/payments\/ledger$|^\/api\/(?:orders\/\d+\/payments|customers\/\d+\/credit)$/, "payments"],
  [/^\/api\/reports(?:\/(?:performance|business-evolution|garment-controls))?$/, "reports"],
  [/^\/api\/expenditures$/, "expenses"], [/^\/api\/services$/, "services"],
  [/^\/api\/machines$/, "machines"], [/^\/api\/(?:employees|attendance\/today)$/, "employees"],
];
const writes: [string, RegExp, TeamModule][] = [
  ["POST", /^\/api\/orders$/, "orders"], ["PATCH", /^\/api\/orders\/\d+\/(?:status|deliver)$/, "orders"],
  ["PUT", /^\/api\/order-drafts\/current$/, "orders"], ["DELETE", /^\/api\/order-drafts\/current$/, "orders"],
  ["POST", /^\/api\/customers$/, "customers"], ["PATCH", /^\/api\/customers\/\d+$/, "customers"],
  ["POST", /^\/api\/payments$/, "payments"], ["POST", /^\/api\/expenditures$/, "expenses"],
  ["PATCH", /^\/api\/expenditures\/\d+$/, "expenses"], ["POST", /^\/api\/machines$/, "machines"],
  ["PATCH", /^\/api\/machines\/\d+$/, "machines"], ["POST", /^\/api\/employees$/, "employees"],
  ["PATCH", /^\/api\/employees\/\d+$/, "employees"],
];

export function customTeamRoute(profile: unknown, method: string, path: string, body: any) {
  const parsed = profileSchema.safeParse(profile);
  if (!parsed.success) return false;
  const allowed = (module: TeamModule, write = false) => permits(parsed.data, module, write);
  if (method === "GET") {
    if (path === "/api/settings") return true; // Shared business preferences for currency and receipt rendering.
    if (/^\/api\/customers\/\d+\/orders$/.test(path)) return allowed("customers") && allowed("orders");
    return reads.some(([route, module]) => route.test(path) && allowed(module));
  }
  if (method === "POST" && path === "/api/receipt-snapshots") return allowed("orders") && (body?.kind !== "payment" || allowed("payments"));
  if (path === "/api/orders" || /^\/api\/orders\/\d+\/status$/.test(path)) {
    const advance = Number(String(body?.advancePayment ?? 0).replace(",", "."));
    const setsPaymentStatus = body?.paymentStatus !== undefined && (method === "PATCH" || body.paymentStatus !== "unpaid");
    if ((advance > 0 || setsPaymentStatus) && !allowed("payments", true)) return false;
    if ((body?.machineId || body?.machineUsages?.length) && !allowed("machines", true)) return false;
  }
  return writes.some(([verb, route, module]) => method === verb && route.test(path) && allowed(module, true));
}

// An order includes the customer and staff records. Only the names are needed
// to identify them on an order or receipt when directory access is disabled.
export function projectTeamOrder(order: any, profile: TeamProfile) {
  const employee = (entry: any) => entry && { id: entry.id, name: entry.name };
  return {
    ...order,
    customer: permits(profile, "customers") ? order.customer : order.customer && { id: order.customer.id, name: order.customer.name },
    createdByEmployee: employee(order.createdByEmployee),
    payments: permits(profile, "payments") ? order.payments?.map((p: any) => ({ ...p, collectedByEmployee: employee(p.collectedByEmployee) })) : [],
    paymentsRestricted: !permits(profile, "payments"),
    corrections: [],
  };
}

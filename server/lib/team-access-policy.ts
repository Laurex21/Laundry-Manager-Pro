import { orderActions, permits, profileSchema, type TeamModule, type TeamProfile } from "../../shared/team-access";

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
  [/^\/api\/workshop$/, "orders"],
  [/^\/api\/(?:analytics\/dashboard|stats)$/, "dashboard"],
  [/^\/api\/analytics\/(?:kpis|decision-cockpit|advanced|credit-summary|customer-behavior|storage-occupancy|waste|production-delays|performance-score)$/, "analytics"],
  [/^\/api\/pilotage\/(?:overview|today)$/, "pilotage"],
  [/^\/api\/customer-follow-ups(?:\/\d+)?$|^\/api\/analytics\/customer-follow-up-summary$/, "customerFollowUps"],
  [/^\/api\/inventory\/(?:products|planning|summary|movements|consumption-breakdown)$/, "inventory"],
  [/^\/api\/garment-returns(?:\/summary|\/\d+\/events)?$/, "qualityOperations"],
  [/^\/api\/daily-site-reports$/, "dailyReports"],
  [/^\/api\/subscription-plans(?:\/\d+)?$|^\/api\/subscriptions\/dashboard(?:\/export)?$|^\/api\/customer-subscription-summaries$/, "memberships"],
  [/^\/api\/storefront\/admin\/(?:current|requests(?:\/[a-f0-9-]{36})?)$/, "storefront"],
  [/^\/api\/orders\/agency-alerts$/, "orders"],
  [/^\/api\/orders(?:\/\d+(?:\/(?:status-history|subscriber-receipt))?)?$/, "orders"],
  [/^\/api\/order-drafts\/current$/, "orders"],
  [/^\/api\/customers(?:\/\d+)?$/, "customers"],
  [/^\/api\/payments\/ledger$|^\/api\/(?:orders\/\d+\/payments|customers\/\d+\/credit)$/, "payments"],
  [/^\/api\/reports(?:\/(?:performance|business-evolution|garment-controls))?$/, "reports"],
  [/^\/api\/expenditures$/, "expenses"], [/^\/api\/services$/, "services"],
  [/^\/api\/(?:machines|production-cycles)$/, "machines"], [/^\/api\/(?:employees|attendance\/today)$/, "employees"],
];
const writes: [string, RegExp, TeamModule][] = [
  ["POST", /^\/api\/garment-returns\/\d+\/(?:decision|transition)$/, "qualityOperations"],
  ["POST", /^\/api\/orders\/\d+\/garment-returns$/, "qualityOperations"],
  ["PATCH", /^\/api\/subscriptions\/\d+\/status$/, "memberships"],
  ["POST", /^\/api\/subscriptions\/\d+\/card\/regenerate$/, "memberships"],
  ["POST", /^\/api\/customer-follow-ups\/\d+\/events$/, "customerFollowUps"],
  ["POST", /^\/api\/inventory\/products(?:\/\d+\/(?:status|movements))?$/, "inventory"],
  ["PATCH", /^\/api\/inventory\/products\/\d+$/, "inventory"],
  ["POST", /^\/api\/daily-site-reports\/(?:draft|\d+\/(?:submit|comments|acknowledge))$/, "dailyReports"],
  ["PATCH", /^\/api\/daily-site-reports\/\d+$/, "dailyReports"],
  ["PUT", /^\/api\/storefront\/admin\/current$/, "storefront"],
  ["POST", /^\/api\/storefront\/admin\/requests\/[a-f0-9-]{36}\/(?:disposition|review|convert)$/, "storefront"],
  ["POST", /^\/api\/services$/, "services"],
  ["PATCH", /^\/api\/services\/\d+$/, "services"],
  ["DELETE", /^\/api\/services\/\d+$/, "services"],
  ["POST", /^\/api\/employees\/\d+\/attendance(?:\/(?:check-in|check-out))?$/, "employees"],
  ["PATCH", /^\/api\/employees\/\d+\/attendance\/\d+$/, "employees"],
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
  if (/^\/api\/reports\/cash-control\/\d+$/.test(path)) {
    return method === "GET" ? allowed("cashControl") : method === "POST" &&
      allowed("cashControl",true) && ["open","submit"].includes(body?.action);
  }
  if (/^\/api\/production-cycles\/\d+\/dosing$/.test(path)) {
    return allowed("machines") && allowed("inventory") &&
      (method === "GET" || (method === "POST" && allowed("inventory", true) && body?.kind === "submit"));
  }
  if (/^\/api\/inventory\/purchases\/\d+(?:\/photos\/\d+)?$/.test(path)) {
    if (method === "GET") return allowed("inventory") && allowed("purchases");
    return method === "POST" && allowed("inventory",true) && allowed("purchases",true)
      && ["supplier","category","product","submit","receive"].includes(body?.action?.kind) && !body.action.payment;
  }
  if (method === "POST" && /^\/api\/orders\/\d+\/request-cancellation$/.test(path))
    return orderActions(parsed.data).requestCancellation;
  if (method === "POST" && /^\/api\/orders\/\d+\/whatsapp$/.test(path))
    return allowed("orders") && (body?.action === "contactCustomer" || body?.action === "sendInvoice")
      && orderActions(parsed.data)[body.action as "contactCustomer"|"sendInvoice"];
  if (path === "/api/automations") return method==="GET"&&(allowed("orders")||allowed("customerFollowUps"));
  if (path === "/api/notifications" && (method === "GET" || method === "POST")) {
    // The route also checks the exact source module, site and event before any write.
    return allowed("orders",method === "POST") || allowed("customerFollowUps",method === "POST");
  }
  if (path === "/api/transport-rates") return method === "GET"
    ? allowed("services") || allowed("orders") : method === "PUT" && allowed("services", true);
  if (method === "GET") {
    if (path === "/api/reception") return allowed("dashboard") && allowed("orders");
    if (path === "/api/settings") return true; // Shared business preferences for currency and receipt rendering.
    if (/^\/api\/customers\/\d+\/(?:subscription(?:\/(?:status|active|card))?|loyalty(?:\/card)?)$/.test(path)) {
      return allowed("memberships") && allowed("customers");
    }
    if (/^\/api\/orders\/\d+\/garment-returns$/.test(path)) return allowed("qualityOperations") && allowed("orders");
    if (/^\/api\/subscriptions\/\d+\/(?:history|card(?:\/download)?)$/.test(path)) return allowed("memberships");
    if (/^\/api\/subscriptions\/\d+\/payments\/\d+\/receipt$/.test(path)) return allowed("memberships") && allowed("payments");
    if (/^\/api\/customers\/\d+\/orders$/.test(path)) return allowed("customers") && allowed("orders");
    return reads.some(([route, module]) => route.test(path) && allowed(module));
  }
  if (method === "POST" && /^\/api\/storefront\/admin\/requests\/[a-f0-9-]{36}\/convert$/.test(path)) {
    return allowed("storefront", true) && allowed("orders", true) && allowed("customers", true);
  }
  if (method === "POST" && /^\/api\/(?:customers\/\d+\/subscription|subscriptions\/\d+\/(?:renew|payments))$/.test(path)) {
    return allowed("memberships", true) && allowed("payments", true);
  }
  if (method === "POST" && (path === "/api/subscriptions/calculate-coverage" || path === "/api/subscriptions/apply-to-order")) {
    return allowed("memberships", true) && allowed("orders", true);
  }
  if (method === "POST" && path === "/api/receipt-snapshots") return allowed("orders") && (body?.kind !== "payment" || allowed("payments"));
  if (path === "/api/orders" || /^\/api\/orders\/\d+\/status$/.test(path)) {
    if (body?.intake?.subscriptionId && !allowed("memberships", true)) return false;
    if (Number(String(body?.intake?.credit || 0).replace(",", ".")) > 0 && !allowed("payments", true)) return false;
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
    intake: !order.intake || permits(profile, "customers") ? order.intake : { ...order.intake, note: "", trips: order.intake.trips.map((t:any)=>({...t,address:"",memo:"",driver:""})) },
    hasComplaint: permits(profile, "qualityOperations") ? order.hasComplaint : undefined,
    hasMembership: permits(profile, "memberships") ? order.hasMembership : undefined,
    paidToDate: permits(profile, "payments") ? order.paidToDate : undefined,
    paymentsRestricted: !permits(profile, "payments"),
    corrections: [],
  };
}

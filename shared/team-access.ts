import { z } from "zod";

export const teamModuleGroups = [
  ["dashboard", "orders", "storefront", "customers", "customerFollowUps", "memberships", "payments"],
  ["services", "machines", "employees", "inventory", "purchases", "qualityOperations", "dailyReports"],
  ["pilotage", "reports", "analytics", "expenses", "cashControl"],
] as const;
export const teamModules = teamModuleGroups.flat();
export const teamModulePaths: Partial<Record<TeamModule, string>> = {
  purchases: "/inventory",
  storefront: "/boutique",
  customerFollowUps: "/customer-follow-ups",
  memberships: "/membership-plans",
  qualityOperations: "/quality-operations",
  dailyReports: "/daily-reports",
  cashControl: "/pilotage?view=treasury&section=cash",
};
export const teamModuleLabels: Partial<Record<TeamModule, string>> = {
  customerFollowUps: "customer_follow_up",
  memberships: "subscription_plans",
  qualityOperations: "quality_operations",
  dailyReports: "daily_reports",
};
export type TeamModule = typeof teamModules[number];
export type AccessLevel = "none" | "read" | "write";
const level = z.enum(["none", "read", "write"]);
const readOnly = z.enum(["none", "read"]);
export const readOnlyTeamModules: readonly TeamModule[] = ["dashboard", "pilotage", "reports", "analytics"];
export const noOrderActions = { requestCancellation:false, contactCustomer:false, sendInvoice:false };
export type OrderAction = keyof typeof noOrderActions;
export const profileSchema = z.object({
  actions: z.object({
    requestCancellation:z.boolean(), contactCustomer:z.boolean(), sendInvoice:z.boolean(),
  }).strict().optional(),
  title: z.string().trim().min(1).max(60),
  permissions: z.object({
    orders: level.optional(), customers: level.optional(), payments: level.optional(), expenses: level.optional(),
    services: level.optional(), reports: readOnly.optional(), machines: level.optional(), employees: level.optional(),
    dashboard: readOnly.optional(), storefront: level.optional(), customerFollowUps: level.optional(),
    memberships: level.optional(), inventory: level.optional(), purchases: level.optional(), qualityOperations: level.optional(),
    cashControl: level.optional(), dailyReports: level.optional(), pilotage: readOnly.optional(), analytics: readOnly.optional(),
  }).strict(),
}).strict().refine(({permissions:p}) => !p.purchases || p.purchases==="none" || p.inventory==="write" || (p.inventory==="read" && p.purchases==="read"), {
  message:"Purchases require corresponding stock access",path:["permissions","inventory"]
}).refine(({ actions:a, permissions:p }) =>
  (!a?.requestCancellation || !!p.orders && p.orders !== "none") &&
  (!a?.contactCustomer || !!p.customers && p.customers !== "none") &&
  (!a?.sendInvoice || [p.orders,p.customers,p.payments].every(level=>level==="read" || level==="write")),
  {message:"Missing module access for selected actions",path:["actions"]}
).refine(({ permissions: p }) => p.payments !== "write" || p.orders === "read" || p.orders === "write", {
  message: "Recording payments requires order access", path: ["permissions", "orders"],
}).refine(({ permissions: p }) => p.orders !== "write" || ((p.customers === "read" || p.customers === "write") && (p.services === "read" || p.services === "write")), {
  message: "Creating orders requires customer and catalogue access", path: ["permissions", "orders"],
}).refine(({ permissions: p }) => p.qualityOperations !== "write" || p.orders === "read" || p.orders === "write", {
  message: "Managing quality cases requires order access", path: ["permissions", "orders"],
}).refine(({ permissions: p }) => p.memberships !== "write" || p.customers === "read" || p.customers === "write", {
  message: "Managing customer subscriptions requires customer access", path: ["permissions", "customers"],
});
export type TeamProfile = z.infer<typeof profileSchema>;
export type TeamAssignment = { role: "operator" | "manager" | "custom"; accessProfile?: TeamProfile | null };
export const teamAssignment = z.discriminatedUnion("role", [
  z.object({ role: z.literal("operator"), accessProfile: z.null().optional() }),
  z.object({ role: z.literal("manager"), accessProfile: z.null().optional() }),
  z.object({ role: z.literal("custom"), accessProfile: profileSchema }),
]);

export function permits(profile: TeamProfile | null | undefined, module: TeamModule, write = false) {
  const granted = profile?.permissions[module];
  return granted === "write" || (!write && granted === "read");
}

// Existing profiles could already prepare a combined invoice and WhatsApp message.
// No existing custom profile is granted cancellation by this fallback.
export function orderActions(profile?: TeamProfile|null) {
  if (!profile) return noOrderActions;
  const orders = permits(profile,"orders");
  const customers = permits(profile,"customers");
  const financial = customers && orders && permits(profile,"payments");
  return {
    requestCancellation: orders && profile.actions?.requestCancellation === true,
    contactCustomer: customers && (profile.actions?.contactCustomer ?? financial),
    sendInvoice: financial && (profile.actions?.sendInvoice ?? true),
  };
}

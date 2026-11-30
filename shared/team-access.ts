import { z } from "zod";

export const teamModules = ["orders", "customers", "payments", "expenses", "services", "machines", "employees", "reports"] as const;
export type TeamModule = typeof teamModules[number];
export type AccessLevel = "none" | "read" | "write";
const level = z.enum(["none", "read", "write"]);
export const profileSchema = z.object({
  title: z.string().trim().min(1).max(60),
  permissions: z.object({
    orders: level.optional(), customers: level.optional(), payments: level.optional(), expenses: level.optional(),
    services: z.enum(["none", "read"]).optional(), reports: z.enum(["none", "read"]).optional(), machines: level.optional(), employees: level.optional(),
  }).strict(),
}).strict().refine(({ permissions: p }) => p.payments !== "write" || p.orders === "read" || p.orders === "write", {
  message: "Recording payments requires order access", path: ["permissions", "orders"],
}).refine(({ permissions: p }) => p.orders !== "write" || ((p.customers === "read" || p.customers === "write") && p.services === "read"), {
  message: "Creating orders requires customer and catalogue access", path: ["permissions", "orders"],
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

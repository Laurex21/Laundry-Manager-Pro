import { z } from "zod";

export type CycleStage = "washing" | "drying";
export function acceptsLoad(stage: CycleStage, status: string, waitingForDryer: boolean) {
  if (stage === "washing") return ["received", "pending", "processing", "sorting", "stain_treatment"].includes(status);
  return stage === "drying" && (status === "washing" || (status === "drying" && waitingForDryer));
}

export function compatibleMachine(stage: string, type: string) {
  return stage === "washing" ? type === "washer" : stage === "drying" ? type === "dryer" :
    stage === "ironing" && (type === "boiler_iron" || type === "press" || type === "other");
}
const id = z.number().int().positive().max(2147483647);
export const assignmentSchema = z.object({
  siteId: id,
  employeeId: id.nullable(),
  orders: z.array(z.object({ id, version: id.nullable() }).strict()).min(1).max(50)
    .refine(a => new Set(a.map(o => o.id)).size === a.length),
}).strict();

export type WorkshopOrder = {
  id: number; siteId: number; status: string; legacyOrderNumber: number; orderReference: string | null;
  name: string; waitingForDryer: boolean; cycleId: number | null; rework: boolean;
  pickupDate: string | null; intake: { pickupTime?: string; timeZone?: string } | null;
  kg: string; pieces: string; express: boolean; employeeId: number | null; version: number | null;
};
export type WorkshopBoard = {
  orders: WorkshopOrder[];
  employees: { id: number; name: string; mine: boolean }[];
  canAssign: boolean;
};

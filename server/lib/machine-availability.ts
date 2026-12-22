import { sql } from "drizzle-orm";
import type { Machine } from "@shared/schema";
import type { db } from "../db";

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
export class MachineUnavailable extends Error {}

// Lock the machine before calling this check. Counters and usage must commit together.
export async function checkMachineUsage(tx: Transaction, machine: Machine, weight: string, minutes: number) {
  const kg=Number(weight);
  if(machine.status!=="active" || !Number.isFinite(kg) || kg<0 || kg>1_000_000 ||
      (Number(machine.capacityKg)>0 && kg>Number(machine.capacityKg)) ||
      !Number.isInteger(minutes) || minutes<0 || minutes>100_000) {
    throw new MachineUnavailable("Machine indisponible, charge ou durée incorrecte.");
  }
  const reserved = await tx.execute(sql`SELECT 1 FROM production_cycles WHERE machine_id=${machine.id}
    AND status IN ('preparing','running') LIMIT 1`);
  if(reserved.rows.length) throw new MachineUnavailable("Machine réservée pour un cycle.");
}

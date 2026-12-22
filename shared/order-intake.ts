import { z } from "zod";
import { Decimal } from "decimal.js";
import type { Service } from "./schema";

const amount = z.string().trim().regex(/^\d{1,11}(?:[.,]\d{1,6})?$/);
const rateMode = z.enum(["zone", "manual"]);
export const transportSchema = z.object({
  mode: rateMode,
  zones: z.array(z.object({
    name: z.string().trim().min(1).max(80), pickup: amount, delivery: amount,
  })).max(200),
}).refine(v => new Set(v.zones.map(z => z.name.toLowerCase())).size === v.zones.length);
export type TransportConfig = z.infer<typeof transportSchema>;
export const defaultTransport: TransportConfig = { mode: "manual", zones: [] };
export const tripSchema = z.object({
  mode: rateMode, zone: z.string().max(80), amount,
  day: z.iso.date().or(z.literal("")), address: z.string().trim().max(240),
  driver: z.string().trim().max(100), memo: z.string().trim().max(300),
});
export type Trip = z.infer<typeof tripSchema>;
export const intakeSchema = z.object({
  pickup: tripSchema.optional(), delivery: tripSchema.optional(), note: z.string().trim().max(500),
  subscriptionId: z.number().int().positive().optional(),
  credit: amount, expectedTotal: amount, expectedPricing: z.string().max(50000),
});
export type Intake = z.infer<typeof intakeSchema>;
export type MemberTerms = {
  remainingKg: string | number | null; remainingPieces: number | null; remainingOrders: number | null;
  serviceIds: number[];
  benefits: {
    pickupIncluded?: boolean | null; deliveryIncluded?: boolean | null; expressIncluded?: boolean | null;
    overagePricePerKg?: string | null; overagePricePerPiece?: string | null; discountPercentage?: string | null;
  };
};
const dec = (value?: string | number | null) => new Decimal(String(value || 0).replace(",", "."));
const money = (n: Decimal) => n.toDecimalPlaces(6).toFixed();
type Tariff = Pick<Service, "name"|"id"|"unit"|"price"|"minimumCharge"|"expressAvailable"|"expressSurcharge">;
export type Selection = { service: Tariff; quantity: string | number; express?: boolean };
export function linePrice({ service, quantity, express }: Selection) {
  const qty = dec(quantity);
  const raw = dec(service.price).times(qty);
  const base = Decimal.max(raw, service.unit === "kg" ? dec(service.minimumCharge) : 0);
  const fee = express && service.expressAvailable ? base.times(dec(service.expressSurcharge)).div(100) : dec(0);
  return { serviceId: service.id, name: service.name, unit: service.unit, price: service.price,
    quantity: qty.toFixed(), express: !!express, minimum: service.minimumCharge, surcharge: service.expressSurcharge,
    minimumApplied: raw.lt(base), base: money(base), fee: money(fee), total: money(base.plus(fee)) };
}

export function priceIntake(input: {
  items: Selection[]; garmentCount: number; lotCount?: number; member?: MemberTerms | null;
  pickup?: Trip; delivery?: Trip; rates: TransportConfig;
  discount?: string; discountPct?: number;
}) {
  const { member } = input;
  const benefits = member?.benefits;
  let kg = member?.remainingKg == null ? null : dec(member.remainingKg);
  let pieces = member?.remainingPieces ?? null;
  let gross = dec(0), extra = dec(0), kgUsed = dec(0), piecesUsed = 0;
  const lines = input.items.map(item => {
    const line = linePrice(item);
    const quantity = dec(line.quantity);
    const isKg = line.unit === "kg";
    const eligible = member?.serviceIds.includes(line.serviceId);
    const quota = isKg ? kg : pieces;
    const covered = eligible ? Decimal.min(quantity, quota ?? quantity) : dec(0);
    if (isKg) {
      kgUsed = kgUsed.plus(covered);
      if (kg !== null) kg = kg.minus(covered);
    } else {
      piecesUsed += covered.toNumber();
      if (pieces !== null) pieces -= covered.toNumber();
    }
    const overage = isKg ? benefits?.overagePricePerKg : benefits?.overagePricePerPiece;
    const extraQty = quantity.minus(covered);
    const baseDue = !eligible ? dec(line.base) : extraQty.isZero() ? dec(0) :
      extraQty.times(dec(overage ?? line.price)).plus(dec(line.base).minus(quantity.times(line.price)).clamp(0, Infinity));
    const due = baseDue.plus(benefits?.expressIncluded ? 0 : line.fee);
    extra = extra.plus(money(due));
    gross = gross.plus(line.total);
    return { ...line, covered: covered.toFixed(), due: money(due) };
  });
  // A mixed plan counts the registered inventory once, independently of its price.
  if (member?.remainingPieces != null && input.garmentCount > 0) {
    // Lot inventory is distinct from services sold by the piece. Manual
    // inventory without a lot can also describe those same billed pieces.
    piecesUsed = Math.min(Math.max(input.garmentCount, piecesUsed + (input.lotCount??0)), member.remainingPieces);
    pieces = member.remainingPieces - piecesUsed;
  }
  const laundry = dec(money(extra.times(dec(100).minus(dec(benefits?.discountPercentage))).div(100)));
  const discount = input.discountPct ? dec(money(laundry.times(input.discountPct).div(100))) : dec(input.discount);
  const trips = (["pickup","delivery"] as const).flatMap(kind => {
    const trip = input[kind];
    if (!trip) return [];
    const included = !!(kind === "pickup" ? benefits?.pickupIncluded : benefits?.deliveryIncluded);
    const rate = input.rates.zones.find(z => z.name === trip.zone);
    if (!included && trip.mode === "zone" && !rate) throw new Error("Zone indisponible");
    return [{ ...trip, kind, included, amount: included ? "0" : dec(trip.mode === "zone" ? rate![kind] : trip.amount).toFixed() }];
  });
  const transport = trips.reduce((sum,t) => sum.plus(t.amount), dec(0));
  return {
    lines, trips, gross: money(gross), laundry: money(laundry), benefit: money(gross.minus(laundry)),
    transport: money(transport), discount: money(discount), total: money(laundry.minus(discount).plus(transport)),
    coveredKg: kgUsed.toFixed(), coveredPieces: piecesUsed,
    remainingKg: kg?.toFixed() ?? null, remainingPieces: pieces,
    remainingOrders: member?.remainingOrders == null ? null : Math.max(0, member.remainingOrders - 1),
  };
}
export type IntakePrice = ReturnType<typeof priceIntake>;
export type IntakeSnapshot = Pick<IntakePrice, "lines"|"trips"|"laundry"|"benefit"> & {
  pickupTime?: string; timeZone?: string; entryDayOnly?: string;
  note: string; lots: (number | null)[]; member: boolean;
};
export function priceSignature(price: IntakePrice) {
  return JSON.stringify([price.lines, price.trips.map(t => [t.kind,t.included,t.amount]),price.laundry,
    price.discount,price.remainingKg,price.remainingPieces,price.remainingOrders]);
}

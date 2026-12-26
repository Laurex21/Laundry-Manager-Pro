import { z } from "zod";
import { Decimal } from "decimal.js";
import { units, type Unit } from "./inventory-units";
import { treasuryAccountInput, type TreasuryAccount } from "./site-treasury";

const id = z.number().int().positive().max(2147483647);
const value = z
  .number()
  .positive()
  .lt(1e8)
  .refine((n) => new Decimal(n).dp() <= 6);
const category = z.string().trim().max(80);
const item = { productId: id, unit: z.enum(units), quantity: value };
const revision = { id, revision: id };
const payment = z.strictObject({
  amount: z
    .number()
    .positive()
    .lt(1e8)
    .refine((n) => new Decimal(n).dp() <= 2),
  account: treasuryAccountInput.nullable(),
});
export const purchaseAction = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("supplier"),
    id: id.optional(),
    revision: id.optional(),
    name: z.string().trim().min(2).max(120),
    phone: z
      .string()
      .trim()
      .max(32)
      .regex(/^(?:[+0-9 ()-]{7,32})?$/),
    address: z.string().trim().max(160),
    rates: z.array(z.strictObject({ productId: id, price: value })).max(1000),
  }),
  z.strictObject({
    kind: z.literal("product"),
    name: z.string().trim().min(2).max(255),
    unit: z.enum(units),
    category,
    threshold: z.number().nonnegative().lt(1e8),
    price: value,
    supplierId: id.optional(),
    photo: z
      .string()
      .max(64000)
      .regex(/^\/9j\/[A-Za-z0-9+/=]+$/)
      .optional(),
  }),
  z.strictObject({ kind: z.literal("category"), previous: category.optional(), name: category.min(1) }),
  z.strictObject({
    kind: z.literal("submit"),
    supplierId: id,
    currency: z.string().regex(/^[A-Z]{3}$/),
    dueOn: z.iso.date(),
    creditDays: z.number().int().min(0).max(365),
    lines: z
      .array(z.strictObject({ ...item, price: value }))
      .min(1)
      .max(100),
  }),
  z.strictObject({ kind: z.literal("approve"), ...revision }),
  z.strictObject({ kind: z.literal("reject"), ...revision, reason: z.string().trim().min(5).max(500) }),
  z.strictObject({
    kind: z.literal("receive"),
    ...revision,
    lines: z
      .array(z.strictObject({ ...item, extraPrice: value.optional() }))
      .min(1)
      .max(100),
    payment: payment.optional(),
  }),
  z.strictObject({ kind: z.literal("pay"), ...revision, payment }),
]);
export type PurchaseAction = z.infer<typeof purchaseAction>;
export type Supplier = {
  id: number;
  name: string;
  address: string;
  phone: string;
  rates: Record<number, number>;
  revision: number;
};
export type OrderLine = { productId: number; name: string; unit: Unit; quantity: number; price: number };
export type ReceivedLine = OrderLine & { extra: boolean; inputUnit: Unit; inputQuantity: number; movementId: number };
export type PurchaseEvent = {
  id: number;
  kind: "submit" | "approve" | "reject" | "receive" | "pay";
  actor: string;
  createdAt: string;
  reason?: string;
  lines: ReceivedLine[];
  amount: number;
  paid: number;
  account?: TreasuryAccount;
  expenditureId?: number;
};
export type Purchase = {
  id: number;
  revision: number;
  supplierId: number;
  supplierName: string;
  currency: string;
  dueOn: string;
  creditDays: number;
  state: "pending" | "approved" | "rejected";
  lines: OrderLine[];
  events: PurchaseEvent[];
};
export type Purchases = {
  suppliers: Supplier[];
  categories: string[];
  photos: number[];
  orders: Purchase[];
  manage: boolean;
  owner: boolean;
  treasury: boolean;
};
export const reference = (id: number) => "BC-" + String(id).padStart(3, "0");
export const purchaseTotal = (lines: OrderLine[]) =>
  lines
    .reduce((sum, l) => sum.add(new Decimal(l.price).times(l.quantity).toDecimalPlaces(2)), new Decimal(0))
    .toNumber();
export function received(o: Purchase, id: number) {
  return o.events
    .reduce(
      (n, e) => e.lines.reduce((v, l) => (!l.extra && l.productId === id ? v.add(l.quantity) : v), n),
      new Decimal(0),
    )
    .toNumber();
}
export const remaining = (o: Purchase, l: OrderLine) =>
  new Decimal(l.quantity).minus(received(o, l.productId)).toNumber();
export const awaiting = (o: Purchase) => o.state === "approved" && o.lines.some((l) => remaining(o, l) > 0);
export const supplied = (o: Purchase) => o.events.reduce((n, e) => n.add(e.amount), new Decimal(0)).toNumber();
export const debt = (o: Purchase) =>
  o.events.reduce((n, e) => n.add(e.amount).minus(e.paid), new Decimal(0)).toNumber();
// Round the cumulative value per ordered line, never each fraction independently.
export function receiptValue(o: Purchase, lines: (OrderLine & { extra: boolean })[]) {
  return lines
    .reduce((v, l) => {
      const before = l.extra ? 0 : received(o, l.productId);
      return v
        .plus(new Decimal(before).plus(l.quantity).times(l.price).toDP(2))
        .minus(new Decimal(before).times(l.price).toDP(2));
    }, new Decimal(0))
    .toNumber();
}

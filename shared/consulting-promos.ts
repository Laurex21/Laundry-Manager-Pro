import { z } from "zod";
import { advisoryOffers, coachingPrice, coursePrice } from "./consulting-offers";

export const consultingPrices = { course: coursePrice, coaching: coachingPrice,
  consultation: advisoryOffers.consultation.price, launch: advisoryOffers.launch.price } as const;
export const consultingProductSchema = z.enum(["course", "coaching", "consultation", "launch"]);
export type PromoProduct = z.infer<typeof consultingProductSchema>;
export const consultingPromoCode = z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9_-]{2,31}$/,
  "Utilisez 3 à 32 lettres, chiffres, tirets ou traits de soulignement.");
export const createConsultingPromo = z.object({
  code: consultingPromoCode,
  kind: z.enum(["percentage", "fixed"]),
  value: z.number().int().positive().max(150000),
  products: z.array(consultingProductSchema).min(1).max(4),
  active: z.boolean(),
}).strict().superRefine((input, ctx) => {
  if (new Set(input.products).size !== input.products.length)
    ctx.addIssue({ code: "custom", path: ["products"], message: "Choisissez chaque offre une seule fois." });
  if (input.kind === "percentage" && input.value > 99)
    ctx.addIssue({ code: "custom", path: ["value"], message: "La réduction doit être comprise entre 1 et 99 %." });
  if (input.kind === "fixed" && input.products.some(product => input.value >= consultingPrices[product]))
    ctx.addIssue({ code: "custom", path: ["value"], message: "La réduction doit être inférieure au tarif de chaque offre choisie." });
});
export type ConsultingPromo = z.infer<typeof createConsultingPromo> & {
  id: string; version: number; created_at: string; updated_at: string;
};
export type ConsultingQuote = { code: string | null; originalAmount: number; discountAmount: number; totalAmount: number };
export const consultingCheckoutInput = z.object({
  promoCode: consultingPromoCode.optional(), expectedAmount: z.number().int().positive().optional(),
}).strict();

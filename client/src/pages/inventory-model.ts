import { stockForecast } from "@shared/decision-support";
import { useCurrency } from "@/hooks/use-currency";
import { useTranslation } from "react-i18next";

import { movementValue, type Unit } from "@shared/inventory-units";
export { units } from "@shared/inventory-units";
export type Product = {
  id: number;
  site_id: number;
  name: string;
  unit: Unit;
  current_quantity: string;
  reorder_level: string;
  unit_cost: string;
  is_active: boolean;
  category: string | null;
  lowStock: boolean;
  stockValue: string;
};
export type PlanRow = { id: number; pending?: number; consumed: number | null; historyDays: number };
export type Summary = {
  productCount: number;
  lowStockCount: number;
  stockValue: string;
  consumptionCostThisMonth: string;
};
export type Kind = "receipt" | "consumption" | "adjustment" | "loss";
export type Cycle = { id: number; siteId: number; stage: string; machineName: string };
export type Cost = {
  productId: number;
  productName: string;
  unit: Unit;
  productionCycleId: number | null;
  unknownUnit: boolean;
  cycleCostStatus: "completed" | "in_progress" | "unassigned";
  quantity: string;
  cost: string;
};
export type Movement = Pick<Cost, "productId" | "productName" | "unit" | "productionCycleId" | "quantity" | "unknownUnit"> & {
  id: number;
  correction?: {
    originalQuantity: string;
    stockBefore: string;
    stockAfter: string;
    applyDelta: boolean;
    approvedAt: string;
    approverName: string;
    reason: string;
  } | null;
  inputUnit: Unit | null;
  inputQuantity: string | null;
  movementType: Kind;
  createdAt: string;
  siteId: number;
  unitCost: string;
  authorName: string | null;
  notes: string | null;
  machineName: string | null;
};
export type Panel =
  | { type: "product" | "edit" | "status" | "move"; id: number }
  | { type: "plan" }
  | { type: "event" | "correct"; event: Movement };
export type Change = { path: string; data: object; method?: "PATCH" | "POST"; success: string };
export const stockAPI = "/api/inventory";
export const pollStock = { staleTime: 0, refetchInterval: 60000, refetchOnWindowFocus: true };
export function withForecast(p: Product, row: PlanRow | undefined, lead: number, cover: number) {
  const f = stockForecast(+p.current_quantity, Number(row?.consumed), Number(row?.historyDays), lead, cover);
  const factor = p.unit === "piece" ? 1 : 100;
  const grossBuy = f.suggestedQuantity === null ? null : Math.ceil(Number((f.suggestedQuantity * factor).toFixed(8))) / factor;
  const pending = row?.pending ?? 0;
  return {
    ...p,
    unknownConsumptionUnit: row?.consumed === null,
    days: f.daysRemaining,
    urgent: p.is_active && (p.lowStock || f.orderNow),
    pending, grossBuy,
    buy: grossBuy === null ? null : Math.max(0, Number((grossBuy - pending).toFixed(6))),
  };
}
export type Item = ReturnType<typeof withForecast>;
export function useInventoryLabels() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const l = (fr: string, en: string, pt: string) => (lang.startsWith("fr") ? fr : lang.startsWith("pt") ? pt : en);
  const currency = useCurrency((s) => s.getSymbol());
  const number = (n: number, digits = 6) => n.toLocaleString(lang, { maximumFractionDigits: digits });
  const unit = (u: Unit, n: number) =>
    u === "piece"
      ? Math.abs(n) > 1
        ? l("pièces", "pieces", "peças")
        : l("pièce", "piece", "peça")
      : u === "l"
        ? "L"
        : u;
  const qty = (u: Unit, n: number) => number(n) + " " + unit(u, n);

  const money = (v: number) => number(v, 2) + " " + currency;
  const value = (quantity: number, cost: string) => number(movementValue(quantity, cost), 12) + " " + currency;
  const price = (v: number, u: Unit) => number(v) + " " + currency + "/" + unit(u, 1);
  const checkUnit = l("Unité à vérifier", "Verify unit", "Verificar unidade");
  const days = (p: Item) => p.unknownConsumptionUnit ? checkUnit :
    p.days === null ? t("insufficient_data") : number(p.days, 2) + " " + l("j", "d", "d");
  const kinds: Record<Kind, string> = {
    receipt: t("inventory_receipt"),
    consumption: t("inventory_consumption"),
    adjustment: t("inventory_adjustment"),
    loss: l("Perte", "Loss", "Perda"),
  };
  const category = l("Catégorie", "Category", "Categoria");
  const noGroup = l("Sans catégorie", "Uncategorized", "Sem categoria");
  const date = (iso: string) => new Date(iso).toLocaleString(lang, { dateStyle: "medium", timeStyle: "short" });
  const cycleName = (id: number | null) =>
    id ? t("production_cycle") + " № " + id : l("Sans cycle", "No cycle", "Sem ciclo");
  const thresholds = l("Seuil atteint", "At or below threshold", "Limite atingido");
  const states = {
    off: t("inactive"),
    zero: l("Rupture", "Out of stock", "Esgotado"),
    low: l("Stock bas", "Low stock", "Estoque baixo"),
    risk: l("À anticiper", "Order soon", "Repor em breve"),
    ok: l("Disponible", "Available", "Disponível"),
  };
  return {
    t,
    l,
    lang,
    number,
    currency,
    money,
    value,
    price,
    checkUnit,
    corrected: l("Unité régularisée", "Unit confirmed", "Unidade regularizada"),
    unit,
    qty,
    days,
    kinds,
    category,
    noGroup,
    date,
    cycleName,
    thresholds,
    states,
  };
}
export type Text = ReturnType<typeof useInventoryLabels>;
export const condition = (p: Item) =>
  !p.is_active ? "off" : +p.current_quantity === 0 ? "zero" : p.lowStock ? "low" : p.urgent ? "risk" : "ok";

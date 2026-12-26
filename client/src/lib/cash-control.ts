import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import { financialRefresh } from "./financial-queries";
import { historicalSite } from "./access-feedback";
import { apiRequest } from "./queryClient";
import { treasuryMoney } from "./treasury-format";
import type { CashSummary } from "@shared/cash-control";

export const cashPath = (site: number) => "/api/reports/cash-control/" + site;
export function useCashHistory(site: number) {
  const { canAccess, user } = useAuth();
  return useQuery<CashSummary[]>({
    queryKey: [cashPath(site), user?.id, user?.role, "history"],
    enabled: !!site && canAccess("cashControl") && !historicalSite(user, site),
    queryFn: async () => (await apiRequest("GET", cashPath(site) + "?history=1")).json(),
    ...financialRefresh,
  });
}

export function useCashLabels(currency = "XAF") {
  const { i18n } = useTranslation();
  const locale = i18n.language || "fr";
  const tr = (fr: string, en: string, pt: string) =>
    locale.startsWith("fr") ? fr : locale.startsWith("pt") ? pt : en;
  const status = {
    open: tr("Ouverte", "Open", "Aberta"),
    pending: tr("À valider", "Pending review", "A validar"),
    returned: tr("À corriger", "Recount requested", "A corrigir"),
    approved: tr("Validée", "Approved", "Validada"),
    anomaly: tr("À régulariser", "Unresolved", "Por regularizar"),
    resolved: tr("Régularisée", "Resolved", "Regularizada"),
  };
  const accounts = {
    cash: tr("Espèces", "Cash", "Numerário"),
    mobile: "Mobile Money",
    bank: tr("Banque", "Bank", "Banco"),
  };
  const labels = {
    receipt: tr("Encaissements", "Receipts", "Recebimentos"),
    order_payment: tr("Paiements de commandes", "Order payments", "Pagamentos de pedidos"),
    overpayment: tr("Trop-perçus", "Overpayments", "Pagamentos em excesso"),
    membership_payment: tr("Abonnements clients", "Customer plans", "Assinaturas"),
    expense: tr("Dépenses", "Expenses", "Despesas"),
    contribution: tr("Apports", "Contributions", "Entradas de capital"),
    transfer: tr("Transfert", "Transfer", "Transferência"),
    loan_receipt: tr("Prêts reçus", "Loans received", "Empréstimos recebidos"),
    loan_repayment: tr("Remboursements de prêts", "Loan repayments", "Reembolsos"),
  };
  const { symbol, format } = treasuryMoney(currency, locale);
  const date = (day: string) =>
    new Date(day + "T12:00:00Z").toLocaleDateString(locale, {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    });
  const number = (s: string) =>
    new Intl.NumberFormat(locale, { maximumFractionDigits: 6 }).format(s as `${number}`);
  const signed = (s: string) => (Number(s) > 0 ? "+" + number(s) : number(s));
  return { tr, status, locale, accounts, labels, symbol, money: format, date, number, signed };
}

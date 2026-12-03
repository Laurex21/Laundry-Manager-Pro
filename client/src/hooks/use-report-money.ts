import { useTranslation } from "react-i18next";
import { useCurrency } from "./use-currency";
import { currencyByCode } from "@/lib/currency-registry";

export function useReportMoney() {
  const { currency } = useCurrency();
  const { i18n } = useTranslation();
  const formatter = new Intl.NumberFormat(i18n.language, { style: "currency", currency });
  return (amount: number) => formatter.formatToParts(amount)
    .map(part => part.type === "currency" ? currencyByCode(currency).symbol : part.value)
    .join("");
}

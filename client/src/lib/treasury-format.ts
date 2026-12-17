import { currencyByCode, normalizeCurrency } from "./currency-registry";

export function cleanTreasuryMoney(value: FormDataEntryValue | null) {
  return String(value ?? "").trim()
    .replace(/^-?\d{1,3}(?:[ \u00a0\u202f]\d{3})+(?=[.,]|$)/, whole => whole.replace(/[ \u00a0\u202f]/g, ""))
    .replace(",", ".");
}

export function treasuryLocalTime() {
  const today = new Date();
  return new Date(today.getTime() - today.getTimezoneOffset() * 60000).toISOString().slice(0, 19);
}

export function treasuryInstant(value: FormDataEntryValue | null) {
  const time = new Date(String(value ?? ""));
  return Number.isNaN(time.getTime()) ? "" : time.toISOString();
}

export function treasuryMoney(currency: string, locale: string) {
  const normalized = normalizeCurrency(currency);
  const symbol = normalized === currency ? currencyByCode(normalized).symbol : currency;
  const formatter = new Intl.NumberFormat(locale, {style:"currency", currency, maximumFractionDigits:6});
  const format = (amount: string) => formatter.formatToParts(amount as `${number}`).map(part =>
    part.type === "currency" ? symbol : part.value).join("");
  return {symbol, format};
}

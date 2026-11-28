/** Fixed checkout amounts, saved before contacting pawaPay. No customer data is sent to the FX service. */
export type PaymentAmount = { country: string; currency: string; amount: string; rate: string; rateDate: string };
export type PaymentConversion = { source: string; base: "XAF"; baseAmount: number; createdAt: string; amounts: PaymentAmount[] };

const decimal = /^(?:0|[1-9]\d*)(?:\.\d+)?$/;
function fraction(value: string) {
  const [whole, part = ""] = value.split(".");
  return { numerator: BigInt(whole + part), denominator: 10n ** BigInt(part.length) };
}
function validDecimal(value: unknown): boolean {
  return (typeof value === "string" || typeof value === "number") &&
    String(value).length <= 40 && decimal.test(String(value));
}
export function samePaymentAmount(left: unknown, right: unknown): boolean {
  if (!validDecimal(left) || !validDecimal(right)) return false;
  const a = fraction(String(left));
  const b = fraction(String(right));
  return a.numerator * b.denominator === b.numerator * a.denominator;
}

// Round once to the precision accepted by the provider.
function convertedAmount(baseAmount: number, rate: string, decimals: number): string | null {
  const { numerator, denominator } = fraction(rate);
  const scaled = BigInt(baseAmount) * numerator * 10n ** BigInt(decimals);
  const units = (2n * scaled + denominator) / (2n * denominator);
  if (units <= 0n || units > BigInt(Number.MAX_SAFE_INTEGER)) return null;
  const digits = units.toString().padStart(decimals + 1, "0");
  return decimals ? digits.slice(0, -decimals) + "." + digits.slice(-decimals) : digits;
}

type Limits = { minAmount?: string; maxAmount?: string; minTransactionLimit?: string; maxTransactionLimit?: string; decimalsInAmount?: string; status?: string };
type Currency = { currency: string; operationTypes: { DEPOSIT?: Limits }[] | { DEPOSIT?: Limits } };
type Configuration = { countries?: { country: string; providers: { currencies: Currency[] }[] }[] };
type Rate = { base: string; quote: string; date: string; rate: number };
type Option = { country: string; currency: string; min: number; max: number; decimals: number };

function depositOptions(config: Configuration): Option[] {
  const options: Option[] = [];
  for (const { country, providers } of config.countries ?? []) {
    if (!/^[A-Z]{3}$/.test(country)) continue;
    for (const provider of providers) for (const { currency, operationTypes } of provider.currencies) {
      if (!/^[A-Z]{3}$/.test(currency)) continue;
      const operations = Array.isArray(operationTypes) ? operationTypes : [operationTypes];
      for (const { DEPOSIT: op } of operations) {
        if (!op || !["OPERATIONAL","DELAYED"].includes(op.status ?? "")) continue;
        const decimals = op.decimalsInAmount === "NONE" ? 0 : op.decimalsInAmount === "TWO_PLACES" ? 2 : -1;
        const lower = op.minAmount ?? op.minTransactionLimit;
        const upper = op.maxAmount ?? op.maxTransactionLimit;
        if (!validDecimal(lower) || !validDecimal(upper)) continue;
        const min = Number(lower), max = Number(upper);
        if (decimals >= 0 && max >= min)
          options.push({ country, currency, min, max, decimals });
      }
    }
  }
  // Prefer a local currency. Whole units work with both integer-only and fractional wallets.
  return options.sort((a,b) => Number(a.currency === "USD") - Number(b.currency === "USD") ||
    a.currency.localeCompare(b.currency) || a.decimals - b.decimals);
}

export async function buildPaymentConversion(baseAmount: number, config: Configuration, request = fetch, now = new Date()): Promise<PaymentConversion> {
  if (!Number.isSafeInteger(baseAmount) || baseAmount <= 0) throw Error("Invalid base amount");
  const options = depositOptions(config);
  const currencies = [...new Set(options.map(o => o.currency).filter(c => c !== "XAF"))];
  const today = now.toISOString().slice(0,10);
  const rates = new Map<string, { rate: string; date: string }>([["XAF", { rate: "1", date: today }]]);
  if (currencies.length) {
    try {
      const response = await request("https://api.frankfurter.dev/v2/rates?base=XAF&quotes=" + currencies.join(","),
        { redirect: "error", signal: AbortSignal.timeout(10000) });
      if (response.ok) for (const row of await response.json() as Rate[]) {
        const age = Date.parse(today) - Date.parse(row.date);
        if (row.base === "XAF" && age >= 0 && age <= 7 * 86400000 && row.rate > 0 && validDecimal(row.rate))
          rates.set(row.quote, { rate: String(row.rate), date: row.date });
      }
    } catch { /* Keep individually verified currencies available during an FX outage. */ }
  }
  const byCountry = new Map<string, PaymentAmount>();
  for (const option of options) {
    const fx = rates.get(option.currency);
    if (!fx || byCountry.has(option.country)) continue;
    const amount = convertedAmount(baseAmount, fx.rate, option.decimals);
    if (amount !== null && Number(amount) >= option.min && Number(amount) <= option.max)
      byCountry.set(option.country, { country: option.country, currency: option.currency, amount, rate: fx.rate, rateDate: fx.date });
  }
  if (!byCountry.size) throw Error("No eligible payment country for this amount");
  return { source: "frankfurter.dev/v2", base:"XAF", baseAmount, createdAt:now.toISOString(), amounts:[...byCountry.values()] };
}

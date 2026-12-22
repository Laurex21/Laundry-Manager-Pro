// A collection appointment is a calendar day and an optional wall clock time at
// the shop. An actual deposit or payment is an instant. Never shift a calendar day.
type Value = string | Date | null | undefined;
export type OrderDates = {
  entryDate?: Value; pickupDate?: Value; createdAt?: Value;
  intake?: { pickupTime?: string; timeZone?: string; entryDayOnly?: string } | null;
};
export const clockPattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const dayPattern = /^\d{4}-\d\d-\d\d$/;
function iso(value: Value) {
  if (!value) return "";
  const date = new Date(value);
  return Number.isFinite(+date) ? date.toISOString() : "";
}
function legacyDay(value: Value) {
  const stamp = iso(value);
  return stamp.endsWith("T00:00:00.000Z") ? stamp.slice(0,10) : "";
}
const formats = new Map<string,Intl.DateTimeFormat>();
export function local(value: Value, timeZone?: string) {
  const stamp = iso(value);
  if (!stamp) return {day:"", time:""};
  let formatter = formats.get(timeZone || "");
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-CA", {timeZone:timeZone || undefined, hourCycle:"h23",
      year:"numeric", month:"2-digit", day:"2-digit", hour:"2-digit", minute:"2-digit",
    });
    formats.set(timeZone || "",formatter);
  }
  const parts = formatter.formatToParts(new Date(stamp));
  const p = Object.fromEntries(parts.map(part => [part.type,part.value]));
  return { day: p.year+"-"+p.month+"-"+p.day, time: p.hour+":"+p.minute };
}
function display(day: string, time?: string) {
  if (!dayPattern.test(day)) return "—";
  const date = day.split("-").reverse().join("/");
  return time && clockPattern.test(time) ? date+" • "+time.replace(":", "h") : date;
}
export function formatOrderInstant(value: Value, zone?: string) {
  const actual = local(value,zone);
  return display(actual.day,actual.time);
}
export function entryDay(order: OrderDates) {
  return order.intake?.entryDayOnly || (!order.intake?.timeZone && legacyDay(order.entryDate))
    || local(order.entryDate || order.createdAt, order.intake?.timeZone).day;
}
export function formatDeposit(order: OrderDates, legacyZone?: string) {
  const zone = order.intake?.timeZone;
  if (order.intake?.entryDayOnly) return display(order.intake.entryDayOnly);
  const day = !zone && legacyDay(order.entryDate);
  if (day) {
    // Older deposits have no clock. Only use a same-day registration time.
    const registered = local(order.createdAt,legacyZone);
    return display(day, registered.day === day && !legacyDay(order.createdAt) ? registered.time : "");
  }
  return formatOrderInstant(order.entryDate || order.createdAt, zone || legacyZone);
}
export function pickupDay(order: OrderDates, legacyZone?:string) {
  return legacyDay(order.pickupDate) || local(order.pickupDate, order.intake?.timeZone || legacyZone).day;
}
export function formatPickup(order: OrderDates, legacyZone?: string) {
  return display(pickupDay(order,legacyZone), order.intake?.pickupTime);
}
export function formatPayment(payment: {date?:Value; isAdvance?:boolean|null; method?:string}, order: OrderDates) {
  const zone = order.intake?.timeZone;
  if ((payment.isAdvance || payment.method === "Client Credit") &&
      iso(payment.date) === iso(order.entryDate) && (order.intake?.entryDayOnly || (!zone && legacyDay(payment.date)))) {
    return display(entryDay(order));
  }
  if (typeof payment.date === "string" && dayPattern.test(payment.date)) return display(payment.date);
  return formatOrderInstant(payment.date,zone);
}

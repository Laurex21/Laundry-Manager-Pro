import { reportingDateRange, reportingDateString } from "./reporting-date";

// Preserve the accounting day for backdated entries without inventing a time.
export function depositDate(day: string, timeZone: string, now = new Date()) {
  if (day === reportingDateString(now, timeZone)) return { entryDate: now, timeZone };
  return { entryDate: reportingDateRange(day, day, timeZone).start, entryDayOnly: day, timeZone };
}

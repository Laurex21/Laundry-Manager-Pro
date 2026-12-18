import { sql, type SQLWrapper } from "drizzle-orm";

// Reporting periods end on the last JS millisecond. PostgreSQL can also store
// microseconds within that millisecond. Bind UTC wall times independently of TZ.
export function financialRange(column: SQLWrapper, start: Date, end: Date) {
  const until = new Date(end.getTime() + 1);
  return sql`(${column} >= ${start.toISOString()}::timestamp AND ${column} < ${until.toISOString()}::timestamp)`;
}

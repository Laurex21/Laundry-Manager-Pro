import type { Pool } from "pg";
import { validReportingTimeZone } from "./reporting-date";

// Only use a book's time zone when it covers the entire selected scope.
// Older sites without a book and mixed-zone reports use one browser calendar.
export async function financialTimeZone(pool: Pick<Pool, "query">, sites: number[], clientZone: unknown) {
  const fallback = validReportingTimeZone(clientZone);
  if (!sites.length) return fallback;
  try {
    const { rows } = await pool.query<{ zone: string }>(
      `SELECT reporting_timezone AS zone FROM public.site_treasury_books
       WHERE site_id = ANY($1::int[]) GROUP BY reporting_timezone
       HAVING count(*) = $2`, [sites, new Set(sites).size],
    );
    return rows[0]?.zone ? validReportingTimeZone(rows[0].zone) : fallback;
  } catch (error) {
    if ((error as { code?: string }).code === "42P01") return fallback;
    throw error;
  }
}

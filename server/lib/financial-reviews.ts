import { z } from "zod";
import { monthKey } from "@shared/financial-plan";
import { adviceRules } from "@shared/financial-advice";
import type { TreasuryTransaction } from "./site-treasury";

const scope = z.object({ month: monthKey, site: z.coerce.number().int().positive().max(2147483647) }).strict();
const action = z
  .object({
    rule: z.enum(adviceRules),
    fingerprint: z.string().regex(/^[0-9a-f]{64}$/),
    reviewed: z.boolean(),
  })
  .strict();

// The parent route verifies the user's current branch, plan and role. The client
// cannot supply the actor or use a personal acknowledgement to change settings.
export async function personalReviews(
  transaction: TreasuryTransaction,
  site: number,
  org: number,
  actor: string,
  query: unknown,
  write: boolean,
  body: unknown,
) {
  const parsed = scope.safeParse(query);
  const input = write ? action.safeParse(body) : null;
  if (!parsed.success || (input && !input.success)) return null;
  if (parsed.data.site !== site) return false;
  const args = [site, actor, parsed.data.month];
  return transaction(async (db) => {
    const active = await db.query("SELECT id FROM sites WHERE id=$1 AND organisation_id=$2 AND is_active=true", [
      site,
      org,
    ]);
    if (!active.rows.length) return false;
    if (input?.success) {
      const { rule, fingerprint, reviewed } = input.data;
      await db.query(
        reviewed
          ? `INSERT INTO financial_advice_reviews(site_id,actor,month_key,rule,fingerprint)
       VALUES($1,$2,$3,$4,$5) ON CONFLICT(site_id,actor,month_key,rule)
       DO UPDATE SET fingerprint=excluded.fingerprint,reviewed_at=now()`
          : "DELETE FROM financial_advice_reviews WHERE site_id=$1 AND actor=$2 AND month_key=$3 AND rule=$4 AND fingerprint=$5",
        [...args, rule, fingerprint],
      );
    }
    const { rows } = await db.query(
      "SELECT rule,fingerprint FROM financial_advice_reviews WHERE site_id=$1 AND actor=$2 AND month_key=$3",
      args,
    );
    return Object.fromEntries(rows.map((r) => [r.rule, r.fingerprint])) as Record<string, string>;
  });
}

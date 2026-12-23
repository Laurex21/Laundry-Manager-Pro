import type { AgencyAlert } from "../../shared/agency-alerts";
import { operationalRule, extraAlerts, type Policy } from "./automation-rules";
import { allowedKinds, clientAlerts, operationalAlerts, withActions, type Db, type Scope } from "./notification-centre";

// Shared evaluation only. No approval, contact-history mutation or external delivery.
export async function evaluateAutomations(
  db: Db,
  scope: Scope,
  policy: Policy,
  storefront: boolean,
  shop: () => Promise<AgencyAlert[]>,
  actors: Parameters<typeof operationalAlerts>[2],
) {
  const [requests, work, contacts, extra] = await Promise.all([
    shop(), operationalAlerts(db, scope, actors), clientAlerts(db, scope, policy), extraAlerts(db, scope, policy),
  ]);
  const operations = [...work, ...requests.map(item => ({ ...item, canManage: scope.rights.manage }))]
    .filter(item => operationalRule(item, scope, policy));
  const feed = await withActions(db, {
    siteId: scope.site,
    storefront,
    items: [...operations, ...contacts, ...extra.items],
    allowedKinds: Array.from(new Set([
      ...allowedKinds(scope.rights, storefront),
      ...policy.allowed.filter(k => policy.rules[k]?.active),
    ])),
  });
  return { feed, failures: extra.failures };
}

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const plans = readFileSync(join(root, "client/src/pages/membership-plans.tsx"), "utf8");
const dashboard = readFileSync(join(root, "client/src/pages/subscription-dashboard.tsx"), "utf8");
const layout = readFileSync(join(root, "client/src/components/layout-shell.tsx"), "utf8");
const app = readFileSync(join(root, "client/src/App.tsx"), "utf8");

const services = readFileSync(join(root, "client/src/pages/services.tsx"), "utf8");
const customers = readFileSync(join(root, "client/src/pages/customers.tsx"), "utf8");
assert.match(services, /view === "plans" && canAccess\("memberships"\)/);
assert.match(services, /MembershipPlansPage renderHeader/);
assert.match(customers, /SubscriptionDashboardPage [^>]*embedded viewOverride=\{view\}/);
assert.match(customers, /canAccess\("memberships"\)/);
assert.match(app, /to="\/services\?view=plans"/);
assert.match(app, /canAccess\("customers"\).*<Redirect/);
assert.match(layout, /item.page !== "memberships" \|\| !canAccess\("customers"\)/);
assert.match(layout, /href: "\/subscriptions", page: "subscriptions"/);
assert.match(plans, /<SubscriptionDashboardPage embedded viewOverride=\{view\}/, "keep the legacy workspace available for restricted staff");
assert.match(dashboard, /new URLSearchParams\(useSearch\(\)\).*get\("view"\)/s, "dashboard view must be URL-backed");
assert.match(dashboard, /view === "subscribers"/, "subscriber tab must render the subscriber overview");
assert.match(dashboard, /embedded = false,\s*viewOverride/, "dashboard must support embedded revenue and subscriber views");
assert.match(dashboard, /aria-label=\{copy\.tabs\}/, "tab list must expose an accessible name");
assert.doesNotMatch(layout, /href: "\/subscription-dashboard"/, "duplicate subscription dashboard sidebar item must be removed");
assert.match(app, /setLocation\("\/membership-plans\?view=revenue", \{ replace: true \}\)/, "legacy dashboard links must redirect to the revenue tab");

console.log("subscription tab navigation regression passed");

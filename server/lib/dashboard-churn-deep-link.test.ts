import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { JSDOM } from "jsdom";
import React, { createElement as h } from "react";

const dom = new JSDOM("<div id='root'></div>", {
  url: "https://example.test/dashboard", pretendToBeVisual: true,
});
const { window } = dom;
const { document } = window;
for (const key of ["window", "document", "navigator", "location", "history", "localStorage", "HTMLElement",
  "Node", "Event", "CustomEvent", "MutationObserver", "getComputedStyle", "addEventListener",
  "removeEventListener", "dispatchEvent", "requestAnimationFrame", "cancelAnimationFrame"]) {
  const value = window[key];
  Object.defineProperty(globalThis, key, {
    configurable: true,
    value: typeof value === "function" && /^[a-z]/.test(key) ? value.bind(window) : value,
  });
}
Object.assign(globalThis, { React, ResizeObserver: class { observe() {} unobserve() {} disconnect() {} } });
// JSDOM has no layout engine. Give the analytics charts a nonzero viewport.
window.HTMLElement.prototype.getBoundingClientRect = () => new window.DOMRect(0, 0, 640, 256);
const scrolled: string[] = [];
window.HTMLElement.prototype.scrollIntoView = function () { scrolled.push(this.id); };

const { createRoot } = await import("react-dom/client");
const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
const { default: i18n } = await import("../../client/src/lib/i18n");
const { default: Dashboard } = await import("../../client/src/pages/dashboard");
const { default: Analytics } = await import("../../client/src/pages/analytics");
const { WhatsAppLauncherProvider } = await import("../../client/src/components/whatsapp-launcher");
await i18n.changeLanguage("fr");

const client = new QueryClient({
  defaultOptions: { queries: { retry: false, gcTime: Infinity, queryFn: async () => [] } },
});
const root = createRoot(document.getElementById("root")!);
const site = { id: 5, name: "Test" };
const user = { id: "test", role: "owner", allSites: [site], currentSite: site };
let count = 7;
globalThis.fetch = async url => {
  if (url === "/api/stats") return Response.json({ totalOrders: 0, pendingOrders: 0, totalRevenue: 0, activeCustomers: 0 });
  if (url === "/api/analytics/customer-follow-up-summary") return Response.json({ count });
  if (String(url).startsWith("/api/analytics/customer-behavior?")) return Response.json({ churn: { customers: [] } });
  return Response.json([]);
};

async function waitFor(check: () => boolean, message: string) {
  for (let i = 0; i < 100; i++) {
    if (check()) return;
    await delay(20);
  }
  assert.fail(message);
}

const banner = () => document.querySelector<HTMLAnchorElement>('[data-testid="banner-churn-risk"]');
try {
  client.setQueryData(["/api/auth/user"], { ...user, planSlug: "pro" });
  root.render(h(QueryClientProvider, { client }, h(WhatsAppLauncherProvider, null, h(Dashboard))));
  await waitFor(() => !!banner(), "Dashboard must render the customer follow-up alert");
  assert.equal(banner()!.getAttribute("href"), "/customer-follow-ups");
  assert.match(banner()!.textContent!, /7/);
  const app = readFileSync(new URL("../../client/src/App.tsx", import.meta.url), "utf8");
  assert.match(app, /<Route path="\/customer-follow-ups">\s*<ProtectedRoute component=\{CustomerFollowUps\} page="customerFollowUps"/);

  client.setQueryData(["/api/auth/user"], { ...user, planSlug: "starter" });
  await waitFor(() => banner()?.getAttribute("href") === "/subscriptions?plan=pro", "Starter must link to Pro");
  assert.match(banner()!.textContent!, /7/);
  client.setQueryData(["/api/auth/user"], { ...user, planSlug: "pro", role: "custom", accessProfile: { permissions: { dashboard: "read" } } });
  await waitFor(() => !banner(), "A cached summary must not expose the alert to a restricted team member");

  count = 0;
  await client.invalidateQueries({ queryKey: ["/api/analytics/customer-follow-up-summary"] });
  client.setQueryData(["/api/auth/user"], { ...user, planSlug: "pro" });
  await waitFor(() => client.getQueryData<{count: number}>(["/api/analytics/customer-follow-up-summary", user.id, site.id])?.count === 0 && !banner(),
    "An empty summary must hide the alert");

  // Bookmarks from before the dedicated follow-up page still target the analytics card.
  window.history.pushState({}, "", "/analytics#churn-risk");
  root.render(h(QueryClientProvider, { client }, h(Analytics)));
  await waitFor(() => document.activeElement?.id === "churn-risk", "Legacy link must select Customers and focus the card");
  const tab = document.querySelector<HTMLButtonElement>('[data-testid="analytics-view-customers"]')!;
  assert.equal(tab.getAttribute("aria-selected"), "true");
  tab.focus();
  client.setQueryData(["/api/analytics/customer-behavior", "month", site.id], { churn: { customers: [] }, metrics: {} });
  await delay(60);
  assert.equal(document.activeElement, tab, "Background updates must preserve the user's keyboard focus");
  assert.deepEqual(scrolled, ["churn-risk"]);
  console.log("Dashboard links passed: Pro, Starter, restricted role, empty summary, legacy analytics focus");
} finally {
  root.unmount();
  client.clear();
  window.close();
}

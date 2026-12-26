import assert from "node:assert/strict";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { financialRefresh, invalidateFinancialQueries } from "./financial-queries";

const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
const paths = [
  "/api/customer-follow-ups", "/api/stats", "/api/reception", "/api/analytics/dashboard", "/api/analytics/storage-occupancy",
  "/api/analytics/credit-summary", "/api/payments/ledger", "/api/pilotage/today",
  "/api/reports?start=2026-12-01", "/api/reports/performance?site=1",
  "/api/reports/investment/1", "/api/reports/treasury/1", "/api/reports/cash-control/1", "/api/employees/performance",
];
for (const path of [...paths, "/api/settings", "/api/reports-other"]) client.setQueryData([path, 1], 0);
const key = ["/api/analytics/dashboard", "user", 2];
let revenue = 100;
const observer = new QueryObserver(client, {
  queryKey: key, queryFn: async () => revenue, ...financialRefresh,
});
const stop = observer.subscribe(() => {});
try {
  await observer.refetch();
  assert.equal(client.getQueryData(key), 100);
  revenue += 200;
  await invalidateFinancialQueries(client);
  assert.equal(client.getQueryData(key), 300);
  for (const path of paths) assert.equal(client.getQueryState([path, 1])?.isInvalidated, true, path);
  for (const path of ["/api/settings", "/api/reports-other"]) assert.equal(client.getQueryState([path, 1])?.isInvalidated, false);
  assert.equal(financialRefresh.refetchOnWindowFocus, true);
  assert.equal(financialRefresh.refetchOnReconnect, true);
  assert.equal(financialRefresh.refetchInterval, 60_000);
  console.log("Active financial indicators refreshed and inactive periods marked stale");
} finally {
  stop();
  client.clear();
}

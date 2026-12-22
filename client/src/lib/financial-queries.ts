import type { QueryClient } from "@tanstack/react-query";

export const financialRefresh = {
  staleTime: 0,
  refetchOnMount: true,
  refetchOnWindowFocus: true,
  refetchOnReconnect: true,
  refetchInterval: 60_000,
  refetchIntervalInBackground: false,
};

// Match both [".../reports?start=..."] and [".../dashboard", siteId, ...].
// Inactive periods and sites become stale without fetching them in the background.
export function invalidateFinancialQueries(client: QueryClient) {
  return client.invalidateQueries({
    predicate: ({ queryKey: [path] }) => typeof path === "string" &&
      /^\/api\/(stats|customer-follow-ups|reception|payments\/ledger|analytics|reports|pilotage|employees\/performance)(?:[/?]|$)/.test(path),
  });
}

import { financialRefresh } from "@/lib/financial-queries";
import { useQuery } from "@tanstack/react-query";
import { statsRoute } from "@shared/stats-route";

export function useStats(scope: readonly unknown[]) {
  return useQuery({
    ...financialRefresh,
    queryKey: [statsRoute.get.path, ...scope],
    queryFn: async ({ signal }) => {
      const res = await fetch(statsRoute.get.path, { credentials: "include", signal });
      if (!res.ok) throw new Error("Failed to fetch stats");
      return statsRoute.get.responses[200].parse(await res.json());
    },
  });
}

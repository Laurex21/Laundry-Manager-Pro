import { useQuery } from "@tanstack/react-query";
import { financialRefresh } from "@/lib/financial-queries";
import { useAuth } from "./use-auth";

export function useReportCalendar(site: string, enabled = true) {
  const { user, currentSite } = useAuth();
  return useQuery<{ today: string; timeZone: string }>({
    ...financialRefresh,
    enabled,
    queryKey: [`/api/reports/calendar?site=${encodeURIComponent(site)}`, user?.id, currentSite?.id ?? "all"],
  });
}

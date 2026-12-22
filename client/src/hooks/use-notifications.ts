import { useQuery } from "@tanstack/react-query";
import { useState, useEffect } from "react";
import { pendingAlert, type AgencyFeed } from "@shared/agency-alerts";
import { parsePreferences, visibleAlerts, type AlertPreferences } from "@/lib/agency-alert-preferences";
import { clientTimeZoneHeaders } from "@/lib/queryClient";

export const notificationUrl = (site: number) => "/api/notifications?site=" + site;
export function useNotifications(site: number, userId: string, roleKey: string, poll = false) {
  const storageKey = `xpresspro:alerts:v1:${userId}:${site}`;
  const read = () => {
    try {
      return parsePreferences(localStorage.getItem(storageKey));
    } catch {
      return parsePreferences(null);
    }
  };
  const [prefs, setPrefs] = useState(read);
  useEffect(() => {
    const change = () => setPrefs(read());
    window.addEventListener("storage", change);
    window.addEventListener("xp:alert-prefs", change);
    return () => {
      window.removeEventListener("storage", change);
      window.removeEventListener("xp:alert-prefs", change);
    };
  }, [storageKey]);
  function persist(next: AlertPreferences) {
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
      window.dispatchEvent(new Event("xp:alert-prefs"));
    } catch {}
    setPrefs(next);
  }
  const query = useQuery<AgencyFeed>({
    queryKey: ["/api/notifications", site, userId, roleKey],
    queryFn: async ({ signal }) => {
      const response = await fetch(notificationUrl(site), {
        signal,
        credentials: "include",
        headers: clientTimeZoneHeaders(),
      });
      if (!response.ok) throw Error("Notifications unavailable");
      const data = await response.json();
      if (data.siteId !== site || !Array.isArray(data.items)) throw Error("Unexpected notification scope");
      return data;
    },
    staleTime: poll ? 0 : 5000,
    refetchInterval: poll ? 15000 : false,
    refetchOnWindowFocus: poll,
    refetchOnReconnect: "always",
  });
  const feed = !query.isError && query.data?.siteId === site ? query.data : undefined;
  const now = Date.now();
  const visible = visibleAlerts(feed?.items ?? [], prefs);
  const pending = visible
    .filter((a) => pendingAlert(a, now))
    .sort((a, b) => Number(!!b.urgent) - Number(!!a.urgent));
  return { feed, prefs, persist, query, pending, visible };
}

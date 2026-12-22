import { useEffect, useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { addDays, startOfDay, startOfMonth, startOfWeek } from "date-fns";
import { useAuth } from "./use-auth";
import { requireOk } from "@/lib/access-feedback";
import { isDemoMode } from "@/lib/demo-mode";

type Filters = {
  search: string; status: string; period: string; discounted: boolean;
  kind: string; member: string; deadline: string; dueDay: string; dayStart: number;
};
type Page = {
  items: any[]; total: number; next: number | null;
  summary?: { total: number; active: number; ready: number; unpaid: number; late: number };
  legacy?: any[];
};

function paramsFor(f: Filters, manager: boolean, after: number | null) {
  const date = new Date(f.dueDay + "T00:00:00");
  const today = Number.isFinite(+date) ? date : startOfDay(new Date());
  const boundary = new Date(f.dayStart);
  const lateBefore = f.dayStart && Number.isFinite(+boundary) ? boundary.toISOString()
    : new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())).toISOString();
  const params = new URLSearchParams({ view: "page", status: f.status, lateBefore });
  if (f.search) params.set("q", f.search);
  if (f.kind) params.set("kind", f.kind);
  if (f.member) params.set("member", f.member);
  if (f.discounted) params.set("discount", "1");
  if (manager && f.status === "cancellation_requested") params.set("review", "1");
  if (after) params.set("after", String(after));
  if (f.deadline) {
    const start = f.deadline === "week" ? startOfWeek(today, {weekStartsOn:1})
      : f.deadline === "tomorrow" ? addDays(today, 1) : today;
    if (f.deadline !== "past") params.set("pickupFrom", start.toISOString());
    params.set("pickupUntil", (f.deadline === "past" ? today : addDays(start, f.deadline === "week" ? 7 : 1)).toISOString());
  }
  if (f.period !== "all") {
    const now = new Date();
    const start = f.period === "month" ? startOfMonth(now) :
      f.period === "week" ? startOfWeek(now, {weekStartsOn:1}) : startOfDay(now);
    params.set("from", start.toISOString());
    params.set("through", now.toISOString());
  }
  return params;
}

export function useOrderPages(filters: Filters) {
  const { user, currentSite, allSites, userRole } = useAuth();
  const input = filters.search.trim();
  const [search, setSearch] = useState(input);
  useEffect(() => {
    if (!input) { setSearch(""); return; }
    const timer = setTimeout(() => setSearch(input), 250);
    return () => clearTimeout(timer);
  }, [input]);
  const settled = search === input;
  const request = { ...filters, search };
  const demo = isDemoMode();
  const result = useInfiniteQuery({
    queryKey: ["/api/orders", "pages", user?.id, currentSite?.id, userRole, user?.accessProfile,
      allSites.map(site => [site.id, site.role]), demo ? "demo" : request],
    enabled: settled || demo,
    initialPageParam: null as number | null,
    queryFn: async ({ pageParam, signal }): Promise<Page> => {
      const params = paramsFor(request, userRole === "manager", pageParam);
      const res = await fetch("/api/orders?" + params, { credentials: "include", signal });
      await requireOk(res);
      const data = await res.json();
      // Demo fixtures and earlier servers return the complete array.
      if (Array.isArray(data)) return { legacy: data, items: [], total: data.length, next: null };
      if (!Array.isArray(data?.items) || !data.summary) throw new Error("Invalid order page");
      return data;
    },
    getNextPageParam: last => last.next,
    staleTime: 15_000,
    gcTime: 60_000,
    refetchOnReconnect: "always",
  });
  return { ...result, waiting: !demo && !settled };
}

import { useQuery } from "@tanstack/react-query";
import { ChevronRight, ClipboardList } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link } from "wouter";
import { useAuth } from "@/hooks/use-auth";
import { historicalSite } from "@/lib/access-feedback";
import { apiRequest } from "@/lib/queryClient";
import { financialRefresh } from "@/lib/financial-queries";

export function PendingCancellations({ onOpen }: { onOpen?: () => void }) {
  const { user, userRole, currentSite, canWrite } = useAuth();
  const { t } = useTranslation();
  const enabled = !!user && (userRole === "owner" || userRole === "manager")
    && canWrite("orders") && !historicalSite(user);
  const { data, isError } = useQuery({
    ...financialRefresh,
    // Mutations invalidate the whole orders prefix, including this small counter.
    queryKey: ["/api/orders", "pending-cancellations", user?.id, currentSite?.id ?? "all"],
    enabled,
    queryFn: async (): Promise<number> => {
      const response = await apiRequest("GET", "/api/orders/pending-cancellations/count");
      const result = await response.json();
      if (!Number.isInteger(result.count)) throw new Error("Invalid cancellation count");
      return result.count;
    },
  });
  if (!enabled) return null;

  const style = "flex min-h-11 w-full items-center gap-2 rounded-xl border px-3 py-2 text-left text-sm font-medium transition-colors " +
    (data ? "border-amber-300 bg-amber-50 text-amber-950 hover:bg-amber-100 dark:bg-amber-950 dark:text-amber-100"
          : "border-border bg-card text-muted-foreground hover:bg-muted");
  const content = <>
    <ClipboardList aria-hidden="true" className="h-4 w-4 shrink-0" />
    <span className="min-w-0 flex-1">{t("pending_cancellation_requests")}</span>
    <span aria-live="polite" className="rounded-full bg-background px-2.5 py-0.5 font-semibold tabular-nums text-foreground">
      {isError ? t("error") : data ?? "…"}
    </span>
    <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0" />
  </>;
  return onOpen
    ? <button type="button" className={style} onClick={onOpen} data-testid="pending-cancellations">{content}</button>
    : <Link className={style} href="/orders?status=cancellation_requested" data-testid="pending-cancellations">{content}</Link>;
}

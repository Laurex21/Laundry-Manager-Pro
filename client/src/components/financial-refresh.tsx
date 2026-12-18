import { useTranslation } from "react-i18next";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";

type Props = {
  updatedAt: number;
  timeZone?: string;
  busy: boolean;
  failed: boolean;
  refresh: () => void;
};

export function FinancialRefresh({ updatedAt, timeZone, busy, failed, refresh }: Props) {
  const { t, i18n } = useTranslation();
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
      <div role="status">
        {failed && <span className="mr-2 text-destructive">{t("financial_refresh_failed")}</span>}
        {updatedAt > 0 && t("financial_updated", {
          time: new Date(updatedAt).toLocaleString(i18n.language, { timeZone, dateStyle: "short", timeStyle: "medium" }),
        })}
        {timeZone && <span> · {timeZone}</span>}
      </div>
      <Button type="button" size="sm" variant="outline" disabled={busy} onClick={refresh}>
        <RefreshCw aria-hidden className={busy ? "mr-2 size-4 animate-spin" : "mr-2 size-4"} />
        {failed ? t("retry") : t("financial_refresh")}
      </Button>
    </div>
  );
}

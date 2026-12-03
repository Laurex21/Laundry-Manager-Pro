import { reportingPeriods, type ReportingPeriod } from "@shared/reporting-period";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";

export function ReportingPeriodFilter({ value, onChange }: {
  value: string | null;
  onChange: (period: ReportingPeriod) => void;
}) {
  const { t } = useTranslation();
  return <div role="group" aria-label={t("period")} className="flex flex-wrap gap-1">
    {reportingPeriods.map(period => <Button key={period} size="sm" type="button"
      variant={period === value ? "default" : "outline"} aria-pressed={period === value}
      data-testid={`button-period-${period}`} onClick={() => onChange(period)}>
      {t(period === "week" ? "report_last_seven_days" : `period_${period}`)}
    </Button>)}
  </div>;
}

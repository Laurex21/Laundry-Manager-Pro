import { historicalSite } from "@/lib/access-feedback";
import { Link, useSearch } from "wouter";
import { useCashHistory, useCashLabels } from "@/lib/cash-control";
import { hasGap } from "@shared/cash-control";
import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { useTranslation } from "react-i18next";
import { FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { DailySiteReportForm } from "@/components/daily-site-report-form";
import { DailySiteReportCard } from "@/components/daily-site-report-card";
import { useAuth } from "@/hooks/use-auth";

export default function DailySiteReports({ embedded = false }: { embedded?: boolean }) {
  const { t } = useTranslation(); const { currentSite, allSites, isOwner, user, canWrite, canAccess } = useAuth();
  const readOnly = user?.saas?.plan === "starter" || !canWrite("dailyReports");
  const params = new URLSearchParams(useSearch());
  const day = params.get("day");
  const selected = isOwner && allSites.some(s=>String(s.id)===params.get("site")) ? params.get("site") : null;
  const [date, setDate] = useState(day && /^20\d\d-\d\d-\d\d$/.test(day) ? day : format(new Date(), "yyyy-MM-dd"));
  const [siteId, setSiteId] = useState(String(selected ?? currentSite?.id ?? allSites[0]?.id ?? ""));
  const history=useCashHistory(Number(siteId));
  const {status,tr,signed}=useCashLabels();
  const records=new Map(history.data?.map(row=>[row.day,row]));
  const [filtered,setFiltered]=useState(Boolean(day));
  const [editing, setEditing] = useState<any>(null);
  const querySuffix = siteId ? `?siteId=${siteId}` : "";
  const { data = [], isLoading, isError } = useQuery<any[]>({ queryKey: ["/api/daily-site-reports", siteId], queryFn: async () => { const response = await fetch(`/api/daily-site-reports${querySuffix}`, { credentials: "include" }); if (!response.ok) throw new Error(); return response.json(); }, refetchOnWindowFocus: true });
  const create = useMutation({ mutationFn: async () => { const response = await fetch("/api/daily-site-reports/draft", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ siteId: Number(siteId), reportDate: date }) }); if (!response.ok) throw new Error(); return response.json(); }, onSuccess: setEditing });

  return <div className="space-y-4 page-fade-in">{!embedded && <div><h1 className="text-lg font-semibold">{t("daily_reports")}</h1><p className="mt-1 text-sm text-muted-foreground">{t("daily_reports_subtitle")}</p></div>}
    <Card><CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-end"><div className="space-y-1.5"><Label htmlFor="daily-report-date">{t("date")}</Label><Input id="daily-report-date" type="date" value={date} onChange={(event) => setDate(event.target.value)} /></div>{isOwner && allSites.length > 1 && <div className="space-y-1.5"><Label htmlFor="daily-report-site">{t("site")}</Label><Select value={siteId} onValueChange={setSiteId}><SelectTrigger id="daily-report-site" className="min-w-48"><SelectValue /></SelectTrigger><SelectContent>{allSites.map((site: any) => <SelectItem key={site.id} value={String(site.id)}>{site.name}</SelectItem>)}</SelectContent></Select></div>}<Button className="min-h-11" onClick={() => create.mutate()} disabled={readOnly || !siteId || !date || create.isPending}>{t("daily_report_create")}</Button><p className="text-xs text-muted-foreground sm:ml-auto">{t("daily_report_optional")}</p></CardContent></Card>
    {editing && <DailySiteReportForm report={editing} onClose={() => setEditing(null)} />}
    {isLoading && <div className="space-y-2"><Skeleton className="h-48" /><Skeleton className="h-48" /></div>}
    {isError && <p role="alert" className="text-sm text-destructive">{t("daily_reports_load_failed")}</p>}
    {!isLoading && !isError && data.length === 0 && <Card><CardContent className="flex min-h-40 flex-col items-center justify-center text-center"><FileText className="mb-3 h-7 w-7 text-muted-foreground" aria-hidden="true"/><p className="text-sm text-muted-foreground">{t("daily_reports_empty")}</p></CardContent></Card>}
    {filtered && <Button variant="outline" onClick={()=>setFiltered(false)}>{tr("Tous les rapports","All reports","Todos os relatórios")}</Button>}
    {filtered && !isLoading && !!data.length && !data.some(i=>i.report.reportDate===date) && <p>{t("daily_reports_empty")}</p>}
    <div className="grid gap-3 xl:grid-cols-2">{data.filter(item=>!filtered || item.report.reportDate===date).map(item=>{
      const row=history.isSuccess && canAccess("cashControl") && !historicalSite(user,Number(siteId)) && String(item.report.siteId)===siteId && records.get(item.report.reportDate);
      return <DailySiteReportCard key={item.report.id} item={item} onEdit={setEditing} readOnly={readOnly}
        cashControl={row && <Link className="block rounded-lg bg-primary/5 p-3 text-sm font-semibold text-primary"
          href={"/pilotage?view=treasury&section=cash&site="+siteId+"&day="+row.day}>
          {t("cashControl")} · {status[row.status]} ↗
          {hasGap(row) && <span className="mt-1 block text-xs">{tr("Écarts","Differences","Diferenças")} · {tr("Espèces","Cash","Numerário")} {signed(row.cashGap!)} · Mobile {signed(row.mobileGap!)} {row.currency}</span>}
        </Link>} />;
    })}</div>
  </div>;
}

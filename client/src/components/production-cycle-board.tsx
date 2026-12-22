import { OrderIdentity } from "@/components/order-identity";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Activity, AlertTriangle, ArrowRight, Clock3, Play, Plus, Square, Trash2, WashingMachine, XCircle } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import { useOrderLabels } from "@/components/order-workspace";
import { acceptsLoad } from "@shared/workshop";
import { api } from "@shared/routes";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import type { Machine } from "@shared/schema";

type CycleOrder = {
  id: number;
  orderId: number;
  legacyOrderNumber?: number;
  orderReference?: string | null;
  customerName: string;
  weightKg: string;
  status: string;
};

export type ProductionCycle = {
  siteId: number;
  id: number;
  machineId: number;
  machineName: string;
  stage: "washing" | "drying";
  status: "preparing" | "running";
  capacityKg: string;
  totalWeightKg: string;
  plannedDurationMinutes: number;
  startedAt: string | null;
  orders: CycleOrder[];
};

export function ProductionCycleBoard({ focusCycleId, onFocusChange }: { focusCycleId?: number; onFocusChange?: (id:number|null)=>void } = {}) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [stage, setStage] = useState<"washing" | "drying">("washing");
  const [machineId, setMachineId] = useState("");
  const [duration, setDuration] = useState("45");
  const { data: machines = [] } = useQuery<Machine[]>({ queryKey: ["/api/machines"], refetchOnMount: "always" });
  const { data: cycles = [], isError } = useQuery<ProductionCycle[]>({ queryKey: ["/api/production-cycles"], refetchInterval: 30000, refetchOnMount: "always" });
  const { data: orders = [], isError: candidateError } = useQuery<any[]>({
    queryKey: ["/api/production-cycles/candidates"], enabled: cycles.some(c=>c.status==="preparing"), refetchOnMount: "always", refetchInterval: 30000
  });

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ["/api/production-cycles/candidates"] });
    queryClient.invalidateQueries({ queryKey: ["/api/workshop"] });
    queryClient.invalidateQueries({ queryKey: ["/api/reception"] });
    queryClient.invalidateQueries({ queryKey: [api.orders.get.path] });
    queryClient.invalidateQueries({ queryKey: ["/api/production-cycles"] });
    queryClient.invalidateQueries({ queryKey: ["/api/machines"] });
    queryClient.invalidateQueries({ queryKey: ["/api/orders"] });
    queryClient.invalidateQueries({ queryKey: ["/api/analytics/decision-cockpit"] });
  };

  const createCycle = useMutation({
    mutationFn: () => apiRequest("POST", "/api/production-cycles", {
      machineId: Number(machineId),
      stage,
      plannedDurationMinutes: Number(duration),
    }),
    onSuccess: async (response) => {
      refresh();
      if(onFocusChange) onFocusChange((await response.json()).id);
      setMachineId("");
      toast({ title: t("cycle_created") });
    },
    onError: (error: Error) => toast({ title: t("error"), description: error.message, variant: "destructive" }),
  });

  const displayed = focusCycleId ? cycles.filter(c=>c.id===focusCycleId) : cycles;
  const eligibleMachines = machines.filter((machine) =>
    machine.status === "active" && Number(machine.capacityKg)>0 && !cycles.some(c=>c.machineId===machine.id) && machine.type === (stage === "washing" ? "washer" : "dryer"),
  );

  return (
    <section aria-labelledby="production-cycles-title" className="space-y-4" data-testid="section-production-cycles">
      <div>
        <h2 id="production-cycles-title" className="text-xl font-bold font-display">{t("production_cycles")}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{t("production_cycles_help")}</p>
      </div>

      {!focusCycleId && <Card className="border-cyan-200 bg-cyan-50/40 dark:border-cyan-900 dark:bg-cyan-950/10">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <WashingMachine className="h-4 w-4" aria-hidden="true" />
            {t("prepare_cycle")}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <form
            className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-[1fr_1.4fr_1fr_auto] lg:items-end"
            onSubmit={(event) => {
              event.preventDefault();
              if (machineId) createCycle.mutate();
            }}
          >
            <div className="space-y-2">
              <Label htmlFor="cycle-stage">{t("production_stage")}</Label>
              <Select value={stage} onValueChange={(value: "washing" | "drying") => { setStage(value); setMachineId(""); }}>
                <SelectTrigger id="cycle-stage"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="washing">{t("stage_washing")}</SelectItem>
                  <SelectItem value="drying">{t("stage_drying")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="cycle-machine">{t("machine")}</Label>
              <Select value={machineId} onValueChange={setMachineId}>
                <SelectTrigger id="cycle-machine"><SelectValue placeholder={t("select_machine")} /></SelectTrigger>
                <SelectContent>
                  {eligibleMachines.map((machine) => (
                    <SelectItem key={machine.id} value={String(machine.id)}>
                      {machine.name} · {Number(machine.capacityKg).toLocaleString()} kg
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="cycle-duration">{t("planned_duration_minutes")}</Label>
              <Input id="cycle-duration" type="number" required min="1" max="100000" value={duration} onChange={(event) => setDuration(event.target.value)} />
            </div>
            <Button type="submit" className="min-h-11" disabled={!eligibleMachines.some(m=>String(m.id)===machineId) || createCycle.isPending}>
              <Plus className="mr-2 h-4 w-4" aria-hidden="true" />
              {t("prepare_cycle")}
            </Button>
          </form>
        </CardContent>
      </Card>}

      {isError || (candidateError && displayed.some(c=>c.status==="preparing")) ? (
        <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
          {t("production_cycles_migration_required")}
        </p>
      ) : displayed.length ? (
        <div className={focusCycleId ? "grid min-w-0 grid-cols-1" : "grid grid-cols-1 gap-4 xl:grid-cols-2"}>
          {displayed.map((cycle) => (
            <ProductionCycleCard key={cycle.id} cycle={cycle} orders={orders as any[]} onChanged={refresh} onFinished={focusCycleId ? ()=>onFocusChange?.(null) : undefined} />
          ))}
        </div>
      ) : (
        <div className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
          <Activity className="mx-auto mb-2 h-6 w-6 opacity-50" aria-hidden="true" />
          {t("no_active_cycles")}
        </div>
      )}
    </section>
  );
}

function ProductionCycleCard({ cycle, orders, onChanged, onFinished }: { onFinished?:()=>void; cycle: ProductionCycle; orders: any[]; onChanged: () => void }) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const [orderId, setOrderId] = useState("");
  const [weight, setWeight] = useState("");
  const [cancelConfirmOpen, setCancelConfirmOpen] = useState(false);
  const capacity = Number(cycle.capacityKg);
  const total = Number(cycle.totalWeightKg);
  const percentage = capacity > 0 ? Math.min(100, (total / capacity) * 100) : 0;
  const elapsedMinutes = cycle.startedAt ? Math.max(0, Math.floor((Date.now() - new Date(cycle.startedAt).getTime()) / 60000)) : 0;
  const durationVariance = cycle.status === "running" ? elapsedMinutes - cycle.plannedDurationMinutes : 0;
  const includedIds = new Set(cycle.orders.map((order) => order.orderId));
  const label=useOrderLabels();
  const excess = Math.round((total+Number(weight))*100)>Math.round(capacity*100);
  const candidates = orders.filter((order) => order.siteId===cycle.siteId && acceptsLoad(cycle.stage, order.status, order.waitingForDryer) && !includedIds.has(order.id));

  const mutation = useMutation({
    mutationFn: async ({ action, targetOrderId }: { action: "add" | "remove" | "start" | "complete" | "cancel"; targetOrderId?: number }) => {
      if (action === "add") return apiRequest("POST", `/api/production-cycles/${cycle.id}/orders`, { orderId: Number(orderId), weightKg: Number(weight) });
      if (action === "remove") return apiRequest("DELETE", `/api/production-cycles/${cycle.id}/orders/${targetOrderId}`);
      if (action === "cancel") return apiRequest("DELETE", `/api/production-cycles/${cycle.id}`);
      return apiRequest("POST", `/api/production-cycles/${cycle.id}/${action}`);
    },
    onSuccess: (_, variables) => {
      onChanged();
      if (variables.action==="cancel" || variables.action==="complete") onFinished?.();
      setOrderId("");
      setWeight("");
      if (variables.action === "cancel") setCancelConfirmOpen(false);
      toast({ title: t(`cycle_${variables.action}_success`) });
    },
    onError: (error: Error) => toast({ title: t("error"), description: error.message, variant: "destructive" }),
  });

  return (
    <Card className={cycle.status === "running" ? "border-emerald-300 dark:border-emerald-900" : ""}>
      <CardHeader>
        <div className="flex items-start justify-between gap-3">
          <div>
            <CardTitle className="text-base">{cycle.machineName}</CardTitle>
            <p className="mt-1 text-sm text-muted-foreground">{t(`stage_${cycle.stage}`)} · {cycle.plannedDurationMinutes} min</p>
          </div>
          <Badge variant={cycle.status === "running" ? "default" : "secondary"}>{t(`cycle_status_${cycle.status}`)}</Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div>
          <div className="mb-2 flex items-center justify-between text-sm">
            <span>{t("machine_load")}</span>
            <strong className="font-mono">{total.toLocaleString()} / {capacity.toLocaleString()} kg · {percentage.toFixed(0)}%</strong>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label={t("machine_load")} aria-valuemin={0} aria-valuemax={capacity} aria-valuenow={total}>
            <div className={`h-full rounded-full ${percentage >= 85 ? "bg-emerald-600" : percentage >= 50 ? "bg-cyan-600" : "bg-amber-500"}`} style={{ width: `${percentage}%` }} />
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            {percentage < 50 ? t("cycle_load_low") : percentage <= 85 ? t("cycle_load_good") : t("cycle_load_optimal")}
          </p>
        </div>

        <div className="grid grid-cols-2 gap-3 rounded-xl border bg-muted/20 p-3 text-sm" data-testid={`cycle-metrics-${cycle.id}`}>
          <div>
            <span className="flex items-center gap-1 text-xs text-muted-foreground"><Clock3 className="h-3.5 w-3.5" />{t("planned_duration_minutes")}</span>
            <strong>{cycle.plannedDurationMinutes} min</strong>
          </div>
          <div>
            <span className="flex items-center gap-1 text-xs text-muted-foreground"><Clock3 className="h-3.5 w-3.5" />{t("elapsed_time", "Temps écoulé")}</span>
            <strong className={durationVariance > 15 ? "text-amber-700" : ""}>{cycle.status === "running" ? `${elapsedMinutes} min` : "—"}</strong>
          </div>
        </div>
        {cycle.status === "running" && durationVariance > 15 && (
          <p className="flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900" role="alert" data-testid={`cycle-duration-alert-${cycle.id}`}>
            <AlertTriangle className="h-4 w-4 shrink-0" />
            {t("cycle_duration_overrun", "Cycle en retard par rapport à la durée planifiée")}: +{durationVariance} min
          </p>
        )}

        <ul className="divide-y rounded-lg border">
          {cycle.orders.map((order) => (
            <li key={order.id} className="flex items-center justify-between gap-3 p-3 text-sm">
              <span className="min-w-0">
                <OrderIdentity order={order.legacyOrderNumber
                  ? order
                  : orders.find(candidate => candidate.id === order.orderId) ?? {orderReference: order.orderReference}} />
                <span className="ml-2 text-muted-foreground">{order.customerName}</span>
              </span>
              <span className="flex shrink-0 items-center gap-2">
                <span className="font-mono">{Number(order.weightKg).toLocaleString()} kg</span>
                {cycle.status === "preparing" && (
                  <Button variant="ghost" size="icon" className="h-9 w-9 text-destructive" onClick={() => mutation.mutate({ action: "remove", targetOrderId: order.orderId })} aria-label={t("remove_order_from_cycle")}>
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </Button>
                )}
              </span>
            </li>
          ))}
        </ul>

        {cycle.status === "preparing" ? (
          <>
            <form className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_110px_auto] sm:items-end" onSubmit={(event) => { event.preventDefault(); if (orderId && weight) mutation.mutate({ action: "add" }); }}>
              <div className="space-y-2">
                <Label htmlFor={`cycle-order-${cycle.id}`}>{t("add_order_to_cycle")}</Label>
                <Select value={orderId} onValueChange={setOrderId}>
                  <SelectTrigger id={`cycle-order-${cycle.id}`}><SelectValue placeholder={t("select_order")} /></SelectTrigger>
                  <SelectContent>
                    {candidates.map((order) => <SelectItem key={order.id} value={String(order.id)}><OrderIdentity order={order} /> · {order.customer?.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor={`cycle-weight-${cycle.id}`}>{t("weight_kg")}</Label>
                <Input id={`cycle-weight-${cycle.id}`} type="number" min="0.01" step="0.01" value={weight} onChange={(event) => setWeight(event.target.value)} />
              </div>
              <Button type="submit" variant="outline" className="min-h-11" disabled={!candidates.some(o=>String(o.id)===orderId) || !(Number(weight)>0) || excess || mutation.isPending}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span className="sr-only">{t("add_order_to_cycle")}</span>
              </Button>
            </form>
            {excess && <p role="alert" className="text-sm text-destructive">
              {label("Capacité disponible","Remaining capacity","Capacidade restante")} · {Number((capacity-total).toFixed(2))} kg
            </p>}
            <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
              <Button className="min-h-11" disabled={!cycle.orders.length || mutation.isPending} onClick={() => mutation.mutate({ action: "start" })}>
                <Play className="mr-2 h-4 w-4" aria-hidden="true" /> {t("start_cycle")}
              </Button>
              <Button type="button" variant="outline" className="min-h-11 text-destructive" disabled={mutation.isPending} onClick={() => setCancelConfirmOpen(true)} data-testid={`button-cancel-cycle-${cycle.id}`}>
                <XCircle className="mr-2 h-4 w-4" aria-hidden="true" />
                {t("cancel_cycle", "Annuler la préparation")}
              </Button>
            </div>
          </>
        ) : (
          <Button className="min-h-11 w-full" variant="outline" disabled={mutation.isPending} onClick={() => mutation.mutate({ action: "complete" })}>
            <Square className="mr-2 h-4 w-4" aria-hidden="true" />
            {t("complete_cycle")}
            <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" />
          </Button>
        )}
        <AlertDialog open={cancelConfirmOpen} onOpenChange={setCancelConfirmOpen}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{t("cancel_cycle", "Annuler la préparation")}</AlertDialogTitle>
              <AlertDialogDescription>
                {t("cancel_cycle_confirm", "Annuler cette préparation de cycle ? Les commandes seront retirées de cette préparation.")}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={mutation.isPending}>{t("cancel", "Retour")}</AlertDialogCancel>
              <AlertDialogAction
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                disabled={mutation.isPending}
                onClick={(event) => {
                  event.preventDefault();
                  mutation.mutate({ action: "cancel" });
                }}
                data-testid={`button-confirm-cancel-cycle-${cycle.id}`}
              >
                {mutation.isPending ? t("deleting", "Annulation…") : t("confirm", "Confirmer")}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </CardContent>
    </Card>
  );
}

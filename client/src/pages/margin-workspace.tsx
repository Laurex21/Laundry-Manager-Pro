import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Decimal } from "decimal.js";
import {
  ArrowRight,
  Check,
  ClipboardCheck,
  FileSearch,
  LayoutDashboard,
  Lightbulb,
  SlidersHorizontal,
  TrendingUp,
  TriangleAlert,
  Undo2,
} from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { useInventoryLabels } from "./inventory-model";
import {
  marginBasis,
  marginPoint,
  serviceResults,
  totals,
  type MarginReport,
  type MarginContext,
} from "@shared/production-margins";
import { numeric, priceForGoal, simulate } from "@shared/margin-simulation";
import { Goal, Simulator, type SavedTrial, type Seed } from "./margin-simulator";
import { BranchComparison, Trend, ExpenseBreakdown } from "./margin-charts";
import "./margin-workspace.css";

export type MarginView = "overview" | "trial" | "advice";
type Props = {
  report: MarginReport;
  name: string;
  view: MarginView;
  show: (view: MarginView) => void;
  detail: (filter: string, key?: string) => void;
};
type Advice = {
  id: string;
  title: string;
  note: string;
  button: string;
  run: () => void;
  kind: "loss" | "pending" | "price" | "win";
};
export function MarginWorkspace({ report, name, view, show, detail }: Props) {
  const { l, number, money, currency } = useInventoryLabels();
  const { user, userRole } = useAuth();
  const [goal, setGoal] = useState("30");
  const [examined, mark] = useState<string[]>([]);
  const [archive, setArchive] = useState(false);
  const [saved, save] = useState<SavedTrial>();
  const [launch, start] = useState<{ id: number; initial?: Seed | SavedTrial } | undefined>(
    view === "trial" ? { id: 1 } : undefined,
  );
  const { orders, month, site } = report;
  const query = useQuery<MarginContext>({
    queryKey: ["/api/reports/production-margins/context?month=" + month, site, user?.id, userRole],
    enabled: view === "overview",
    staleTime: 180000,
    gcTime: 0,
    retry: false,
  });
  const context = query.data?.month === month && query.data.site === site && !query.isError ? query.data : null;
  const digits = currency.trim() === "FCFA" ? 0 : 2;
  function navigate(tab: MarginView, initial?: Seed | SavedTrial) {
    if (tab === "trial" && (!launch || initial)) start({ id: (launch?.id ?? 0) + 1, initial });
    if (initial && "goal" in initial) setGoal(initial.goal);
    if (tab === "advice") setArchive(false);
    show(tab);
    requestAnimationFrame(() => document.getElementById("mw-nav")?.scrollIntoView({ block: "nearest" }));
  }
  const actual = orders.filter((o) => marginBasis(o) === "actual");
  const estimated = orders.filter((o) => marginBasis(o) === "estimated");
  const pending = orders.filter((o) => marginBasis(o) === "pending");
  const done = orders.length - pending.length;
  const percent = orders.length ? (100 * done) / orders.length : 0;
  const excluded = money(totals(pending.flatMap((o) => o.lines)).revenue);
  const real = l("Marge réelle", "Actual margin", "Margem real");
  const estimate = l("Marge estimée", "Estimated margin", "Margem estimada");
  const calculated = l("Commandes calculées", "Calculated orders", "Pedidos calculados");
  const missing = l("À compléter", "Incomplete", "A completar");
  const advice = l("Conseils", "Advice", "Conselhos");
  const sim = l("Simulateur", "Simulator", "Simulador");
  const orderLabel = (n: number) => (n === 1 ? l("commande", "order", "pedido") : l("commandes", "orders", "pedidos"));
  const rate = (v: number | null) => (v == null ? "—" : number(v, 1) + " %");
  const suggestions: Advice[] = [];
  const kinds = {
    loss: l("À corriger", "Review", "A corrigir"),
    pending: missing,
    price: l("Tarif à étudier", "Price review", "Rever preço"),
    win: l("Point fort", "Highlight", "Ponto forte"),
  };
  const see = l("Voir les commandes", "View orders", "Ver pedidos");
  for (const group of [actual, estimated]) {
    const losses = group
      .map((o) => ({ id: o.id, no: o.number, margin: totals(o.lines).margin }))
      .filter((o) => o.margin < 0)
      .sort((a, b) => a.margin - b.margin);
    if (losses.length)
      suggestions.push({
        id: "loss-" + (group === actual) + "-" + JSON.stringify(losses),
        kind: "loss",
        title: l("Perte sur la commande nº ", "Loss on order #", "Perda no pedido nº ") + losses[0].no,
        note:
          (group === actual ? real : estimate) +
          " · " +
          money(losses[0].margin) +
          " · " +
          losses.length +
          " " +
          l("à perte", "at a loss", "com prejuízo"),
        button: see,
        run: () => detail("loss"),
      });
  }
  if (pending.length)
    suggestions.push({
      kind: "pending",
      id: "pending-" + pending.map((o) => [o.id, ...o.issues].join("-")).join(",") + excluded,
      title: missing + " · " + pending.length + " " + orderLabel(pending.length),
      note:
        excluded +
        " " +
        l(
          "de revenus identifiés hors calcul. Consultez les étapes à compléter pour chaque commande.",
          "in known revenue excluded. Check the missing steps on each order.",
          "de receita identificada excluída. Veja as etapas de cada pedido.",
        ),
      button: l("Examiner les blocages", "Review issues", "Rever pendências"),
      run: () => detail("pending"),
    });
  const groups = serviceResults(
    orders.filter((o) => !["cancelled", "canceled", "cancellation_requested"].includes(o.status)),
  );
  const threshold = numeric(goal, 95);
  if (estimated.length && !actual.length && !estimated.some((o) => o.cycles.length)) {
    suggestions.push({
      kind: "pending",
      id: "cycles-" + estimated.length,
      title: l("Mesurer les coûts réels", "Record actual costs", "Medir os custos reais"),
      note: l(
        "Ces marges reposent sur des estimations. Dans l’Atelier, associez les commandes aux cycles, indiquez les poids et validez les dosages et les charges.",
        "These margins are estimates. In Workshop, link orders to cycles, enter weights and approve doses and costs.",
        "Margens estimadas. Na Oficina, vincule pedidos a ciclos, indique pesos e valide dosagens e custos.",
      ),
      button: l("Voir les estimations", "View estimates", "Ver estimativas"),
      run: () => detail("estimated"),
    });
  }
  const best = groups
    .filter((g) => g.basis === "actual" && g.result!.margin > 0)
    .sort((a, b) => b.result!.margin - a.result!.margin)[0];
  if (threshold) {
    for (const basis of ["actual", "estimated"]) {
      const weakest = groups
        .filter(
          (g) =>
            g.basis === basis &&
            g.quantity >= 0.000001 &&
            g.result?.rate != null &&
            g.result.rate < threshold.toNumber() &&
            g.result.cost > 0,
        )
        .sort((a, b) => a.result!.rate! - b.result!.rate!)[0];
      if (!weakest) continue;
      const unit = weakest.unit === "piece" ? l("pièce", "item", "peça") : weakest.unit;
      const cost = new Decimal(weakest.result!.cost).div(weakest.quantity.toFixed(6)).toDecimalPlaces(6);
      const price = priceForGoal(cost, threshold, digits);
      if (!numeric(cost.toFixed()) || !numeric(String(price))) continue;
      const seed = { key: weakest.key, cost: cost.toFixed(), price: String(price) };
      suggestions.push({
        kind: "price",
        id: "price-" + weakest.id + "-" + goal + "-" + JSON.stringify(weakest.result),
        title: weakest.name + " · " + l("viser ", "target ", "meta ") + goal + " %",
        note:
          (basis === "actual" ? real : estimate) +
          " " +
          rate(weakest.result!.rate) +
          " · " +
          l("Coût moyen", "Average cost", "Custo médio") +
          " " +
          money(cost.toNumber()) +
          "/" +
          unit +
          ". " +
          l(
            "Testez le tarif standard hors remise",
            "Test the standard rate before discounts",
            "Teste o preço normal sem descontos",
          ) +
          " · " +
          money(price) +
          "/" +
          unit +
          ".",
        button: l("Simuler ce tarif", "Test this price", "Simular preço"),
        run: () => navigate("trial", seed),
      });
    }
  }
  if (best)
    suggestions.push({
      kind: "win",
      id: "best-" + best.id + "-" + best.result!.margin,
      title: best.name,
      note:
        l("Meilleure marge réelle du mois", "Highest actual margin this month", "Maior margem real do mês") +
        " · " +
        money(best.result!.margin) +
        " · " +
        best.count +
        " " +
        orderLabel(best.count),
      button: l("Voir le service", "View service", "Ver serviço"),
      run: () => detail("actual", best.key),
    });
  const open = suggestions.filter((s) => !examined.includes(s.id));
  const savedResult = saved && simulate(saved.trial, saved.goal, digits);
  const tabs = [
    { id: "overview", label: l("Vue d’ensemble", "Overview", "Visão geral"), icon: LayoutDashboard },
    { id: "trial", label: sim, icon: SlidersHorizontal },
    { id: "advice", label: advice, icon: Lightbulb },
  ] as const;
  return (
    <>
      <nav className="mw-tabs" id="mw-nav" aria-label={l("Rentabilité", "Profitability", "Rentabilidade")}>
        {tabs.map((t) => (
          <button key={t.id} data-testid={"mw-" + t.id} aria-pressed={view === t.id} onClick={() => navigate(t.id)}>
            <t.icon />
            {t.label}
            {t.id === "advice" && <b>{open.length}</b>}
          </button>
        ))}
      </nav>
      {view === "overview" && (
        <>
          <div className="mw-metrics">
            {[actual, estimated].map((group, i) => {
              const sum = totals(group.flatMap((o) => o.lines));
              return (
                <button
                  key={i}
                  className={"mw-panel mw-stack " + (!i ? "mw-navy" : "")}
                  onClick={() => detail(i ? "estimated" : "actual")}
                >
                  <span className="mw-row">
                    {i ? estimate : real}
                    {i ? <FileSearch /> : <TrendingUp />}
                  </span>
                  <strong>{group.length ? money(sum.margin) : "—"}</strong>
                  <span>
                    <span className="mw-tag">{rate(sum.rate)}</span> {group.length} {orderLabel(group.length)}
                  </span>
                </button>
              );
            })}
            <button className="mw-panel mw-stack" onClick={() => detail(pending.length ? "pending" : "done")}>
              <span className="mw-row">
                {calculated}
                <ClipboardCheck />
              </span>
              <span className="mw-row">
                <strong>
                  {done} / {orders.length}
                </strong>
                {orders.length ? rate(percent) : "—"}
              </span>
              <span className="mw-bar">
                <i style={{ width: percent + "%" }} />
              </span>
              <small>
                {missing} · {pending.length} · {excluded} {l("hors calcul", "excluded", "excluídos")}
              </small>
            </button>
          </div>
          {open[0] && (
            <button className="mw-panel mw-call" onClick={() => navigate("advice")}>
              {open[0].kind === "win" ? <TrendingUp /> : <TriangleAlert />}
              <span>
                {open[0].title}
                <small>{open[0].note}</small>
              </span>
              <b>{advice} →</b>
            </button>
          )}
          <div className="mw-columns">
            {context ? (
              <Trend points={[...context.history, marginPoint(month, orders)]} />
            ) : (
              <div className="mw-panel">
                {query.isError ? (
                  <button onClick={() => void query.refetch()}>
                    {l(
                      "Historique indisponible · Réessayer",
                      "History unavailable · Retry",
                      "Histórico indisponível · Tentar novamente",
                    )}
                  </button>
                ) : (
                  l("Chargement de l’historique…", "Loading history…", "Carregando histórico…")
                )}
              </div>
            )}
            <ExpenseBreakdown actual={actual} />
          </div>
          {context && userRole === "owner" && context.branches.length > 0 && (
            <BranchComparison
              branches={[
                ...context.branches,
                {
                  id: site,
                  name,
                  count: actual.length,
                  value: actual.length ? totals(actual.flatMap((o) => o.lines)) : null,
                },
              ]}
            />
          )}
        </>
      )}
      {launch && (
        <div style={{ display: view === "trial" ? "contents" : "none" }}>
          <h3>{l("Simulateur de tarifs", "Price simulator", "Simulador de preços")}</h3>
          <Simulator
            key={launch.id}
            initial={launch.initial}
            report={report}
            goal={goal}
            setGoal={setGoal}
            digits={digits}
            saved={saved}
            save={save}
          />
        </div>
      )}
      {view === "advice" && (
        <>
          <div className="mw-row">
            <h3>{l("Recommandations", "Recommendations", "Recomendações")}</h3>
            <button className="mw-light" onClick={() => navigate("trial")}>
              <SlidersHorizontal />
              {l("Simuler un tarif", "Simulate price", "Simular preço")}
            </button>
          </div>
          {saved && savedResult && (
            <div className="mw-inset mw-row">
              <div>
                <b>
                  {l("Simulation retenue", "Saved simulation", "Simulação guardada")} · {saved.trial.line.name}
                </b>
                <small>
                  {money(savedResult.margin)} · {rate(savedResult.rate)}
                </small>
              </div>
              <div className="mw-inline">
                <button className="mw-cta" onClick={() => navigate("trial", saved)}>
                  {l("Reprendre", "Resume", "Retomar")}
                </button>
                <button onClick={() => save(undefined)}>{l("Oublier", "Forget", "Remover")}</button>
              </div>
            </div>
          )}
          <div className="mw-tabs">
            <button aria-pressed={!archive} onClick={() => setArchive(false)}>
              {l("À traiter", "Open", "Pendentes")} · {open.length}
            </button>
            <button aria-pressed={archive} onClick={() => setArchive(true)}>
              {l("Examinées", "Reviewed", "Revistas")} · {suggestions.length - open.length}
            </button>
          </div>
          <details className="mw-panel">
            <summary>
              <SlidersHorizontal />
              {l("Règles de détection", "Detection rules", "Regras de análise")} · {threshold ? goal + " %" : "—"}
            </summary>
            <div className="mw-stack">
              <Goal goal={goal} setGoal={setGoal} />
              <p>
                {l(
                  "Les pertes et les commandes incomplètes passent en premier. Pour chaque type de marge, le service le plus éloigné sous l’objectif est proposé en simulation. Les commandes annulées sont exclues des conseils tarifaires. Le point fort est le service à la plus forte marge réelle en valeur.",
                  "Losses and incomplete orders come first. Each basis highlights the service furthest below target. Price advice excludes cancelled orders. The highlight is the largest positive actual margin.",
                  "Perdas e pedidos incompletos primeiro. Cada tipo indica o serviço mais abaixo da meta. Preços excluem cancelamentos. O destaque é a maior margem real positiva.",
                )}
              </p>
              <small>
                {l(
                  "Marge en % = (revenu − coût) / revenu × 100. Le tarif cible est arrondi au-dessus.",
                  "Margin % = (revenue − cost) / revenue × 100. Target price rounded up.",
                  "Margem % = (receita − custo) / receita × 100. Preço arredondado para cima.",
                )}
              </small>
            </div>
          </details>
          {suggestions
            .filter((s) => examined.includes(s.id) === archive)
            .map((s) => (
              <article className={"mw-panel mw-advice mw-" + s.kind} key={s.id}>
                <div>
                  <span className="mw-tag">{kinds[s.kind]}</span>
                  <h3>{s.title}</h3>
                  <p>{s.note}</p>
                </div>
                <div className="mw-stack">
                  <button className="mw-light" onClick={s.run}>
                    {s.button}
                    <ArrowRight />
                  </button>
                  <button onClick={() => mark(archive ? examined.filter((id) => id !== s.id) : [...examined, s.id])}>
                    {archive ? (
                      <>
                        <Undo2 />
                        {l("Rouvrir", "Reopen", "Reabrir")}
                      </>
                    ) : (
                      <>
                        <Check />
                        {l("Marquer comme examinée", "Mark reviewed", "Marcar como revista")}
                      </>
                    )}
                  </button>
                </div>
              </article>
            ))}
          {!(archive ? suggestions.length - open.length : open.length) && (
            <p role="status" className="mw-panel">
              {l(
                "Aucune recommandation dans cette liste.",
                "No recommendations here.",
                "Nenhuma recomendação nesta lista.",
              )}
            </p>
          )}
          <small>
            {l(
              "Le suivi et la simulation sont temporaires sur cette page, pour l’agence et le mois sélectionnés. Aucun tarif n’est modifié.",
              "Reviews and simulation last on this page for this month and branch. No prices are changed.",
              "Revisão e simulação temporárias nesta página, agência e mês. Nenhum preço é alterado.",
            )}
          </small>
        </>
      )}
    </>
  );
}

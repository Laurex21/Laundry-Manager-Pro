import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import {
  ArrowRight,
  CalendarDays,
  ChevronDown,
  CircleHelp,
  RefreshCw,
  Layers,
  ReceiptText,
  TrendingUp,
  AlertCircle,
  WashingMachine,
} from "lucide-react";
import { useInventoryLabels } from "./inventory-model";
import { financialRefresh } from "@/lib/financial-queries";
import { useAuth } from "@/hooks/use-auth";
import {
  type MarginReport,
  type MarginOrder,
  type MarginIssue,
  marginBasis,
  marginSteps,
  type MarginStep,
  serviceKey,
  serviceResults,
  totals,
} from "@shared/production-margins";
import { MarginGuidance, stepLabel } from "./margin-guidance";
import { MarginRates } from "./margin-rates";
import "./production-margins.css";
import { MarginWorkspace, type MarginView } from "./margin-workspace";

type Props = {
  site: { id: number; name: string } | null;
  cycle: string | null;
  initialMonth?: string;
  initialFilter?: string;
};
function useMarginLabels() {
  const labels = useInventoryLabels(),
    { l, number } = labels;
  const reasons: Record<MarginIssue, string> = {
    estimate: l("Coût unitaire manquant", "Missing unit cost", "Custo unitário em falta"),
    cycle: l("Aucun cycle associé", "No linked cycle", "Sem ciclo associado"),
    inProgress: l("Cycle non terminé", "Cycle unfinished", "Ciclo não concluído"),
    approval: l("Dosages à valider", "Dosing pending approval", "Dosagens por validar"),
    weight: l("Poids à vérifier", "Check weights", "Conferir pesos"),
    charges: l("Charges à renseigner", "Missing expenses", "Custos a preencher"),
    price: l("Produit sans coût", "Unpriced product", "Produto sem custo"),
    subscription: l("Part de formule à vérifier", "Check plan share", "Conferir parcela do plano"),
    pending: l("Annulation à examiner", "Cancellation pending", "Cancelamento pendente"),
    pricing: l("Tarif à vérifier", "Check pricing", "Conferir preço"),
  };
  return {
    ...labels,
    reasons,
    revenue: l("Revenu des services", "Service revenue", "Receita dos serviços"),
    direct: l("Hors formule et suppléments", "Direct sales and extras", "Fora do plano e adicionais"),
    included: l("Part des abonnements", "Membership share", "Parte das assinaturas"),
    cost: l("Coût de production", "Production cost", "Custo de produção"),
    real: l("Marge réelle", "Actual margin", "Margem real"),
    margin: l("Marge estimée", "Estimated margin", "Margem estimada"),
    missing: l("À compléter", "Incomplete", "A completar"),
    canceled: l("Annulée", "Cancelled", "Cancelado"),
    provisional: l("Formule provisoire", "Provisional plan share", "Plano provisório"),
    rate: (n: number | null) => (n == null ? "—" : number(n, 1) + " %"),
    quantity: (u: string, n: number) =>
      number(n, 3) +
      " " +
      (u === "kg" ? "kg" : l(n === 1 ? "pièce" : "pièces", n === 1 ? "piece" : "pieces", n === 1 ? "peça" : "peças")),
  };
}
const tone = (n: number) => (n < 0 ? "pm-loss" : "pm-green");
const voided = (o: MarginOrder) => ["cancelled", "canceled"].includes(o.status);
export default function Margins({ site, cycle, initialMonth = "", initialFilter = "" }: Props) {
  const { l, lang, money, margin, real, rate, cost, included, revenue, missing, quantity, provisional } =
    useMarginLabels();
  const { user, userRole } = useAuth();
  const client = useQueryClient();
  const [view, show] = useState<MarginView>("overview");
  const [month, setMonth] = useState(initialMonth);
  const [ordersView, setOrdersView] = useState(!!cycle || !!initialFilter);
  const [segment, segmentBy] = useState("");
  const [status, setStatus] = useState(initialFilter);
  const [service, setService] = useState("");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState("margin");
  const [limit, setLimit] = useState(20);
  const [opened, setOpen] = useState<number | null>(null);
  const path =
    "/api/reports/production-margins" +
    (cycle ? "?cycle=" + encodeURIComponent(cycle) : month ? "?month=" + encodeURIComponent(month) : "");
  const query = useQuery<MarginReport>({
    queryKey: [path, site?.id, user?.id, userRole],
    enabled: !!site,
    gcTime: 0,
    ...financialRefresh,
  });
  const report = query.data;
  const reset = () => {
    setSearch("");
    setOpen(null);
    setLimit(20);
    setService("");
  };
  if (!site)
    return (
      <p className="p-5">
        {l(
          "Choisissez une agence pour consulter les marges.",
          "Choose a branch to see margins.",
          "Selecione uma agência para ver as margens.",
        )}
      </p>
    );
  const valid = report && report.site === site.id && !query.isError;
  const orders = valid ? report.orders : [];
  const matched = orders.filter((o) => {
    if ((segment === "member" && !o.plan) || (segment === "direct" && o.plan)) return false;
    const basis = marginBasis(o);
    if (["actual", "estimated", "pending"].includes(status)) return basis === status;
    if (status === "loss") return basis !== "pending" && totals(o.lines).margin < 0;
    if (status === "done") return basis !== "pending";
    return true;
  });
  const svc = serviceResults(matched).sort((a, b) => {
    if (!a.result || !b.result) return Number(!!b.result) - Number(!!a.result);
    if (sort === "rate") return (b.result.rate ?? -Infinity) - (a.result.rate ?? -Infinity);
    return (b.result.margin - a.result.margin) * (sort === "low" ? -1 : 1);
  });
  const choices = Array.from(new Map(svc.map((s) => [s.key, s])).values());
  const detailed = matched.filter(
    (o) =>
      (!service || o.lines.some((i) => serviceKey(i) === service)) &&
      [o.number, o.reference, o.plan, ...o.lines.map((i) => i.name)].some((x) =>
        String(x ?? "")
          .toLowerCase()
          .includes(search.trim().toLowerCase()),
      ),
  );
  if (status === "pending") detailed.sort((a, b) => Number(voided(a)) - Number(voided(b)));
  const rows = ordersView ? detailed : matched;
  const rateMap = new Map(report?.rates?.map((r) => [serviceKey(r), r]));
  const steps = marginSteps(rows, rateMap);
  const ready = rows.filter((o) => marginBasis(o) !== "pending");
  const pending = rows.length - ready.length;
  const bases = ready.length ? ["actual", "estimated"] : [status === "estimated" ? "estimated" : "actual"];
  const partialRevenue = totals(rows.filter((o) => marginBasis(o) === "pending").flatMap((o) => o.lines)).revenue;

  const orderTitle = l("Par commande", "By order", "Por pedido");
  const top = () => document.getElementById("pm-results")?.scrollIntoView({ block: "start" });
  const selectTab = (orders: boolean, key = "") => {
    reset();
    setService(key);
    setOrdersView(orders);
    requestAnimationFrame(top);
  };
  const serviceLabel = l("Par service", "By service", "Por serviço");
  const current = month || report?.month || new Date().toISOString().slice(0, 7);
  const [year, monthPart] = current.split("-");
  const updatePeriod = (value: string) => {
    setMonth(value);
    reset();
  };
  const monthFormatter = new Intl.DateTimeFormat(lang, { month: "long", timeZone: "UTC" });
  const monthLabel = l("Mois de production", "Production month", "Mês de produção");
  return (
    <div className="pm" data-testid="production-margins">
      <div className="pm-title">
        <div>
          <h2>{l("Coûts et rentabilité", "Costs and profitability", "Custos e rentabilidade")}</h2>
          <small>
            {site.name} · {l("Hors transport", "Excludes transport", "Sem transporte")}
          </small>
        </div>
        <button
          disabled={query.isFetching}
          onClick={() => {
            void query.refetch();
            void client.invalidateQueries({
              predicate: (q) => String(q.queryKey[0]).startsWith("/api/reports/production-margins/context?"),
            });
          }}
          aria-label={l("Actualiser", "Refresh", "Atualizar")}
        >
          <RefreshCw className={query.isFetching ? "animate-spin" : ""} />
        </button>
      </div>
      {cycle && (
        <small>
          {l(
            "Commandes du cycle sélectionné, avec toutes leurs étapes de production.",
            "Orders in the selected cycle, including all their production stages.",
            "Pedidos do ciclo selecionado com todas as etapas de produção.",
          )}
        </small>
      )}
      <div className="pm-filters">
        {cycle ? (
          <Link className="pm-reset" href="/pilotage?view=margins">
            <WashingMachine /> {l("Cycle", "Cycle", "Ciclo")} № {cycle} · {l("Effacer", "Clear", "Limpar")}
          </Link>
        ) : (
          <div className="pm-month">
            <CalendarDays />
            <select
              aria-label={monthLabel}
              value={monthPart}
              onChange={(e) => updatePeriod(year + "-" + e.target.value)}
            >
              {Array.from({ length: 12 }, (_, i) => (
                <option key={i} value={String(i + 1).padStart(2, "0")}>
                  {monthFormatter.format(new Date(Date.UTC(2020, i, 1)))}
                </option>
              ))}
            </select>
            <select
              aria-label={l("Année", "Year", "Ano")}
              value={year}
              onChange={(e) => updatePeriod(e.target.value + "-" + monthPart)}
            >
              {Array.from(
                {
                  length:
                    Math.max(Number(year), Number(report?.currentMonth?.slice(0, 4)) || new Date().getFullYear()) -
                    1999,
                },
                (_, i) => 2000 + i,
              )
                .reverse()
                .map((y) => (
                  <option key={y}>{y}</option>
                ))}
            </select>
          </div>
        )}
      </div>
      {query.isLoading ? (
        <p role="status">{l("Calcul des marges…", "Calculating margins…", "Calculando margens…")}</p>
      ) : !valid ? (
        <p role="alert" className="pm-note">
          {l(
            "Rapport indisponible. Vérifiez l’agence et actualisez.",
            "Report unavailable. Check branch and refresh.",
            "Relatório indisponível. Confira a agência e atualize.",
          )}
        </p>
      ) : (
        <>
          {!cycle && (
            <MarginWorkspace
              key={report.month}
              report={report}
              name={site.name}
              view={view}
              show={show}
              detail={(filter, key) => {
                show("overview");
                segmentBy("");
                setStatus(filter);
                selectTab(true, key);
                if (filter === "pending")
                  requestAnimationFrame(() =>
                    document.querySelector(".pm-pending")?.scrollIntoView({ block: "center" }),
                  );
              }}
            />
          )}
          <div style={{ display: cycle || view === "overview" ? "contents" : "none" }}>
            {!cycle && <h3>{l("Détail des marges", "Margin details", "Detalhe das margens")}</h3>}
            <div className="pm-filters">
              <select
                aria-label={l("Abonnements", "Memberships", "Assinaturas")}
                value={segment}
                onChange={(e) => {
                  segmentBy(e.target.value);
                  reset();
                }}
              >
                <option value="">{l("Tous les clients", "All customers", "Todos os clientes")}</option>
                <option value="member">{l("Abonnés", "With membership", "Com assinatura")}</option>
                <option value="direct">{l("Non-abonnés", "No plan", "Sem assinatura")}</option>
              </select>
              <select
                aria-label={l("État de la marge", "Margin status", "Estado da margem")}
                value={status}
                onChange={(e) => {
                  setStatus(e.target.value);
                  reset();
                }}
              >
                <option value="">{l("Tous les états", "All orders", "Todos os pedidos")}</option>
                <option value="actual">{l("Marges réelles", "Actual margins", "Margens reais")}</option>
                <option value="estimated">{l("Marges estimées", "Estimated margins", "Margens estimadas")}</option>
                <option value="done">{l("Calculées", "Calculated margins", "Margens calculadas")}</option>
                <option value="loss">{l("À perte", "Losses", "Com prejuízo")}</option>
                <option value="pending">{missing}</option>
              </select>
            </div>
            {bases.map((basis) => {
              const actual = basis === "actual";
              const group = ready.filter((o) => marginBasis(o) === basis);
              if (!group.length && ready.length) return null;
              const summary = totals(group.flatMap((o) => o.lines));
              const display = (value: number) => (group.length ? money(value) : "—");
              return (
                <div key={basis} className={"pm-cards pm-" + basis}>
                  <div className="pm-main">
                    <div>
                      {actual ? real : margin}
                      <TrendingUp />
                    </div>
                    <strong>{display(summary.margin)}</strong>
                    <small>
                      {group.length && summary.rate != null ? rate(summary.rate) + " · " : ""}
                      {group.length} / {rows.length}{" "}
                      {rows.length === 1 ? l("commande", "order", "pedido") : l("commandes", "orders", "pedidos")}
                    </small>
                  </div>
                  <div>
                    <div>{revenue}</div>
                    <strong>{display(summary.revenue)}</strong>
                    <small>
                      {included} · {display(summary.membership)}
                    </small>
                  </div>
                  <div>
                    <div>{cost}</div>
                    <strong>{display(summary.cost)}</strong>
                    <small>
                      {actual
                        ? l(
                            "Cycles terminés et validés",
                            "Completed and approved cycles",
                            "Ciclos concluídos e validados",
                          )
                        : l(
                            "Coûts estimés ou formule provisoire",
                            "Estimated costs or provisional plan",
                            "Custos estimados ou plano provisório",
                          )}
                    </small>
                  </div>
                </div>
              );
            })}
            {report.rates?.length > 0 && <MarginRates key={report.month} report={report} />}
            {!!pending && (
              <section className="pm-pending">
                <div className="pm-note">
                  <AlertCircle aria-hidden="true" />
                  <div>
                    <b role="status">
                      {missing} · {pending}
                    </b>
                    <br />
                    {l(
                      "Revenus identifiés exclus du calcul",
                      "Known revenue excluded from calculation",
                      "Receita identificada excluída do cálculo",
                    )}{" "}
                    · {money(partialRevenue)}
                  </div>
                  <button
                    onClick={() => {
                      if (!ordersView) reset();
                      const pendingRows = rows.filter((o) => marginBasis(o) === "pending");
                      setOpen((pendingRows.find((o) => !voided(o)) ?? pendingRows[0])?.id ?? null);
                      setStatus("pending");
                      setOrdersView(true);
                      requestAnimationFrame(top);
                    }}
                  >
                    {l("Examiner", "Review", "Rever")}
                    <ArrowRight />
                  </button>
                </div>
                <MarginGuidance steps={steps} owner={userRole === "owner"} site={site.id} compact />
              </section>
            )}
            {ready.some((o) => o.provisional) && (
              <small>
                {provisional} ·{" "}
                {l(
                  "La répartition peut évoluer jusqu’à la clôture.",
                  "Shares may change until closing.",
                  "A divisão pode mudar até ao fecho.",
                )}
              </small>
            )}
            <details className="pm-help">
              <summary>
                <CircleHelp />
                {l("Comment lire les marges ?", "How are margins calculated?", "Como interpretar as margens?")}
              </summary>
              <p>
                {l(
                  "Les marges réelles utilisent les coûts de tous les cycles terminés et validés. Les estimations restent séparées, même pour un même service. Elles concernent les commandes sans cycle des jours précédents ou déjà prêtes ou livrées, et les parts de formule provisoires. Une commande annulée sans cycle reste sans estimation.",
                  "Actual margins use completed, approved cycles only. Estimates are separate, even within a service. They cover cycle-free orders from previous days or already ready or delivered, and provisional membership shares. Cancelled orders without cycles are never estimated.",
                  "Margens reais usam ciclos concluídos e validados. Estimativas separadas cobrem pedidos sem ciclo de dias anteriores ou prontos ou entregues e planos provisórios. Pedidos cancelados sem ciclo não são estimados.",
                )}
              </p>
              <p>
                {l(
                  "Marge = services facturés après remises + part des abonnements − coûts de production. Les encaissements, le transport et les frais d’activation sont exclus. Le taux divise la marge par le revenu des services.",
                  "Margin = net service sales plus membership allocation less production costs. Collections, transport and activation fees are excluded. The rate is margin divided by revenue.",
                  "Margem = serviços líquidos mais parcela dos planos menos custos de produção. Sem recebimentos, transporte ou ativação. Taxa sobre a receita.",
                )}
              </p>
              <p>
                {l(
                  "Chaque commande est comptée une fois, au dernier cycle terminé, sinon au dépôt. Lavage, séchage et reprises sont cumulés au prorata du poids. Sans coût complet, la commande reste à compléter. Les annulations gardent leurs coûts.",
                  "Each order is counted once at last cycle completion or otherwise at deposit. Washing, drying and rework are added by weight. Incomplete costs are excluded. Cancelled orders retain costs.",
                  "Cada pedido conta uma vez, no último ciclo concluído ou no depósito. Soma de lavagem, secagem e retrabalho por peso. Custos incompletos ficam de fora. Cancelamentos mantêm custos.",
                )}
              </p>
              <p>
                {l(
                  "Seules les périodes de formule réglées sont réparties, selon les quotas du plan. Si la formule limite kilos et pièces, chaque quota pèse 50 %. Une formule illimitée est répartie selon la valeur couverte sur la période. Les conditions actuelles servent d’estimation pour les anciens forfaits.",
                  "Only settled membership periods are allocated using plan quotas. Weight and piece limits each count for half when combined. Unlimited plans use covered value over the period. Current terms estimate older plans.",
                  "Só períodos pagos são distribuídos pelas cotas. Peso e peças valem metade cada quando combinados. Planos ilimitados usam o valor coberto no período. Condições atuais estimam planos antigos.",
                )}
              </p>
            </details>
            <section id="pm-results" className="pm-box">
              <nav>
                <button aria-pressed={!ordersView} onClick={() => selectTab(false)}>
                  <Layers />
                  {serviceLabel}
                </button>
                <button aria-pressed={ordersView} onClick={() => selectTab(true)}>
                  <ReceiptText />
                  {orderTitle}
                </button>
              </nav>
              {ordersView ? (
                <div className="pm-filters pm-pad">
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => {
                      setSearch(e.target.value);
                      setLimit(20);
                    }}
                    placeholder={l(
                      "N°, référence, service ou formule",
                      "No., reference, service or plan",
                      "Nº, referência, serviço ou plano",
                    )}
                    aria-label={l("Rechercher", "Search", "Pesquisar")}
                  />
                  <select
                    value={service}
                    onChange={(e) => {
                      setService(e.target.value);
                      setLimit(20);
                    }}
                    aria-label={serviceLabel}
                  >
                    <option value="">{l("Tous les services", "All services", "Todos os serviços")}</option>
                    {choices.map((s) => (
                      <option key={s.key} value={s.key}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                  {service && (
                    <small>
                      {l(
                        "Commandes contenant ce service, tous leurs articles inclus.",
                        "Whole orders containing this service.",
                        "Pedidos completos com este serviço.",
                      )}
                    </small>
                  )}
                </div>
              ) : (
                <div className="pm-pad pm-title">
                  <h3>{l("Résultats par service", "Service results", "Resultados por serviço")}</h3>
                  <select
                    value={sort}
                    aria-label={l("Trier", "Sort", "Ordenar")}
                    onChange={(e) => setSort(e.target.value)}
                  >
                    <option value="margin">{l("Marge décroissante", "Highest margin", "Maior margem")}</option>
                    <option value="low">{l("Marge croissante", "Lowest margin", "Menor margem")}</option>
                    <option value="rate">{l("Marge en %", "Margin %", "Margem %")}</option>
                  </select>
                </div>
              )}
              {rows.length === 0 ? (
                <div className="pm-empty">
                  <ReceiptText />
                  <h3>
                    {l("Aucune commande sur cette sélection", "No matching orders", "Nenhum pedido nesta seleção")}
                  </h3>
                  <small>
                    {l(
                      "Changez la période ou les filtres.",
                      "Change the period or filters.",
                      "Altere o período ou filtros.",
                    )}
                  </small>
                </div>
              ) : (
                <>
                  {!ordersView &&
                    svc.map((s) => {
                      const v = s.result;
                      const hints = marginSteps(s.pendingOrders, rateMap);
                      return (
                        <button
                          key={s.id}
                          className="pm-service"
                          onClick={() => {
                            if (status !== "loss" && svc.some((x) => x.key === s.key && x.basis !== s.basis))
                              setStatus(s.basis);
                            selectTab(true, s.key);
                            if (s.missing) {
                              setStatus("pending");
                              setOpen((s.pendingOrders.find((o) => !voided(o)) ?? s.pendingOrders[0]).id);
                            }
                          }}
                        >
                          <span>
                            <b>{s.name}</b>
                            <small>
                              {s.quantity > 0 ? quantity(s.unit, s.quantity) + " · " : ""}
                              {s.count}{" "}
                              {s.count === 1 ? l("commande", "order", "pedido") : l("commandes", "orders", "pedidos")}
                            </small>
                            {s.missing > 0 && (
                              <small className="pm-warn">
                                {l("Revenu à vérifier", "Revenue to check", "Receita a verificar")} ·{" "}
                                {money(s.pendingRevenue)}
                              </small>
                            )}
                            {v && s.quantity > 0 && (
                              <small>
                                {l("Marge", "Margin", "Margem")} /{" "}
                                {s.unit === "kg" ? "kg" : l("pièce", "piece", "peça")} · {money(v.margin / s.quantity)}
                              </small>
                            )}
                          </span>
                          <span>
                            <small>{revenue}</small>
                            <b>{v ? money(v.revenue) : "—"}</b>
                          </span>
                          <span>
                            <small>{cost}</small>
                            <b>{v ? money(v.cost) : "—"}</b>
                            {v && s.quantity > 0 && (
                              <small>
                                {money(v.cost / s.quantity)} / {s.unit === "kg" ? "kg" : l("pièce", "piece", "peça")}
                              </small>
                            )}
                          </span>
                          <span className={v ? tone(v.margin) : ""}>
                            {v ? (
                              <>
                                <small className={"pm-kind pm-" + s.basis}>
                                  {s.basis === "actual" ? real : margin}
                                </small>
                                <b>{money(v.margin)}</b>
                                <small>{rate(v.rate)}</small>
                                <span className="pm-meter">
                                  <i style={{ width: Math.min(100, Math.abs(v.rate ?? 0)) + "%" }} />
                                </span>
                              </>
                            ) : (
                              <span className="pm-warn">
                                <b>{missing}</b>
                                {hints.length > 0 && (
                                  <small>
                                    {stepLabel(hints[0], l)}
                                    {hints.length > 1 ? " + " + (hints.length - 1) : ""}
                                  </small>
                                )}
                              </span>
                            )}
                          </span>
                          <ArrowRight />
                        </button>
                      );
                    })}
                  {ordersView &&
                    rows
                      .slice(0, limit)
                      .map((o) => (
                        <OrderDetail
                          key={o.id}
                          order={o}
                          steps={opened === o.id ? marginSteps([o], rateMap) : []}
                          owner={userRole === "owner"}
                          site={site.id}
                          open={opened === o.id}
                          onClick={() => setOpen(opened === o.id ? null : o.id)}
                        />
                      ))}
                  {ordersView && rows.length > limit && (
                    <button className="pm-more" onClick={() => setLimit(limit + 20)}>
                      {l("Voir plus", "Show more", "Ver mais")} · {rows.length - limit}
                    </button>
                  )}
                </>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
}

function OrderDetail({
  order: o,
  steps,
  owner,
  open,
  onClick,
  site,
}: {
  site: number;
  order: MarginOrder;
  steps: MarginStep[];
  owner: boolean;
  open: boolean;
  onClick: () => void;
}) {
  const {
    l,
    money,
    number,
    currency,
    quantity,
    reasons,
    revenue,
    direct,
    cost,
    included,
    margin: estimated,
    real,
    rate,
    canceled,
    provisional,
  } = useMarginLabels();
  const result = totals(o.lines),
    basis = marginBasis(o),
    complete = basis !== "pending",
    margin = basis === "actual" ? real : estimated,
    simulated = o.lines.some((line) => line.estimate);
  const date = o.date?.split("-").reverse().join("/");
  return (
    <article>
      <button className="pm-order" aria-expanded={open} onClick={onClick}>
        <span>
          <b>
            № {o.number} {voided(o) && "· " + canceled}
          </b>
          <small>{o.reference}</small>
          <small>{date}</small>
        </span>
        <span>
          <b>{o.lines.map((i) => i.name).join(" · ")}</b>
          <small>{o.plan || l("Sans abonnement", "Without membership", "Sem assinatura")}</small>
        </span>
        <span className={complete ? tone(result.margin) : "pm-warn"}>
          {complete ? (
            <>
              <small className={"pm-kind pm-" + basis}>{margin}</small>
              <b>{money(result.margin)}</b>
              <small>{rate(result.rate)}</small>
            </>
          ) : (
            reasons[o.issues[0]]
          )}
        </span>
        <ChevronDown />
      </button>
      {open && (
        <div className="pm-detail">
          <MarginGuidance steps={steps} site={site} owner={owner} />
          <div className="pm-account">
            {(simulated || o.issues.includes("estimate")) && <small>{reasons.cycle}</small>}
            <div>
              <span>{direct}</span>
              <b>{money(result.direct)}</b>
            </div>
            <div>
              <span>{included}</span>
              <b>{money(result.membership)}</b>
            </div>
            {(o.planStatus === "cancelled" || o.planStatus === "canceled") && (
              <small>{l("Abonnement annulé", "Cancelled membership", "Assinatura cancelada")}</small>
            )}
            {o.provisional && <small>{provisional}</small>}
            <div>
              <b>{revenue}</b>
              <b>{money(result.revenue)}</b>
            </div>
            {o.discount > 0 && (
              <small>
                {l("Remise déjà déduite", "Discount already deducted", "Desconto já deduzido")} · {money(o.discount)}
              </small>
            )}
            {o.transport > 0 && (
              <small>
                {l("Transport exclu", "Transport excluded", "Transporte excluído")} · {money(o.transport)}
              </small>
            )}
            <div>
              <b>{simulated ? l("Coût estimé", "Estimated cost", "Custo estimado") : cost}</b>
              <b>{o.lines.every((i) => i.cost != null) ? money(result.cost) : "—"}</b>
            </div>
            {o.cycles.map((c) => (
              <div key={c.id}>
                <small>
                  <Link href={`/atelier?dosing=${c.id}&site=${site}`} className="pm-cycle">
                    <WashingMachine /> {l("Cycle", "Cycle", "Ciclo")} № {c.id} <ArrowRight />
                  </Link>{" "}
                  {c.stage === "washing" ? l("Lavage", "Washing", "Lavagem") : l("Séchage", "Drying", "Secagem")} ·{" "}
                  {quantity("kg", c.kg)}
                  {c.issue && " · " + reasons[c.issue]}
                </small>
                <b>{c.cost == null ? "—" : money(c.cost)}</b>
              </div>
            ))}
            <div className="pm-balance">
              <b>{complete ? margin : l("Marge", "Margin", "Margem")}</b>
              <b>{complete ? money(result.margin) : "—"}</b>
            </div>
          </div>
          <div className="pm-account">
            {o.lines.map((line, i) => {
              const r = totals([line]);
              return (
                <section key={i}>
                  <b>
                    {line.serviceId
                      ? line.name + " · " + quantity(line.unit, line.quantity)
                      : l("Service à vérifier", "Check service", "Verificar serviço")}
                  </b>
                  {line.estimate && (
                    <small className="pm-source">
                      {line.estimate.source === "manual"
                        ? l("Coût saisi", "Entered cost", "Custo manual")
                        : l("Moyenne du mois", "Monthly average", "Média mensal") + " (" + line.estimate.samples + ")"}
                      {" · "}
                      {number(line.estimate.unitCost)} {currency.trim()}/
                      {line.unit === "kg" ? "kg" : l("pièce", "piece", "peça")} × {number(line.quantity)}
                    </small>
                  )}
                  {line.covered > 0 && (
                    <small>
                      {l("Quantité incluse à la commande", "Included at intake", "Incluído no pedido")} ·{" "}
                      {quantity(line.unit, line.covered)}
                    </small>
                  )}
                  <small>
                    {revenue} · {money(r.revenue)}
                    {line.membership > 0 && " (" + included + " · " + money(line.membership) + ")"}
                  </small>
                  <small>
                    {cost} · {line.cost == null ? "—" : money(r.cost)}
                  </small>
                  {complete && (
                    <b className={tone(r.margin)}>
                      {margin} · {money(r.margin)}
                    </b>
                  )}
                </section>
              );
            })}
            {o.lines.length > 1 && !simulated && o.cycles.length > 0 && (
              <small>
                {o.mixedBasis
                  ? l(
                      "Commande mixte. Coût ventilé selon la valeur des lignes avant remises.",
                      "Mixed order. Cost allocated by gross line value.",
                      "Pedido misto. Custo por valor bruto das linhas.",
                    )
                  : l("Coût ventilé selon les quantités.", "Cost allocated by quantity.", "Custo por quantidade.")}
              </small>
            )}
            {o.legacy && (
              <small>
                {l(
                  "Ancienne commande. Revenus répartis selon les tarifs enregistrés au dépôt.",
                  "Older order. Allocation estimated from historical prices.",
                  "Pedido antigo. Rateio pelos preços registrados.",
                )}
              </small>
            )}
          </div>
        </div>
      )}
    </article>
  );
}

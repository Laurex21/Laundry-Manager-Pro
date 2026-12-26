import { lazy, Suspense, useMemo, useState, type ReactNode } from "react";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  ArrowRightLeft,
  Boxes,
  ChevronRight,
  FlaskConical,
  LayoutGrid,
  Plus,
  Search,
  TriangleAlert,
  Wallet,
  ShoppingCart,
  PackageSearch,
} from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { useToast } from "@/hooks/use-toast";
import { historicalSite, ApiResponseError, accessCopy } from "@/lib/access-feedback";
import { apiRequest, clientTimeZoneHeaders } from "@/lib/queryClient";
import {
  condition,
  useInventoryLabels,
  withForecast,
  pollStock,
  stockAPI,
  type Summary,
  type Cycle,
  type Cost,
  type PlanRow,
  type Product,
  type Item,
  type Movement,
  type Panel,
  type Change,
} from "./inventory-model";
import { InventoryDialog, ProductName, StockState, StockArt } from "./inventory-dialog";
import "./inventory.css";

const CycleDosing = lazy(() => import("./cycle-dosing"));
const InventoryPurchases = lazy(() => import("./inventory-purchases"));
const allFilters = { period: "month", product: "", type: "", cycle: "", review: "" };
const baseCatalog = { search: "", status: "", category: "" };
const root = stockAPI + "/movements";

function Section({
  title,
  extra,
  children,
  className = "",
}: {
  title: ReactNode;
  extra?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={"pane " + className}>
      <div className="cap">
        <h2>{title}</h2>
        {extra}
      </div>
      {children}
    </section>
  );
}
function Load({
  query,
  children,
}: {
  query: { isError: boolean; isLoading: boolean; refetch: () => unknown };
  children: ReactNode;
}) {
  const { t } = useInventoryLabels();
  if (query.isError)
    return (
      <div className="empty" role="alert">
        {t("decision_load_error")}
        <button className="link" onClick={() => query.refetch()}>
          {t("decision_retry")}
        </button>
      </div>
    );
  return query.isLoading ? (
    <p className="empty" role="status">
      {t("loading")}
    </p>
  ) : (
    <>{children}</>
  );
}
export default function Inventory() {
  const { user, currentSite, allSites, userRole, canAccess } = useAuth();
  if (!user || !canAccess("inventory")) return null;
  const scope = JSON.stringify([
    user.id,
    userRole,
    user.accessProfile,
    currentSite?.id,
    allSites.map((s) => [s.id, s.role]),
    user.saas?.plan,
    user.saas?.activeSiteIds,
  ]);
  return <StockWorkspace key={scope} scope={scope} />;
}
function StockWorkspace({ scope }: { scope: string }) {
  const text = useInventoryLabels();
  const { t, l, money, qty, days, kinds, cycleName, currency, number, date } = text;
  const { user, currentSite, allSites, userRole, canWrite, canAccess, hasFeature } = useAuth();
  const client = useQueryClient(),
    { toast } = useToast();
  const [view, setView] = useState(0),
    [panel, setPanel] = useState<Panel | null>(null);
  const [catalog, setCatalog] = useState(baseCatalog),
    [filters, setFilters] = useState(allFilters),
    [costs, setCosts] = useState(false);
  const [lead, setLead] = useState(7),
    [cover, setCover] = useState(14);
  const activeSite = currentSite;
  const multiple = !activeSite;
  const siteName = (id: number) => (multiple ? (allSites.find((s) => s.id === id)?.name ?? "#" + id) : "");
  const roleFor = (site: number) =>
    userRole === "owner"
      ? "owner"
      : (allSites.find((s) => s.id === site)?.role ?? (activeSite?.id === site ? userRole : null));
  function permission(site: number, manage = false) {
    if (!canWrite("inventory") || historicalSite(user, site)) return false;
    const role = roleFor(site);
    return role === "owner" || role === "manager" || role === "custom" || (!manage && role === "operator");
  }
  const create = !!activeSite && permission(activeSite.id, true);
  const mayPurchase = !!activeSite && (userRole === "custom" ? canAccess("purchases")
    : roleFor(activeSite.id) === "owner" || roleFor(activeSite.id) === "manager");
  const machines = hasFeature("machines") && (userRole !== "custom" || canAccess("machines"));
  const [dose,setDose]=useState<{costs:boolean;cycle?:number}|null>(null);
  const canDose=!!activeSite && machines && !historicalSite(user,activeSite.id);
  const doseLabel=l("Dosages","Dosing","Dosagens");
  const products = useQuery<Product[]>({ queryKey: [stockAPI + "/products", scope], ...pollStock });
  const summary = useQuery<Summary>({ queryKey: [stockAPI + "/summary", scope], enabled: view === 0, ...pollStock });
  const planning = useQuery<{ rows: PlanRow[]; categories?: string[] }>({ queryKey: [stockAPI + "/planning", scope], ...pollStock });
  const plan = useMemo(() => new Map(planning.data?.rows.map((p) => [p.id, p])), [planning.data]);
  const items = useMemo(
    () => (products.data ?? []).map((p) => withForecast(p, plan.get(p.id), lead, cover)),
    [products.data, plan, lead, cover],
  );
  const byId = new Map(items.map((p) => [p.id, p]));
  const active = items.filter((p) => p.is_active),
    writable = active.filter((p) => permission(p.site_id));
  const canMove = writable.length > 0,
    operator = canMove && !writable.some((p) => permission(p.site_id, true));
  const attention = active
    .filter((p) => p.urgent)
    .sort(
      (a, b) =>
        (+a.current_quantity === 0 ? 0 : (a.days ?? Infinity)) -
        (+b.current_quantity === 0 ? 0 : (b.days ?? Infinity)),
    );
  const proposals = attention.filter((p) => p.buy !== null && p.buy > 0);
  const estimate = proposals.reduce((v, p) => v + (p.buy ?? 0) * Number(p.unit_cost), 0);
  const categories = [...new Set(items.map((p) => p.category).filter((v): v is string => !!v))].sort();
  const cycles = useQuery<Cycle[]>({
    queryKey: ["/api/production-cycles?view=inventory", scope],
    enabled: machines && panel?.type === "move" && canMove,
    ...pollStock,
  });
  const period = view === 0 ? "month" : filters.period;
  const breakdown = useQuery<Cost[]>({
    queryKey: [stockAPI + "/consumption-breakdown?period=" + period, scope],
    enabled: view === 0 || view === 2,
    ...pollStock,
  });
  const latest = useQuery<Movement[]>({ queryKey: [root + "?limit=4", scope], enabled: view === 0, ...pollStock });
  const journal = useInfiniteQuery({
    queryKey: [root, scope, filters],
    enabled: view === 2 && !costs,
    initialPageParam: 0,
    ...pollStock,
    queryFn: async ({ pageParam, signal }): Promise<Movement[]> => {
      const params = new URLSearchParams({ limit: "30" });
      for (const [key, value] of Object.entries(filters)) if (value !== "") params.set(key, value);
      if (pageParam) params.set("before", String(pageParam));
      const response = await fetch(root + "?" + params, {
        credentials: "include",
        signal,
        headers: clientTimeZoneHeaders(),
      });
      if (!response.ok) throw new Error(String(response.status));
      return response.json();
    },
    getNextPageParam: (last) => (last.length === 30 ? last[last.length - 1].id : undefined),
  });
  const rows = journal.data?.pages.flat() ?? [];
  const referencedCycles = new Set(
    [...(breakdown.data ?? []), ...rows].flatMap((m) => (m.productionCycleId ? [m.productionCycleId] : [])),
  );
  if (+filters.cycle) referencedCycles.add(+filters.cycle);
  const cycleIds = Array.from(referencedCycles).sort((a, b) => b - a);
  const groups = (breakdown.data ?? []).filter(
    (c) =>
      (!filters.product || +filters.product === c.productId) &&
      (filters.cycle === "" || +filters.cycle === (c.productionCycleId ?? 0)),
  );
  const refresh = () =>
    client.invalidateQueries({
      predicate: (q) =>
        typeof q.queryKey[0] === "string" &&
        [
          stockAPI + "/",
          "/api/analytics/decision-cockpit",
          "/api/automations",
          "/api/notifications",
          "/api/pilotage",
          "/api/analytics/dashboard",
        ].some((path) => (q.queryKey[0] as string).startsWith(path)),
    });
  const mutation = useMutation({
    mutationFn: async (change: Change) => {
      await apiRequest(change.method ?? "POST", stockAPI + change.path, change.data);
    },
    onSuccess: async (_, change) => {
      setPanel(null);
      if (change.path.endsWith("/movements")) go(2);
      if (change.path.endsWith("/unit-correction")) go(2, { period: "all", review: "corrected" });
      if (change.path === "/products") setCatalog(baseCatalog);
      toast({ title: change.success });
      await refresh();
    },
    onError: () => {
      void refresh();
    },
  });
  function open(p: Panel | null) {
    if (!mutation.isPending) {
      mutation.reset();
      setPanel(p);
    }
  }
  function go(i: number, f: Partial<typeof allFilters> = {}, showCosts = false) {
    setPanel(null);
    setView(i);
    setCatalog(baseCatalog);
    setFilters({ ...allFilters, ...f });
    setCosts(showCosts);
    const page = document.querySelector('[data-testid="inventory-page"]');
    if (page && page.getBoundingClientRect().top < 60) page.scrollIntoView({ block: "start" });
  }
  const item = (p: Product) => open({ type: "product", id: p.id });
  const history = (id: number) => go(2, { period: "all", product: String(id) });
  const link = (name: string, fn: () => void) => (
    <button className="link" onClick={fn}>
      {name}
      <ArrowRight size={16} />
    </button>
  );
  const empty = (msg: string) => (
    <div className="empty">
      <PackageSearch />
      {msg}
    </div>
  );
  const displayName = (p: Product) => [p.name, siteName(p.site_id)].filter(Boolean).join(" · ");
  const category = (p: Product) => [p.category || text.noGroup, siteName(p.site_id)].filter(Boolean).join(" · ");
  const labels = [
    l("Vue d’ensemble", "Overview", "Visão geral"),
    l("Produits", "Products", "Produtos"),
    l("Mouvements", "Movements", "Movimentos"),
    l("Achats", "Purchases", "Compras"),
  ];
  const titles = [
    l("Stocks", "Stock", "Estoque"),
    l("Produits et consommables", "Products and supplies", "Produtos e insumos"),
    labels[2],
  ];
  const noRows = empty(t("inventory_no_movements"));
  const movement = (m: Movement, simple = false) => (
    <button
      key={m.id}
      className={"line mrow " + (simple ? "simple" : "")}
      onClick={() => open({ type: "event", event: m })}
    >
      <ProductName
        p={byId.get(m.productId)}
        name={m.productName}
        sub={[date(m.createdAt), siteName(m.siteId)].filter(Boolean).join(" · ")}
      />
      <span className={"tag " + m.movementType}>{kinds[m.movementType]}</span>
      {!simple && (
        <span className="machine">
          {m.machineName ? m.machineName + " · " : ""}
          {cycleName(m.productionCycleId)}
          <small>{m.authorName || "—"}</small>
        </span>
      )}
      <b className={+m.quantity > 0 ? "qty positive" : "qty"}>
        {+m.quantity > 0 ? "+" : ""}
        {m.unknownUnit ? text.number(+m.quantity) : qty(m.unit, +m.quantity)}
        {m.unknownUnit ? <small className="amber">{text.checkUnit}</small> :
          m.inputUnit && m.inputUnit !== m.unit && m.inputQuantity && <small>{qty(m.inputUnit, +m.inputQuantity)}</small>}
        {m.correction && <small className="teal">{text.corrected}</small>}
      </b>
      {!simple && <span className="value">{text.value(+m.quantity, m.unitCost)}</span>}
      <ChevronRight size={17} />
    </button>
  );
  function overview() {
    const s = summary.data;
    const values = new Map<number, { name: string; value: number }>();
    for (const c of breakdown.data ?? [])
      values.set(c.productId, { name: c.productName, value: (values.get(c.productId)?.value ?? 0) + Number(c.cost) });
    const top = [...values].sort((a, b) => b[1].value - a[1].value).slice(0, 4);
    const metrics = [
      {
        Icon: Boxes,
        c: "violet",
        title: t("inventory_products"),
        value: s?.productCount,
        action: () => {
          go(1);
          setCatalog({ ...baseCatalog, status: "active" });
        },
      },
      {
        Icon: TriangleAlert,
        c: "amber",
        title: text.thresholds,
        value: s?.lowStockCount,
        action: () => {
          go(1);
          setCatalog({ ...baseCatalog, status: "alert" });
        },
      },
      {
        Icon: Wallet,
        c: "teal",
        title: t("inventory_value"),
        value: number(Number(s?.stockValue), 2),
        cash: true,
        action: () => {
          go(1);
          setCatalog({ ...baseCatalog, status: "active" });
        },
      },
      {
        Icon: FlaskConical,
        c: "blue",
        title: t("inventory_month_consumption"),
        value: number(Number(s?.consumptionCostThisMonth), 2),
        cash: true,
        action: () => go(2, {}, true),
      },
    ];
    return (
      <>
        <Load query={summary}>
          {s && (
            <div className="numbers">
              {metrics.map(({ Icon, c, title, value, action, cash }) => (
                <button key={c} onClick={action} className="num">
                  <span className={"glyph " + c}>
                    <Icon size={21} />
                  </span>
                  <span>
                    <small>{title}</small>
                    <strong>
                      {value}
                      {cash && <em> {currency}</em>}
                    </strong>
                  </span>
                </button>
              ))}
            </div>
          )}
        </Load>
        <div className="duo">
          <div className="stack">
            <Section
              title={
                <>
                  {l("À surveiller", "Watch list", "A monitorar")}{" "}
                  <span className="tag amber">{attention.length}</span>
                </>
              }
              extra={link(l("Tous les produits", "All products", "Todos os produtos"), () => go(1))}
            >
              <Load query={products}>
                <div className="legend alertrow">
                  <span>{t("product")}</span>
                  <span>{text.states.ok}</span>
                  <span>{l("Autonomie", "Days left", "Autonomia")}</span>
                  <span>{l("État", "Status", "Estado")}</span>
                </div>
                {attention.map((p) => (
                  <button className="line alertrow" key={p.id} onClick={() => item(p)}>
                    <ProductName
                      p={p}
                      sub={[t("inventory_reorder_level") + " · " + qty(p.unit, +p.reorder_level), siteName(p.site_id)]
                        .filter(Boolean)
                        .join(" · ")}
                    />
                    <b className="amt">{qty(p.unit, +p.current_quantity)}</b>
                    <span className="days">
                      <span className="phone">{l("Autonomie", "Days left", "Autonomia")} · </span>
                      {days(p)}
                    </span>
                    <StockState p={p} text={text} />
                    <ChevronRight size={17} />
                  </button>
                ))}
                {!attention.length &&
                  empty(
                    active.length
                      ? l("Aucune alerte de stock", "No stock alerts", "Sem alertas de estoque")
                      : t("stock_no_products"),
                  )}
              </Load>
            </Section>
            <Section
              className="last"
              title={t("inventory_recent_movements")}
              extra={link(l("Voir tout", "View all", "Ver tudo"), () => go(2, { period: "all" }))}
            >
              <Load query={latest}>{latest.data?.length ? latest.data.map((m) => movement(m, true)) : noRows}</Load>
            </Section>
          </div>
          <div className="stack">
            <Section
              className="buybox"
              title={l("Achats prioritaires", "Priority purchases", "Compras prioritárias")}
            >
              <StockArt />
              <Load query={planning}>
                <Load query={products}>
                  <strong>
                    {attention.length && attention.every((p) => p.buy === null) ? "—" : money(estimate)}
                  </strong>
                  <p>
                    {l("Produits à commander", "Products to order", "Produtos a encomendar")} · {proposals.length}
                  </p>
                  {attention.some((p) => p.buy === null) && (
                    <small>
                      {l(
                        "Estimation partielle · historique insuffisant",
                        "Partial estimate · insufficient history",
                        "Estimativa parcial · histórico insuficiente",
                      )}
                    </small>
                  )}
                </Load>
              </Load>
              {mayPurchase&&<button className="mainAction" data-testid="stock-purchases" onClick={()=>go(3)}><ShoppingCart size={18}/>{l("Achats et fournisseurs","Purchases and suppliers","Compras e fornecedores")}</button>}
              <button className={mayPurchase?"link":"mainAction"} data-testid="stock-planning" onClick={() => open({ type: "plan" })}>
                <ShoppingCart size={18} />
                {l("Prévisions d’achat", "Purchase forecast", "Previsão de compras")}
              </button>
            </Section>
            <Section
              title={kinds.consumption}
              extra={<small>{new Date().toLocaleString(text.lang, { month: "long" })}</small>}
            >
              <Load query={breakdown}>
                <div className="chart">
                  {top.map(([id, r], i) => (
                    <button key={id} className="bar" onClick={() => go(2, { product: String(id) }, true)}>
                      <span>{byId.has(id) ? displayName(byId.get(id)!) : r.name}</span>
                      <b>{money(r.value)}</b>
                      <i>
                        <u
                          style={{
                            width: (100 * r.value) / (top[0][1].value || 1) + "%",
                            background: ["#6958f5", "#1fb195", "#4587de", "#f5ad47"][i],
                          }}
                        />
                      </i>
                    </button>
                  ))}
                  {!top.length && noRows}
                  {link(l("Détail par cycle", "Costs by cycle", "Custos por ciclo"), () => go(2, {}, true))}
                </div>
              </Load>
            </Section>
          </div>
        </div>
      </>
    );
  }

  function catalogView() {
    const search = l("Rechercher un produit", "Search products", "Buscar produto");
    const stateLabel = l("Tous les états", "All statuses", "Todos os estados");
    const groupLabel = l("Toutes catégories", "All categories", "Todas as categorias");
    const shown = items.filter(
      (p) =>
        (!catalog.status ||
          (catalog.status === "active"
            ? p.is_active
            : catalog.status === "alert"
              ? p.is_active && p.lowStock
              : catalog.status === condition(p))) &&
        (!catalog.category || catalog.category === (p.category ? "c" + p.category : "none")) &&
        displayName(p).toLocaleLowerCase().includes(catalog.search.trim().toLocaleLowerCase()),
    );
    return (
      <section className="pane">
        <div className="filters">
          <label className="search">
            <Search size={18} />
            <input
              type="search"
              aria-label={search}
              placeholder={search}
              value={catalog.search}
              onChange={(e) => setCatalog({ ...catalog, search: e.target.value })}
            />
          </label>
          <select
            aria-label={stateLabel}
            value={catalog.status}
            onChange={(e) => setCatalog({ ...catalog, status: e.target.value })}
          >
            <option value="">{stateLabel}</option>
            <option value="active">{t("inventory_products")}</option>
            <option value="alert">{text.thresholds}</option>
            {Object.entries(text.states).map(([key, v]) => (
              <option value={key} key={key}>
                {v}
              </option>
            ))}
          </select>
          <select
            aria-label={groupLabel}
            value={catalog.category}
            onChange={(e) => setCatalog({ ...catalog, category: e.target.value })}
          >
            <option value="">{groupLabel}</option>
            <option value="none">{text.noGroup}</option>
            {categories.map((c) => (
              <option key={c} value={"c" + c}>
                {c}
              </option>
            ))}
          </select>
        </div>
        <Load query={products}>
          <div className="legend prow">
            <span>
              {t("product")} · {shown.length}
            </span>
            <span>{t("stock")}</span>
            <span>{t("inventory_reorder_level")}</span>
            <span>{t("inventory_unit_cost")}</span>
            <span>{t("inventory_value")}</span>
            <span>{l("État", "Status", "Estado")}</span>
          </div>
          {shown.map((p) => (
            <button className="line prow" data-testid={"stock-product-" + p.id} key={p.id} onClick={() => item(p)}>
              <ProductName p={p} sub={category(p)} />
              <b className="amt">{qty(p.unit, +p.current_quantity)}</b>
              <span className="threshold">
                <span className="phone">{t("inventory_reorder_level")} · </span>
                {qty(p.unit, +p.reorder_level)}
              </span>
              <span className="unitprice">
                {text.price(+p.unit_cost, p.unit)}
              </span>
              <span className="value">
                <span className="phone">{t("inventory_value")} · </span>
                {money(+p.stockValue)}
              </span>
              <StockState p={p} text={text} />
              <ChevronRight size={17} />
            </button>
          ))}
          {!shown.length && empty(l("Aucun produit trouvé", "No products found", "Nenhum produto encontrado"))}
        </Load>
      </section>
    );
  }
  function ledger() {
    const selects = (key: keyof typeof filters, label: string, options: [string | number, string][]) => (
      <select
        aria-label={label}
        value={filters[key]}
        onChange={(e) => setFilters({
          ...filters,
          ...(key === "review" && e.target.value ? { period: "all" } : {}),
          [key]: e.target.value,
        })}
      >
        {options.map(([v, n]) => (
          <option key={v} value={v}>
            {n}
          </option>
        ))}
      </select>
    );
    const segments = [l("Journal", "Log", "Diário"), l("Coûts par cycle", "Cycle costs", "Custos por ciclo")];
    return (
      <section className="pane">
        <div className="cap">
          <div className="switcher">
            {segments.map((v, i) => (
              <button
                key={v}
                aria-pressed={costs === !!i}
                onClick={() => {
                  setCosts(!!i);
                  setFilters({ ...filters, type: "", review: "" });
                }}
              >
                {v}
              </button>
            ))}
          </div>
          {canDose&&<button className="link" onClick={()=>setDose({costs,cycle:+filters.cycle||undefined})}><FlaskConical size={16}/>{doseLabel}</button>}
          {costs && breakdown.data && <b>{money(groups.reduce((s, r) => s + Number(r.cost), 0))}</b>}
        </div>
        <div className="filters">
          {selects("period", l("Période", "Period", "Período"), [
            ["month", l("Ce mois", "This month", "Este mês")],
            ["day", l("Aujourd’hui", "Today", "Hoje")],
            ["week", l("7 derniers jours", "Last 7 days", "Últimos 7 dias")],
            ["all", l("Tout l’historique", "All time", "Todo o histórico")],
          ])}
          {selects("product", t("product"), [
            ["", l("Tous les produits", "All products", "Todos os produtos")],
            ...items.map((p): [number, string] => [p.id, displayName(p)]),
          ])}
          {!costs &&
            selects("type", t("movement_type"), [
              ["", l("Tous les types", "All types", "Todos os tipos")],
              ...Object.entries(kinds),
            ])}
          {selects("cycle", t("production_cycle"), [
            ["", l("Tous les cycles", "All cycles", "Todos os ciclos")],
            [0, cycleName(null)],
            ...cycleIds.map((id): [number, string] => [id, cycleName(id)]),
          ])}
          {!costs && selects("review", l("Vérification des unités", "Unit review", "Revisão de unidades"), [
            ["", l("Toutes les unités", "All units", "Todas as unidades")],
            ["unknown", l("Unités à vérifier", "Units to verify", "Unidades a verificar")],
            ["corrected", l("Unités régularisées", "Confirmed units", "Unidades regularizadas")],
          ])}
        </div>
        {costs ? (
          <Load query={breakdown}>
            <div className="legend crow">
              <span>{t("product")}</span>
              <span>{t("production_cycle")}</span>
              <span>{t("quantity")}</span>
              <span>{t("cost")}</span>
            </div>
            {groups.map((r) => (
              <button
                className="line crow"
                key={r.productId + "-" + r.productionCycleId + "-" + (r.unknownUnit ? "legacy" : r.unit)}
                onClick={() => {
                  setCosts(false);
                  setFilters({
                    ...filters,
                    product: String(r.productId),
                    cycle: String(r.productionCycleId ?? 0),
                    type: "consumption",
                    review: r.unknownUnit ? "unknown" : "",
                  });
                }}
              >
                <ProductName
                  p={byId.get(r.productId)}
                  name={r.productName}
                  sub={byId.has(r.productId) ? category(byId.get(r.productId)!) : ""}
                />
                <span>
                  {cycleName(r.productionCycleId)}
                  <small>
                    {r.productionCycleId
                      ? r.cycleCostStatus === "completed"
                        ? l("Terminé", "Completed", "Concluído")
                        : l("En cours", "In progress", "Em andamento")
                      : ""}
                  </small>
                </span>
                <b>{r.unknownUnit ? <>{text.number(+r.quantity)}<small className="amber">{text.checkUnit}</small></> : qty(r.unit, +r.quantity)}</b>
                <b>{money(+r.cost)}</b>
              </button>
            ))}
            {!groups.length && noRows}
          </Load>
        ) : (
          <Load query={journal}>
            <div className="legend mrow">
              <span>{t("product")}</span>
              <span>{t("movement_type")}</span>
              <span>{l("Cycle et employé", "Cycle and employee", "Ciclo e funcionário")}</span>
              <span>{t("quantity")}</span>
              <span>{l("Valeur", "Value", "Valor")}</span>
            </div>
            {rows.map((m) => movement(m))}
            {!rows.length && noRows}
            {journal.hasNextPage && (
              <div className="empty">
                <button disabled={journal.isFetching} onClick={() => journal.fetchNextPage()}>
                  {l("Voir plus", "Load more", "Ver mais")}
                </button>
              </div>
            )}
          </Load>
        )}
      </section>
    );
  }
  const problem = mutation.error;
  const copy = accessCopy(text.lang);
  const error = !problem
    ? ""
    : problem instanceof ApiResponseError && problem.status === 403
      ? copy.forbidden
      : panel?.type === "correct"
        ? l("Validation non confirmée. Fermez la fiche et vérifiez le stock et le journal avant de réessayer.",
            "Approval not confirmed. Close this form and check the stock and log before retrying.",
            "Validação não confirmada. Feche a ficha e confira o estoque e o diário antes de tentar novamente.")
      : problem instanceof ApiResponseError && problem.code==="CYCLE_APPROVED"
        ? l("Les consommations de ce cycle sont déjà validées.","Cycle usage has already been approved.","O consumo deste ciclo já foi validado.")
      : problem instanceof ApiResponseError && problem.status === 409
        ? l(
            "Stock insuffisant ou produit inactif. Vérifiez la quantité.",
            "Insufficient stock or inactive product. Check the quantity.",
            "Estoque insuficiente ou produto inativo. Confira a quantidade.",
          )
        : l(
            "Enregistrement non confirmé. Vérifiez les données avant de réessayer.",
            "Save not confirmed. Check the data before retrying.",
            "Registro não confirmado. Confira os dados antes de tentar novamente.",
          );
  if(dose&&canDose&&activeSite)return <Suspense fallback={<p>{t("loading")}</p>}>
    <CycleDosing site={activeSite.id} scope={scope} branch={activeSite.name} {...dose} exit={()=>setDose(null)}/>
  </Suspense>;
  if(view===3 && mayPurchase && activeSite) return <Load query={products}>
    <Suspense fallback={<p>{t("loading")}</p>}>
      <InventoryPurchases scope={scope} site={activeSite.id} agency={activeSite.name} items={items}
        lead={lead} cover={cover} forecast={(a,b)=>{setLead(a);setCover(b)}} planFailed={planning.isError} exit={i=>go(i)}/>
    </Suspense>
  </Load>;
  return (
    <div data-testid="inventory-page" className="stock-space page-fade-in">
      <div className="mainHead">
        <div>
          <h1>{titles[view]}</h1>
          <p>
            {
              [
                l(
                  "Suivez vos consommables et anticipez vos achats.",
                  "Track your supplies and anticipate purchases.",
                  "Acompanhe seus insumos e planeje as compras.",
                ),
                t("inventory_subtitle"),
                l(
                  "Suivez les entrées et sorties de votre agence.",
                  "Track incoming and outgoing stock.",
                  "Acompanhe as entradas e saídas de estoque.",
                ),
              ][view]
            }
          </p>
        </div>
        {view === 1 ? (
          create && (
            <button className="mainAction" data-testid="stock-add" onClick={() => open({ type: "edit", id: 0 })}>
              <Plus size={18} />
              {l("Nouveau produit", "New product", "Novo produto")}
            </button>
          )
        ) : canMove ? (
          <button className="mainAction" data-testid="stock-move" onClick={() => open({ type: "move", id: 0 })}>
            <Plus size={18} />
            {operator ? kinds.consumption : l("Mouvement", "Movement", "Movimento")}
          </button>
        ) : (
          create &&
          !active.length &&
          products.isSuccess && (
            <button className="mainAction" onClick={() => open({ type: "edit", id: 0 })}>
              {t("inventory_add_product")}
            </button>
          )
        )}
      </div>
      <nav aria-label={titles[0]} className={mayPurchase?"stock-four":""}>
        {[LayoutGrid, Boxes, ArrowRightLeft,...(mayPurchase?[ShoppingCart]:[])].map((Icon, i) => (
          <button aria-pressed={view === i} key={i} data-testid={"stock-tab-" + i} onClick={() => go(i)}>
            <Icon size={18} />
            {i === 0 ? (
              <>
                <span className="wide">{labels[i]}</span>
                <span className="phone">{l("Aperçu", "Overview", "Resumo")}</span>
              </>
            ) : (
              labels[i]
            )}
          </button>
        ))}
      </nav>
      {canDose&&view===0&&<div className="mb-4 flex justify-end"><button className="link" data-testid="stock-dosing" onClick={()=>setDose({costs:false})}><FlaskConical size={16}/>{["manager","owner"].includes(userRole)?l("Dosages et coûts par cycle","Dosing and cycle costs","Dosagens e custos por ciclo"):doseLabel}<ChevronRight size={16}/></button></div>}
      {multiple && userRole === "owner" && (
        <p className="scope">
          {l(
            "Toutes les agences · sélectionnez une agence pour créer un produit.",
            "All branches · choose a branch to create a product.",
            "Todas as agências · selecione uma agência para criar um produto.",
          )}
        </p>
      )}
      {view === 0 ? overview() : view === 1 ? catalogView() : ledger()}
      {panel && (
        <InventoryDialog
          key={panel.type}
          {...{
            text,
            panel,
            open,
            items,
            active,
            writable,
            permission,
            create,
            history,
            displayName,
            categories: [...new Set([...categories, ...(planning.data?.categories ?? [])])],
            lead,
            cover,
            setLead,
            setCover,
            machines,
            error,
          }}
          ownerSite={userRole === "owner" ? activeSite?.id ?? null : undefined}
          cycles={cycles.data ?? []}
          cycleError={cycles.isError}
          retryCycles={cycles.refetch}
          planError={planning.isError}
          retryPlan={planning.refetch}
          pending={mutation.isPending}
          save={mutation.mutate}
        />
      )}
    </div>
  );
}

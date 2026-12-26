import { useState, useRef, type ReactNode } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  ShoppingBasket,
  ClipboardList,
  Store,
  PackageCheck,
  Truck,
  Plus,
  X,
  Check,
  FileDown,
  MessageCircle,
  Scale,
  ShoppingCart,
  SlidersHorizontal,
  Wallet,
  ChevronRight,
} from "lucide-react";
import { Decimal } from "decimal.js";
import {
  receiptValue,
  purchaseTotal,
  awaiting,
  remaining,
  reference,
  debt,
  supplied,
  type Purchases,
  type Purchase,
  type PurchaseAction,
  type OrderLine,
  type Supplier,
} from "@shared/inventory-purchases";
import { type Unit, quantityStep } from "@shared/inventory-units";
import { useCurrency } from "@/hooks/use-currency";
import { invalidateFinancialQueries } from "@/lib/financial-queries";
import { apiRequest } from "@/lib/queryClient";
import { ApiResponseError } from "@/lib/access-feedback";
import { orderWhatsAppPhone } from "@shared/order-whatsapp";
import { ProductName, StockArt, StockState } from "./inventory-dialog";
import { useInventoryLabels, pollStock, type Item } from "./inventory-model";
import { Amount, Back, Pane, NewProduct, VendorForm, Message, exportOrder } from "./purchase-forms";
import { Receipt } from "./purchase-receipt";
import "./inventory-purchases.css";

type Props = {
  scope: string;
  site: number;
  agency: string;
  items: Item[];
  lead: number;
  cover: number;
  forecast: (lead: number, cover: number) => void;
  exit: (view: number) => void;
  planFailed: boolean;
};
type View =
  | "tabs"
  | "edit"
  | "detail"
  | "receive"
  | "pay"
  | "vendor"
  | "supplier"
  | "compare"
  | "category"
  | "message"
  | "forecast";
const today = (n = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
};
export default function InventoryPurchases(props: Props) {
  const { l } = useInventoryLabels();
  const endpoint = "/api/inventory/purchases/" + props.site;
  const query = useQuery<Purchases>({ queryKey: [endpoint, props.scope], ...pollStock });
  return (
    <div className="po-space stock-space" data-testid="purchases">
      <button className="link" onClick={() => props.exit(0)}>
        <ArrowLeft size={17} />
        {l("Stocks", "Stock", "Estoque")} · {props.agency}
      </button>
      {!query.data || (query.error instanceof ApiResponseError && [401, 403].includes(query.error.status)) ? (
        <div className="empty">
          {query.isError ? (
            <>
              <p role="alert">{l("Achats indisponibles.", "Purchases unavailable.", "Compras indisponíveis.")}</p>
              <button onClick={() => query.refetch()}>{l("Réessayer", "Retry", "Tentar novamente")}</button>
            </>
          ) : (
            l("Chargement…", "Loading…", "Carregando…")
          )}
        </div>
      ) : (
        <Workspace {...props} data={query.data} endpoint={endpoint} />
      )}
    </div>
  );
}
function Workspace({
  data,
  endpoint,
  site,
  agency,
  scope,
  items,
  lead,
  cover,
  forecast,
  exit,
  planFailed,
}: Props & { data: Purchases; endpoint: string }) {
  const text = useInventoryLabels(),
    { l, money, unit, qty, number, date, days, noGroup } = text;
  const currency = useCurrency((s) => s.currency),
    client = useQueryClient();
  const { suppliers, orders, manage, owner } = data;
  const [tab, setTab] = useState(0),
    [view, setView] = useState<View>("tabs"),
    [fresh, setFresh] = useState(false),
    [vendorId, setVendorId] = useState(suppliers[0]?.id || 0),
    [inspected, inspect] = useState(0),
    [editing, setEditing] = useState<Supplier>(),
    [from, setFrom] = useState<View>("tabs"),
    [focus, setFocus] = useState<Purchase>(),
    [selected, setSelected] = useState(0),
    [reason, setReason] = useState(""),
    [reject, setReject] = useState(false),
    [due, setDue] = useState(today(lead)),
    [credit, setCredit] = useState(7),
    [previous, setPrevious] = useState(""),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const vendor = suppliers.find((v) => v.id === vendorId);
  const active = items.filter((p) => p.is_active && p.site_id === site);
  const get = (id: number) => active.find((p) => p.id === id);
  const incoming = new Map<number, Decimal>();
  for (const o of orders)
    if (o.state !== "rejected")
      for (const row of o.lines)
        incoming.set(row.productId, (incoming.get(row.productId) ?? new Decimal(0)).plus(remaining(o, row)));
  const proposed = active
    .map((p) => {
      const pending = incoming.get(p.id)?.toNumber() || 0;
      const n = Math.max(0, new Decimal(p.grossBuy ?? 0).minus(pending).toNumber());
      return { p, pending, n: p.unit === "piece" ? Math.ceil(n) : n };
    })
    .sort((a, b) => +b.p.urgent - +a.p.urgent || (a.p.days ?? Infinity) - (b.p.days ?? Infinity));
  const need = proposed.filter(({ p, n }) => p.urgent && n > 0);
  const lineFor = (p: Item, n: number, v = vendor): OrderLine => ({
    productId: p.id,
    name: p.name,
    unit: p.unit,
    price: v?.rates[p.id] ?? +p.unit_cost,
    quantity: n,
  });
  const [draft, setDraft] = useState<OrderLine[]>(() => need.map(({ p, n }) => lineFor(p, n)));
  const formatDay = (iso: string) =>
    new Date(iso + "T12:00:00").toLocaleDateString(text.lang, { day: "numeric", month: "short", year: "numeric" });
  const unused = active.filter((p) => !draft.some((row) => row.productId === p.id));
  const total = purchaseTotal(draft);
  const outstanding = orders.filter(awaiting);
  const pending = orders.filter((o) => o.state === "pending");
  const [historySize, setHistorySize] = useState(30);
  const journals = orders
    .flatMap((o) => o.events.filter((e) => e.kind === "receive").map((e) => ({ o, e })))
    .sort((a, b) => b.e.id - a.e.id);
  const bills = orders.filter((o) => debt(o) > 0);
  const display = (o: Purchase, n: number) => (o.currency === currency ? money(n) : number(n, 2) + " " + o.currency);
  const dueDate = (o: Purchase) => {
    const first = o.events.find((e) => e.kind === "receive");
    if (!first) return "—";
    const d = new Date(first.createdAt);
    d.setDate(d.getDate() + o.creditDays);
    return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
  };
  const totalByCurrency = (list: Purchase[], amount: (o: Purchase) => number) => {
    const totals = new Map<string, Decimal>();
    for (const o of list) totals.set(o.currency, (totals.get(o.currency) ?? new Decimal(0)).plus(amount(o)));
    return (
      Array.from(totals, ([key, v]) => number(v.toNumber(), 2) + " " + (key === currency ? text.currency : key)).join(
        " · ",
      ) || money(0)
    );
  };
  const attempt = useRef({ body: "", requestId: "" }),
    guard = useRef(false);
  const mutation = useMutation({
    mutationFn: async (action: PurchaseAction) => {
      const body = JSON.stringify(action);
      if (attempt.current.body !== body) attempt.current = { body, requestId: crypto.randomUUID() };
      const response = await apiRequest("POST", endpoint, { action, requestId: attempt.current.requestId });
      return (await response.json()).id as number;
    },
  });
  function scroll() {
    document.querySelector('[data-testid="purchases"]')?.scrollIntoView({ block: "start" });
  }
  function go(next: View = "tabs") {
    setView(next);
    setFresh(false);
    setReason("");
    setReject(false);
    setError("");
    setNotice("");
    scroll();
  }
  function open(o: Purchase, next: View = "detail") {
    setFocus(o);
    go(next);
  }
  async function save(action: PurchaseAction, next: (id: number) => void) {
    if (guard.current) return;
    guard.current = true;
    setError("");
    setNotice("");
    try {
      const id = await mutation.mutateAsync(action);
      await Promise.all([
        client.invalidateQueries({
          predicate: (q) =>
            String(q.queryKey[0]).startsWith("/api/inventory/") ||
            q.queryKey[0] === "/api/expenditures" ||
            q.queryKey[0] === "/api/notifications",
        }),
        invalidateFinancialQueries(client),
      ]);
      attempt.current = { body: "", requestId: "" };
      next(id);
      setNotice(
        action.kind === "product"
          ? l(
              "Produit ajouté. Stock initial nul.",
              "Product added with zero stock.",
              "Produto adicionado com estoque zero.",
            )
          : action.kind === "receive"
            ? l(
                "Réception enregistrée et stock actualisé.",
                "Receipt recorded and stock updated.",
                "Recebimento registrado e estoque atualizado.",
              )
            : l("Enregistrement confirmé.", "Saved.", "Salvo."),
      );
    } catch (e) {
      const code = e instanceof ApiResponseError ? e.code : "";
      setError(
        code === "DUPLICATE_PRODUCT"
          ? l("Ce produit existe déjà.", "Product already exists.", "Este produto já existe.")
          : code === "DUPLICATE_SUPPLIER"
            ? l("Ce fournisseur existe déjà.", "Supplier already exists.", "Fornecedor já existe.")
            : code === "INSUFFICIENT_FUNDS"
              ? l("Solde insuffisant.", "Insufficient funds.", "Saldo insuficiente.")
              : e instanceof ApiResponseError && e.status === 409
                ? l(
                    "Les données ont changé ou le montant est incorrect. Rouvrez le bon.",
                    "Data changed or amount invalid. Reopen the order.",
                    "Dados alterados ou valor inválido. Reabra o pedido.",
                  )
                : l(
                    "Enregistrement non confirmé. Vérifiez les données et les droits d’accès.",
                    "Save not confirmed. Check data and permissions.",
                    "Verifique os dados e as permissões.",
                  ),
      );
      void client.invalidateQueries({ queryKey: [endpoint] });
      scroll();
    } finally {
      guard.current = false;
    }
  }
  function choose(id: number, v = suppliers.find((s) => s.id === id)) {
    setVendorId(id);
    setDraft((d) =>
      d.map((r) => ({ ...r, price: v?.rates[r.productId] ?? Number(get(r.productId)?.unit_cost ?? r.price) })),
    );
  }
  function editVendor(v?: Supplier) {
    setEditing(v);
    setFrom(view);
    go("supplier");
  }
  function prepare(empty = false) {
    if (empty) {
      setDraft([]);
      setDue(today(lead));
      setCredit(7);
    }
    setSelected(0);
    go("edit");
  }
  function finish(i: number) {
    setTab(i);
    go();
  }
  function add(id: number, n: number, c: number, u: Unit) {
    const cached = client.getQueryData<Item[]>(["/api/inventory/products", scope]);
    const name = cached?.find((p) => p.id === id)?.name ?? "";
    setDraft((d) => [...d, { productId: id, quantity: n, unit: u, price: c, name }]);
    setFresh(false);
    scroll();
  }
  const labels = [
    l("Achats à prévoir", "Purchase plan", "Planejamento"),
    l("Bons de commande", "Orders", "Pedidos"),
    l("Réceptions", "Receipts", "Recebimentos"),
    l("Fournisseurs", "Suppliers", "Fornecedores"),
  ];
  const short = [l("Besoins", "Needs", "Plano"), l("Bons", "Orders", "Pedidos"), labels[2], labels[3]];
  const newProduct = (
    <button
      type="button"
      className="po-soft"
      onClick={() => {
        setFresh(true);
        scroll();
      }}
    >
      <Plus size={16} />
      {l("Nouveau produit", "New product", "Novo produto")}
    </button>
  );
  const newSupplier = (
    <button type="button" className="po-soft" onClick={() => editVendor()}>
      <Plus size={16} />
      {l("Nouveau fournisseur", "New supplier", "Novo fornecedor")}
    </button>
  );
  const selector = (
    <label>
      {l("Fournisseur", "Supplier", "Fornecedor")}
      <select required value={vendorId} onChange={(e) => choose(+e.target.value)}>
        <option value="" disabled>
          {l("Choisir", "Choose", "Escolher")}
        </option>
        {suppliers.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
      </select>
    </label>
  );
  const compare = (
    <button type="button" className="link" disabled={!draft.length || !suppliers.length} onClick={() => go("compare")}>
      <Scale size={16} />
      {l("Comparer les prix", "Compare prices", "Comparar preços")}
    </button>
  );
  function product(p: Item, sub: string) {
    return data.photos.includes(p.id) ? (
      <div className="po-photo-name">
        <img loading="lazy" src={endpoint + "/photos/" + p.id} alt="" />
        <div>
          <b>{p.name}</b>
          <small>{sub}</small>
        </div>
      </div>
    ) : (
      <ProductName p={p} sub={sub} />
    );
  }
  const vendorInfo = (v: Supplier) => (
    <button
      type="button"
      className="po-name"
      onClick={() => {
        inspect(v.id);
        go("vendor");
      }}
    >
      <span className="glyph violet">
        <Store size={18} />
      </span>
      <span>
        {v.name}
        <small>{[v.phone, v.address].filter(Boolean).join(" · ")}</small>
      </span>
    </button>
  );
  const amountBox = (name: string, v: string) => (
    <div className="po-total">
      {name}
      <strong>{v}</strong>
    </div>
  );
  const stats = (values: [string, ReactNode][]) => (
    <div className="po-stats">
      {values.map(([title, n], i) => (
        <div className="pane" key={title}>
          <span className={"glyph " + ["violet", "blue", "amber"][i]}>
            {[<ClipboardList />, <Truck />, <Wallet />][i]}
          </span>
          <div>
            <small>{title}</small>
            <strong>{n}</strong>
          </div>
        </div>
      ))}
    </div>
  );
  const empty = (s: string) => <p className="po-empty">{s}</p>;
  const tag = (o: Purchase) =>
    o.state === "pending" ? (
      <span className="tag amber">{l("À valider", "Pending", "Pendente")}</span>
    ) : o.state === "rejected" ? (
      <span className="tag zero">{l("Refusé", "Rejected", "Recusado")}</span>
    ) : !awaiting(o) ? (
      <span className="tag ok">{l("Reçu", "Received", "Recebido")}</span>
    ) : (
      <span className="tag blue">
        {o.events.some((e) => e.kind === "receive")
          ? l("Partiel", "Partial", "Parcial")
          : l("En attente", "Expected", "Aguardando")}
      </span>
    );
  const identity = (o: Purchase) => (
    <button className="po-name" onClick={() => open(o)}>
      {reference(o.id)}
      <small>{o.supplierName}</small>
    </button>
  );
  const pay = (o: Purchase) =>
    owner && o.currency === currency ? (
      <button className="po-soft" onClick={() => open(o, "pay")}>
        {l("Régler", "Pay", "Pagar")}
      </button>
    ) : null;
  const receive = (o: Purchase) =>
    manage && awaiting(o) && o.currency === currency ? (
      <button className="mainAction" onClick={() => open(o, "receive")}>
        <PackageCheck size={17} />
        {l("Réceptionner", "Receive", "Receber")}
      </button>
    ) : null;
  const newOrder = (
    <button className="mainAction" onClick={() => prepare(true)}>
      <Plus size={17} />
      {l("Nouveau bon", "New order", "Novo pedido")}
    </button>
  );
  function plan() {
    return (
      <div className="po-split">
        <div className="po-column">
          <div className="po-hero">
            <div>
              <small>{l("Plan d’achat", "Purchase plan", "Planejamento")}</small>
              <h2>
                {planFailed ? "—" : need.length} {l("à commander", "to order", "a encomendar")}
              </h2>
              <p>
                {l("Délai", "Lead time", "Prazo")} · {lead} {l("j", "d", "d")}　
                {l("Couverture", "Coverage", "Cobertura")} · {cover} {l("j", "d", "d")}
              </p>
              <button className="link" onClick={() => go("forecast")}>
                <SlidersHorizontal size={16} />
                {l("Ajuster les prévisions", "Edit forecast", "Ajustar previsão")}
              </button>
            </div>
            <StockArt />
          </div>
          {planFailed && (
            <p role="alert">
              {l(
                "Prévisions indisponibles. Quantités manuelles.",
                "Forecast unavailable. Enter quantities manually.",
                "Previsão indisponível. Informe manualmente.",
              )}
            </p>
          )}
          {manage && (
            <div className="po-mobile po-total">
              {money(total)}
              <button className="mainAction" onClick={() => prepare()}>
                <ShoppingCart size={16} />
                {l("Préparer", "Prepare", "Preparar")} ({draft.length})
              </button>
            </div>
          )}
          <Pane title={l("Besoins en stock", "Stock needs", "Necessidades")} extra={manage && newProduct}>
            {proposed.map(({ p, pending, n }) => {
              const chosen = draft.some((r) => r.productId === p.id);
              return (
                <div className="po-row po-plan" key={p.id}>
                  {product(p, qty(p.unit, +p.current_quantity) + " · " + (p.category || noGroup))}
                  <div>
                    <StockState p={p} text={text} />
                    <small>{days(p)}</small>
                  </div>
                  <div>
                    <b>{n ? qty(p.unit, n) : "—"}</b>
                    <small>
                      {pending
                        ? qty(p.unit, pending) + " " + l("en cours", "pending", "pendente")
                        : p.buy === null
                          ? "—"
                          : money(n * (vendor?.rates[p.id] ?? +p.unit_cost))}
                    </small>
                  </div>
                  {manage && (
                    <button
                      aria-label={p.name}
                      className="po-soft"
                      aria-pressed={chosen}
                      onClick={() =>
                        setDraft(chosen ? draft.filter((r) => r.productId !== p.id) : [...draft, lineFor(p, n || 1)])
                      }
                    >
                      {chosen ? <Check size={17} /> : <Plus size={17} />}
                    </button>
                  )}
                </div>
              );
            })}
            {!active.length &&
              empty(l("Ajoutez votre premier produit.", "Add a first product.", "Adicione um produto."))}
            <small className="po-empty">
              {l(
                "Les quantités sur les bons en attente sont déduites.",
                "Open orders are deducted.",
                "Pedidos pendentes já descontados.",
              )}
            </small>
          </Pane>
        </div>
        <div className="po-column">
          <Pane
            title={
              <>
                <ShoppingCart size={18} />
                {l("Mon bon d’achat", "My order", "Meu pedido")}
              </>
            }
          >
            <div className="po-body">
              {selector}
              <div className="po-between">
                {compare}
                {manage && (
                  <button className="link" onClick={() => editVendor()}>
                    <Plus size={15} />
                    {l("Fournisseur", "Supplier", "Fornecedor")}
                  </button>
                )}
              </div>
              {draft.map((r) => (
                <div className="po-between" key={r.productId}>
                  <span>
                    {r.name}
                    <small>
                      {qty(r.unit, r.quantity)} × {number(r.price)}
                      {!vendor?.rates[r.productId] ? " · " + l("estimé", "estimate", "estimado") : ""}
                    </small>
                  </span>
                  <b>{money(purchaseTotal([r]))}</b>
                </div>
              ))}
              {amountBox(l("Montant estimé", "Estimate", "Estimativa"), money(total))}
              {manage && (
                <button className="link" onClick={() => setDraft(need.map(({ p, n }) => lineFor(p, n)))}>
                  {l("Remplacer par les suggestions", "Replace with suggestions", "Substituir pelas sugestões")}
                </button>
              )}
              {manage && (
                <button className="mainAction" onClick={() => prepare()}>
                  {l("Préparer le bon", "Prepare order", "Preparar pedido")}
                </button>
              )}
            </div>
          </Pane>
          <Pane title={l("Suivi", "Tracking", "Acompanhamento")}>
            <div className="po-body">
              {[pending, outstanding].map((list, i) => (
                <button className="po-between link" key={i} onClick={() => finish(i + 1)}>
                  {
                    [
                      l("Bons à valider", "Pending orders", "Pendentes"),
                      l("Livraisons attendues", "Expected deliveries", "Entregas previstas"),
                    ][i]
                  }
                  <b>{list.length} ›</b>
                </button>
              ))}
              {manage && (
                <button
                  className="link"
                  onClick={() => {
                    setPrevious("");
                    go("category");
                  }}
                >
                  {l("Mes catégories", "My categories", "Categorias")}
                </button>
              )}
            </div>
          </Pane>
        </div>
      </div>
    );
  }
  function orderList(list: Purchase[]) {
    return list.length
      ? list.map((o) => (
          <div className="po-row po-order" key={o.id}>
            {identity(o)}
            <span>
              {date(o.events[0].createdAt)}
              <small>{o.events[0].actor}</small>
            </span>
            <b>
              {display(o, purchaseTotal(o.lines))}
              <small>
                {o.lines.length} {l("ligne(s)", "line(s)", "item(ns)")}
              </small>
            </b>
            {tag(o)}
            <button className="po-soft" onClick={() => open(o)}>
              {o.state === "pending" && owner
                ? l("Vérifier", "Review", "Verificar")
                : l("Détail", "Details", "Detalhes")}
              <ChevronRight size={16} />
            </button>
          </div>
        ))
      : empty(l("Aucun bon pour le moment.", "No orders yet.", "Sem pedidos."));
  }
  function deliveries() {
    return (
      <>
        <div>
          {stats([
            [l("Bons attendus", "Expected", "A receber"), outstanding.length],
            [l("Livraisons partielles", "Partial", "Parciais"), outstanding.filter((o) => o.events.length > 2).length],
            [labels[2], journals.length],
          ])}
        </div>
        <div className="po-split">
          <Pane
            title={l("Livraisons attendues", "Expected deliveries", "Entregas previstas")}
            extra={<Truck size={19} />}
          >
            {outstanding.map((o) => (
              <div className="po-row" key={o.id}>
                <div className="po-between">
                  {identity(o)}
                  {tag(o)}
                </div>
                {o.lines.map((r) => (
                  <div key={r.productId}>
                    <div className="po-between">
                      <span>
                        {r.name}
                        <small>
                          {l("Reste", "Remaining", "Restante")} · {qty(r.unit, remaining(o, r))}
                        </small>
                      </span>
                      <b>
                        {qty(r.unit, stockBalanceDisplay(r.quantity, remaining(o, r)))} / {qty(r.unit, r.quantity)}
                      </b>
                    </div>
                    <progress max={r.quantity} value={stockBalanceDisplay(r.quantity, remaining(o, r))} />
                  </div>
                ))}
                <div className="po-between">
                  <span className={o.dueOn < today() ? "zero" : ""}>{formatDay(o.dueOn)}</span>
                  {receive(o)}
                </div>
              </div>
            ))}
            {!outstanding.length &&
              empty(l("Aucune livraison attendue.", "No pending deliveries.", "Nenhuma entrega prevista."))}
          </Pane>
          <Pane
            title={l("Journal des entrées", "Receipts log", "Entradas")}
            extra={
              <button className="link" onClick={() => exit(2)}>
                Stock
              </button>
            }
          >
            {journals.slice(0, historySize).map(({ o, e }) => (
              <div className="po-row" key={e.id}>
                {identity(o)}
                {e.lines.map((r) => (
                  <div key={r.productId} className="po-between">
                    <span>
                      {r.name}
                      {r.extra && <small>{l("Hors bon", "Extra", "Fora do pedido")}</small>}
                    </span>
                    <b className="positive">+{qty(r.unit, r.quantity)}</b>
                  </div>
                ))}
                <small>
                  {date(e.createdAt)} · {e.actor}
                </small>
              </div>
            ))}
            {journals.length > historySize && (
              <button className="link po-row" onClick={() => setHistorySize((n) => n + 30)}>
                {l("Voir plus", "Show more", "Ver mais")}
              </button>
            )}
            {!journals.length && empty(l("Aucune réception.", "No receipts.", "Sem recebimentos."))}
          </Pane>
        </div>
      </>
    );
  }
  function vendorPage() {
    return (
      <>
        {stats([
          [labels[3], suppliers.length],
          [l("Échéances passées", "Overdue", "Em atraso"), bills.filter((o) => dueDate(o) < today()).length],
          [l("Total à payer", "Total due", "A pagar"), totalByCurrency(bills, debt)],
        ])}
        <Pane title={l("Carnet de fournisseurs", "Supplier directory", "Fornecedores")} extra={compare}>
          {suppliers.map((v) => {
            const list = bills
              .filter((o) => o.supplierId === v.id)
              .sort((a, b) => dueDate(a).localeCompare(dueDate(b)));
            return (
              <div className="po-row po-vendor" key={v.id}>
                {vendorInfo(v)}
                <span>
                  <small>{l("Solde dû", "Amount due", "Saldo")}</small>
                  <b>{totalByCurrency(list, debt)}</b>
                </span>
                {list.length ? (
                  <span className={"tag " + (dueDate(list[0]) < today() ? "zero" : "amber")}>
                    {formatDay(dueDate(list[0]))}
                  </span>
                ) : (
                  <span className="tag ok">{l("À jour", "Settled", "Em dia")}</span>
                )}
                <button
                  className="po-soft"
                  aria-label={v.name}
                  onClick={() => {
                    inspect(v.id);
                    go("vendor");
                  }}
                >
                  <ChevronRight size={17} />
                </button>
              </div>
            );
          })}
          {!suppliers.length &&
            empty(
              l(
                "Créez un fournisseur avant de soumettre votre premier bon.",
                "Add a supplier before your first order.",
                "Cadastre o fornecedor antes de enviar o pedido.",
              ),
            )}
        </Pane>
        <Pane
          title={l("Règlements en attente", "Pending payments", "Pagamentos pendentes")}
          extra={
            data.treasury ? (
              <a className="link" href="/pilotage?view=treasury">
                {l("Trésorerie", "Treasury", "Tesouraria")} ›
              </a>
            ) : null
          }
        >
          {bills
            .sort((a, b) => dueDate(a).localeCompare(dueDate(b)))
            .map((o) => (
              <div className="po-row" key={o.id}>
                <div className="po-between">
                  {identity(o)}
                  <small>{formatDay(dueDate(o))}</small>
                  <b>{display(o, debt(o))}</b>
                  {pay(o)}
                </div>
              </div>
            ))}
          {!bills.length && empty(l("Aucun règlement en attente.", "No payments due.", "Sem pagamentos pendentes."))}
        </Pane>
      </>
    );
  }
  function edit() {
    const update = (r: OrderLine, values: Partial<OrderLine>) =>
      setDraft(draft.map((x) => (x === r ? { ...r, ...values } : x)));
    return (
      <Pane title={l("Préparer le bon", "Prepare order", "Preparar pedido")} extra={<Back onClick={() => go()} />}>
        <form
          className="po-body"
          onSubmit={(e) => {
            e.preventDefault();
            if (!vendor || !draft.length) return;
            save(
              {
                kind: "submit",
                supplierId: vendor.id,
                dueOn: due,
                creditDays: credit,
                currency,
                lines: draft.map(({ name, ...r }) => r),
              },
              () => {
                setDraft([]);
                finish(1);
              },
            );
          }}
        >
          <div className="po-flex">
            {selector}
            {newSupplier}
          </div>
          <div className="po-grid">
            <label>
              {l("Livraison prévue", "Expected date", "Entrega prevista")}
              <input type="date" value={due} required onChange={(e) => setDue(e.target.value)} />
            </label>
            <Amount
              label={l("Délai de paiement (j)", "Payment terms (days)", "Prazo (dias)")}
              value={credit}
              change={setCredit}
              step={1}
              max={365}
            />
          </div>
          <div className="po-between">
            <h3>{l("Produits du bon", "Order lines", "Itens")}</h3>
            {newProduct}
          </div>
          {draft.map((r) => {
            const p = get(r.productId),
              step = quantityStep(r.unit, r.unit);
            return (
              <div className="po-edit" key={r.productId}>
                {p ? product(p, (p.category || noGroup) + " · " + qty(p.unit, +p.current_quantity)) : r.name}
                <Amount
                  label={l("Quantité", "Quantity", "Quantidade") + " (" + unit(r.unit, 1) + ")"}
                  value={r.quantity}
                  min={step}
                  step={step}
                  change={(quantity) => update(r, { quantity })}
                />
                <Amount
                  label={l("Prix", "Price", "Preço") + " / " + unit(r.unit, 1)}
                  value={r.price}
                  min={0.000001}
                  change={(price) => update(r, { price })}
                />
                <button
                  type="button"
                  aria-label={l("Retirer", "Remove", "Remover") + " " + r.name}
                  onClick={() => setDraft(draft.filter((row) => row !== r))}
                >
                  <X size={18} />
                </button>
              </div>
            );
          })}
          {!!unused.length && (
            <div className="po-flex">
              <select
                className="po-grow"
                aria-label={labels[0]}
                value={selected}
                onChange={(e) => setSelected(+e.target.value)}
              >
                <option value={0}>{l("Catalogue", "Catalogue", "Catálogo")}</option>
                {unused.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="po-soft"
                disabled={!selected}
                onClick={() => {
                  const p = unused.find((p) => p.id === selected);
                  if (p) setDraft([...draft, lineFor(p, proposed.find((x) => x.p.id === p.id)?.n || 1)]);
                  setSelected(0);
                }}
              >
                <Plus size={16} />
                {l("Ajouter", "Add", "Adicionar")}
              </button>
            </div>
          )}
          {amountBox(l("Montant du bon", "Order total", "Total"), Number.isFinite(total) ? money(total) : "—")}
          <small>
            {l(
              "Le propriétaire valide le bon. Le stock change à la réception.",
              "Owner approval required. Stock changes on receipt.",
              "O proprietário aprova. Estoque muda no recebimento.",
            )}
          </small>
          <button className="mainAction" disabled={!draft.length || !vendor || !manage}>
            {l("Soumettre le bon", "Submit order", "Enviar pedido")}
          </button>
        </form>
      </Pane>
    );
  }
  function detail(o: Purchase) {
    const s = suppliers.find((v) => v.id === o.supplierId);
    const eventLabels = {
      submit: l("Création", "Creation", "Criação"),
      approve: l("Validation", "Approval", "Aprovação"),
      reject: l("Refus", "Rejected", "Recusa"),
      receive: l("Réception", "Receipt", "Recebimento"),
      pay: l("Règlement", "Payment", "Pagamento"),
    };
    const extras = o.events.flatMap((e) => e.lines.filter((r) => r.extra));
    return (
      <Pane title={reference(o.id) + " · " + o.supplierName} extra={<Back onClick={() => go()} />}>
        <div className="po-body">
          <div className="po-between">
            {tag(o)}
            <small>
              {l("Livraison", "Delivery", "Entrega")} · {formatDay(o.dueOn)}
            </small>
          </div>
          {o.lines.map((r) => (
            <div className="po-between" key={r.productId}>
              <span>
                {r.name}
                <small>
                  {qty(r.unit, r.quantity)} × {number(r.price)}
                </small>
              </span>
              <b>{display(o, purchaseTotal([r]))}</b>
            </div>
          ))}
          {amountBox(l("Total du bon", "Order total", "Total do pedido"), display(o, purchaseTotal(o.lines)))}
          {!!extras.length && (
            <div className="po-note">
              <b>{l("Hors bon", "Extra items", "Fora do pedido")}</b>
              {extras.map((r) => (
                <div className="po-between" key={r.movementId}>
                  {r.name}
                  <span>
                    {qty(r.unit, r.quantity)} · {display(o, purchaseTotal([r]))}
                  </span>
                </div>
              ))}
            </div>
          )}
          <div className="po-between">
            {l("Valeur reçue", "Received", "Recebido")}
            <b>{display(o, supplied(o))}</b>
          </div>
          <div className="po-between">
            {l("Déjà réglé", "Paid", "Pago")}
            <b>{display(o, stockBalanceDisplay(supplied(o), debt(o)))}</b>
          </div>
          <div className="po-between">
            {l("Reste dû", "Amount due", "Saldo")}
            <b>{display(o, debt(o))}</b>
          </div>
          {o.currency !== currency && (
            <p role="alert">
              {l(
                "Revenez à la devise du bon pour continuer.",
                "Restore order currency to continue.",
                "Restaure a moeda do pedido.",
              )}
            </p>
          )}
          <div className="po-between">
            {o.state === "pending" && owner && !reject && (
              <>
                <button className="po-soft" onClick={() => setReject(true)}>
                  {l("Refuser", "Reject", "Recusar")}
                </button>
                <button
                  className="mainAction"
                  onClick={() => save({ kind: "approve", id: o.id, revision: o.revision }, () => finish(1))}
                >
                  <Check size={16} />
                  {l("Valider le bon", "Approve order", "Aprovar pedido")}
                </button>
              </>
            )}
            {o.state === "approved" && (
              <>
                <button
                  className="po-soft"
                  onClick={() =>
                    exportOrder(o, agency, text).catch(() =>
                      setError(l("PDF indisponible.", "PDF unavailable.", "PDF indisponível.")),
                    )
                  }
                >
                  <FileDown size={16} />
                  PDF
                </button>
                {manage && (
                  <button className="po-soft" disabled={!orderWhatsAppPhone(s?.phone)} onClick={() => go("message")}>
                    <MessageCircle size={16} />
                    WhatsApp
                  </button>
                )}
                {debt(o) > 0 && pay(o)}
                {receive(o)}
              </>
            )}
          </div>
          {manage && o.state === "approved" && !orderWhatsAppPhone(s?.phone) && (
            <small>
              {l(
                "Numéro fournisseur absent ou invalide.",
                "Invalid or missing supplier number.",
                "Número ausente ou inválido.",
              )}
            </small>
          )}
          {reject && owner && (
            <>
              <label>
                {l("Motif du refus", "Reason", "Motivo")}
                <textarea maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
              </label>
              <div className="po-between">
                <button onClick={() => setReject(false)}>{l("Annuler", "Cancel", "Cancelar")}</button>
                <button
                  className="po-soft"
                  disabled={reason.trim().length < 5}
                  onClick={() => save({ kind: "reject", id: o.id, revision: o.revision, reason }, () => finish(1))}
                >
                  {l("Confirmer le refus", "Confirm rejection", "Confirmar recusa")}
                </button>
              </div>
            </>
          )}
          <h3>{l("Historique", "History", "Histórico")}</h3>
          {[...o.events].reverse().map((e) => (
            <div key={e.id} className="po-delivery">
              <div className="po-between">
                <b>
                  {eventLabels[e.kind]} · {e.actor}
                </b>
                <small>{date(e.createdAt)}</small>
              </div>
              {e.reason}
              {e.lines.map((r) => (
                <small key={r.movementId}>
                  {r.name} · {qty(r.inputUnit, r.inputQuantity)}{" "}
                  {r.unit !== r.inputUnit ? " → " + qty(r.unit, r.quantity) : ""}
                  {r.extra ? " · " + l("Hors bon", "Extra", "Extra") : ""}
                </small>
              ))}
              {e.paid > 0 && (
                <span>
                  {eventLabels.pay} · {display(o, e.paid)}{" "}
                  {e.account &&
                    " · " +
                      {
                        bank: l("Banque", "Bank", "Banco"),
                        cash: l("Caisse", "Cash", "Caixa"),
                        mobile: "Mobile Money",
                      }[e.account]}
                </span>
              )}
            </div>
          ))}
          <button className="link" onClick={() => exit(2)}>
            {l("Mouvements de stock", "Stock movements", "Movimentos de estoque")}
          </button>
        </div>
      </Pane>
    );
  }
  function content(): ReactNode {
    const back = () => go();
    if (fresh && manage)
      return (
        <NewProduct
          items={items}
          categories={data.categories}
          supplier={vendor}
          context={labels[1]}
          receive={false}
          save={save}
          close={() => setFresh(false)}
          added={add}
        />
      );
    if (view === "supplier" && manage)
      return (
        <VendorForm
          items={active}
          save={save}
          close={() => go(from)}
          vendor={editing}
          done={(id) => {
            const saved = client.getQueryData<Purchases>([endpoint, scope])?.suppliers.find((s) => s.id === id);
            if (!editing || id === vendorId) {
              if (from === "edit") {
                setVendorId(id);
                setDraft((rows) => rows.map((row) => ({ ...row, price: saved?.rates[row.productId] ?? row.price })));
              } else choose(id, saved);
            }
            go(from);
          }}
        />
      );
    if (view === "edit" && manage) return edit();
    if (focus && view === "detail") return detail(focus);
    if (focus && view === "message" && manage)
      return <Message o={focus} vendor={suppliers.find((s) => s.id === focus.supplierId)} close={() => go("detail")} />;
    if (focus && manage && (view === "receive" || (view === "pay" && owner)))
      return (
        <Receipt
          o={focus}
          data={data}
          payOnly={view === "pay"}
          vendor={suppliers.find((s) => s.id === focus.supplierId)}
          site={site}
          items={active}
          save={save}
          close={() => go("detail")}
          done={() => finish(view === "pay" ? 3 : 2)}
        />
      );
    if (view === "category" && manage)
      return (
        <Pane title={l("Mes catégories", "Categories", "Categorias")} extra={<Back onClick={back} />}>
          <form
            className="po-body"
            key={previous}
            onSubmit={(e) => {
              e.preventDefault();
              save(
                {
                  kind: "category",
                  name: String(new FormData(e.currentTarget).get("category")),
                  previous: previous || undefined,
                },
                () => go(),
              );
            }}
          >
            {data.categories.map((c) => (
              <div className="po-between" key={c}>
                {c}
                <button type="button" className="link" onClick={() => setPrevious(c)}>
                  {l("Renommer", "Rename", "Renomear")}
                </button>
              </div>
            ))}
            <label>
              {previous
                ? l("Renommer pour tous les produits", "Rename for all products", "Renomear para todos")
                : l("Nouvelle catégorie", "New category", "Nova categoria")}
              <input name="category" required maxLength={80} defaultValue={previous} />
            </label>
            <button className="mainAction">{l("Enregistrer", "Save", "Salvar")}</button>
          </form>
        </Pane>
      );
    if (view === "forecast")
      return (
        <Pane title={labels[0]} extra={<Back onClick={back} />}>
          <form
            className="po-body"
            onSubmit={(e) => {
              e.preventDefault();
              const fd = new FormData(e.currentTarget);
              const days = +String(fd.get("lead"));
              forecast(days, +String(fd.get("cover")));
              setDue(today(days));
              go();
            }}
          >
            <Amount
              label={l("Délai (jours)", "Lead time (days)", "Prazo (dias)")}
              name="lead"
              min={0}
              max={365}
              step={1}
              value={lead}
            />
            <Amount
              label={l("Couverture (jours)", "Coverage (days)", "Cobertura (dias)")}
              name="cover"
              min={1}
              max={365}
              step={1}
              value={cover}
            />
            <small>
              {l(
                "Les suggestions changent. Votre bon en cours est conservé.",
                "Suggestions change. Your draft is preserved.",
                "As sugestões mudam. Seu pedido é preservado.",
              )}
            </small>
            <button className="mainAction">
              {l("Actualiser les suggestions", "Update suggestions", "Atualizar sugestões")}
            </button>
          </form>
        </Pane>
      );
    if (view === "compare")
      return (
        <Pane title={l("Comparer les prix", "Compare prices", "Comparar preços")} extra={<Back onClick={back} />}>
          {suppliers
            .map((v) => ({
              v,
              complete: draft.every((r) => v.rates[r.productId]),
              cost: purchaseTotal(draft.map((r) => ({ ...r, price: v.rates[r.productId] ?? r.price }))),
            }))
            .sort((a, b) => Number(b.complete) - Number(a.complete) || a.cost - b.cost)
            .map(({ v, complete, cost }) => (
              <div className="po-row" key={v.id}>
                <div className="po-between">
                  {vendorInfo(v)}
                  <b>{complete ? money(cost) : l("Tarifs incomplets", "Missing prices", "Preços incompletos")}</b>
                </div>
                {draft.map((r) => (
                  <div key={r.productId} className="po-between">
                    {r.name}
                    <span>{v.rates[r.productId] ? text.price(v.rates[r.productId], r.unit) : "—"}</span>
                  </div>
                ))}
                {manage && (
                  <button
                    className="po-soft"
                    onClick={() => {
                      choose(v.id);
                      finish(0);
                    }}
                  >
                    {l("Choisir", "Choose", "Escolher")}
                  </button>
                )}
              </div>
            ))}
        </Pane>
      );
    const card = suppliers.find((v) => v.id === inspected);
    if (view === "vendor" && card)
      return (
        <Pane title={card.name} extra={<Back onClick={back} />}>
          <div className="po-body">
            <p>
              {card.phone} · {card.address}
            </p>
            {manage && (
              <div className="po-between">
                <button className="po-soft" onClick={() => editVendor(card)}>
                  {l("Modifier", "Edit", "Editar")}
                </button>
                <button
                  className="mainAction"
                  onClick={() => {
                    choose(card.id);
                    prepare(true);
                  }}
                >
                  <Plus size={17} />
                  {l("Nouveau bon", "New order", "Novo pedido")}
                </button>
              </div>
            )}
            {amountBox(
              l("Reste dû", "Amount due", "Saldo"),
              totalByCurrency(
                bills.filter((o) => o.supplierId === card.id),
                debt,
              ),
            )}
            {active
              .filter((p) => card.rates[p.id])
              .map((p) => (
                <div className="po-between" key={p.id}>
                  {p.name}
                  <b>{text.price(card.rates[p.id], p.unit)}</b>
                </div>
              ))}
            <h3>{labels[1]}</h3>
          </div>
          {orderList(orders.filter((o) => o.supplierId === card.id))}
        </Pane>
      );
    return (
      <>
        <div className="po-between">
          <div>
            <h1>{l("Approvisionnements", "Purchasing", "Compras")}</h1>
            <p>
              {
                [
                  l(
                    "Prévisions selon les consommations des 30 derniers jours.",
                    "Based on the last 30 days.",
                    "Consumo dos últimos 30 dias.",
                  ),
                  l("Vérifiez les bons avant transmission.", "Review before sending.", "Confira antes de enviar."),
                  l(
                    "Enregistrez les quantités réellement livrées.",
                    "Record actual deliveries.",
                    "Registre o que recebeu.",
                  ),
                  l("Suivez les prix et les échéances.", "Track prices and due dates.", "Preços e vencimentos."),
                ][tab]
              }
            </p>
          </div>
          {manage ? (
            tab === 3 ? (
              newSupplier
            ) : tab === 2 ? (
              <button className="link" onClick={() => exit(2)}>
                {l("Journal du stock", "Stock log", "Entradas")}
              </button>
            ) : (
              newOrder
            )
          ) : (
            <span className="tag violet">{l("Lecture seule", "Read only", "Somente leitura")}</span>
          )}
        </div>
        <nav aria-label={labels[0]}>
          {[ShoppingBasket, ClipboardList, PackageCheck, Store].map((Icon, i) => (
            <button key={i} aria-pressed={i === tab} data-testid={"purchase-tab-" + i} onClick={() => finish(i)}>
              <Icon size={18} />
              <span className="po-wide">
                {labels[i]}
                {i === 1 && pending.length ? " (" + pending.length + ")" : ""}
              </span>
              <span className="po-mobile">{short[i]}</span>
            </button>
          ))}
        </nav>
        {tab === 0 ? (
          plan()
        ) : tab === 1 ? (
          <>
            {stats([
              [l("À valider", "Pending", "Pendentes"), pending.length],
              [l("En livraison", "Expected", "Em entrega"), outstanding.length],
              [
                l("À réceptionner", "To receive", "A receber"),
                totalByCurrency(outstanding, (o) =>
                  receiptValue(
                    o,
                    o.lines.map((r) => ({ ...r, extra: false, quantity: remaining(o, r) })),
                  ),
                ),
              ],
            ])}
            <Pane title={labels[1]}>{orderList(orders)}</Pane>
          </>
        ) : tab === 2 ? (
          deliveries()
        ) : (
          vendorPage()
        )}
      </>
    );
  }
  return (
    <>
      {error && (
        <div role="alert" className="po-note">
          {error}
        </div>
      )}
      {notice && (
        <div role="status" className="po-note positive">
          {notice}
        </div>
      )}
      <fieldset className={view === "tabs" && !fresh ? "po-column" : "po-sub"} disabled={mutation.isPending}>
        {content()}
      </fieldset>
    </>
  );
}
function stockBalanceDisplay(a: number, b: number) {
  return new Decimal(a).minus(b).toNumber();
}

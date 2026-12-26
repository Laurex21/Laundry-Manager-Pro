import { Link } from "wouter";
import { useState, useRef } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  FlaskConical,
  History,
  LockKeyhole,
  Plus,
  RefreshCw,
  Send,
  SlidersHorizontal,
  Trash2,
  WashingMachine,
  Wind,
  ChartColumn,
} from "lucide-react";
import { Decimal } from "decimal.js";
import { apiRequest } from "@/lib/queryClient";
import { ApiResponseError } from "@/lib/access-feedback";
import { useInventoryLabels } from "./inventory-model";
import { units, compatibleUnits, convertStockQuantity, quantityStep, type Unit } from "@shared/inventory-units";
import {
  allocateCycleCost,
  fullCost,
  reviewDoses,
  fromRecipe,
  costKeys,
  doseAction,
  type CycleDetails,
  type CycleItem,
  type Dose,
  type DoseAction,
  type DoseBoard,
} from "@shared/cycle-dosing";
import "./cycle-dosing.css";

type Props = { site: number; scope: string; branch: string; cycle?: number; costs?: boolean; exit: () => void };
type Draft = Omit<Dose, "amount"> & { value: string };
const draft = (lines: Dose[]): Draft[] => lines.map(({ amount, ...line }) => ({ ...line, value: String(amount) }));
const scroll = () => document.querySelector(".dose-space")?.scrollIntoView({ block: "start" });

export default function CycleDosing(props: Props) {
  const { l, t, qty, date } = useInventoryLabels();
  const [page, setPage] = useState(0);
  const [selected, select] = useState(props.cycle);
  const [costs, setCosts] = useState(!!props.costs);
  const [feedback, setFeedback] = useState("");
  const queryClient = useQueryClient();
  const endpoint = "/api/production-cycles/" + props.site + "/dosing";
  const url = endpoint + "?page=" + page + (selected ? "&cycle=" + selected : "");
  const query = useQuery<DoseBoard>({ queryKey: [url, props.scope], refetchOnMount: "always", gcTime: 0 });
  const board = query.data;
  const info = board?.detail;
  const mutation = useMutation({
    mutationFn: async (action: DoseAction) => {
      await apiRequest("POST", endpoint, action);
    },
    onSuccess: async (_, action) => {
      setFeedback(
        action.kind === "approve"
          ? l(
              "Sorties validées. Stock à jour.",
              "Usage approved. Stock updated.",
              "Saídas validadas. Estoque atualizado.",
            )
          : action.kind === "submit"
            ? l(
                "Relevé transmis. Aucun stock déduit.",
                "Reading submitted. No deduction.",
                "Leitura enviada. Sem baixa de estoque.",
              )
            : action.kind === "recipe"
              ? l("Recette enregistrée.", "Recipe saved.", "Receita salva.")
              : l("Charges enregistrées.", "Costs saved.", "Custos salvos."),
      );
      await queryClient.invalidateQueries({
        predicate: (q) => {
          const k = String(q.queryKey[0]);
          return (
            k.startsWith(endpoint) ||
            (["approve","charges"].includes(action.kind) && k.startsWith("/api/reports/production-margins")) ||
            (action.kind === "approve" &&
              ["/api/inventory/", "/api/analytics/", "/api/workshop", "/api/notifications"].some((p) =>
                k.startsWith(p),
              ))
          );
        },
      });
      scroll();
    },
    onError: () => {
      setFeedback("");
      scroll();
    },
  });
  const busy = mutation.isPending || query.isFetching;
  function change(id?: number, next = page) {
    setFeedback("");
    mutation.reset();
    setPage(next);
    select(id);
    scroll();
  }
  const cycleState = (c: CycleItem) =>
    c.approved
      ? l("Validé", "Approved", "Validado")
      : c.submitted
        ? l("À valider", "To approve", "A validar")
        : c.status === "preparing"
          ? l("Préparation", "Preparing", "Preparação")
          : c.status === "running"
            ? l("En cours", "Running", "Em curso")
            : l("Terminé", "Completed", "Concluído");
  const doseTitle = l("Dosages", "Dosing", "Dosagens"),
    costTitle = l("Coûts par cycle", "Cycle costs", "Custos por ciclo");
  const error = mutation.error || query.error;
  const message =
    error instanceof ApiResponseError && error.status === 403
      ? l("Accès refusé pour cette agence.", "Access denied for this branch.", "Acesso negado nesta agência.")
      : error instanceof ApiResponseError && error.status === 409
        ? l(
            "Le cycle ou le stock a changé. Actualisez avant de continuer.",
            "Cycle or stock changed. Refresh to continue.",
            "O ciclo ou estoque mudou. Atualize para continuar.",
          )
        : l(
            "Données non confirmées. Vérifiez la connexion et actualisez.",
            "Data unconfirmed. Check the connection and refresh.",
            "Dados não confirmados. Confira a conexão e atualize.",
          );
  const showCosts = costs && board?.rights.finance;
  return (
    <div className="dose-space" data-testid="cycle-dosing">
      <div className="ds-line">
        <button className="ds-link" disabled={busy} onClick={props.exit}>
          <ArrowLeft />
          {l("Retour", "Back", "Voltar")} · {props.branch}
        </button>
        <button
          onClick={() => {
            mutation.reset();
            setFeedback("");
            void query.refetch();
          }}
          disabled={busy}
          aria-label={l("Actualiser", "Refresh", "Atualizar")}
        >
          <RefreshCw className={busy ? "animate-spin" : ""} />
        </button>
      </div>
      <h1>{showCosts ? costTitle : l("Dosages et consommations", "Dosing and usage", "Dosagens e consumo")}</h1>
      {board?.rights.finance && (
        <nav className="ds-tabs">
          <button disabled={busy} aria-pressed={!showCosts} onClick={() => setCosts(false)}>
            <FlaskConical />
            {doseTitle}
          </button>
          <button disabled={busy} aria-pressed={!!showCosts} onClick={() => setCosts(true)}>
            <ChartColumn />
            {costTitle}
          </button>
        </nav>
      )}
      {error && (
        <div className="ds-note warning" role="alert">
          {message}
          {!busy && (
            <button
              onClick={() => {
                mutation.reset();
                change();
                void query.refetch();
              }}
            >
              {l("Recharger", "Reload", "Atualizar")}
            </button>
          )}
        </div>
      )}
      {feedback && !error && (
        <div className="ds-note good" role="status">
          <Check />
          {feedback}
        </div>
      )}
      {query.isLoading && <p role="status">{t("loading")}</p>}
      {board && !query.error && (
        <div className="ds-layout">
          <section className="ds-panel ds-list">
            <h2>{l("Cycles machine", "Machine cycles", "Ciclos")}</h2>
            <div className="ds-desktop">
              {board.cycles.map((c) => (
                <button
                  className="ds-entry"
                  key={c.id}
                  aria-pressed={info?.cycle.id === c.id}
                  disabled={busy}
                  onClick={() => change(c.id)}
                >
                  {c.stage === "washing" ? <WashingMachine /> : <Wind />}
                  <span>
                    <b>
                      № {c.id} · {qty("kg", +c.weight)}
                    </b>
                    <small>
                      {c.machine} · {cycleState(c)}
                    </small>
                    <small>{date(c.date)}</small>
                  </span>
                  <ChevronRight />
                </button>
              ))}
            </div>
            {!!board.cycles.length && (
              <select
                className="ds-mobile"
                aria-label={t("production_cycle")}
                disabled={busy}
                value={info?.cycle.id}
                onChange={(e) => change(+e.target.value)}
              >
                {info && !board.cycles.some((c) => c.id === info.cycle.id) && (
                  <option value={info.cycle.id}>
                    № {info.cycle.id} · {info.cycle.machine}
                  </option>
                )}
                {board.cycles.map((c) => (
                  <option key={c.id} value={c.id}>
                    № {c.id} · {c.machine} · {cycleState(c)}
                  </option>
                ))}
              </select>
            )}
            {(page > 0 || board.more) && (
              <div className="ds-line ds-pad">
                <button
                  disabled={busy || !page}
                  aria-label={l("Précédent", "Previous", "Anterior")}
                  onClick={() => change(undefined, page - 1)}
                >
                  <ChevronLeft />
                </button>
                {page + 1}
                <button
                  disabled={busy || !board.more}
                  aria-label={l("Suivant", "Next", "Próximo")}
                  onClick={() => change(undefined, page + 1)}
                >
                  <ChevronRight />
                </button>
              </div>
            )}
          </section>
          {info ? (
            <DoseSheet
              key={[info.cycle.id, info.revision, info.recipeRevision, query.dataUpdatedAt].join("-")}
              info={info}
              board={board}
              busy={busy || !!error}
              costs={!!showCosts}
              go={setCosts}
              post={(a) => {
                setFeedback("");
                mutation.mutate(a);
              }}
            />
          ) : (
            <section className="ds-panel ds-pad">
              {l(
                "Aucun cycle. Préparez un cycle dans l’Atelier pour commencer.",
                "No cycles. Prepare a cycle in the workshop first.",
                "Sem ciclos. Prepare um ciclo na oficina.",
              )}
            </section>
          )}
        </div>
      )}
    </div>
  );
}
function DoseSheet({
  board,
  info,
  busy,
  costs,
  go,
  post,
}: {
  board: DoseBoard;
  info: CycleDetails;
  busy: boolean;
  costs: boolean;
  go: (v: boolean) => void;
  post: (action: DoseAction) => void;
}) {
  const { l, t, money, qty, number, unit, currency, date } = useInventoryLabels();
  const { cycle: c, recipe, sheet, existing, revision, recipeRevision, stockVersion } = info;
  const { rights, products } = board;
  const planned = sheet.planned ?? fromRecipe(recipe, c.weight, products);
  const [lines, setLines] = useState(() => draft(sheet.lines ?? planned));
  const [isRecipe, setRecipe] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [editing, setEditing] = useState(false);
  const [charges, setCharges] = useState(() => costKeys.map((k) => String(sheet.costs?.[k] ?? 0)));
  const original = useRef(lines);
  const raw = lines.map(({ value, ...line }) => ({ ...line, amount: Number(value) }));
  const review = reviewDoses(raw, products, existing);
  const base = { cycleId: c.id, revision, recipeRevision };
  const change = { ...base, stockVersion, lines: raw };
  const ready = c.status !== "preparing" && +c.weight > 0;
  const locked = c.approved || !ready || !rights.submit;
  const editable = isRecipe || !locked;
  const validRecipe = raw.every((l) => {
    const p = products.find((p) => p.id === l.productId);
    return p?.active && convertStockQuantity(l.amount, l.unit, p.unit) !== null;
  });
  const valid =
    lines.every((x) => x.value.trim() !== "" && +x.value >= 0 && (!isRecipe || +x.value > 0)) &&
    doseAction.safeParse({ ...base, kind: "recipe", lines: raw }).success;
  const unknown = existing.some((x) => x.unknown);
  const allowed = valid && review.valid && !locked && !isRecipe;
  const consumed = raw.some((x) => x.amount > 0) || !!existing.length;
  const labels = [
    l("Eau", "Water", "Água"),
    l("Électricité", "Electricity", "Energia"),
    l("Main-d’œuvre", "Labour", "Mão de obra"),
    l("Emballage", "Packaging", "Embalagem"),
    l("Charges réparties", "Allocated costs", "Custos rateados"),
  ];
  const chargeAction = doseAction.safeParse({
    ...base,
    kind: "charges",
    costs: Object.fromEntries(costKeys.map((k, i) => [k, +charges[i]])),
  });
  const validCosts = charges.every((v) => v.trim() !== "") && chargeAction.success;
  const productCost = sheet.productCost ?? review.cost;
  const total = sheet.total ?? fullCost(productCost, sheet.costs);
  const calcOk = c.approved || (valid && review.valid && !isRecipe);
  const isEstimate = !sheet.costs;
  const chargeTotal =
    editing && chargeAction.success && chargeAction.data.kind === "charges"
      ? fullCost(productCost, chargeAction.data.costs)
      : total;
  const allocation = allocateCycleCost(chargeTotal, c.weight, info.orders);
  const canAdjust = rights.owner && ready && (!c.approved || !sheet.costs);
  const stage = c.stage === "washing" ? l("Lavage", "Washing", "Lavagem") : l("Séchage", "Drying", "Secagem");
  const measure = l("Quantités utilisées", "Quantities used", "Quantidades usadas");
  const changeRecipe = l("Recette par kg", "Recipe per kg", "Receita por kg");
  const modify = (values: Draft[]) => {
    setLines(values);
    setDirty(true);
    setConfirm(false);
  };
  const canSave = allowed && consumed;
  const pending = review.rows.filter((x) => x.delta > 0);
  const available = products.filter(
    (p) => p.active && units.includes(p.unit) && !lines.some((x) => x.productId === p.id),
  );
  const ingredients = products.filter((p) => p.active);
  const noPrice = existing.some((x) => Number(x.cost) === 0) || pending.some((x) => !Number(x.product?.price));
  const stockLabel = l("Stock après validation", "Stock after approval", "Estoque após validação");
  const output = (n: number) => (Number.isFinite(n) ? money(n) : "—");
  const costsPanel = (
    <>
      <section className="ds-panel">
        <div className="ds-line ds-pad">
          <h2>{l("Détail du coût", "Cost breakdown", "Detalhes do custo")}</h2>
          {canAdjust && !editing && !dirty && !isRecipe && (
            <button className="ds-link" onClick={() => setEditing(true)}>
              <SlidersHorizontal />
              {l("Ajuster", "Adjust", "Ajustar")}
            </button>
          )}
        </div>
        <div className="ds-hero">
          <span>
            {isEstimate && !editing
              ? l("Coût des produits", "Product cost", "Custo dos produtos")
              : l("Coût estimé du cycle", "Estimated cycle cost", "Custo estimado do ciclo")}
          </span>
          <strong>{calcOk && (!editing || validCosts) ? output(+chargeTotal) : "—"}</strong>
          <span>
            {calcOk && (!editing || validCosts) && +c.weight > 0
              ? output(+chargeTotal / +c.weight) + " / kg"
              : l("Calcul incomplet", "Incomplete estimate", "Cálculo incompleto")}
          </span>
        </div>
        {isEstimate && !editing && (
          <p className="ds-note warning">
            {l(
              "Les autres charges restent à renseigner par le propriétaire.",
              "Other costs still need to be entered by the owner.",
              "Os demais custos devem ser informados pelo proprietário.",
            )}
          </p>
        )}
        {noPrice && (
          <p className="ds-note warning">
            {l(
              "Un produit est valorisé à zéro. Vérifiez son prix dans les stocks.",
              "A product is valued at zero. Check the stock cost.",
              "Produto com custo zero. Verifique o estoque.",
            )}
          </p>
        )}
        {dirty && (
          <div className="ds-note warning">
            {l(
              "Aperçu provisoire. Transmettez les quantités avant de modifier les charges.",
              "Submit your quantities before editing costs.",
              "Envie as quantidades antes de editar os custos.",
            )}
          </div>
        )}
        <div className="ds-item">
          <b>{l("Produits consommés", "Products used", "Produtos usados")}</b>
          <b>{calcOk ? output(+productCost) : "—"}</b>
        </div>
        {costKeys.map((k, i) => (
          <div key={k} className="ds-item">
            <span>
              {labels[i]}
              {k === "overhead" && (
                <small>
                  {l(
                    "Loyer, entretien, amortissement",
                    "Rent, maintenance, depreciation",
                    "Aluguel, manutenção, depreciação",
                  )}
                </small>
              )}
            </span>
            {editing ? (
              <label>
                {currency}
                <input
                  type="number"
                  min={0}
                  max={99999999.99}
                  step=".01"
                  inputMode="decimal"
                  aria-label={labels[i]}
                  value={charges[i]}
                  onChange={(e) => setCharges(charges.map((x, j) => (i === j ? e.target.value : x)))}
                />
              </label>
            ) : (
              <b>{sheet.costs ? money(sheet.costs[k]) : "—"}</b>
            )}
          </div>
        ))}
        {editing ? (
          <div className="ds-pad ds-line">
            <button
              onClick={() => {
                setCharges(costKeys.map((k) => String(sheet.costs?.[k] ?? 0)));
                setEditing(false);
              }}
            >
              {l("Annuler", "Cancel", "Cancelar")}
            </button>
            <button
              className="ds-main"
              disabled={!validCosts || dirty}
              onClick={() => {
                if (chargeAction.success) post(chargeAction.data);
              }}
            >
              {l("Enregistrer", "Save", "Salvar")}
            </button>
          </div>
        ) : (
          <div className="ds-pad">
            <button className="ds-link" onClick={() => go(false)}>
              <FlaskConical />
              {l("Voir les dosages", "View dosing", "Ver dosagens")}
            </button>
          </div>
        )}
        {editing && (
          <small className="ds-pad">
            {l(
              "Montants pour ce cycle uniquement. Aucun décaissement.",
              "Amounts for this cycle only. No cash outflow.",
              "Valores só para este ciclo. Sem saída financeira.",
            )}
          </small>
        )}
      </section>
      {!!info.orders.length && (
        <section className="ds-panel">
          <h2>{l("Répartition au poids", "Allocation by weight", "Rateio por peso")}</h2>
          {!allocation && (
            <p className="ds-note warning">
              {l(
                "Poids des commandes incomplets ou incohérents.",
                "Missing or mismatched order weights.",
                "Pesos incompletos ou divergentes.",
              )}
            </p>
          )}
          {info.orders.map((o, i) => (
            <div className="ds-item" key={o.number}>
              <span>
                <b>
                  № {o.number} · {qty("kg", +o.weight)}
                </b>
                <small>{o.reference}</small>
              </span>
              <b>{calcOk && allocation && (!editing || validCosts) ? money(allocation[i]) : "—"}</b>
            </div>
          ))}
          {!dirty && !editing && (
            <Link className="ds-pad flex min-h-11 items-center gap-2 font-semibold text-primary" href={`/pilotage?view=margins&cycle=${c.id}`}>
              <ChartColumn />{l("Marges des commandes", "Order margins", "Margens dos pedidos")}
            </Link>
          )}
        </section>
      )}
    </>
  );

  const viewRecipe = () => {
    original.current = lines;
    setLines(draft(recipe));
    setRecipe(true);
    setConfirm(false);
  };
  const dosesPanel = (
    <>
      <section className="ds-panel">
        <div className="ds-line ds-pad">
          <h2>{isRecipe ? changeRecipe : measure}</h2>
          {rights.owner && !isRecipe && !c.approved && !dirty && (
            <button className="ds-link" onClick={viewRecipe}>
              <SlidersHorizontal />
              {changeRecipe}
            </button>
          )}
        </div>
        {isRecipe ? (
          <div className="ds-note">
            {l(
              "Dose pour 1 kg sur cette machine. Les relevés déjà transmis sont conservés. Les pièces sont arrondies à l’unité supérieure.",
              "Dose for 1 kg on this machine. Submitted readings stay unchanged. Pieces round up.",
              "Dose por 1 kg nesta máquina. Leituras enviadas são mantidas. Peças são arredondadas para cima.",
            )}
          </div>
        ) : (
          !locked && (
            <small className="ds-pad">
              {l(
                "Indiquez le total utilisé sur le cycle, y compris les sorties déjà saisies.",
                "Enter total cycle usage including existing withdrawals.",
                "Informe o total do ciclo, incluindo saídas já registradas.",
              )}
            </small>
          )
        )}
        {lines.map((row, i) => {
          const x = review.rows[i],
            p = x.product;
          if (!p)
            return (
              <div className="ds-item" key={row.productId}>
                #{row.productId}
                <button onClick={() => modify(lines.filter((_, j) => j !== i))} disabled={!editable}>
                  {l("Supprimer", "Remove", "Remover")}
                </button>
              </div>
            );
          const expected = planned.find((v) => v.productId === p.id);
          const plannedAmount = expected ? convertStockQuantity(expected.amount, expected.unit, row.unit) : null;
          const diff = plannedAmount == null ? null : new Decimal(raw[i].amount).minus(plannedAmount).toNumber();
          const replace = (patch: Partial<Draft>) => modify(lines.map((v, j) => (i === j ? { ...v, ...patch } : v)));
          return (
            <div className="ds-ingredient" key={p.id}>
              <div>
                <b>{p.name}</b>
                <small>
                  {!isRecipe && expected
                    ? l("Prévu", "Planned", "Previsto") + " · " + qty(expected.unit, expected.amount)
                    : l("En stock", "Available", "Em estoque") + " · " + qty(p.unit, +p.available)}
                </small>
                {!isRecipe && diff !== null && row.value && !x.problem && (
                  <span className={diff > 0 ? "ds-badge warning" : "ds-badge good"}>
                    {diff === 0 ? l("Conforme", "On target", "Conforme") : (diff > 0 ? "+" : "") + qty(row.unit, diff)}
                  </span>
                )}
              </div>
              {editable ? (
                <div className="ds-controls">
                  <input
                    aria-label={p.name}
                    type="number"
                    step={quantityStep(row.unit, p.unit)}
                    inputMode="decimal"
                    min="0"
                    max="99999999.999999"
                    required
                    value={row.value}
                    onChange={(e) => replace({ value: e.target.value })}
                  />
                  <select
                    aria-label={l("Unité", "Unit", "Unidade") + " · " + p.name}
                    value={row.unit}
                    onChange={(e) => {
                      const u = e.target.value as Unit,
                        value = convertStockQuantity(+row.value, row.unit, u);
                      replace({ unit: u, value: value == null || !row.value ? "" : String(value) });
                    }}
                  >
                    {compatibleUnits(p.unit).map((u) => (
                      <option key={u} value={u}>
                        {unit(u, 1)}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    aria-label={l("Supprimer", "Remove", "Remover") + " · " + p.name}
                    onClick={() => modify(lines.filter((_, j) => i !== j))}
                  >
                    <Trash2 />
                  </button>
                </div>
              ) : (
                <b>{qty(row.unit, +row.value)}</b>
              )}
              {!isRecipe && x.problem && (
                <small className="ds-error">
                  {x.problem === "stock"
                    ? l("Stock insuffisant", "Insufficient stock", "Estoque insuficiente")
                    : x.problem === "previous"
                      ? l(
                          "Quantité inférieure aux sorties enregistrées.",
                          "Below existing usage.",
                          "Abaixo da saída registrada.",
                        )
                      : x.problem === "inactive"
                        ? l("Produit inactif", "Inactive product", "Produto inativo")
                        : l(
                            "Vérifiez l’unité et la précision.",
                            "Check units and precision.",
                            "Confira unidade e precisão.",
                          )}
                </small>
              )}
            </div>
          );
        })}
        {!lines.length && (
          <p className="ds-pad">
            {!ingredients.length
              ? l("Créez vos produits dans Stocks.", "Add products in Stock.", "Adicione produtos ao estoque.")
              : l("Aucune dose renseignée.", "No dose entered.", "Sem dosagem.")}
          </p>
        )}
        {editable && (
          <div className="ds-pad ds-stack">
            {available.length > 0 && lines.length < 80 && (
              <label>
                {l("Ajouter un produit", "Add product", "Adicionar produto")}
                <select
                  data-testid="dose-add"
                  value=""
                  onChange={(e) => {
                    const p = available.find((p) => p.id === +e.target.value);
                    if (p)
                      modify([
                        ...lines,
                        { productId: p.id, unit: p.unit === "l" ? "ml" : p.unit === "kg" ? "g" : p.unit, value: "" },
                      ]);
                  }}
                >
                  <option value="" disabled>
                    {l("Choisir dans les stocks", "Choose from stock", "Selecionar do estoque")}
                  </option>
                  {available.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} · {qty(p.unit, +p.available)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {isRecipe && !validRecipe && (
              <small className="ds-error">
                {l(
                  "Vérifiez les unités, la précision et les produits inactifs.",
                  "Check units, precision and inactive products.",
                  "Confira unidades, precisão e produtos inativos.",
                )}
              </small>
            )}
            {isRecipe ? (
              <div className="ds-line">
                <button
                  onClick={() => {
                    setRecipe(false);
                    setLines(original.current);
                    setDirty(false);
                  }}
                >
                  {l("Annuler", "Cancel", "Cancelar")}
                </button>
                <button
                  className="ds-main"
                  disabled={!valid || !validRecipe || (!raw.length && !recipe.length)}
                  onClick={() => post({ ...base, kind: "recipe", lines: raw })}
                >
                  {raw.length
                    ? l("Enregistrer la recette", "Save recipe", "Salvar receita")
                    : l("Effacer la recette", "Clear recipe", "Limpar receita")}
                </button>
              </div>
            ) : (
              planned.length > 0 && (
                <button className="ds-link" onClick={() => modify(draft(planned))}>
                  <RefreshCw />
                  {l("Reprendre les quantités prévues", "Use planned doses", "Usar quantidades previstas")}
                </button>
              )
            )}
          </div>
        )}
      </section>
      {!isRecipe && (
        <>
          {!!existing.length && (
            <section className="ds-panel">
              <h2>{l("Déjà déduit du stock", "Already deducted", "Já baixado do estoque")}</h2>
              {existing.map((x) => (
                <div className="ds-item" key={x.productId}>
                  <span>
                    {x.name}
                    <small>{x.unknown ? l("Unité", "Unit", "Unidade") + " ?" : qty(x.unit, +x.quantity)}</small>
                  </span>
                  {rights.finance && <b>{money(+x.cost!)}</b>}
                </div>
              ))}
            </section>
          )}
          {unknown && (
            <div className="ds-note warning">
              {l(
                "Le propriétaire doit régulariser les anciennes unités dans Stocks avant la validation.",
                "Owner must review legacy units in Stock before approval.",
                "O proprietário deve corrigir unidades antigas antes da aprovação.",
              )}
            </div>
          )}
          {!locked && (
            <section className="ds-panel">
              <h2>{stockLabel}</h2>
              {pending.map(
                (x) =>
                  x.product && (
                    <div className="ds-item" key={x.line.productId}>
                      <span>
                        {x.product.name}
                        <small>
                          {qty(x.product.unit, +x.product.available)} − {qty(x.product.unit, x.delta)}
                        </small>
                      </span>
                      <b>{qty(x.product.unit, x.remaining)}</b>
                    </div>
                  ),
              )}
              {!pending.length && (
                <p className="ds-pad">
                  {l("Aucune sortie supplémentaire.", "No additional withdrawal.", "Nenhuma saída adicional.")}
                </p>
              )}
              {rights.finance && (
                <div className="ds-hero">
                  <span>{l("Coût des produits du cycle", "Cycle product cost", "Custo dos produtos do ciclo")}</span>
                  <strong>{calcOk ? output(+productCost) : "—"}</strong>
                  {calcOk && <small>{output(+productCost / +c.weight)} / kg</small>}
                </div>
              )}
              <div className="ds-pad ds-stack">
                {confirm ? (
                  <>
                    <div role="alert" className="ds-note warning">
                      {l(
                        "Confirmer les sorties ci-dessus et verrouiller le relevé ? Cette action ne termine pas la machine.",
                        "Confirm these deductions and lock the reading? The machine keeps its status.",
                        "Confirmar as saídas e bloquear o registro? O estado da máquina não muda.",
                      )}
                    </div>
                    <button
                      data-testid="dose-approve"
                      className="ds-main"
                      disabled={!allowed || !rights.approve}
                      onClick={() => post({ ...change, kind: "approve", expectedCost: review.cost })}
                    >
                      <Check />
                      {l("Confirmer la validation", "Confirm approval", "Confirmar aprovação")}
                    </button>
                    <button onClick={() => setConfirm(false)}>{l("Annuler", "Cancel", "Cancelar")}</button>
                  </>
                ) : (
                  <>
                    {rights.approve && (
                      <button
                        className="ds-main"
                        data-testid="dose-review"
                        disabled={!allowed || (!consumed && !sheet.costs)}
                        onClick={() => setConfirm(true)}
                      >
                        <Check />
                        {l("Valider les consommations", "Approve usage", "Validar consumo")}
                      </button>
                    )}
                    <button
                      data-testid="dose-submit"
                      className={rights.approve ? "" : "ds-main"}
                      disabled={!canSave || (!!sheet.lines && !dirty)}
                      onClick={() => post({ ...change, kind: "submit" })}
                    >
                      <Send />
                      {l("Transmettre le relevé", "Submit reading", "Enviar leitura")}
                    </button>
                    <small>
                      {l(
                        "La transmission seule ne modifie pas le stock.",
                        "Submitting alone does not change stock.",
                        "Enviar não altera o estoque.",
                      )}
                    </small>
                  </>
                )}
              </div>
            </section>
          )}
        </>
      )}
    </>
  );
  return (
    <fieldset disabled={busy} className="ds-stack">
      <div className="ds-banner">
        <div className="ds-glyph">{c.stage === "washing" ? <WashingMachine /> : <Wind />}</div>
        <div>
          <small>
            {c.machine} · {stage}
          </small>
          <h2>
            {t("production_cycle")} № {c.id} · {qty("kg", +c.weight)}
          </h2>
          <small>{date(c.date)}</small>
        </div>
        {c.approved ? (
          <span className="ds-badge good">
            <LockKeyhole />
            {l("Validé", "Approved", "Validado")}
          </span>
        ) : c.submitted ? (
          <span className="ds-badge warning">{l("À valider", "To approve", "A validar")}</span>
        ) : null}
      </div>
      {!ready && (
        <div className="ds-note">
          {l(
            "Démarrez le cycle avec un poids renseigné avant de transmettre les dosages.",
            "Start a loaded cycle before submitting readings.",
            "Inicie o ciclo com peso antes de enviar.",
          )}
        </div>
      )}
      {costs && isRecipe ? (
        <button onClick={() => go(false)}>
          {l("Terminez la recette dans Dosages", "Finish the recipe in Dosing", "Termine a receita em Dosagens")}
        </button>
      ) : !costs && editing ? (
        <button onClick={() => go(true)}>
          {l("Terminez la saisie des charges", "Finish entering costs", "Conclua os custos")}
        </button>
      ) : costs ? (
        costsPanel
      ) : (
        dosesPanel
      )}
      {!!info.events.length && (
        <details className="ds-panel">
          <summary className="ds-pad">
            <History /> {l("Historique", "History", "Histórico")}
          </summary>
          {info.events.map((e, i) => (
            <div className="ds-item" key={i}>
              <span>
                {e.kind === "charges"
                  ? l("Charges", "Costs", "Custos")
                  : e.kind === "submit"
                    ? l("Relevé transmis", "Reading submitted", "Leitura enviada")
                    : l("Validation", "Approval", "Validação")}{" "}
                · {e.name}
              </span>
              <small>{date(e.at)}</small>
            </div>
          ))}
        </details>
      )}
    </fieldset>
  );
}

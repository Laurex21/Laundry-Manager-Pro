import { useState } from "react";
import { ArrowRight, Bookmark, RotateCcw } from "lucide-react";
import { useServices } from "@/hooks/use-services";
import { useInventoryLabels } from "./inventory-model";
import { numeric, simulate, type TrialLine, type Trial } from "@shared/margin-simulation";
import { serviceKey, type MarginReport, serviceResults } from "@shared/production-margins";

export type Seed = { key: string; cost: string; price: string };
export type SavedTrial = { trial: Trial; goal: string };
type Props = {
  report: MarginReport;
  goal: string;
  setGoal: (value: string) => void;
  digits: number;
  initial?: Seed | SavedTrial;
  save: (value: SavedTrial) => void;
  saved?: SavedTrial;
};
export function Goal({ goal, setGoal }: Pick<Props, "goal" | "setGoal">) {
  const { l } = useInventoryLabels();
  return (
    <label>
      {l("Objectif de marge", "Margin target", "Meta de margem")} (%)
      <input
        value={goal}
        inputMode="decimal"
        onChange={(e) => setGoal(e.target.value)}
        aria-invalid={!numeric(goal, 95)}
      />
      {!numeric(goal, 95) && <small role="alert">{l("De 0 à 95 %", "From 0 to 95%", "De 0 a 95%")}</small>}
    </label>
  );
}
type Choice = TrialLine & { express: string | null; origin: string };
export function Simulator(props: Props) {
  const { report } = props;
  const { l } = useInventoryLabels();
  const catalog = useServices();
  const options = new Map<string, Choice>();
  const manual = l("Saisie libre", "Manual entry", "Entrada manual");
  const add = (key: string, name: string, unit: string, price = "", min = "0", express: string | null = null) => {
    if (!options.has(key))
      options.set(key, {
        key,
        name,
        unit,
        quantity: unit === "kg" ? "10" : "1",
        price,
        cost: "",
        minimum: min,
        express,
        origin: "",
      });
  };
  for (const s of catalog.data ?? []) {
    if (s.active !== false && (!s.siteId || s.siteId === report.site))
      add(
        s.id + "-" + s.unit,
        s.name,
        s.unit,
        String(Number(s.price)),
        String(Number(s.minimumCharge ?? 0)),
        s.expressAvailable ? String(Number(s.expressSurcharge ?? 0)) : null,
      );
  }
  const groups = serviceResults(
    report.orders.filter((o) => !["canceled", "cancelled", "cancellation_requested"].includes(o.status)),
  );
  for (const g of groups) add(g.key, g.name, g.unit);
  for (const r of report.rates) {
    const option = options.get(serviceKey(r));
    const cost = r.manual ?? r.average;
    if (option && cost != null) {
      option.cost = String(cost);
      option.origin =
        r.manual != null
          ? l("Coût saisi pour ce mois", "Monthly cost entered", "Custo informado no mês")
          : l("Moyenne du mois", "Monthly average", "Média do mês");
    }
  }
  for (const g of groups.sort((a, b) => Number(b.basis === "actual") - Number(a.basis === "actual"))) {
    const option = options.get(g.key)!;
    if (g.result && g.quantity > 0 && !option.cost) {
      option.cost = String(Number((g.result.cost / g.quantity).toFixed(6)));
      option.origin =
        g.basis === "actual"
          ? l("Moyenne réelle du mois", "Actual monthly average", "Média real do mês")
          : l("Estimation du mois", "Monthly estimate", "Estimativa mensal");
    }
  }
  for (const unit of ["kg", "piece"]) add("manual-" + unit, manual, unit, "", "0", "50");
  if (catalog.isLoading)
    return <p role="status">{l("Chargement des tarifs…", "Loading prices…", "Carregando preços…")}</p>;
  return (
    <>
      {catalog.isError && (
        <small>
          {l(
            "Catalogue indisponible. Saisissez le tarif à tester.",
            "Catalogue unavailable. Enter a test price.",
            "Catálogo indisponível. Insira o preço de teste.",
          )}
        </small>
      )}
      <Calculator {...props} options={options} />
    </>
  );
}

function Calculator({
  options,
  initial,
  goal,
  setGoal,
  save,
  saved,
  digits,
}: Props & { options: Map<string, Choice> }) {
  const { l, money, currency: rawCurrency, number } = useInventoryLabels();
  const currency = rawCurrency.trim();
  const first = [...options.values()][0];
  function fresh(line: TrialLine): Trial {
    return { line, member: false, surcharge: "0", charges: "0", discount: "0" };
  }
  const [trial, change] = useState<Trial>(() =>
    initial && "trial" in initial
      ? initial.trial
      : fresh(initial ? { ...(options.get(initial.key) ?? first), ...initial } : first),
  );
  const { line, member, extra } = trial;
  const option = options.get(line.key);
  const result = simulate(trial, goal, digits);
  const standard =
    option?.price && !member
      ? simulate({ ...trial, line: { ...line, price: option.price, minimum: option.minimum } }, goal, digits)
      : null;
  const patch = (v: Partial<Trial>) => change({ ...trial, ...v });
  const edit = (v: Partial<TrialLine>, second = false) =>
    second && extra ? patch({ extra: { ...extra, ...v } }) : patch({ line: { ...line, ...v } });
  const unit = (s: TrialLine) => (s.unit === "piece" ? l("pièce", "item", "peça") : s.unit);
  const per = currency + "/" + unit(line);
  const choose = (s: TrialLine, second = false) => (
    <label>
      {second
        ? l("Service supplémentaire", "Additional service", "Serviço adicional")
        : l("Service", "Service", "Serviço")}
      <select
        value={s.key}
        onChange={(e) => {
          const value = options.get(e.target.value)!;
          if (second) patch({ extra: value });
          else change(fresh(value));
        }}
      >
        {[...options.values()].map((o) => (
          <option key={o.key} value={o.key}>
            {o.name} · {unit(o)}
          </option>
        ))}
      </select>
    </label>
  );
  const field = (text: string, value: string, update: (v: string) => void, max?: number, qtyUnit?: string) => {
    const v = numeric(value, max);
    return (
      <label>
        {text}
        <input
          inputMode={qtyUnit && qtyUnit !== "kg" ? "numeric" : "decimal"}
          value={value}
          onChange={(e) => update(e.target.value)}
          aria-invalid={!v || (!!qtyUnit && (!v.gt(0) || (qtyUnit !== "kg" && !v.isInteger())))}
        />
      </label>
    );
  };
  const fields = (s: TrialLine, second = false) => {
    const units = currency + "/" + unit(s);
    const source = options.get(s.key);
    return (
      <div className="mw-pair">
        {field(
          (s.unit === "kg" ? l("Poids", "Weight", "Peso") : l("Quantité", "Quantity", "Quantidade")) +
            " (" +
            unit(s) +
            ")",
          s.quantity,
          (v) => edit({ quantity: v }, second),
          1000000,
          s.unit,
        )}
        <div>
          {field(l("Coût de production", "Production cost", "Custo de produção") + " (" + units + ")", s.cost, (v) =>
            edit({ cost: v }, second),
          )}
          {source?.cost && source.cost === s.cost && <small>{source.origin}</small>}
        </div>
        {field(
          (member && !second
            ? l("Part de formule", "Plan allocation", "Parcela do plano")
            : l("Tarif à tester", "Test price", "Preço a testar")) +
            " (" +
            units +
            ")",
          s.price,
          (v) => edit({ price: v }, second),
        )}
        {!second ? (
          <Goal goal={goal} setGoal={setGoal} />
        ) : (
          s.unit === "kg" &&
          field(l("Minimum du lot", "Batch minimum", "Mínimo do lote") + " (" + currency + ")", s.minimum, (v) =>
            edit({ minimum: v }, true),
          )
        )}
      </div>
    );
  };
  const title = l("Marge simulée", "Simulated margin", "Margem simulada");
  const rate = result?.rate == null ? "—" : number(result.rate, 1) + " %";
  const amount = result ? money(result.margin) : "—";
  const target = result?.suggested;
  const same = saved?.trial === trial && saved.goal === goal;
  const row = (text: string, value: number) => (
    <div className="mw-row">
      <span>{text}</span>
      <b>{money(value)}</b>
    </div>
  );
  const cost = numeric(line.cost);
  const prices = cost?.gt(0)
    ? Array.from(new Set([1, 1.2, 1.5, 1.8].map((f) => cost.mul(f).toDecimalPlaces(digits).toNumber())))
    : [];
  return (
    <div className="mw-columns">
      <section className="mw-panel mw-stack">
        <div className="mw-row">
          <h3>{l("Paramètres du tarif", "Price settings", "Parâmetros de preço")}</h3>
          <button
            onClick={() => {
              change(fresh(option ?? first));
              setGoal("30");
            }}
          >
            <RotateCcw />
            {l("Réinitialiser", "Reset", "Reiniciar")}
          </button>
        </div>
        {choose(line)}
        <div className="mw-tabs">
          {[l("Tarif standard", "Standard price", "Preço normal"), l("Abonnement", "Membership", "Assinatura")].map(
            (s, i) => (
              <button
                key={s}
                aria-pressed={member === !!i}
                onClick={() => {
                  if (member !== !!i)
                    patch({
                      member: !!i,
                      line: { ...line, price: i ? "" : (option?.price ?? "") },
                      surcharge: "0",
                      discount: "0",
                    });
                }}
              >
                {s}
              </button>
            ),
          )}
        </div>
        {member && (
          <small>
            {l(
              "Indiquez le revenu de la formule attribué à chaque unité couverte. Le deuxième service reste hors formule.",
              "Enter plan revenue per covered unit. The second service is billed separately.",
              "Informe a receita por unidade coberta. O segundo serviço fica fora do plano.",
            )}
          </small>
        )}
        {fields(line)}
        <div className="mw-inline">
          {prices.map((p) => (
            <button className="mw-light" key={p} onClick={() => edit({ price: String(p) })}>
              {number(p)}
            </button>
          ))}
        </div>
        <div className="mw-live">
          {title}{" "}
          <b>
            {amount} · {rate}
          </b>
        </div>
        <div className="mw-inset mw-stack">
          {!member && (
            <>
              <div className="mw-pair">
                {line.unit === "kg" &&
                  field(
                    l("Minimum du lot", "Batch minimum", "Mínimo do lote") + " (" + currency + ")",
                    line.minimum,
                    (v) => edit({ minimum: v }),
                  )}
                {field(
                  l("Remise globale (%)", "Total discount (%)", "Desconto geral (%)"),
                  trial.discount,
                  (v) => patch({ discount: v }),
                  100,
                )}
              </div>
              {option?.express && Number(option.express) > 0 && (
                <label className="mw-check">
                  <input
                    type="checkbox"
                    checked={trial.surcharge !== "0"}
                    onChange={(e) => patch({ surcharge: e.target.checked ? option.express! : "0" })}
                  />
                  Express (+{option.express} %)
                </label>
              )}
            </>
          )}
          <label className="mw-check">
            <input
              type="checkbox"
              checked={!!extra}
              onChange={(e) =>
                patch({ extra: e.target.checked ? [...options.values()].find((o) => o.unit !== line.unit) : undefined })
              }
            />
            {l("Commande mixte", "Mixed order", "Pedido misto")}
          </label>
          {extra && (
            <>
              {choose(extra, true)}
              {fields(extra, true)}
            </>
          )}
          {field(
            l("Charges supplémentaires du lot", "Additional batch costs", "Custos adicionais do lote") +
              " (" +
              currency +
              ")",
            trial.charges,
            (v) => patch({ charges: v }),
          )}
          <small>
            {l(
              "Hors transport. Ajoutez seulement les charges absentes des coûts unitaires.",
              "Excludes transport. Only add costs not already included.",
              "Sem transporte. Adicione apenas custos ainda não incluídos.",
            )}
          </small>
        </div>
      </section>
      <div className="mw-stack">
        <div className="mw-panel mw-navy mw-stack" aria-live="polite">
          <div className="mw-row">
            <b>{title}</b>
            {result && (
              <span className="mw-tag">
                {result.rate == null
                  ? l("Sans revenu", "No revenue", "Sem receita")
                  : result.rate >= Number(goal.replace(",", "."))
                    ? l("Objectif atteint", "Target met", "Meta atingida")
                    : l("Sous l’objectif", "Below target", "Abaixo da meta")}
              </span>
            )}
          </div>
          <strong data-testid="trial-margin">{amount}</strong>
          {result ? (
            <>
              <span>
                {rate} · {l("Objectif", "Target", "Meta")} {goal} %
              </span>
              <div className="mw-bar">
                <i style={{ width: Math.min(100, 100 - (result.rate ?? 0)) + "%" }} />
              </div>
              <div className="mw-pair">
                <div>
                  {l("Revenu retenu", "Net revenue", "Receita considerada")}
                  <h3>{money(result.revenue)}</h3>
                </div>
                <div>
                  {l("Coût du lot", "Batch cost", "Custo do lote")}
                  <h3>{money(result.cost)}</h3>
                </div>
              </div>
            </>
          ) : (
            <span>
              {l(
                "Complétez les champs signalés. La quantité doit être positive et les pièces entières.",
                "Complete highlighted fields. Enter positive quantities and whole items.",
                "Preencha os campos indicados com quantidades positivas e peças inteiras.",
              )}
            </span>
          )}
        </div>
        {result && (
          <>
            <div className="mw-inset mw-row">
              <div>
                <b>
                  {member
                    ? l("Part nécessaire", "Required share", "Parcela necessária")
                    : l("Tarif pour atteindre", "Price to reach", "Preço para atingir")}{" "}
                  {goal} %
                </b>
                <h3 data-testid="trial-target">
                  {target == null
                    ? l("Impossible avec 100 % de remise", "Impossible at 100% off", "Impossível com 100% de desconto")
                    : target === 0
                      ? l(
                          "Déjà couvert par les autres montants",
                          "Covered by other amounts",
                          "Coberto pelos outros valores",
                        )
                      : money(target) + "/" + unit(line)}
                </h3>
                {result.threshold != null && (
                  <small>
                    {l("Seuil de rentabilité", "Break-even", "Ponto de equilíbrio")} · {number(result.threshold)} {per}
                  </small>
                )}
              </div>
              {target != null && target > 0 && numeric(String(target)) && (
                <button className="mw-cta" onClick={() => edit({ price: String(target) })}>
                  <ArrowRight />
                  {l("Tester", "Test", "Testar")}
                </button>
              )}
            </div>
            <div className="mw-panel mw-stack">
              <h3>{l("Détail du calcul", "Calculation", "Cálculo")}</h3>
              {row(
                result.minimumApplied
                  ? l("Minimum du lot appliqué", "Minimum applied", "Mínimo aplicado")
                  : line.quantity + " " + unit(line) + " × " + line.price,
                result.base,
              )}
              {!!result.fee && row("Express", result.fee)}
              {extra && row(extra.name, result.other)}
              {!!result.deduction && row(l("Remise", "Discount", "Desconto"), -result.deduction)}
              {row(l("Production", "Production", "Produção"), -result.production)}
              {!!result.charges && row(l("Charges ajoutées", "Added costs", "Custos adicionais"), -result.charges)}
              {standard && (
                <div className="mw-rule">
                  {row(
                    l("Écart de marge du lot", "Batch margin difference", "Diferença na margem do lote"),
                    result.margin - standard.margin,
                  )}
                  <small>
                    {l(
                      "Par rapport au catalogue actuel",
                      "Compared with current catalogue",
                      "Em relação ao catálogo atual",
                    )}{" "}
                    · {option?.price} {per}
                  </small>
                </div>
              )}
            </div>
            <button className="mw-cta" disabled={same} onClick={() => save({ trial, goal })}>
              <Bookmark />
              {same
                ? l("Simulation retenue dans Conseils", "Saved in Advice", "Salvo em Conselhos")
                : l("Retenir cette simulation", "Keep this simulation", "Guardar simulação")}
            </button>
          </>
        )}
        <small>
          {l(
            "Simulation temporaire pour ce mois et cette agence. Les tarifs et les abonnements restent inchangés.",
            "Temporary scenario for this month and branch. Prices and plans remain unchanged.",
            "Simulação temporária desta agência e mês. Preços e planos permanecem iguais.",
          )}
        </small>
      </div>
    </div>
  );
}

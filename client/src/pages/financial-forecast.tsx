import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChartNoAxesCombined, RotateCcw, Scale, Wallet } from "lucide-react";
import { useCurrency } from "@/hooks/use-currency";
import { financialRefresh } from "@/lib/financial-queries";
import { progress, type FinancialPlan } from "@shared/financial-plan";
import { forecast, currentBalance, remainingFixed, type Scenario } from "@shared/financial-forecast";
import type { TreasuryReport } from "@shared/site-treasury";
import type { InvestmentReport } from "@shared/site-investment";
import { useInventoryLabels } from "./inventory-model";
import { Chart, Metric, Notice, Row } from "./financial-results";

type Props = { plan: FinancialPlan; onNavigate: (view: "goals" | "threshold") => void };
type Field = "daily" | "balance" | "fixedDue" | "loans" | "recoveries" | "equipment";
const presets = [-20, 0, 20];
const defaults = { variation: 0, collection: 100, amounts: {} as Partial<Record<Field, string>> };

function Slider({ label, min, value, set }: { label: string; min: number; value: number; set: (v: number) => void }) {
  const display = (value > 0 && min < 0 ? "+" : "") + value + " %";
  return (
    <label className="fp-slider">
      <span className="mw-row">
        {label}
        <output>{display}</output>
      </span>
      <input
        aria-label={label}
        aria-valuetext={display}
        type="range"
        min={min}
        max={min < 0 ? 50 : 100}
        step={5}
        value={value}
        onChange={(e) => set(+e.target.value)}
      />
    </label>
  );
}

function Investment({ site }: { site: number }) {
  const { l, money } = useInventoryLabels();
  const { data, isError } = useQuery<InvestmentReport | null>({
    queryKey: ["/api/reports/investment/" + site, "forecast"],
    gcTime: 0,
    staleTime: 0,
  });
  if (isError || !data?.invested) return null;
  return (
    <details className="fp-aid">
      <summary>
        {l("Investissement", "Investment", "Investimento")} · {money(data.remaining)}{" "}
        {l("à récupérer", "to recover", "a recuperar")}
      </summary>
      {data.projection ? (
        <>
          <Row
            label={l(
              "Solde moyen des trois derniers mois complets",
              "Average surplus over three full months",
              "Saldo médio dos três últimos meses completos",
            )}
            value={money(data.projection.monthlyAverage)}
          />
          <Row
            label={l("Mois restants estimés", "Estimated months left", "Meses restantes estimados")}
            value={String(data.projection.monthsLeft)}
          />
        </>
      ) : (
        data.remaining > 0 && (
          <p>
            {l(
              "Historique insuffisant ou solde moyen non positif.",
              "Insufficient history or non-positive average.",
              "Histórico insuficiente ou saldo médio não positivo.",
            )}
          </p>
        )
      )}
      <small>
        {l(
          "Estimation de Trésorerie, indépendante du scénario.",
          "Treasury estimate, independent of this scenario.",
          "Estimativa de tesouraria independente deste cenário.",
        )}
      </small>
    </details>
  );
}

export function useForecast(p: FinancialPlan) {
  const code = useCurrency((s) => s.currency);
  const [draft, setDraft] = useState(defaults);
  const { amounts, variation, collection } = draft;
  const month = p.today.slice(0, 7),
    closed = p.month < month,
    future = p.month > month;
  const { remaining, used, pace } = progress(p, "sales");
  const book = useQuery<TreasuryReport | null>({
    queryKey: ["/api/reports/treasury/" + p.site, "forecast"],
    enabled: p.month === month,
    gcTime: 0,
    ...financialRefresh,
  });
  const reference = useQuery<FinancialPlan>({
    queryKey: ["/api/reports/financial-plan", p.site, "forecast", month],
    enabled: future,
    gcTime: 0,
    ...financialRefresh,
  });
  const base = reference.data;
  const observed = !future
    ? pace
    : !reference.isError && base?.site === p.site && base.month === month && !base.activity.incomplete
      ? progress(base, "sales").pace
      : null;
  const ledger = !book.isError && !future && !closed ? book.data : null;
  const available = currentBalance(ledger, code);
  const fixed = remainingFixed(p);
  const fallback = { daily: observed, balance: available, fixedDue: fixed, loans: 0, recoveries: 0, equipment: 0 };
  const rawValue = (key: Field) =>
    amounts[key]?.trim().replace(/(\d)[ \u00a0\u202f](?=\d{3}(?:[ \u00a0\u202f.,]|$))/g, "$1");
  const invalid = (key: Field) => {
    const raw = rawValue(key);
    return !!raw && (!/^-?\d{1,12}([.,]\d{1,2})?$/.test(raw) || (key !== "balance" && raw.startsWith("-")));
  };
  const read = (key: Field) => {
    const raw = rawValue(key);
    return raw ? Number(raw.replace(",", ".")) : fallback[key];
  };
  const error = (Object.keys(amounts) as Field[]).some(invalid);
  const scenario: Scenario = {
    variation,
    collection,
    daily: read("daily"),
    balance: read("balance"),
    fixedDue: read("fixedDue"),
    loans: read("loans")!,
    recoveries: read("recoveries")!,
    equipment: read("equipment")!,
  };
  const result = error ? null : forecast(p, scenario);
  const balance =
    scenario.balance !== null
      ? "ready"
      : future
        ? "opening"
        : book.isLoading
          ? "loading"
          : book.isError
            ? "error"
            : ledger?.unallocated.count
              ? "unallocated"
              : ledger && ledger.currency !== code
                ? "currency"
                : "unavailable";
  const custom =
    variation !== defaults.variation ||
    collection !== defaults.collection ||
    Object.values(amounts).some((x) => !!x?.trim());
  return {
    custom,
    balance,
    loading: future && reference.isLoading,
    error,
    draft,
    setDraft,
    month,
    closed,
    future,
    remaining,
    used,
    book,
    ledger,
    code,
    available,
    fallback,
    invalid,
    scenario,
    result,
  } as const;
}
export function Forecast({ plan: p, onNavigate, model }: Props & { model: ReturnType<typeof useForecast> }) {
  const { l, money, currency, number } = useInventoryLabels();
  const {
    draft,
    setDraft,
    month,
    closed,
    future,
    remaining,
    used,
    book,
    ledger,
    code,
    available,
    fallback,
    invalid,
    scenario,
    result,
  } = model;
  const { amounts, variation, collection } = draft;
  const outflow = (n: number | null) => (n === null ? "—" : money(0 - n));
  const display = (v: number | null | undefined) => (v == null ? "—" : money(v));
  const signed = (v: number | null | undefined) => (v == null ? "—" : (v > 0 ? "+" : "") + money(v));
  const field = (key: Field, label: string) => (
    <label>
      {label}
      <input
        type="text"
        inputMode={key === "balance" ? "text" : "decimal"}
        name={key}
        aria-label={label}
        autoComplete="off"
        maxLength={24}
        aria-invalid={invalid(key)}
        placeholder={
          fallback[key] === null ? l("À préciser", "Enter amount", "Indique o valor") : number(fallback[key], 2)
        }
        value={amounts[key] ?? ""}
        onChange={(e) => setDraft({ ...draft, amounts: { ...amounts, [key]: e.target.value } })}
      />
      {invalid(key) && (
        <span role="alert">
          {l(
            "Montant invalide. Utilisez au plus deux décimales.",
            "Invalid amount. Use up to two decimals.",
            "Valor inválido. Use até duas casas decimais.",
          )}
        </span>
      )}
    </label>
  );
  const names = [
    l("Prudent", "Cautious", "Prudente"),
    l("Actuel", "Current", "Atual"),
    l("Soutenu", "Strong", "Forte"),
  ];
  const sales = l("Ventes nettes", "Net sales", "Vendas líquidas");
  const profit = l("Résultat estimé", "Estimated profit", "Resultado estimado");
  const cash = l("Solde prévu", "Projected balance", "Saldo previsto");
  const target = l("Objectif à définir", "Goal not set", "Meta por definir");
  const missing = l("À compléter", "Incomplete", "Incompleto");
  const noCosts = !p.settings.costs;
  const noCash = future
    ? l(
        "Indiquez le solde prévu au début de ce mois.",
        "Enter the expected starting balance for this month.",
        "Indique o saldo inicial previsto deste mês.",
      )
    : book.isLoading
      ? l("Chargement de la trésorerie…", "Loading treasury…", "A carregar tesouraria…")
      : ledger?.unallocated.count
        ? l(
            "Des mouvements restent à attribuer dans Trésorerie.",
            "Assign pending transactions in Treasury.",
            "Atribua movimentos pendentes na Tesouraria.",
          )
        : ledger && ledger.currency !== code
          ? l(
              "La devise de Trésorerie diffère de celle des ventes.",
              "Treasury and sales currencies differ.",
              "As moedas de tesouraria e vendas diferem.",
            )
          : l(
              "Solde indisponible. Vérifiez les comptes dans Trésorerie.",
              "Balance unavailable. Check Treasury accounts.",
              "Saldo indisponível. Verifique as contas na Tesouraria.",
            );
  if (p.activity.incomplete) return <Notice plan={p} />;
  return (
    <>
      <Notice plan={p} />
      <div className="mw-row fp-head">
        <h3>
          {closed
            ? l("Bilan du mois", "Month in review", "Resumo mensal")
            : l("Prévisions financières", "Financial forecasts", "Previsões financeiras")}
        </h3>
        {!closed && (
          <span className="mw-tag">
            {l("Simulation sans enregistrement", "Unsaved simulation", "Simulação sem gravação")}
          </span>
        )}
      </div>
      <div className="mw-metrics fp-forecast-metrics" aria-live="polite" aria-atomic="true">
        <Metric
          label={closed ? sales : l("Ventes prévues", "Projected sales", "Vendas previstas")}
          icon={<ChartNoAxesCombined />}
          value={display(result?.sales)}
        >
          {p.settings.sales === null
            ? target
            : l("Écart à l’objectif", "Gap to goal", "Diferença face à meta") + " · " + signed(result?.salesGap)}
        </Metric>
        <Metric label={profit} icon={<Scale />} value={display(result?.profit)}>
          {noCosts ? (
            missing
          ) : result?.profit == null ? (
            "—"
          ) : (
            <b style={{ color: result.profit < 0 ? "var(--negative)" : "var(--positive)" }}>
              {result.profit < 0
                ? l("Perte prévue", "Projected loss", "Perda prevista")
                : result.profit === 0
                  ? l("Équilibre", "Break-even", "Equilíbrio")
                  : l("Bénéfice prévu", "Projected profit", "Lucro previsto")}
            </b>
          )}
        </Metric>
        <Metric
          label={
            closed
              ? l("Encaissements", "Receipts", "Recebimentos")
              : l("Trésorerie en fin de mois", "Month-end cash", "Tesouraria no fim do mês")
          }
          icon={<Wallet />}
          value={display(closed ? result?.receipts : result?.cash)}
        >
          {closed ? (
            p.settings.receipts === null ? (
              target
            ) : (
              l("Écart à l’objectif", "Gap to goal", "Diferença face à meta") + " · " + signed(result?.receiptsGap)
            )
          ) : result?.cash == null ? (
            missing
          ) : result.cash < 0 ? (
            <b style={{ color: "var(--negative)" }}>{l("Déficit prévu", "Cash shortfall", "Défice previsto")}</b>
          ) : (
            l("Solde simulé", "Simulated balance", "Saldo simulado")
          )}
        </Metric>
      </div>
      {noCosts && (
        <div className="mw-panel mw-row fp-head">
          <p>
            {l(
              "Pour estimer le résultat et la trésorerie, le propriétaire doit valider les charges fixes et le taux variable du mois.",
              "The owner must confirm monthly fixed costs and the variable rate to estimate profit and cash.",
              "O proprietário deve validar os custos fixos e a taxa variável do mês para estimar o resultado e o saldo.",
            )}
          </p>
          <button className="mw-light" onClick={() => onNavigate("threshold")}>
            {l("Voir le seuil", "View break-even", "Ver limiar")}
          </button>
        </div>
      )}
      <div className={closed ? "" : "mw-columns fp-simulation"}>
        <section className="mw-panel mw-stack">
          <div className="mw-row">
            <h3>{sales}</h3>
            <span className="mw-tag">{currency}</span>
          </div>
          <Chart plan={p} basis="sales" projectedDaily={remaining ? (result?.daily ?? null) : null} />
          <div>
            <Row label={l("Objectif de ventes", "Sales goal", "Meta de vendas")} value={display(p.settings.sales)} />
            <Row
              label={l("Seuil de rentabilité", "Break-even point", "Ponto de equilíbrio")}
              value={
                result && !noCosts && result.limit === null
                  ? l("Inatteignable", "Unreachable", "Inatingível")
                  : display(result?.limit)
              }
            />
            <Row
              label={l("Écart au seuil", "Gap to break-even", "Diferença face ao limiar")}
              value={signed(result?.thresholdGap)}
            />
          </div>
          {result?.dailyTarget != null && (
            <div className="fp-aid">
              <b>
                {l(
                  "Pour atteindre l’objectif et couvrir les charges",
                  "To reach the goal and cover costs",
                  "Para alcançar a meta e cobrir custos",
                )}
              </b>
              <Row
                label={l(
                  "Minimum par jour ouvert restant",
                  "Minimum per remaining open day",
                  "Mínimo por dia aberto restante",
                )}
                value={money(result.dailyTarget)}
              />
              <Row
                label={l("Ventes simulées par jour", "Simulated daily sales", "Vendas simuladas por dia")}
                value={money(result.daily)}
              />
            </div>
          )}
          {(!p.settings.sales || !p.settings.receipts) && (
            <button className="mw-light" onClick={() => onNavigate("goals")}>
              {l("Voir les objectifs", "View goals", "Ver metas")}
            </button>
          )}
        </section>
        {!closed && (
          <section className="mw-panel mw-stack fp-controls">
            <div className="mw-row">
              <h3>{l("Scénario de fin de mois", "Month-end scenario", "Cenário de fim do mês")}</h3>
              <button onClick={() => setDraft(defaults)}>
                <RotateCcw />
                {l("Rétablir", "Reset", "Repor")}
              </button>
            </div>
            {remaining > 0 ? (
              <>
                <div className="mw-tabs">
                  {presets.map((v, i) => (
                    <button key={v} aria-pressed={variation === v} onClick={() => setDraft({ ...draft, variation: v })}>
                      {names[i]}
                    </button>
                  ))}
                </div>
                <Slider
                  label={l("Variation des ventes par jour", "Daily sales change", "Variação de vendas diárias")}
                  min={-50}
                  value={variation}
                  set={(v) => setDraft({ ...draft, variation: v })}
                />
                <Slider
                  label={l(
                    "Part encaissée des ventes futures",
                    "Future sales collected",
                    "Parcela recebida de vendas futuras",
                  )}
                  min={0}
                  value={collection}
                  set={(v) => setDraft({ ...draft, collection: v })}
                />
                {field(
                  "daily",
                  l(
                    "Ventes par jour avant variation",
                    "Daily sales before adjustment",
                    "Vendas diárias antes da variação",
                  ) +
                    " · " +
                    currency,
                )}
                <small>
                  {scenario.daily === null
                    ? l(
                        "Indiquez une moyenne par jour ouvert pour simuler les ventes.",
                        "Enter sales per open day to simulate.",
                        "Indique as vendas por dia aberto para simular.",
                      )
                    : amounts.daily?.trim()
                      ? l("Hypothèse manuelle", "Manual assumption", "Hipótese manual")
                      : future
                        ? l("Moyenne du mois en cours", "Current month average", "Média do mês atual") + " · " + month
                        : l("Jours ouverts observés", "Open days observed", "Dias abertos observados") + " · " + used}
                  {" · "}
                  {l("Jours restants", "Remaining days", "Dias restantes")} · {remaining}
                </small>
              </>
            ) : (
              <p>
                {l(
                  "Aucun jour ouvert restant. Les ventes sont arrêtées au montant réalisé.",
                  "No open days left. Sales stay at actuals.",
                  "Sem dias abertos restantes. Vendas mantidas no valor realizado.",
                )}
              </p>
            )}
            {field(
              "equipment",
              l("Achat de matériel prévu", "Planned equipment purchase", "Compra de equipamento prevista") +
                " · " +
                currency,
            )}
          </section>
        )}
      </div>
      {!closed && (
        <section className="mw-panel mw-stack">
          <div className="mw-row">
            <h3>{l("Hypothèses de trésorerie", "Cash assumptions", "Hipóteses de tesouraria")}</h3>
            <span className="mw-tag">{currency}</span>
          </div>
          {available === null && !amounts.balance?.trim() && (
            <p>
              {noCash}{" "}
              {l(
                "Vous pouvez simuler un solde de départ.",
                "You can simulate a starting balance.",
                "Pode simular um saldo inicial.",
              )}
            </p>
          )}
          <div className="mw-columns">
            {field(
              "balance",
              future
                ? l("Solde au début du mois", "Opening balance", "Saldo inicial")
                : l("Solde disponible aujourd’hui", "Available balance today", "Saldo disponível hoje"),
            )}
            {field("fixedDue", l("Charges fixes restant à payer", "Unpaid fixed costs", "Custos fixos por pagar"))}
            {field("recoveries", l("Créances à encaisser", "Expected collections on past sales", "Créditos a receber"))}
            {field("loans", l("Remboursements de prêts prévus", "Planned loan payments", "Prestações previstas"))}
          </div>
          <small>
            {l(
              "Vérifiez les charges restantes. Par défaut, seules les dépenses déjà classées en charges fixes sont déduites du budget correspondant. Indiquez les créances et échéances à venir manuellement.",
              "Check outstanding costs. Only classified fixed expenses are deducted from their respective budgets by default. Enter expected collections and loan payments manually.",
              "Verifique os custos restantes. Só as despesas fixas classificadas são deduzidas do respetivo orçamento. Introduza cobranças e prestações manualmente.",
            )}
          </small>
        </section>
      )}
      {result && remaining > 0 && (
        <section className="mw-panel mw-stack">
          <h3>{l("Comparer les scénarios", "Compare scenarios", "Comparar cenários")}</h3>
          <div className="fp-compare">
            {presets.map((rate, i) => {
              const v = forecast(p, { ...scenario, variation: rate })!;
              return (
                <button
                  key={rate}
                  aria-pressed={variation === rate}
                  onClick={() => setDraft({ ...draft, variation: rate })}
                >
                  <span className="mw-row">
                    <b>{names[i]}</b>
                    <span className="mw-tag">
                      {rate > 0 ? "+" : ""}
                      {rate} %
                    </span>
                  </span>
                  <Row label={sales} value={money(v.sales)} />
                  <Row label={profit} value={display(v.profit)} />
                  <Row label={cash} value={display(v.cash)} />
                </button>
              );
            })}
          </div>
          <small>
            {l(
              "Seule la variation des ventes change entre les trois scénarios.",
              "Only sales growth varies across the three scenarios.",
              "Só a variação das vendas muda entre os cenários.",
            )}
          </small>
        </section>
      )}
      {result && (
        <div className="mw-columns">
          <section className="mw-panel">
            <h3>{l("Résultat d’exploitation", "Operating result", "Resultado operacional")}</h3>
            <Row label={l("Ventes réalisées", "Actual sales", "Vendas realizadas")} value={money(p.activity.sales)} />
            {!closed && (
              <Row label={l("Ventes à venir", "Future sales", "Vendas futuras")} value={money(result.future)} />
            )}
            <Row
              label={
                l("Coûts variables", "Variable costs", "Custos variáveis") +
                (p.settings.costs ? " · " + number(p.settings.costs.variable) + " %" : "")
              }
              value={outflow(result.variable)}
            />
            <Row label={l("Charges fixes", "Fixed costs", "Custos fixos")} value={outflow(result.fixed)} />
            <Row label={profit} value={signed(result.profit)} />
          </section>
          <section className="mw-panel">
            <h3>{l("Encaissements du mois", "Monthly receipts", "Recebimentos mensais")}</h3>
            <Row label={l("Déjà encaissé", "Already collected", "Já recebido")} value={money(p.activity.receipts)} />
            {!closed && (
              <>
                <Row
                  label={l("Ventes futures encaissées", "New sales collected", "Vendas futuras recebidas")}
                  value={money(result.payments)}
                />
                <Row
                  label={l("Créances recouvrées", "Past sales collected", "Créditos recebidos")}
                  value={money(scenario.recoveries)}
                />
              </>
            )}
            <Row label={l("Total", "Total", "Total")} value={money(result.receipts)} />
            <Row
              label={l("Objectif d’encaissements", "Collection goal", "Meta de recebimentos")}
              value={display(p.settings.receipts)}
            />
            <Row
              label={l("Écart à l’objectif", "Gap to goal", "Diferença face à meta")}
              value={signed(result.receiptsGap)}
            />
          </section>
        </div>
      )}
      {result && !closed && (
        <section className="mw-panel">
          <h3>{l("Trésorerie prévisionnelle", "Cash forecast", "Previsão de tesouraria")}</h3>
          <Row
            label={
              amounts.balance?.trim()
                ? l("Solde simulé", "Simulated balance", "Saldo simulado")
                : l("Solde des comptes", "Account balance", "Saldo das contas")
            }
            value={display(scenario.balance)}
          />
          <Row
            label={l("Encaissements à venir", "Future receipts", "Recebimentos futuros")}
            value={signed(result.payments + scenario.recoveries)}
          />
          <Row
            label={l("Charges fixes à payer", "Fixed costs due", "Custos fixos a pagar")}
            value={outflow(scenario.fixedDue)}
          />
          <Row
            label={l("Coûts variables à venir", "Future variable costs", "Custos variáveis futuros")}
            value={outflow(result.variableDue)}
          />
          <Row
            label={l("Échéances de prêts", "Loan payments", "Prestações de empréstimos")}
            value={outflow(scenario.loans)}
          />
          <Row label={l("Achat de matériel", "Equipment", "Equipamento")} value={outflow(scenario.equipment)} />
          <Row label={cash} value={display(result.cash)} />
        </section>
      )}
      {p.canEdit && !closed && !future && <Investment site={p.site} />}
      <details className="fp-aid">
        <summary>{l("Hypothèses et limites", "Assumptions and limits", "Hipóteses e limites")}</summary>
        <p>
          {l(
            "Le résultat estimé utilise les ventes nettes du mois et les coûts validés dans Seuil de rentabilité. Les apports, prêts et transferts entre comptes sont exclus des ventes.",
            "Estimated profit uses monthly net sales and approved break-even costs. Contributions, loans and transfers are excluded from sales.",
            "O resultado usa vendas líquidas mensais e custos validados no limiar. Entradas de capital, empréstimos e transferências não são vendas.",
          )}
        </p>
        {!closed && (
          <p>
            {l(
              "La variation s’applique uniquement aux jours ouverts restants. Par défaut, les nouvelles ventes sont encaissées à 100 % et leurs coûts variables payés ce mois-ci. Réduisez la part encaissée pour les prestations prépayées ou à crédit. Les achats de matériel et remboursements réduisent uniquement le solde prévu.",
              "Only remaining open days change. By default, all future sales are collected and their variable costs paid this month. Lower collection for prepaid or credit sales. Equipment and loan payments only reduce cash.",
              "Só os dias abertos restantes variam. Por padrão, vendas futuras e custos variáveis são liquidados este mês. Reduza a parcela recebida para serviços pré-pagos ou a crédito. Equipamento e prestações reduzem apenas o saldo.",
            )}
          </p>
        )}
      </details>
    </>
  );
}

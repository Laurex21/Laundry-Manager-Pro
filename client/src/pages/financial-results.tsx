import type { ReactNode } from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Gauge, Target, CalendarClock, Info, Landmark, Scale, TrendingUp, AlertCircle } from "lucide-react";
import { progress, breakEven, roundMoney, classify, kinds, type FinancialPlan } from "@shared/financial-plan";
import { useInventoryLabels } from "./inventory-model";
import { costLabels } from "./financial-settings";
type Props = { plan: FinancialPlan };
type Basis = "sales" | "receipts";
export function Metric({
  icon,
  label,
  value,
  children,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  children: ReactNode;
}) {
  return (
    <article className="mw-panel mw-stack">
      <div className="mw-row">
        <b>{label}</b>
        {icon}
      </div>
      <strong>{value}</strong>
      <div>{children}</div>
    </article>
  );
}
export function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="mw-row fp-line">
      <span>{label}</span>
      <b>{value}</b>
    </div>
  );
}
export function Notice({ plan: p }: Props) {
  const { l } = useInventoryLabels(),
    a = p.activity;
  if (!a.incomplete && !a.provisional && !a.pending) return null;
  return (
    <div className="mw-panel mw-call">
      <AlertCircle />
      <div>
        {!!a.incomplete && (
          <p>
            {l(
              "À compléter · Vérifiez les tarifs et les parts d’abonnement dans Rentabilité. Ventes partielles, projection suspendue.",
              "Review prices and membership shares in Profitability. Partial sales, forecast paused.",
              "Reveja preços e planos em Rentabilidade. Vendas parciais, projeção suspensa.",
            )}{" "}
            ({a.incomplete})
          </p>
        )}
        {!!a.pending && (
          <p>
            {l(
              "Demandes d’annulation exclues des ventes",
              "Cancellation requests excluded from sales",
              "Pedidos de cancelamento excluídos",
            )}{" "}
            · {a.pending}
          </p>
        )}
        {!!a.provisional && (
          <p>
            {l(
              "Commandes avec une part d’abonnement provisoire",
              "Orders with provisional membership shares",
              "Pedidos com parte provisória do plano",
            )}{" "}
            · {a.provisional}
          </p>
        )}
      </div>
    </div>
  );
}
export function Chart({
  plan: p,
  basis,
  projectedDaily,
}: {
  plan: FinancialPlan;
  basis: Basis;
  projectedDaily?: number | null;
}) {
  const { lang, l, money } = useInventoryLabels(),
    { goal, pace: observed, actual } = progress(p, basis),
    pace = projectedDaily === undefined ? observed : projectedDaily,
    elapsed = p.activity.elapsed;
  const compact = new Intl.NumberFormat(lang, { notation: "compact", maximumFractionDigits: 1 });
  let sum = 0,
    used = 0,
    future = 0;
  const data = [
    { day: 0, sales: 0, target: goal === null ? null : 0, projection: elapsed === 0 && pace !== null ? 0 : null },
    ...p.activity.days.map((d) => {
      const open = p.settings.open.includes(d.day);
      if (open) {
        used++;
        if (d.day > elapsed) future++;
      }
      sum = roundMoney(sum + d[basis]);
      return {
        day: d.day,
        sales: d.day <= elapsed ? sum : null,
        target: goal === null ? null : roundMoney((goal * used) / p.settings.open.length),
        projection:
          pace !== null && d.day >= elapsed && elapsed < p.activity.days.length
            ? roundMoney(actual + pace * future)
            : null,
      };
    }),
  ];
  const names = [
    basis === "sales" ? l("Ventes", "Sales", "Vendas") : l("Encaissements", "Receipts", "Recebimentos"),
    l("Projection", "Projection", "Projeção"),
    l("Objectif", "Goal", "Meta"),
  ];
  const colors = ["#7961fc", "#0caa93", "var(--quiet)"];
  return (
    <>
      <div className="mw-inline">
        {names.map((name, i) =>
          (i === 2 && goal === null) || (i === 1 && !data.some((d) => d.projection !== null)) ? null : (
            <span key={i}>
              <i style={{ background: colors[i] }} />
              {name}
            </span>
          ),
        )}
      </div>
      <div className="mw-chart" aria-hidden="true">
        <ResponsiveContainer width="100%" height={208}>
          <LineChart data={data} margin={{ top: 12, right: 14, left: 0, bottom: 2 }}>
            <CartesianGrid vertical={false} strokeDasharray="4 4" stroke="var(--border-pm)" />
            <YAxis
              tickFormatter={(v) => compact.format(v)}
              width={48}
              axisLine={false}
              tickLine={false}
              tick={{ fontSize: 11, fill: "var(--quiet)" }}
            />
            <XAxis
              dataKey="day"
              tick={{ fontSize: 11, fill: "var(--quiet)" }}
              minTickGap={22}
              axisLine={false}
              tickLine={false}
            />
            <Tooltip
              contentStyle={{ background: "var(--surface)", borderRadius: 10, fontSize: 12 }}
              formatter={(v) => money(Number(v))}
              labelFormatter={(v) =>
                v === 0 ? l("Début", "Start", "Início") : p.month + "-" + String(v).padStart(2, "0")
              }
            />
            {["target", "projection", "sales"].map((k, i) => (
              <Line
                key={k}
                dataKey={k}
                name={names[2 - i]}
                stroke={colors[2 - i]}
                strokeDasharray={["3 5", "6 4", ""][i]}
                strokeWidth={i === 0 ? 2 : 3}
                dot={false}
                isAnimationActive={false}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </>
  );
}
export function Goals({ plan: p, basis }: { plan: FinancialPlan; basis: Basis }) {
  const { l, lang, money, number, currency } = useInventoryLabels(),
    a = p.activity;
  const v = progress(p, basis),
    { goal, actual, rest, expected, projected, remaining, daily } = v;
  const sales = basis === "sales",
    partial = sales && a.incomplete > 0;
  const display = (v: number | null) => (v === null ? "—" : money(v));
  const percent = goal ? (actual / goal) * 100 : 0;
  const delta = expected === null ? null : roundMoney(actual - expected);
  const day = (d: number) =>
    new Date(Date.UTC(+p.month.slice(0, 4), +p.month.slice(5) - 1, d)).toLocaleDateString(lang, {
      day: "numeric",
      month: "short",
      timeZone: "UTC",
    });
  return (
    <>
      {sales && <Notice plan={p} />}
      <div className="mw-metrics">
        <Metric
          icon={<Target />}
          label={
            sales ? l("Ventes nettes", "Net sales", "Vendas líquidas") : l("Encaissements", "Receipts", "Recebimentos")
          }
          value={money(actual)}
        >
          {goal !== null ? (
            <>
              <span className="mw-bar">
                <i style={{ width: Math.max(0, Math.min(100, percent)) + "%" }} />
              </span>
              {number(percent, 1)} % · {money(goal)}
            </>
          ) : (
            l("Objectif à définir", "Goal not set", "Defina a meta")
          )}
        </Metric>
        <Metric
          icon={<CalendarClock />}
          label={l("Reste à réaliser", "Remaining", "Em falta")}
          value={partial ? "—" : display(rest)}
        >
          {partial
            ? l("Ventes partielles", "Partial sales", "Vendas parciais")
            : rest === 0
              ? l("Objectif atteint", "Goal reached", "Meta atingida")
              : !remaining
                ? l("Période terminée", "Period ended", "Período encerrado")
                : l("Fin du mois", "Month end", "Fim do mês")}
        </Metric>
        <Metric
          icon={<Gauge />}
          label={l("Par jour ouvert", "Per open day", "Por dia aberto")}
          value={partial ? "—" : display(daily)}
        >
          {l("Jours restants", "Open days left", "Dias restantes")} · {remaining}
        </Metric>
      </div>
      <div className="mw-columns">
        <section className="mw-panel mw-stack">
          <div className="mw-row">
            <h3>{l("Progression du mois", "Monthly progress", "Progresso mensal")}</h3>
            <span className="mw-tag">{currency}</span>
          </div>
          {partial ? (
            <p>
              {l(
                "Le montant connu ne permet pas de projeter le mois complet.",
                "Incomplete sales cannot be projected.",
                "Vendas incompletas impedem a projeção.",
              )}
            </p>
          ) : (
            <>
              <Chart plan={p} basis={basis} />
              <Row
                label={
                  remaining
                    ? l("Fin de mois estimée", "Estimated month end", "Fim do mês estimado")
                    : l("Cumul", "Total", "Total")
                }
                value={display(projected)}
              />
              {remaining > 0 && (
                <small>
                  {l(
                    "Au rythme moyen des jours ouverts écoulés, aujourd’hui inclus.",
                    "Based on open days so far, including today.",
                    "Com base nos dias abertos, incluindo hoje.",
                  )}
                </small>
              )}
            </>
          )}
        </section>
        <section className="mw-panel mw-stack">
          <h3>{l("Rythme à tenir", "Required pace", "Ritmo necessário")}</h3>
          <div>
            <Row
              label={l("Jours ouverts écoulés", "Open days elapsed", "Dias abertos decorridos")}
              value={v.used + " / " + p.settings.open.length}
            />
            <Row label={l("Cumul attendu", "Expected total", "Total esperado")} value={display(expected)} />
            <Row
              label={l("Moyenne par jour", "Daily average", "Média diária")}
              value={partial ? "—" : display(v.pace)}
            />
            {!partial && delta !== null && (
              <Row
                label={delta < 0 ? l("Retard", "Behind", "Atraso") : l("Avance", "Ahead", "Avanço")}
                value={money(Math.abs(delta))}
              />
            )}
          </div>
          {!partial && v.upcoming.length > 0 && (
            <details className="fp-aid">
              <summary>{l("Prochains jours ouverts", "Next open days", "Próximos dias")}</summary>
              {v.upcoming.map((d) => (
                <Row key={d.day} label={day(d.day)} value={money(d.amount)} />
              ))}
            </details>
          )}
          {!goal && (
            <p>
              {l(
                "Le propriétaire peut fixer une cible pour ce mois.",
                "The owner can set a goal for this month.",
                "O proprietário pode definir uma meta para este mês.",
              )}
            </p>
          )}
        </section>
      </div>
      <details className="mw-panel">
        <summary>
          <Info />
          {l("Origine des montants", "Amount breakdown", "Origem dos valores")}
        </summary>
        {sales ? (
          <>
            <Row
              label={l("Services nets hors transport", "Net services excluding transport", "Serviços sem transporte")}
              value={money(a.direct)}
            />
            <Row
              label={l("Part des abonnements consommée", "Allocated membership share", "Parte utilizada dos planos")}
              value={money(a.membership)}
            />
            <small>
              {l(
                "Même date que Rentabilité, dernier cycle terminé ou dépôt à défaut. Les commandes annulées sont exclues.",
                "Same day as Profitability, last completed cycle or intake. Cancelled orders excluded.",
                "Data da Rentabilidade, último ciclo ou entrada. Cancelamentos excluídos.",
              )}
            </small>
          </>
        ) : (
          <>
            <Row
              label={l("Versements sur commandes", "Order payments", "Pagamentos dos pedidos")}
              value={money(a.orders)}
            />
            <Row
              label={l("Paiements des formules", "Membership payments", "Pagamentos dos planos")}
              value={money(a.members)}
            />
            <Row
              label={l("Trop-perçus crédités", "Overpayments credited", "Excedentes creditados")}
              value={money(a.advances)}
            />
            <small>
              {l(
                "Paiements reçus pendant le mois, y compris sur les anciennes commandes. Hors réutilisation du crédit client, apports et prêts.",
                "Includes payments on older orders. Excludes reused credit, contributions and loans.",
                "Inclui pagamentos de pedidos antigos. Exclui crédito reutilizado, aportes e empréstimos.",
              )}
            </small>
          </>
        )}
      </details>
    </>
  );
}

export function Threshold({ plan: p }: Props) {
  const { l, money, number } = useInventoryLabels();
  const { costs, rules } = p.settings;
  const labels = costLabels(l),
    a = p.activity;
  const grouped = classify(p.categories, rules);
  const stats = costs ? breakEven(costs, a.sales) : null;
  const partial = a.incomplete > 0;
  const left = progress(p, "sales").remaining;
  const colors = ["#6c57ed", "#098773", "#4a91df", "#e59e37"];
  return (
    <>
      <Notice plan={p} />
      {stats && costs ? (
        <>
          {stats.limit !== null && p.settings.sales !== null && p.settings.sales < stats.limit && (
            <div className="mw-panel mw-call">
              <AlertCircle />
              <span>
                {l(
                  "L’objectif de vente est inférieur au seuil estimé. Écart à combler",
                  "Your sales goal is below break-even. Shortfall",
                  "A meta está abaixo do equilíbrio. Diferença",
                )}{" "}
                · <b>{money(stats.limit - p.settings.sales)}</b>
              </span>
            </div>
          )}
          <div className="mw-metrics">
            <Metric
              icon={<Scale />}
              label={l("Ventes à l’équilibre", "Break-even sales", "Vendas de equilíbrio")}
              value={stats.limit === null ? "—" : money(stats.limit)}
            >
              {stats.limit === null
                ? l("Marge sur coûts variables nulle", "Zero contribution margin", "Margem de contribuição nula")
                : l("Seuil mensuel estimé", "Estimated monthly threshold", "Limite mensal estimado")}
            </Metric>
            <Metric
              icon={<Landmark />}
              label={l("Charges fixes", "Fixed costs", "Custos fixos")}
              value={money(stats.fixed)}
            >
              {l("Budget du mois", "Monthly budget", "Orçamento mensal")}
            </Metric>
            <Metric
              icon={<TrendingUp />}
              label={l("Ventes encore nécessaires", "Sales still needed", "Vendas necessárias")}
              value={partial || stats.need === null ? "—" : money(stats.need)}
            >
              {partial
                ? l("À compléter", "Incomplete", "Incompleto")
                : stats.need === 0
                  ? l("Seuil atteint", "Break-even reached", "Equilíbrio atingido")
                  : stats.need === null
                    ? l("Seuil inaccessible", "Not reachable", "Inalcançável")
                    : left
                      ? money(Math.ceil(stats.need / left)) + l(" par jour", " per day", " por dia")
                      : l("Période terminée", "Period ended", "Período encerrado")}
            </Metric>
          </div>
          <div className="mw-columns">
            <section className="mw-panel mw-stack">
              <h3>{l("Couverture des charges fixes", "Fixed cost coverage", "Cobertura dos custos fixos")}</h3>
              {!partial ? (
                <>
                  <div className="fp-balance">
                    {stats.coverage !== null && (
                      <div
                        className="fp-ring"
                        style={{
                          background:
                            "conic-gradient(#078875 " + Math.min(100, stats.coverage * 100) + "%,var(--border-pm) 0)",
                        }}
                      >
                        <b>{number(stats.coverage * 100, 1)} %</b>
                      </div>
                    )}
                    <div>
                      <Row label={l("Ventes nettes", "Net sales", "Vendas líquidas")} value={money(a.sales)} />
                      <Row
                        label={l("Coûts variables", "Variable costs", "Custos variáveis")}
                        value={money(stats.variable)}
                      />
                      <Row
                        label={l("Marge disponible", "Contribution", "Contribuição")}
                        value={money(stats.contribution)}
                      />
                    </div>
                  </div>
                  <div className="fp-aid">
                    <Row
                      label={
                        stats.gap > 0
                          ? l("Charges non couvertes", "Uncovered costs", "Custos a cobrir")
                          : l("Excédent estimé", "Estimated surplus", "Excedente estimado")
                      }
                      value={money(Math.abs(stats.gap))}
                    />
                  </div>
                </>
              ) : (
                <p>
                  {l(
                    "Complétez les ventes pour calculer la couverture.",
                    "Complete sales data to calculate coverage.",
                    "Complete as vendas para calcular a cobertura.",
                  )}
                </p>
              )}
            </section>
            <section className="mw-panel mw-stack">
              <h3>{l("Charges fixes mensuelles", "Monthly fixed costs", "Custos fixos mensais")}</h3>
              {stats.fixed > 0 && (
                <div className="fp-bar">
                  {costs.fixed.map((n, i) => (
                    <i key={i} style={{ background: colors[i], width: (n / stats.fixed) * 100 + "%" }} />
                  ))}
                </div>
              )}
              <div>
                {costs.fixed.map((n, i) => (
                  <div key={i} className="mw-row fp-line">
                    <span>
                      <i className="fp-dot" style={{ background: colors[i] }} />
                      {labels[i]}
                    </span>
                    <b>{money(n)}</b>
                  </div>
                ))}
              </div>
            </section>
          </div>
          <section className="mw-panel mw-stack">
            <h3>
              {l("Pour", "For", "Por")} {money(1000)} {l("de ventes", "in sales", "de vendas")}
            </h3>
            <div className="fp-bar">
              <i style={{ width: costs.variable + "%", background: colors[0] }} />
              <i style={{ width: 100 - costs.variable + "%", background: colors[1] }} />
            </div>
            <div className="mw-row fp-head">
              <span>
                <i className="fp-dot" style={{ background: colors[0] }} />
                {l("Coûts variables", "Variable costs", "Custos variáveis")} · {money(costs.variable * 10)}
              </span>
              <b>
                <i className="fp-dot" style={{ background: colors[1] }} />
                {l("Marge", "Contribution", "Margem")} · {money(1000 - costs.variable * 10)} (
                {number(100 - costs.variable, 2)} %)
              </b>
            </div>
            <small>
              {l(
                "Estimation à partir du budget fixe et du taux validés par le propriétaire. Les dépenses et les coûts de cycle ne sont pas ajoutés une deuxième fois.",
                "Estimate based on owner-approved assumptions. Expenses and cycle costs are not added again.",
                "Estimativa com hipóteses validadas pelo proprietário. Despesas e custos de ciclo não são somados novamente.",
              )}
            </small>
          </section>
        </>
      ) : (
        <section className="mw-panel mw-stack">
          <h3>{l("À compléter", "Missing inputs", "A completar")}</h3>
          <p>
            {l(
              "Le propriétaire doit renseigner le loyer, les salaires, les autres charges fixes et le pourcentage de coûts variables pour calculer le seuil.",
              "The owner must enter monthly fixed costs and a variable cost rate to calculate break-even.",
              "O proprietário deve indicar os custos fixos e a taxa variável para calcular o equilíbrio.",
            )}
          </p>
        </section>
      )}
      {p.categories.length > 0 && (
        <details className="mw-panel">
          <summary>
            {l("Dépenses à classer", "Expenses to classify", "Despesas por classificar")} ·{" "}
            {grouped.unclassified.length}
          </summary>
          {p.categories.map((c) => {
            const kind = rules.find((r) => r.category === c.category)?.kind;
            return (
              <Row
                key={c.category}
                label={
                  (c.category || "—") +
                  " · " +
                  (kind ? labels[kinds.indexOf(kind)] : l("À classer", "Unclassified", "Por classificar"))
                }
                value={money(c.amount)}
              />
            );
          })}
        </details>
      )}
    </>
  );
}

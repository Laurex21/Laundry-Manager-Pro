import { useState } from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, XAxis, YAxis, ReferenceLine } from "recharts";
import { ArrowLeftRight, Store } from "lucide-react";
import { expenseKeys, type MarginPoint, type MarginOrder, type BranchMargin, totals } from "@shared/production-margins";
import { useInventoryLabels } from "./inventory-model";

const palette = ["#614cf1", "#16b39d", "#5299ec", "#efa544", "#bf81cd", "#7081a4", "#929aaa"];
export function Trend({ points }: { points: MarginPoint[] }) {
  const { l, money, lang, currency } = useInventoryLabels();
  const [selected, select] = useState("");
  const active = points.find((p) => p.month === selected) ?? points[points.length - 1];
  const month = (m: string) => new Date(m + "-01T00:00:00Z").toLocaleString(lang, { month: "short", timeZone: "UTC" });
  const compact = new Intl.NumberFormat(lang, { notation: "compact", maximumFractionDigits: 1 });
  const display = (value: number | null) => (value == null ? "—" : money(value));
  return (
    <section className="mw-panel">
      <div className="mw-row">
        <h3>{l("Évolution des marges", "Margin trend", "Evolução das margens")}</h3>
        <small>{currency}</small>
      </div>
      {points.every((p) => p.actual == null && p.estimated == null) ? (
        <p className="mw-empty">
          {l(
            "Aucune marge calculée sur cette période.",
            "No calculated margins in this period.",
            "Nenhuma margem calculada neste período.",
          )}
        </p>
      ) : (
        <>
          <div className="mw-chart">
            <ResponsiveContainer width="100%" height={158}>
              <LineChart
                data={points}
                margin={{ top: 14, right: 18, left: 0, bottom: 10 }}
                onClick={(event) => {
                  if (event?.activeLabel) select(String(event.activeLabel));
                }}
              >
                <CartesianGrid vertical={false} stroke="var(--border-pm)" strokeDasharray="4 4" />
                <XAxis dataKey="month" hide />
                <YAxis
                  width={48}
                  tickFormatter={(v) => compact.format(v)}
                  tick={{ fontSize: 11, fill: "var(--quiet)" }}
                  axisLine={false}
                  tickLine={false}
                />
                <ReferenceLine y={0} stroke="var(--quiet)" strokeOpacity={0.5} />
                {(["actual", "estimated"] as const).map((k, i) => (
                  <Line
                    key={k}
                    dataKey={k}
                    stroke={palette[i]}
                    strokeWidth={2.8}
                    strokeDasharray={i ? "5 4" : undefined}
                    isAnimationActive={false}
                    dot={{ fill: "var(--surface)", strokeDasharray: "0", r: 3.5 }}
                  />
                ))}
              </LineChart>
            </ResponsiveContainer>
          </div>
          <div className="mw-months">
            {points.map((p, i) => (
              <button
                style={{ left: (points.length === 1 ? 50 : (100 * i) / (points.length - 1)) + "%" }}
                key={p.month}
                aria-label={p.month}
                aria-pressed={active === p}
                onClick={() => select(p.month)}
              >
                {month(p.month)}
              </button>
            ))}
          </div>
          <div className="mw-inline" aria-live="polite">
            <b>
              {month(active.month)} {active.month.slice(0, 4)}
            </b>
            <span>
              <i style={{ background: palette[0] }} />
              {l("Réelle", "Actual", "Real")} {display(active.actual)}
            </span>
            <span>
              <i style={{ background: palette[1] }} />
              {l("Estimée", "Estimated", "Estimada")} {display(active.estimated)}
            </span>
          </div>
        </>
      )}
    </section>
  );
}

export function ExpenseBreakdown({ actual }: { actual: MarginOrder[] }) {
  const { l, money, currency, number } = useInventoryLabels();
  const [amount, toggle] = useState(false);
  const names = [
    l("Produits", "Products", "Produtos"),
    l("Main-d’œuvre", "Labor", "Mão de obra"),
    l("Eau", "Water", "Água"),
    l("Énergie", "Energy", "Energia"),
    l("Emballages", "Packaging", "Embalagens"),
    l("Charges réparties", "Overhead", "Custos indiretos"),
    l("Autres", "Other", "Outros"),
  ];
  const cycles = actual.flatMap((o) => o.cycles);
  const cost = totals(actual.flatMap((o) => o.lines)).cost;
  let offset = 0;
  const items = expenseKeys
    .map((key, i) => {
      const value =
        cycles.reduce(
          (s, c) => s + Math.round(100 * (c.expenses?.[key] ?? (!c.expenses && key === "other" ? (c.cost ?? 0) : 0))),
          0,
        ) / 100;
      const start = offset;
      const percent = cost ? (100 * value) / cost : 0;
      offset += percent;
      return {
        name: names[i],
        value,
        percent,
        color: palette[i],
        gradient: palette[i] + " " + start + "% " + offset + "%",
      };
    })
    .filter((e) => e.value > 0);
  return (
    <section className="mw-panel">
      <div className="mw-row">
        <h3>{l("Coûts réels", "Actual costs", "Custos reais")}</h3>
        {cost > 0 && (
          <button className="mw-light" onClick={() => toggle(!amount)}>
            <ArrowLeftRight />
            {amount ? "%" : currency}
          </button>
        )}
      </div>
      <small>
        {l("Commandes avec cycles validés", "Orders with approved cycles", "Pedidos com ciclos validados")} ·{" "}
        {actual.length}
      </small>
      {cost > 0 ? (
        <div className="mw-donut">
          <div style={{ background: "conic-gradient(" + items.map((e) => e.gradient).join(",") + ")" }}>
            <b>{money(cost)}</b>
          </div>
          <div>
            {items.map((e) => (
              <div key={e.name} className="mw-row">
                <span>
                  <i style={{ background: e.color }} />
                  {e.name}
                </span>
                <b>{amount ? money(e.value) : number(e.percent, 1) + " %"}</b>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <p className="mw-empty">
          {actual.length
            ? money(0)
            : l(
                "La répartition apparaîtra après validation des coûts dans l’Atelier.",
                "Approve cycle costs in Workshop to see the breakdown.",
                "Valide os custos na Oficina para ver a distribuição.",
              )}
        </p>
      )}
    </section>
  );
}
export function BranchComparison({ branches }: { branches: BranchMargin[] }) {
  const { l, money, number } = useInventoryLabels();
  const max = Math.max(1, ...branches.map((b) => Math.abs(b.value?.margin ?? 0)));
  return (
    <section className="mw-panel mw-stack">
      <h3>{l("Comparaison des agences", "Branch comparison", "Comparação das agências")}</h3>
      <small>
        {l(
          "Marges réelles uniquement · commandes calculées",
          "Actual margins only · calculated orders",
          "Somente margens reais · pedidos calculados",
        )}
      </small>
      {branches
        .slice()
        .sort((a, b) => (b.value?.margin ?? -Infinity) - (a.value?.margin ?? -Infinity))
        .map((b) => (
          <div key={b.id} className="mw-branch">
            <b>
              <Store /> {b.name} · {b.count}
            </b>
            <div className="mw-bar">
              <i
                style={{
                  width: (Math.abs(b.value?.margin ?? 0) * 100) / max + "%",
                  background: (b.value?.margin ?? 0) < 0 ? "var(--negative)" : undefined,
                }}
              />
            </div>
            <b>
              {b.value ? money(b.value.margin) : "—"}
              {b.value?.rate != null && <small>{number(b.value.rate, 1)} %</small>}
            </b>
          </div>
        ))}
    </section>
  );
}

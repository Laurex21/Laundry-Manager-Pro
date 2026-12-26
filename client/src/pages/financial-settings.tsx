import { useState } from "react";
import { Check, CalendarDays } from "lucide-react";
import { kinds, planInput, classify, roundMoney, type Settings, type FinancialPlan } from "@shared/financial-plan";
import { useInventoryLabels, type Text } from "./inventory-model";

export function costLabels(l: Text["l"]) {
  return [
    l("Loyer", "Rent", "Renda"),
    l("Salaires fixes", "Fixed salaries", "Salários fixos"),
    l("Contrats et entretien", "Contracts and maintenance", "Contratos e manutenção"),
    l("Autres charges fixes", "Other fixed costs", "Outros custos fixos"),
    l("Variable", "Variable", "Variável"),
    l("Hors calcul", "Excluded", "Excluído"),
  ];
}
export function PlanForm({
  plan,
  threshold,
  busy,
  cancel,
  save,
}: {
  plan: FinancialPlan;
  threshold: boolean;
  busy: boolean;
  cancel: () => void;
  save: (settings: Settings) => Promise<void>;
}) {
  const { l, money, currency, lang } = useInventoryLabels();
  const s = plan.settings;
  const [open, setOpen] = useState(s.open);
  const [error, setError] = useState("");
  const [rules, setRules] = useState(s.rules);
  const [fixed, setFixed] = useState((s.costs?.fixed ?? [0, 0, 0, 0]).map(String));
  const [rate, setRate] = useState(s.costs?.variable.toString() ?? "");
  const [confirmed, confirm] = useState(false);
  const labels = costLabels(l);
  const groups = classify(plan.categories, rules);
  const fmtDay = (d: number) =>
    new Date(Date.UTC(+plan.month.slice(0, 4), +plan.month.slice(5) - 1, d)).toLocaleDateString(lang, {
      weekday: "short",
      day: "numeric",
      timeZone: "UTC",
    });
  const invalid = l(
    "Vérifiez les montants et le calendrier.",
    "Check amounts and calendar.",
    "Verifique os montantes e o calendário.",
  );
  const canImport =
    plan.categories.length > 0 && !groups.unclassified.length && groups.fixed.every((n) => n >= 0 && n <= 999999999);
  const percent =
    plan.activity.sales > 0 && !plan.activity.incomplete
      ? roundMoney((groups.variable / plan.activity.sales) * 100)
      : null;
  return (
    <form
      className="mw-stack"
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy) return;
        const form = new FormData(e.currentTarget);
        const amount = (k: string) => (form.get(k) === "" ? null : Number(form.get(k)));
        const settings = threshold
          ? { ...s, rules, costs: { fixed: fixed.map(Number), variable: Number(rate) } }
          : { ...s, sales: amount("sales"), receipts: amount("receipts"), open: [...open].sort((a, b) => a - b) };
        const result = planInput.safeParse({ site: plan.site, month: plan.month, revision: plan.revision, settings });
        if (!result.success) {
          setError(invalid);
          return;
        }
        setError("");
        try {
          await save(result.data.settings);
        } catch (e) {
          setError(e instanceof Error ? e.message : invalid);
        }
      }}
    >
      <fieldset disabled={busy} className="mw-stack">
        {!threshold ? (
          <>
            <section className="mw-panel mw-stack">
              <h3>
                {l("Objectifs mensuels", "Monthly goals", "Metas mensais")} · {currency}
              </h3>
              <div className="mw-pair">
                {(["sales", "receipts"] as const).map((k, i) => (
                  <label key={k}>
                    {i
                      ? l("Encaissements visés", "Target receipts", "Meta de recebimentos")
                      : l("Ventes nettes visées", "Target net sales", "Meta de vendas líquidas")}
                    <input
                      name={k}
                      type="number"
                      inputMode="decimal"
                      min="0.01"
                      max="999999999"
                      step="0.01"
                      placeholder="—"
                      defaultValue={s[k] ?? ""}
                    />
                  </label>
                ))}
              </div>
              <small>
                {l(
                  "Un champ vide désactive la cible correspondante pour ce mois.",
                  "Leave a field empty to disable that goal for the month.",
                  "Deixe em branco para desativar a meta do mês.",
                )}
              </small>
            </section>
            <section className="mw-panel mw-stack">
              <h3 className="mw-inline">
                <CalendarDays />
                {l("Jours d’ouverture", "Open days", "Dias de abertura")} · {open.length}
              </h3>
              <p>
                {l(
                  "Sélectionnez les jours travaillés. Le dimanche est exclu par défaut.",
                  "Select working days. Sundays are excluded by default.",
                  "Selecione os dias de trabalho. Domingos excluídos por defeito.",
                )}
              </p>
              <div className="fp-days">
                {plan.activity.days.map(({ day }) => (
                  <button
                    key={day}
                    type="button"
                    aria-pressed={open.includes(day)}
                    onClick={() => setOpen(open.includes(day) ? open.filter((d) => d !== day) : [...open, day])}
                  >
                    {fmtDay(day)}
                  </button>
                ))}
              </div>
              {!open.length && (
                <p role="alert">
                  {l("Sélectionnez au moins un jour.", "Select at least one day.", "Selecione pelo menos um dia.")}
                </p>
              )}
            </section>
          </>
        ) : (
          <>
            <section className="mw-panel mw-stack">
              <h3>
                {l("Budget fixe du mois", "Monthly fixed budget", "Orçamento fixo mensal")} · {currency}
              </h3>
              <div className="mw-pair">
                {fixed.map((v, i) => (
                  <label key={i}>
                    {labels[i]}
                    <input
                      type="number"
                      required
                      min="0"
                      max="999999999"
                      step="0.01"
                      inputMode="decimal"
                      name={"fixed" + i}
                      value={v}
                      onChange={(e) => {
                        setFixed(fixed.map((x, j) => (i === j ? e.target.value : x)));
                        confirm(false);
                      }}
                    />
                  </label>
                ))}
              </div>
              <label>
                {l(
                  "Coûts variables en % des ventes",
                  "Variable costs as % of sales",
                  "Custos variáveis em % das vendas",
                )}
                <input
                  name="rate"
                  required
                  value={rate}
                  type="number"
                  min="0"
                  max="100"
                  step="0.01"
                  inputMode="decimal"
                  onChange={(e) => {
                    setRate(e.target.value);
                    confirm(false);
                  }}
                />
              </label>
              <small>
                {l(
                  "Incluez les consommables et la part variable de l’eau et de l’énergie une seule fois. Évitez de cumuler achats en stock et consommations des cycles.",
                  "Count supplies and variable utilities once. Avoid adding stock purchases to cycle consumption.",
                  "Inclua consumíveis e energia variável uma vez. Evite somar compras e consumos.",
                )}
              </small>
            </section>
            {plan.categories.length > 0 && (
              <section className="mw-panel mw-stack">
                <h3>
                  {l("Classer les dépenses du mois", "Classify monthly expenses", "Classificar despesas mensais")}
                </h3>
                <p>
                  {l(
                    "Classement facultatif par catégorie pour préparer le budget. Les dépenses d’investissement déjà rattachées sont exclues. Pour une catégorie mixte, choisissez « Hors calcul » et répartissez les coûts manuellement.",
                    "Optional budget aid. Linked start-up costs are excluded. Exclude mixed categories and split their costs manually.",
                    "Classificação opcional. Investimentos associados excluídos. Exclua categorias mistas e distribua manualmente.",
                  )}
                </p>
                {plan.categories.map(({ category, amount }) => (
                  <label key={category} className="fp-category">
                    <span>
                      {category || "—"} · {money(amount)}
                    </span>
                    <select
                      value={rules.find((r) => r.category === category)?.kind ?? ""}
                      onChange={(e) => {
                        const next = rules.filter((r) => r.category !== category);
                        const kind = kinds.find((k) => k === e.target.value);
                        if (kind) next.push({ category, kind });
                        setRules(next);
                        confirm(false);
                      }}
                    >
                      <option value="">{l("À classer", "Unclassified", "Por classificar")}</option>
                      {kinds.map((k, i) => (
                        <option key={k} value={k}>
                          {labels[i]}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
                <div className="fp-aid">
                  <b>
                    {l("Fixes", "Fixed", "Fixos")} · {money(groups.fixed.reduce((a, b) => a + b, 0))}
                  </b>
                  <p>
                    {labels[4]} · {money(groups.variable)} {percent !== null && "(" + percent + " %)"}
                  </p>
                  <p>
                    {labels[5]} · {money(groups.excluded)}
                  </p>
                  {groups.unclassified.length > 0 ? (
                    <small>
                      {l(
                        "Catégories à classer pour reprendre les montants",
                        "Categories left to classify before importing",
                        "Categorias por classificar para importar",
                      )}{" "}
                      · {groups.unclassified.length}
                    </small>
                  ) : (
                    <div className="mw-inline">
                      <button
                        type="button"
                        disabled={!canImport}
                        onClick={() => {
                          setFixed(groups.fixed.map(String));
                          confirm(false);
                        }}
                      >
                        {l("Reprendre les charges fixes", "Use fixed costs", "Usar custos fixos")}
                      </button>
                      <button
                        type="button"
                        disabled={!canImport || percent === null || percent > 100 || percent < 0}
                        onClick={() => {
                          setRate(String(percent));
                          confirm(false);
                        }}
                      >
                        {l("Reprendre le taux variable", "Use variable rate", "Usar taxa variável")}
                      </button>
                    </div>
                  )}
                  <small>
                    {l(
                      "Les montants constatés peuvent couvrir une partie du mois seulement. Vérifiez les hypothèses avant validation. Le classement ne modifie aucune dépense.",
                      "Recorded amounts may cover only part of the month. Review assumptions. Expenses remain unchanged.",
                      "Os valores podem cobrir apenas parte do mês. Reveja as hipóteses. As despesas ficam inalteradas.",
                    )}
                  </small>
                </div>
              </section>
            )}
            <label className="fp-confirm">
              <input
                name="confirm"
                type="checkbox"
                required
                checked={confirmed}
                onChange={(e) => confirm(e.target.checked)}
              />
              {l(
                "Je valide les charges fixes du mois et le taux variable utilisés pour cette estimation.",
                "I confirm the monthly fixed costs and variable rate used in this estimate.",
                "Confirmo os custos fixos do mês e a taxa variável usados nesta estimativa.",
              )}
            </label>
          </>
        )}
        <div className="mw-inline">
          <button type="button" onClick={cancel}>
            {l("Annuler", "Cancel", "Cancelar")}
          </button>
          <button type="submit" className="mw-cta" disabled={!threshold && !open.length}>
            <Check />
            {l("Enregistrer", "Save", "Guardar")}
          </button>
        </div>
        {error && <p role="alert">{error}</p>}
      </fieldset>
    </form>
  );
}

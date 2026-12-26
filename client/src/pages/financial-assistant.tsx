import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  ClipboardList,
  Sparkles,
  TrendingUp,
  Undo2,
} from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { apiRequest } from "@/lib/queryClient";
import { financialRefresh } from "@/lib/financial-queries";
import { financialAdvice, type Advice, type Destination } from "@shared/financial-advice";
import type { FinancialPlan } from "@shared/financial-plan";
import type { useForecast } from "./financial-forecast";
import { useInventoryLabels } from "./inventory-model";

type Model = ReturnType<typeof useForecast>;
type Seen = Record<string, string>;
type Internal = "sales" | "receipts" | "threshold" | "forecast";

async function fingerprint(input: string) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return Array.from(new Uint8Array(hash), (v) => v.toString(16).padStart(2, "0")).join("");
}

export function useAssistant(plan: FinancialPlan, model: Model) {
  const { user, userRole } = useAuth();
  const { l, money, number } = useInventoryLabels();
  const client = useQueryClient();
  const path = "/api/reports/financial-plan/reviews?site=" + plan.site + "&month=" + plan.month;
  const key = [path, user?.id, userRole];
  const query = useQuery<Seen>({ queryKey: key, gcTime: 0, ...financialRefresh });
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const [temporary, setTemporary] = useState<Seen>({});
  const [digests, setDigests] = useState<Seen>({});
  const [digestError, setDigestError] = useState(false);
  const cards = financialAdvice(plan, {
    result: model.result,
    error: model.error,
    balance: model.balance,
    money,
    number,
    l,
  }).filter((c) => !(model.loading && c.rule === "forecast"));
  const evidence = JSON.stringify(cards.map((c) => c.evidence));
  useEffect(() => {
    let active = true;
    const inputs: string[] = JSON.parse(evidence);
    Promise.all(inputs.map(async (input) => [input, await fingerprint(input)] as const))
      .then((entries) => {
        if (active) {
          setDigests(Object.fromEntries(entries));
          setDigestError(false);
        }
      })
      .catch(() => {
        if (active) setDigestError(true);
      });
    return () => {
      active = false;
    };
  }, [evidence]);
  // Manual hypotheses remain local. Reviewing a simulated loss cannot silence a real one.
  const local = (c: Advice) =>
    model.custom && ["cash", "profit", "forecast", "collections", "salesForecast", "balance"].includes(c.rule);
  const reviewed = (c: Advice) =>
    local(c) ? temporary[c.rule] === c.evidence : !!digests[c.evidence] && query.data?.[c.rule] === digests[c.evidence];
  const disabled = (c: Advice) => pending || (!local(c) && (!digests[c.evidence] || !query.data || query.isError));
  const toggle = async (c: Advice) => {
    if (disabled(c)) return;
    const next = !reviewed(c);
    if (local(c)) {
      setTemporary({ ...temporary, [c.rule]: next ? c.evidence : "" });
      return;
    }
    setFailed(false);
    setPending(true);
    try {
      await client.cancelQueries({ queryKey: key });
      const response = await apiRequest("POST", path, {
        rule: c.rule,
        fingerprint: digests[c.evidence],
        reviewed: next,
      });
      const updated: Seen = await response.json();
      client.setQueryData(key, updated);
    } catch {
      setFailed(true);
    } finally {
      setPending(false);
    }
  };
  const open = cards.filter((c) => !reviewed(c));
  return {
    cards,
    open,
    reviewed,
    disabled,
    toggle,
    local,
    failed,
    unavailable: query.isError || digestError,
    retry: () => query.refetch(),
    count: open.length,
  };
}

export function Assistant({
  plan,
  model,
  inbox,
  navigate,
}: {
  plan: FinancialPlan;
  model: Model;
  inbox: ReturnType<typeof useAssistant>;
  navigate: (v: Internal) => void;
}) {
  const { l, money } = useInventoryLabels();
  const [, go] = useLocation();
  const [history, setHistory] = useState(false);
  const { cards, open, reviewed, toggle, disabled } = inbox;
  const shown = history ? cards.filter(reviewed) : open;
  const levels = {
    urgent: [AlertTriangle, l("Prioritaire", "Priority", "Prioritário")],
    attention: [TrendingUp, l("À surveiller", "Watch", "A acompanhar")],
    setup: [ClipboardList, l("À compléter", "Missing inputs", "A completar")],
    good: [CheckCircle2, l("En bonne voie", "On track", "No bom caminho")],
  } as const;
  const labels: Record<Destination, string> = {
    sales: l("Voir les ventes", "View sales", "Ver vendas"),
    receipts: l("Voir les encaissements", "View receipts", "Ver recebimentos"),
    threshold: l("Examiner le seuil", "Review break-even", "Ver limiar"),
    forecast: model.closed
      ? l("Voir le bilan", "View monthly results", "Ver resumo mensal")
      : l("Tester un scénario", "Test a scenario", "Testar um cenário"),
    loss: l("Voir les pertes", "View losses", "Ver perdas"),
    pending: l("Voir les marges", "View margins", "Ver margens"),
    treasury: l("Voir la trésorerie", "View treasury", "Ver tesouraria"),
    allocation: l("Voir les mouvements", "View transactions", "Ver movimentos"),
    energy: l("Comparer les dépenses", "Compare expenses", "Comparar despesas"),
  };
  const follow = (c: Advice) => {
    const d = c.destination;
    if (c.rule === "pending") return go("/orders?status=cancellation_requested");
    if (d === "pending" || d === "loss")
      return go("/pilotage?view=margins&month=" + plan.month + (c.rule === "provisional" ? "" : "&filter=" + d));
    if (d === "treasury" || d === "allocation")
      return go("/pilotage?view=treasury" + (d === "allocation" ? "&section=movements&filter=unallocated" : ""));
    if (d !== "energy") navigate(d);
  };
  const urgent = open.filter((c) => c.priority === "urgent").length;
  return (
    <section className="mw-stack fa" data-testid="financial-assistant">
      <header className="mw-panel fa-header mw-row">
        <div>
          <h3 className="mw-inline">
            <Sparkles />
            {l("Assistant financier", "Financial assistant", "Assistente financeiro")}
          </h3>
          <p>
            {model.custom
              ? l(
                  "Simulation en cours. Les hypothèses restent sur cet appareil.",
                  "Active simulation. Assumptions stay on this device.",
                  "Simulação ativa. As hipóteses ficam neste dispositivo.",
                )
              : l(
                  "Analyse du mois selon les données de cette agence.",
                  "Monthly analysis based on this branch’s data.",
                  "Análise mensal dos dados desta agência.",
                )}
          </p>
        </div>
        {urgent > 0 && (
          <b className="fa-urgent">
            {l("Priorités", "Priorities", "Prioridades")} · {urgent}
          </b>
        )}
      </header>
      <div className="mw-row fp-head">
        <div className="mw-tabs">
          <button aria-pressed={!history} onClick={() => setHistory(false)}>
            {l("À traiter", "To review", "Por tratar")} · {open.length}
          </button>
          <button aria-pressed={history} onClick={() => setHistory(true)}>
            {l("Examinés", "Reviewed", "Revistos")} · {cards.length - open.length}
          </button>
        </div>
        <details className="fp-aid fa-rules">
          <summary>{l("Règles de détection", "Detection rules", "Regras de deteção")}</summary>
          <ul>
            <li>
              {l(
                "Objectifs comparés au cumul attendu selon les jours ouverts.",
                "Goals compared to expected totals for open days.",
                "Metas comparadas com o acumulado dos dias abertos.",
              )}
            </li>
            <li>
              {l(
                "Seuil calculé à partir des charges fixes et du taux variable validés.",
                "Break-even uses approved fixed costs and variable rate.",
                "O limiar usa os custos fixos e a taxa variável validados.",
              )}
            </li>
            <li>
              {l(
                "Électricité en hausse de plus de 5 % sur les mêmes jours du mois précédent.",
                "Electricity up more than 5% over the same days last month.",
                "Eletricidade aumentou mais de 5% nos mesmos dias do mês anterior.",
              )}
            </li>
            <li>
              {l(
                "Pertes par commande, résultat ou solde prévisionnel négatif. Les estimations restent distinctes des marges réelles.",
                "Order losses, negative profit or cash. Estimates are separate from actual margins.",
                "Perdas por pedido, resultado ou saldo negativo. Estimativas separadas das margens reais.",
              )}
            </li>
            <li>
              {l(
                "Actualisation chaque minute pendant la consultation. Un changement des chiffres concernés réactive le conseil.",
                "Refreshes every minute while open. Changed figures reopen the advice.",
                "Atualização a cada minuto durante a consulta. Novos valores reabrem o conselho.",
              )}
            </li>
          </ul>
        </details>
      </div>
      {inbox.unavailable && (
        <div className="mw-panel" role="alert">
          {l(
            "Le suivi personnel est indisponible. Les conseils restent consultables.",
            "Personal tracking unavailable. Advice remains visible.",
            "Acompanhamento pessoal indisponível. Conselhos disponíveis.",
          )}
          <button onClick={inbox.retry}>{l("Réessayer", "Retry", "Tentar novamente")}</button>
        </div>
      )}
      {inbox.failed && (
        <p role="alert">
          {l(
            "Impossible de mettre à jour le suivi. Réessayez.",
            "Could not update review. Try again.",
            "Não foi possível guardar. Tente novamente.",
          )}
        </p>
      )}
      {!shown.length && (
        <p className="mw-panel">
          {history
            ? l("Aucun conseil examiné.", "No reviewed advice.", "Nenhum conselho revisto.")
            : l("Aucun autre conseil à examiner.", "Nothing else to review.", "Nenhum outro conselho por rever.")}
        </p>
      )}
      {shown.map((c) => {
        const [Icon, label] = levels[c.priority];
        return (
          <article key={c.rule} data-testid={"advice-" + c.rule} className={"mw-panel fa-card fa-" + c.priority}>
            <span className="fa-icon">
              <Icon />
            </span>
            <div className="fa-copy">
              <b>
                {label}
                {inbox.local(c) ? " · " + l("Simulation", "Simulation", "Simulação") : ""}
              </b>
              <h3>{c.title}</h3>
              <p>{c.text}</p>
            </div>
            <div className="fa-actions">
              {c.destination === "energy" && plan.energy ? (
                <details className="fp-aid">
                  <summary>{labels.energy}</summary>
                  <p>
                    {l("Mois précédent", "Previous month", "Mês anterior")} · {money(plan.energy.previous)}
                  </p>
                  <p>
                    {plan.month} · {money(plan.energy.current)}
                  </p>
                  <b>
                    {l("Écart", "Difference", "Diferença")} · +{money(plan.energy.current - plan.energy.previous)}
                  </b>
                </details>
              ) : (
                <button className="mw-light" onClick={() => follow(c)}>
                  {c.rule === "pending"
                    ? l("Voir les demandes", "Review requests", "Ver pedidos")
                    : labels[c.destination]}
                  <ArrowRight />
                </button>
              )}
              <button disabled={disabled(c)} onClick={() => toggle(c)}>
                {history ? (
                  <>
                    <Undo2 />
                    {l("Rouvrir", "Reopen", "Reabrir")}
                  </>
                ) : (
                  <>
                    <Check />
                    {l("Marquer comme examiné", "Mark as reviewed", "Marcar como revisto")}
                  </>
                )}
              </button>
            </div>
          </article>
        );
      })}
      <small>
        {l(
          "Suivi personnel. Aucun message envoyé, aucun tarif ni mouvement modifié automatiquement.",
          "Personal tracking. No messages sent or automatic changes to prices or transactions.",
          "Acompanhamento pessoal. Sem mensagens nem alterações automáticas de preços ou movimentos.",
        )}
      </small>
    </section>
  );
}

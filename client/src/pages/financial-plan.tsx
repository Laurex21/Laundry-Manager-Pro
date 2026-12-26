import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  CalendarDays,
  Pencil,
  Scale,
  Target,
  RefreshCw,
  Sparkles,
  TrendingUp,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { financialRefresh } from "@/lib/financial-queries";
import { apiRequest } from "@/lib/queryClient";
import { ApiResponseError } from "@/lib/access-feedback";
import { type FinancialPlan, type Settings } from "@shared/financial-plan";
import { useInventoryLabels } from "./inventory-model";
import { Goals, Threshold } from "./financial-results";
import { Assistant, useAssistant } from "./financial-assistant";
import { Forecast, useForecast } from "./financial-forecast";
import { PlanForm } from "./financial-settings";
import "./production-margins.css";
import "./margin-workspace.css";
import "./financial-plan.css";

type View = "goals" | "threshold" | "forecast" | "assistant";
const endpoint = "/api/reports/financial-plan";
export default function Planning({ site }: { site: { id: number; name: string } | null }) {
  const { user, userRole } = useAuth();
  const { l } = useInventoryLabels();
  const [month, select] = useState("");
  const [view, setView] = useState<View>("goals");
  const [basis, setBasis] = useState<"sales" | "receipts">("sales");
  const [editing, edit] = useState<FinancialPlan | null>(null);
  const path = endpoint + (month ? "?month=" + month : "");
  const query = useQuery<FinancialPlan>({
    queryKey: [path, site?.id, user?.id, userRole],
    enabled: !!site,
    gcTime: 0,
    ...financialRefresh,
    refetchInterval: editing ? false : financialRefresh.refetchInterval,
  });
  const report = query.data;
  if (!site)
    return (
      <div className="pm">
        <p className="mw-panel">
          {l(
            "Choisissez une agence pour consulter ses objectifs.",
            "Choose a branch to see its goals.",
            "Selecione uma agência para ver as metas.",
          )}
        </p>
      </div>
    );
  if (query.isError || (report && report.site !== site.id))
    return (
      <div className="pm">
        <section className="mw-panel" role="alert">
          {l(
            "Objectifs indisponibles pour cette agence.",
            "Branch goals unavailable.",
            "Metas indisponíveis para esta agência.",
          )}
          <button onClick={() => query.refetch()}>
            <RefreshCw />
            {l("Réessayer", "Retry", "Tentar novamente")}
          </button>
        </section>
      </div>
    );
  if (!report) return <p role="status">{l("Chargement des objectifs…", "Loading goals…", "A carregar metas…")}</p>;
  return (
    <MonthlyPlan
      key={report.month}
      {...{ site, report, editing, edit, view, setView, basis, setBasis, select, refresh: query.refetch }}
    />
  );
}
function MonthlyPlan({
  site,
  report,
  editing,
  edit,
  view,
  setView,
  basis,
  setBasis,
  select,
  refresh,
}: {
  site: { id: number; name: string };
  report: FinancialPlan;
  editing: FinancialPlan | null;
  edit: (plan: FinancialPlan | null) => void;
  view: View;
  setView: (view: View) => void;
  basis: "sales" | "receipts";
  setBasis: (b: "sales" | "receipts") => void;
  select: (m: string) => void;
  refresh: () => Promise<unknown>;
}) {
  const { l } = useInventoryLabels();
  const [busy, setBusy] = useState(false);
  const [message, notify] = useState("");
  const top = useRef<HTMLDivElement>(null);
  const p = editing ?? report;
  const threshold = view === "threshold";
  const model = useForecast(report);
  const assistant = useAssistant(report, model);
  const navigate = (v: View) => {
    setView(v);
    notify("");
    requestAnimationFrame(() => top.current?.scrollIntoView({ block: "start" }));
  };
  const tabs = [
    ["goals", Target, l("Objectifs", "Goals", "Metas")],
    ["threshold", Scale, l("Seuil de rentabilité", "Break-even point", "Ponto de equilíbrio")],
    ["forecast", TrendingUp, l("Prévisions", "Forecasts", "Previsões")],
    ["assistant", Sparkles, l("Assistant", "Assistant", "Assistente")],
  ] as const;
  const changeMonth = (m: string) => {
    if (/^20\d\d-(0[1-9]|1[0-2])$/.test(m)) {
      select(m);
      notify("");
    }
  };
  const shift = (delta: number) =>
    new Date(Date.UTC(+p.month.slice(0, 4), +p.month.slice(5) - 1 + delta, 1)).toISOString().slice(0, 7);
  async function save(settings: Settings) {
    if (!editing || busy) return;
    setBusy(true);
    try {
      await apiRequest("POST", endpoint, { site: p.site, month: p.month, revision: p.revision, settings });
      await refresh();
      edit(null);
      if ((top.current?.getBoundingClientRect().top ?? 0) < 0) top.current?.scrollIntoView({ block: "start" });
      notify(
        l(
          "Réglages enregistrés pour cette agence.",
          "Branch settings saved.",
          "Definições guardadas para esta agência.",
        ),
      );
    } catch (err) {
      if (err instanceof ApiResponseError && err.status === 409) {
        await refresh();
        throw new Error(
          l(
            "Les réglages ont changé. Annulez pour consulter la nouvelle version avant de réessayer.",
            "Settings changed. Cancel to review the latest version before retrying.",
            "Definições alteradas. Cancele e consulte a versão atual antes de tentar novamente.",
          ),
        );
      }
      throw new Error(
        l(
          "Échec de l’enregistrement. Vérifiez votre connexion et vos droits.",
          "Save failed. Check connection and permissions.",
          "Falha ao guardar. Verifique a ligação e as permissões.",
        ),
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div ref={top} className="pm fp scroll-mt-24" data-testid="financial-plan">
      <div className="mw-row fp-head">
        <div>
          <h2>{l("Objectifs et prévisions", "Goals and forecasts", "Metas e previsões")}</h2>
          <small>
            {site.name} ·{" "}
            {p.canEdit
              ? l("Pilotage mensuel", "Monthly planning", "Planeamento mensal")
              : l("Consultation", "Read only", "Só leitura")}
          </small>
        </div>
        <div className="fp-period">
          <button
            aria-label={l("Mois précédent", "Previous month", "Mês anterior")}
            disabled={!!editing || p.month === "2000-01"}
            onClick={() => changeMonth(shift(-1))}
          >
            <ChevronLeft />
          </button>
          <input
            type="month"
            min="2000-01"
            max="2099-12"
            value={p.month}
            aria-label={l("Mois", "Month", "Mês")}
            disabled={!!editing}
            onChange={(e) => changeMonth(e.target.value)}
          />
          <button
            aria-label={l("Mois suivant", "Next month", "Próximo mês")}
            disabled={!!editing || p.month === "2099-12"}
            onClick={() => changeMonth(shift(1))}
          >
            <ChevronRight />
          </button>
        </div>
      </div>
      <div className="mw-tabs fp-nav">
        {tabs.map(([key, Icon, label]) => (
          <button
            key={key}
            disabled={!!editing}
            aria-pressed={view === key}
            onClick={() => {
              setView(key);
              notify("");
            }}
          >
            <Icon />
            {label}
            {key === "assistant" && assistant.count > 0 && (
              <span aria-hidden="true" className="fp-count">
                {assistant.count}
              </span>
            )}
          </button>
        ))}
      </div>
      {message && (
        <p className="mw-tag" role="status">
          {message}
        </p>
      )}
      {editing && report.canEdit ? (
        <PlanForm plan={editing} threshold={threshold} busy={busy} cancel={() => edit(null)} save={save} />
      ) : view === "forecast" ? (
        <Forecast plan={report} model={model} onNavigate={navigate} />
      ) : view === "assistant" ? (
        <Assistant
          plan={report}
          model={model}
          inbox={assistant}
          navigate={(v) => {
            if (v === "sales" || v === "receipts") {
              setBasis(v);
              navigate("goals");
            } else navigate(v);
          }}
        />
      ) : (
        <>
          <div className="mw-row fp-head">
            {threshold ? (
              <b className="mw-inline">
                <CalendarDays />
                {l("Charges mensuelles", "Monthly costs", "Custos mensais")}
              </b>
            ) : (
              <div className="mw-tabs">
                {(["sales", "receipts"] as const).map((key, i) => (
                  <button key={key} aria-pressed={basis === key} onClick={() => setBasis(key)}>
                    {i
                      ? l("Encaissements", "Receipts", "Recebimentos")
                      : l("Ventes nettes", "Net sales", "Vendas líquidas")}
                  </button>
                ))}
              </div>
            )}
            {report.canEdit && (
              <button
                data-testid="plan-edit"
                className="mw-cta"
                onClick={() => {
                  edit(report);
                  notify("");
                }}
              >
                <Pencil />
                {threshold
                  ? l("Ajuster les coûts", "Adjust costs", "Ajustar custos")
                  : l("Fixer les objectifs", "Set goals", "Definir metas")}
              </button>
            )}
          </div>
          {threshold ? <Threshold plan={report} /> : <Goals plan={report} basis={basis} />}
        </>
      )}
    </div>
  );
}

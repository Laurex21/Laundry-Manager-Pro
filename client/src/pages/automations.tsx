import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import { useTranslation } from "react-i18next";
import {
  BellRing,
  Workflow,
  MessageCircle,
  TriangleAlert,
  ChevronRight,
  ArrowRight,
  Plus,
  BookOpen,
  Check,
  LockKeyhole,
  History,
  LayoutGrid,
  CirclePlus,
  Settings2,
  Clock3,
  Phone,
  RefreshCw,
  Search,
  Pause,
  X,
  ArrowUpRight,
} from "lucide-react";
import {
  models,
  newRule,
  model,
  ruleDelay,
  type Rule,
  type Run,
  type RunState,
  type AutomationPage,
  type RuleKind,
} from "@shared/automations";
import { useAuth } from "@/hooks/use-auth";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { localDay, reminderInstant } from "@/lib/customer-relations";
import { notificationUrl } from "@/hooks/use-notifications";
import { Dialog, DialogTitle, DialogContent, DialogHeader, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Mode, RuleWizard, SymbolIcon } from "@/components/automation-rule";
import { Preview } from "./notifications";
import "./automations.css";

const states: Record<RunState, [string, string]> = {
  pending: ["À valider", "violet"],
  blocked: ["Bloqué", "amber"],
  handled: ["Traité", "teal"],
  deferred: ["Reporté", "blue"],
  task: ["À traiter", "blue"],
  internal: ["Exécutée", "teal"],
  error: ["Échec", "red"],
  expired: ["Terminé", "gray"],
};
const tabs = ["Vue d’ensemble", "Bibliothèque", "Créer une règle", "Historique"];
const nav = [LayoutGrid, BookOpen, CirclePlus, History];
const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
function stamp(time: string, zone: string) {
  return new Date(time).toLocaleString("fr-FR", {
    timeZone: zone,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}
function BackgroundCheck({ health, zone }: { health: NonNullable<AutomationPage["background"]>; zone: string }) {
  const labels = {
    ok: "Suivi en arrière-plan actif",
    waiting: "En attente du premier contrôle en arrière-plan",
    late: "Contrôle en arrière-plan en retard",
    failed: "Dernier contrôle en arrière-plan en échec",
    paused: "Contrôles en arrière-plan suspendus",
    inactive: "Contrôles inactifs pour cette agence",
    unavailable: "État du suivi en arrière-plan indisponible",
  };
  const healthy = health.status === "ok";
  return (
    <div className="background-check" role="status" data-testid="automation-health">
      <span className={healthy ? "teal" : health.status === "waiting" ? "gray" : "amber"}>
        {healthy ? <Check size={16} /> : health.status === "waiting" ? <History size={16} /> : <TriangleAlert size={16} />}
        {labels[health.status]}
      </span>
      {health.lastSuccess && <span>Dernier succès le {stamp(health.lastSuccess, zone)} ({zone})</span>}
      <span>WhatsApp reste soumis à votre validation.</span>
    </div>
  );
}
function status(s: RunState) {
  return <span className={"tag " + states[s][1]}>{states[s][0]}</span>;
}
function issue(r: Run) {
  return r.state === "error" || r.state === "blocked";
}

export default function Automations() {
  const { user, currentSite, allSites, userRole } = useAuth();
  const site = currentSite ?? (allSites.length === 1 ? allSites[0] : null);
  if (!user || !site) return <p className="p-6">Sélectionnez une agence pour accéder aux automatisations.</p>;
  const scope = JSON.stringify([
    site.id,
    user.id,
    userRole,
    user.accessProfile,
    user.saas?.plan,
    user.planSlug,
  ]);
  return <Workspace key={scope} site={site.id} name={site.name} scope={scope} />;
}
function Workspace({ site, name, scope }: { site: number; name: string; scope: string }) {
  const qc = useQueryClient(),
    { toast } = useToast(),
    { i18n } = useTranslation();
  const api = "/api/automations?site=" + site;
  const [page, setPage] = useState(0),
    [draft, setDraft] = useState<Rule>(),
    [toggle, setToggle] = useState<Rule>(),
    [selected, setSelected] = useState<string>(),
    [onlyActive, setOnlyActive] = useState(false);
  const [category, setCategory] = useState("all"),
    [q, setQ] = useState(""),
    [kind, setKind] = useState("all"),
    [filter, setFilter] = useState("all");
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [later, setLater] = useState(false),
    [date, setDate] = useState(""),
    [hour, setHour] = useState("10:30");
  const query = useQuery<AutomationPage>({
    queryKey: ["/api/automations", scope],
    queryFn: async () => {
      const data = await (await apiRequest("GET", api)).json();
      if (data?.siteId !== site || !Array.isArray(data.rules)) throw Error("Site");
      return data;
    },
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
    refetchInterval: 30000,
  });
  if (query.isLoading)
    return (
      <p role="status" className="p-6">
        Chargement des automatisations…
      </p>
    );
  if (query.isError || !query.data || query.data.unavailable)
    return (
      <div className="space-y-4 p-6" role="alert">
        <p>
          {query.data?.unavailable
            ? "Les automatisations nécessitent la mise à jour de la base. Vos notifications restent accessibles."
            : "Impossible de charger les automatisations. Vérifiez votre connexion et vos droits."}
        </p>
        <Button onClick={() => query.refetch()}>Réessayer</Button>{" "}
        <Link href="/notifications">Notifications</Link>
      </div>
    );
  const data = query.data,
    { rules, runs, canEdit } = data;
  const catalogue = models.filter((m) => data.allowed.includes(m.kind));
  const rule = (k: RuleKind) => rules.find((r) => r.kind === k);
  const live = rules.filter((r) => r.active).length;
  const pending = runs.filter((x) => x.state === "pending").length,
    problems = runs.filter(issue).length;
  const entry = runs.find((x) => x.key === selected),
    item = entry?.item;
  const pageNo = page === 2 && (!canEdit || !draft || !data.allowed.includes(draft.kind)) ? 0 : page;
  const title = [
    "Automatisations",
    "Bibliothèque de règles",
    draft && rule(draft.kind) ? "Modifier une règle" : "Créer une règle",
    "Historique des exécutions",
  ][pageNo];
  const visibleRuns = runs.filter(
    (r) =>
      (kind === "all" || kind === r.kind) &&
      (filter === "all" ||
        (filter === "issues"
          ? issue(r)
          : filter === "today"
            ? stamp(r.time, data.zone).slice(0, 10) ===
              stamp(new Date().toISOString(), data.zone).slice(0, 10)
            : r.state === filter)),
  );
  const visibleModels = catalogue.filter(
    (m) =>
      (category === "all" || m.category === category) &&
      norm([m.name, m.event, m.category].join(" ")).includes(norm(q)),
  );
  function close() {
    setToggle(undefined);
    setSelected(undefined);
    setError("");
    setLater(false);
  }
  function navigate(i: number) {
    close();
    setPage(i);
    setFilter("all");
    setKind("all");
    setOnlyActive(false);
    window.scrollTo(0, 0);
  }
  function edit(k?: RuleKind) {
    const chosen =
      k ??
      catalogue.find((m) => m.kind === "review" && !rule(m.kind))?.kind ??
      catalogue.find((m) => !rule(m.kind))?.kind ??
      catalogue[0]?.kind;
    if (!canEdit || !chosen) return;
    setDraft(rule(chosen) ?? newRule(chosen));
    navigate(2);
  }
  function history(f = "all", k = "all") {
    navigate(3);
    setFilter(f);
    setKind(k);
  }
  const refresh = () =>
    Promise.all(
      ["/api/automations", "/api/notifications"].map((key) => qc.invalidateQueries({ queryKey: [key] })),
    );
  async function save(r: Rule) {
    if (!canEdit || busy) return;
    setBusy(true);
    setError("");
    try {
      await apiRequest("PUT", api, r);
      await refresh();
      navigate(0);
      setDraft(undefined);
      toast({ title: r.active ? "Règle active" : "Règle en pause", description: r.name + " · " + name });
    } catch {
      setError("Enregistrement impossible. Vérifiez vos droits et rouvrez la règle si elle a été modifiée.");
      await query.refetch();
    } finally {
      setBusy(false);
    }
  }
  async function action(a: "defer" | "restore" | "handle") {
    if (!item?.canManage || busy) return;
    const time = a === "defer" ? reminderInstant(date, hour) : null;
    if (a === "defer" && (!date || !hour || !time || Date.parse(time) <= Date.now())) {
      setError("Choisissez une heure à venir.");
      return;
    }
    setBusy(true);
    try {
      await apiRequest("POST", notificationUrl(site), {
        action: a,
        key: item.key,
        revision: item.revision ?? 0,
        until: time ? new Date(time).toISOString() : undefined,
      });
      close();
      await refresh();
      toast({ title: "Notification mise à jour pour l’agence" });
    } catch {
      setError("L’alerte ou vos droits ont changé. Actualisez la liste.");
      await query.refetch();
    } finally {
      setBusy(false);
    }
  }
  const metrics = [
    {
      icon: Workflow,
      c: "violet",
      label: "Règles actives",
      count: live,
      go: () => setOnlyActive(!onlyActive),
    },
    { icon: BellRing, c: "blue", label: "Exécutions du jour", count: data.today, go: () => history("today") },
    { icon: MessageCircle, c: "teal", label: "À valider", count: pending, go: () => history("pending") },
    { icon: TriangleAlert, c: "amber", label: "À vérifier", count: problems, go: () => history("issues") },
  ];
  return (
    <div className="xp-auto" data-testid="automations">
      <div className="heading">
        <div>
          <h1>{title}</h1>
          <p>
            {name} ·{" "}
            {
              [
                "Suivez les règles et les relances de votre agence.",
                "Choisissez un modèle à adapter à votre pressing.",
                "Définissez le déclencheur, l’action et les conditions.",
                "Consultez les résultats et intervenez si nécessaire.",
              ][pageNo]
            }
          </p>
        </div>
        {pageNo === 2 ? (
          <button className="soft" disabled={busy} onClick={() => navigate(0)}>
            <X size={17} />
            Quitter
          </button>
        ) : canEdit ? (
          <button className="primary" onClick={() => edit()}>
            <Plus />
            Nouvelle règle
          </button>
        ) : (
          <span className="tag gray">
            <LockKeyhole size={14} />
            Consultation
          </span>
        )}
      </div>
      <nav className="tabs" aria-label="Automatisations">
        {nav.map((Icon, i) =>
          i === 2 && !canEdit ? null : (
            <button
              data-testid={"automation-tab-" + i}
              disabled={busy || i === pageNo}
              key={i}
              className={"tab " + (i === pageNo ? "on" : "")}
              aria-current={i === pageNo ? "page" : undefined}
              onClick={() => (i === 2 ? edit() : navigate(i))}
            >
              <Icon size={18} />
              <span className="wide">{tabs[i]}</span>
              <span className="short">{["Aperçu", "Modèles", "Créer", "Historique"][i]}</span>
            </button>
          ),
        )}
      </nav>
      {error && !toggle && !selected && <p role="alert">{error}</p>}
      {pageNo === 0 && (
        <>
          {canEdit && data.background && <BackgroundCheck health={data.background} zone={data.zone} />}
          <section className="stats">
            {metrics.map(({ icon: Icon, c, label, count, go }) => (
              <button className="stat" key={label} onClick={go}>
                <span className={"glyph " + c}>
                  <Icon />
                </span>
                <span>
                  <small>{label}</small>
                  <strong>{count}</strong>
                </span>
                <ChevronRight size={16} />
              </button>
            ))}
          </section>
          <div className="columns">
            <section className="panel">
              <div className="cap">
                <h2>{onlyActive ? "Règles actives" : "Mes règles"}</h2>
                {onlyActive ? (
                  <button className="textbtn" onClick={() => setOnlyActive(false)}>
                    Voir tout
                  </button>
                ) : (
                  <small>
                    {live} actives · {rules.length - live} en pause
                  </small>
                )}
              </div>
              <div className="rule headrow">
                <span>Règle et délai</span>
                <span>Mode</span>
                <span>État</span>
              </div>
              {rules
                .filter((r) => !onlyActive || r.active)
                .map((r) => (
                  <div className="rule" key={r.kind}>
                    <button
                      className="ruleName"
                      onClick={() => (canEdit ? edit(r.kind) : history("all", r.kind))}
                    >
                      <SymbolIcon kind={r.kind} />
                      <span>
                        <b>{r.name}</b>
                        <small>{ruleDelay(r)}</small>
                      </span>
                    </button>
                    <Mode value={r.mode} />
                    <div className="controls">
                      {canEdit ? (
                        <button
                          className="switch"
                          role="switch"
                          aria-label={r.name}
                          aria-checked={r.active}
                          onClick={() => setToggle(r)}
                        >
                          <span />
                        </button>
                      ) : (
                        <span className={"tag " + (r.active ? "teal" : "gray")}>
                          {r.active ? "Active" : "En pause"}
                        </span>
                      )}
                      <button
                        className="plain"
                        aria-label={"Détails · " + r.name}
                        onClick={() => (canEdit ? edit(r.kind) : history("all", r.kind))}
                      >
                        <ChevronRight size={17} />
                      </button>
                    </div>
                  </div>
                ))}
              {!rules.length && <p className="empty">Aucune règle pour vos modules.</p>}
              <button className="explore" onClick={() => navigate(1)}>
                <BookOpen size={18} />
                Explorer la bibliothèque
                <ArrowRight size={16} />
              </button>
            </section>
            <div className="railR">
              <section className="panel feature">
                <div className="scene" aria-hidden="true">
                  <svg viewBox="0 0 300 98">
                    <path
                      d="M12 56Q47 19 90 53T145 51T200 37T286 29"
                      fill="none"
                      stroke="#9989f7"
                      strokeWidth="1.7"
                      strokeDasharray="4 5"
                    />
                    <g transform="translate(93 14) rotate(-9 45 32)">
                      <rect width="91" height="59" rx="15" fill="#7262f8" />
                      <path d="M16 48v25l23-21" fill="#7262f8" />
                      <path
                        d="M18 17h54M18 28h36"
                        stroke="white"
                        strokeWidth="5"
                        strokeLinecap="round"
                        opacity=".95"
                      />
                    </g>
                    <g transform="translate(153 35) rotate(7 40 30)">
                      <rect width="65" height="46" rx="14" fill="#15a880" />
                      <path d="M54 39v16L39 39" fill="#15a880" />
                      <path
                        d="m16 23 8 8 16-18M35 28l4 4 13-17"
                        fill="none"
                        stroke="white"
                        strokeWidth="3.7"
                        strokeLinecap="round"
                      />
                    </g>
                    <path
                      d="M72 14v14M65 21h14M237 64v12M231 70h12"
                      stroke="#9081fa"
                      strokeWidth="3"
                      strokeLinecap="round"
                    />
                  </svg>
                </div>
                <h2>
                  {pending
                    ? pending + " message" + (pending > 1 ? "s" : "") + " à valider"
                    : "Centre de notifications"}
                </h2>
                <p>
                  {pending
                    ? "Relisez les brouillons WhatsApp avant de contacter vos clients."
                    : "Retrouvez les alertes et les tâches de votre agence."}
                </p>
                {pending ? (
                  <button className="primary full" onClick={() => history("pending")}>
                    <MessageCircle size={18} />
                    Vérifier les messages
                  </button>
                ) : (
                  <Link className="primary full" href="/notifications">
                    <BellRing />
                    Voir les notifications
                  </Link>
                )}
              </section>
              <section className="panel watch">
                <div className="cap">
                  <h2>À surveiller</h2>
                  <span className="tag amber">{problems}</span>
                </div>
                {(["blocked", "error"] as const).map((s) => {
                  const n = runs.filter((x) => x.state === s).length;
                  return !n ? null : (
                    <button className="watchrow" key={s} onClick={() => history(s)}>
                      <span className={"glyph " + (s === "blocked" ? "amber" : "red")}>
                        {s === "blocked" ? <Phone /> : <TriangleAlert />}
                      </span>
                      <span>
                        <b>{s === "blocked" ? "Numéro absent ou invalide" : "Erreur de traitement"}</b>
                        <small>
                          {n} dossier{n > 1 ? "s" : ""}
                        </small>
                      </span>
                      <ChevronRight size={16} />
                    </button>
                  );
                })}
                {!problems && <p>Aucune anomalie à vérifier.</p>}
              </section>
            </div>
          </div>
        </>
      )}
      {pageNo === 1 && (
        <>
          <div className="filters">
            <label className="search">
              <Search size={18} />
              <input
                type="search"
                aria-label="Rechercher un modèle"
                placeholder="Rechercher un modèle"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </label>
            <select aria-label="Catégorie" value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="all">Toutes les catégories</option>
              {Array.from(new Set(catalogue.map((m) => m.category))).map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </div>
          <div className="collection">
            {visibleModels.map((m) => {
              const r = rule(m.kind);
              return (
                <article className="panel model" key={m.kind}>
                  <div className="split">
                    <SymbolIcon kind={m.kind} />
                    {r ? (
                      <span className={"tag " + (r.active ? "teal" : "gray")}>
                        {r.active ? <Check size={14} /> : <Pause size={14} />}
                        {r.active ? "Active" : "En pause"}
                      </span>
                    ) : (
                      <span className="tag gray">{m.category}</span>
                    )}
                  </div>
                  <h2>{m.name}</h2>
                  <p>{m.description}</p>
                  <small className="flex">
                    <Clock3 size={16} />
                    {ruleDelay(r ?? newRule(m.kind))}
                  </small>
                  {canEdit ? (
                    <button className={(r ? "soft" : "accent") + " full"} onClick={() => edit(m.kind)}>
                      {r ? <Settings2 size={17} /> : <Plus size={17} />}
                      {r ? "Configurer" : "Utiliser ce modèle"}
                    </button>
                  ) : r ? (
                    <button className="soft full" onClick={() => history("all", r.kind)}>
                      Voir l’historique
                    </button>
                  ) : null}
                </article>
              );
            })}
            {!visibleModels.length && <p>Aucun modèle ne correspond.</p>}
          </div>
        </>
      )}
      {pageNo === 2 && draft && (
        <RuleWizard
          draft={draft}
          setDraft={setDraft}
          data={data}
          busy={busy}
          save={save}
          cancel={() => navigate(0)}
          agency={name}
        />
      )}
      {pageNo === 3 && (
        <section className="panel journal">
          <div className="cap">
            <h2>
              Exécutions <small>· {visibleRuns.length}</small>
            </h2>
            <div className="actions">
              <select value={kind} aria-label="Règle" onChange={(e) => setKind(e.target.value)}>
                <option value="all">Toutes les règles</option>
                {rules.map((r) => (
                  <option value={r.kind} key={r.kind}>
                    {r.name}
                  </option>
                ))}
              </select>
              <select value={filter} aria-label="Résultat" onChange={(e) => setFilter(e.target.value)}>
                <option value="all">Tous les résultats</option>
                <option value="today">Aujourd’hui</option>
                <option value="issues">À vérifier</option>
                {Object.entries(states).map(([k, [s]]) => (
                  <option value={k} key={k}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
          </div>
          {data.truncated && (
            <small className="muted">
              Les dossiers en cours et les 200 dernières exécutions sont affichés.
            </small>
          )}
          <div className="record headrow">
            <span>Date</span>
            <span>Règle et dossier</span>
            <span>Résultat</span>
          </div>
          {visibleRuns.map((x) => (
            <button className="record" key={x.key} onClick={() => setSelected(x.key)}>
              <span className="timestamp">
                {stamp(x.time, data.zone).slice(11).trim()}
                <small>{stamp(x.time, data.zone).slice(0, 5)}</small>
              </span>
              <span className="flex">
                <SymbolIcon kind={x.kind} />
                <span>
                  <b>{x.name}</b>
                  <small>
                    {x.item?.legacyOrderNumber ? "N° " + x.item.legacyOrderNumber + " · " : ""}
                    {x.item?.reference ?? model(x.kind).event}
                  </small>
                </span>
              </span>
              {status(x.state)}
              <ChevronRight size={17} />
            </button>
          ))}
          {!visibleRuns.length && <p className="empty">Aucune exécution dans cette sélection.</p>}
        </section>
      )}
      <Dialog
        open={!!(toggle || selected)}
        onOpenChange={(o) => {
          if (!o && !busy) close();
        }}
      >
        <DialogContent className="max-h-[90dvh] overflow-y-auto max-w-[min(94vw,470px)] grid-cols-1 p-4 sm:p-6 [overflow-wrap:anywhere] [&_button]:whitespace-normal [&_button]:h-auto [&_button]:min-h-10 [&>button.absolute]:min-h-0">
          <DialogHeader>
            <DialogTitle>
              {toggle
                ? toggle.active
                  ? "Mettre en pause ?"
                  : "Réactiver cette règle ?"
                : (entry?.name ?? "Dossier actualisé")}
            </DialogTitle>
            <DialogDescription>
              {toggle
                ? toggle.name + " · " + name
                : entry
                  ? stamp(entry.time, data.zone) + " · " + name
                  : "Cette alerte n’est plus disponible."}
            </DialogDescription>
          </DialogHeader>
          {toggle && canEdit && (
            <>
              <p>
                {toggle.active
                  ? "Les prochains déclenchements seront suspendus dans cette agence. Les brouillons encore valides, l’historique et les rappels manuels seront conservés."
                  : "La règle s’appliquera à nouveau aux dossiers éligibles de cette agence."}
              </p>
              <Button disabled={busy} onClick={() => save({ ...toggle, active: !toggle.active })}>
                {toggle.active ? "Mettre en pause" : "Réactiver"}
              </Button>
            </>
          )}
          {entry && (
            <>
              <div className="xp-auto">
                <div className="split">
                  {status(entry.state)}
                  {entry.state !== "pending" && <Mode value={entry.mode} />}
                </div>
              </div>
              {entry.state === "error" && (
                <>
                  <p>
                    La source était indisponible. La prochaine actualisation vérifiera à nouveau la source.
                  </p>
                  <Button
                    disabled={query.isFetching}
                    onClick={async () => {
                      await refresh();
                      close();
                    }}
                  >
                    <RefreshCw />
                    Vérifier à nouveau
                  </Button>
                </>
              )}
              {entry.state === "expired" && (
                <p>Le dossier n’est plus dans la liste active. Aucun envoi n’est déduit de ce statut.</p>
              )}
              {item && (
                <>
                  <b>
                    {item.legacyOrderNumber ? "N° " + item.legacyOrderNumber + " · " : ""}
                    {item.reference}
                  </b>
                  {item.actor && <p>Demandée par {item.actor}</p>}
                  {entry.state === "deferred" && item.snoozedUntil && (
                    <p>Reporté au {stamp(item.snoozedUntil, data.zone)}</p>
                  )}
                  {entry.state === "blocked" && (
                    <>
                      <Button disabled>WhatsApp indisponible</Button>
                      <p>Numéro absent ou invalide. Vérifiez la fiche client.</p>
                    </>
                  )}
                  {entry.state === "pending" && (
                    <Preview
                      item={item}
                      site={site}
                      t={(fr, en) => (i18n.language.startsWith("fr") ? fr : en)}
                    />
                  )}
                  <Button asChild variant="outline">
                    <Link href={item.href}>
                      <ArrowUpRight />
                      {item.reason ? "Fiche client" : "Ouvrir le dossier"}
                    </Link>
                  </Button>
                  {item.canManage &&
                    (item.handled || entry.state === "deferred" ? (
                      <Button disabled={busy} onClick={() => action("restore")}>
                        Remettre à traiter
                      </Button>
                    ) : later ? (
                      <>
                        <label>
                          Jour du rappel
                          <input
                            type="date"
                            className="block border rounded-lg p-2 w-full"
                            value={date}
                            min={localDay(new Date())}
                            onChange={(e) => setDate(e.target.value)}
                          />
                        </label>
                        <label>
                          Heure locale
                          <input
                            type="time"
                            className="block border rounded-lg p-2 w-full"
                            value={hour}
                            onChange={(e) => setHour(e.target.value)}
                          />
                        </label>
                        <Button disabled={busy} onClick={() => action("defer")}>
                          Programmer le rappel
                        </Button>
                      </>
                    ) : (
                      <>
                        <Button
                          variant="outline"
                          disabled={busy}
                          onClick={() => {
                            const d = new Date();
                            d.setDate(d.getDate() + 1);
                            setDate(localDay(d));
                            setLater(true);
                          }}
                        >
                          Reporter
                        </Button>
                        <Button
                          variant="secondary"
                          disabled={busy}
                          onClick={() => {
                            if (
                              window.confirm(
                                "Classer cette alerte pour toute l’agence sans envoyer de message ?",
                              )
                            )
                              void action("handle");
                          }}
                        >
                          Classer pour l’agence sans envoi
                        </Button>
                      </>
                    ))}
                </>
              )}
              {canEdit && (
                <Button variant="ghost" onClick={() => edit(entry.kind)}>
                  <Settings2 />
                  Voir la règle actuelle
                </Button>
              )}
            </>
          )}
          {error && <p role="alert">{error}</p>}
        </DialogContent>
      </Dialog>
    </div>
  );
}

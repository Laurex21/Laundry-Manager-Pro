import { useState, useRef, type ReactNode } from "react";
import {
  AlarmClock,
  CalendarClock,
  CircleCheck,
  CircleDot,
  ShieldCheck,
  Clock3,
  Wallet,
  UsersRound,
  BellRing,
  Check,
  MessageCircle,
  ListChecks,
  ShoppingBag,
  ClipboardX,
  PackageCheck,
  UserRound,
  UserRoundPlus,
  Star,
  Shirt,
  Boxes,
  Wrench,
  Landmark,
  ReceiptText,
  ArrowRight,
  ArrowLeft,
  LockKeyhole,
  Ban,
  Eye,
  Play,
  type LucideIcon,
} from "lucide-react";
import {
  composeMessage,
  model,
  models,
  newRule,
  ruleDelay,
  ruleSchema,
  variables,
  type AutomationPage,
  type Rule,
  type RuleKind,
} from "@shared/automations";
import { useCurrency } from "@/hooks/use-currency";
import { price } from "@/lib/customer-relations";

const icons: Record<RuleKind, LucideIcon> = {
  ready: Shirt,
  balance: Wallet,
  renew: CalendarClock,
  late: AlarmClock,
  cancel: ClipboardX,
  rework: ListChecks,
  sleep: UserRound,
  available: PackageCheck,
  welcome: UserRoundPlus,
  review: Star,
  request: ShoppingBag,
  stock: Boxes,
  machine: Wrench,
  cash: Landmark,
  expense: ReceiptText,
  load: UsersRound,
};
export function SymbolIcon({ kind }: { kind: RuleKind }) {
  const Icon = icons[kind];
  return (
    <span className={"glyph " + model(kind).color}>
      <Icon size={21} />
    </span>
  );
}
const modes = {
  manual: {
    name: "Manuel",
    icon: UserRound,
    color: "gray",
    action: "Ajouter une tâche au centre de notifications.",
  },
  validate: {
    name: "À valider",
    icon: MessageCircle,
    color: "teal",
    action: "Préparer un message WhatsApp à relire.",
  },
  internal: {
    name: "Automatique",
    icon: BellRing,
    color: "blue",
    action: "Créer une alerte interne pour l’équipe autorisée.",
  },
};
export function Mode({ value }: { value: Rule["mode"] }) {
  const { icon: Icon, color, name } = modes[value];
  return (
    <span className={"tag " + color}>
      <Icon size={14} />
      {name}
    </span>
  );
}
function Field({ name, children }: { name: string; children: ReactNode }) {
  return (
    <label className="field">
      <span>{name}</span>
      {children}
    </label>
  );
}
// A local example uses a fictitious 7-day plan and the agency’s calendar.
// No real case is retrieved and no notification is created by the simulation.
function exampleSchedule(r: Rule, zone: string) {
  const date = new Intl.DateTimeFormat("sv-SE", { timeZone: zone }).format(new Date());
  const before = r.kind === "renew" || r.kind === "machine";
  const days = r.usePlan ? 7 : r.days;
  const format = (offset: number) => {
    const d = new Date(date + "T00:00:00Z");
    d.setUTCDate(d.getUTCDate() + offset);
    return d.toLocaleDateString("fr-FR", {
      timeZone: "UTC",
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  };
  const dates = (r.repeat ? [days, 7, 14] : [days]).map((n) => format(before ? -n : n)).join(", ");
  return (
    (r.kind === "cash"
      ? ""
      : (before ? "Échéance" : "Événement") +
        " le " +
        format(0) +
        (r.usePlan ? " (formule à 7 jours)" : "") +
        ". ") +
    "Déclenchement prévu le " +
    dates +
    (r.at ? " à " + r.at.replace(":", " h ") : "") +
    "."
  );
}
function guard(kind: RuleKind) {
  switch (kind) {
    case "balance":
      return "Vérifier le solde après la remise et arrêter dès le règlement.";
    case "ready":
    case "available":
      return "Exclure les commandes retirées, annulées ou en reprise.";
    case "renew":
      return "Vérifier la formule active et l’absence de renouvellement.";
    case "late":
      return "Vérifier que la commande attend toujours sa préparation.";
    case "rework":
      return "Écarter les reprises résolues.";
    case "sleep":
      return "Vérifier la dernière commande et les contacts plus récents.";
    case "cancel":
      return "Réserver la demande au propriétaire et au responsable.";
    case "cash":
      return "Ignorer les journées dont le rapport a été soumis.";
    case "review":
    case "welcome":
      return "Prendre en compte les nouveaux événements à partir de la création de la règle.";
    default:
      return "Vérifier que le dossier est toujours éligible.";
  }
}
export function RuleWizard({
  data,
  draft,
  setDraft,
  save,
  cancel,
  agency,
  busy,
}: {
  data: AutomationPage;
  draft: Rule;
  setDraft: (r: Rule) => void;
  save: (r: Rule) => void;
  cancel: () => void;
  agency: string;
  busy: boolean;
}) {
  const [step, setStep] = useState(0),
    [sample, setSample] = useState("ok"),
    [tested, setTested] = useState(false),
    [error, setError] = useState("");
  const [measure, setMeasure] = useState<number>();
  const editor = useRef<HTMLTextAreaElement>(null);
  const r = draft,
    m = model(r.kind),
    symbol = useCurrency((s) => s.getSymbol());
  const update = (v: Partial<Rule>) => {
    setDraft({ ...r, ...v });
    setError("");
    setTested(false);
  };
  const threshold = r.kind === "expense" || r.kind === "load";
  const value = measure ?? r.threshold + 1;
  const sampleOk = sample === "ok" && (!threshold || (Number.isFinite(value) && value > r.threshold));
  const samples = [
    ["ok", "Dossier éligible"],
    ["resolved", "Situation déjà résolue"],
    ["duplicate", "Rappel déjà créé"],
    ...(r.days > 0 && !r.usePlan ? [["early", "Délai non atteint"]] : []),
    ...(r.mode === "validate"
      ? [
          ["invalid", "Numéro absent ou invalide"],
          ["declined", "Refus de contact"],
          ["later", "Rappel ultérieur programmé"],
        ]
      : []),
  ];
  const isCurrent = data.rules.find((x) => x.kind === r.kind);
  function move(n: number) {
    setStep(n);
    setError("");
    setTested(false);
    window.scrollTo(0, 0);
  }
  function next() {
    if (
      step === 0 &&
      (!r.name.trim() ||
        !Number.isInteger(r.days) ||
        r.days < 0 ||
        r.days > 365 ||
        !Number.isInteger(r.threshold) ||
        r.threshold < 1 ||
        r.threshold > 999999999 ||
        (r.kind === "cash" && !r.at))
    ) {
      setError("Vérifiez le nom, le délai (0 à 365 jours), l’heure et le seuil.");
      return;
    }
    if (step === 1 && !ruleSchema.safeParse(r).success) {
      setError("Vérifiez le texte et utilisez uniquement les variables proposées.");
      return;
    }
    if (step < 2) {
      move(step + 1);
      return;
    }
    if ((isCurrent?.revision ?? 0) !== r.revision) {
      setError("Cette règle a changé. Rouvrez sa dernière version.");
      return;
    }
    save(r);
  }
  function insert(token: string) {
    const el = editor.current;
    if (!el) return;
    const next = r.message.slice(0, el.selectionStart) + token + r.message.slice(el.selectionEnd);
    if (next.length > 600) return;
    const pos = el.selectionStart + token.length;
    update({ message: next });
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(pos, pos);
    });
  }
  const preview = composeMessage(
    r.message,
    { name: "Sophie", site: agency, number: 284, amount: 4500, expiry: "2027-01-14" },
    (n) => price(n, symbol, true),
  );
  const Action = modes[r.mode].icon;
  return (
    <>
      <div className="steps">
        {["Déclencheur", "Action", "Vérification"].map((label, i) => (
          <div
            key={label}
            className={i <= step ? "reached" : ""}
            aria-current={i === step ? "step" : undefined}
          >
            <span>{i < step ? <Check size={16} /> : i + 1}</span>
            {label}
          </div>
        ))}
      </div>
      <div className="columns build">
        <section className="panel form">
          {step === 0 && (
            <>
              <h2>Quand déclencher la règle ?</h2>
              <Field name="Événement">
                <select
                  value={r.kind}
                  onChange={(e) => {
                    const k = e.target.value as RuleKind;
                    setDraft(data.rules.find((v) => v.kind === k) ?? newRule(k));
                    setSample("ok");
                    setMeasure(undefined);
                    setError("");
                  }}
                >
                  {models
                    .filter((x) => data.allowed.includes(x.kind))
                    .map((x) => (
                      <option key={x.kind} value={x.kind}>
                        {x.event}
                        {data.rules.some((v) => v.kind === x.kind) ? " · configuré" : ""}
                      </option>
                    ))}
                </select>
              </Field>
              <Field name="Nom de la règle">
                <input maxLength={50} value={r.name} onChange={(e) => update({ name: e.target.value })} />
              </Field>
              {r.kind === "renew" && (
                <label className="tick">
                  <input
                    type="checkbox"
                    checked={r.usePlan}
                    onChange={(e) => update({ usePlan: e.target.checked })}
                  />
                  Reprendre le délai de chaque formule
                </label>
              )}
              {["load", "expense"].includes(r.kind) && (
                <Field
                  name={
                    r.kind === "expense"
                      ? "Dépense supérieure à (" + symbol + ")"
                      : "Nombre de commandes dépassé par employé"
                  }
                >
                  <input
                    type="number"
                    min={1}
                    max={999999999}
                    value={Number.isFinite(r.threshold) ? r.threshold : ""}
                    onChange={(e) => update({ threshold: e.target.valueAsNumber })}
                  />
                </Field>
              )}
              <div className="two">
                {r.kind !== "cash" && !r.usePlan && (
                  <Field name={["machine", "renew"].includes(r.kind) ? "Jours avant" : "Jours après"}>
                    <input
                      type="number"
                      min={0}
                      max={365}
                      value={Number.isFinite(r.days) ? r.days : ""}
                      onChange={(e) =>
                        update({
                          days: e.target.valueAsNumber,
                          repeat: r.repeat && e.target.valueAsNumber < 7,
                        })
                      }
                    />
                  </Field>
                )}
                <Field name={r.kind === "cash" ? "Heure de clôture" : "Heure (facultative)"}>
                  <input type="time" value={r.at} onChange={(e) => update({ at: e.target.value })} />
                </Field>
              </div>
              {r.kind === "ready" && r.days < 7 && (
                <label className="tick">
                  <input
                    type="checkbox"
                    checked={r.repeat}
                    onChange={(e) => update({ repeat: e.target.checked })}
                  />
                  Relancer aussi à J+7 et J+14 si le retrait reste en attente
                </label>
              )}
              <small>
                Fuseau horaire · {data.zone}. Les règles sont vérifiées lors de l’actualisation des
                notifications.
              </small>
              {isCurrent && (
                <small>
                  Cette règle existe déjà. Enregistrer modifiera ses paramètres pour toute l’agence.
                </small>
              )}
            </>
          )}
          {step === 1 && (
            <>
              <h2>Quelle action effectuer ?</h2>
              <div className="choices">
                {(Object.keys(modes) as Rule["mode"][]).map((k) => {
                  let mode = modes[k];
                  return (
                    <button
                      key={k}
                      className={"choice " + (r.mode === k ? "selected" : "")}
                      disabled={k === "validate" && !m.message}
                      aria-pressed={r.mode === k}
                      onClick={() => {
                        setSample("ok");
                        update({ mode: k });
                      }}
                    >
                      <mode.icon size={20} />
                      <span>
                        <b>{mode.name}</b>
                        <small>{mode.action}</small>
                      </span>
                      {r.mode === k ? <CircleCheck /> : <CircleDot />}
                    </button>
                  );
                })}
              </div>
              {r.mode === "validate" && (
                <>
                  <Field name="Message WhatsApp">
                    <textarea
                      ref={editor}
                      rows={5}
                      maxLength={600}
                      value={r.message}
                      onChange={(e) => update({ message: e.target.value })}
                    />
                  </Field>
                  <div className="chips">
                    {variables(r.kind).map((k) => (
                      <button key={k} className="chip" onClick={() => insert("{" + k + "}")}>
                        {"{" + k + "}"}
                      </button>
                    ))}
                  </div>
                  <small className="flex">
                    <LockKeyhole size={16} />
                    L’envoi reste manuel après vérification du brouillon.
                  </small>
                </>
              )}
            </>
          )}
          {step === 2 && (
            <>
              <h2>Vérifier avant activation</h2>
              <div className="safe">
                {[
                  guard(r.kind),
                  "Éviter les doublons à chaque échéance.",
                  "Respecter les droits de chaque employé.",
                  ...(r.mode === "validate"
                    ? [
                        "Bloquer les numéros invalides et respecter les refus de contact.",
                        "Donner priorité aux rappels déjà programmés.",
                      ]
                    : []),
                ].map((s) => (
                  <div key={s} className="flex">
                    <ShieldCheck size={18} />
                    {s}
                  </div>
                ))}
              </div>
              <Field name="Essayer avec un dossier fictif">
                <select
                  value={sample}
                  onChange={(e) => {
                    setSample(e.target.value);
                    setTested(false);
                  }}
                >
                  {samples.map(([v, t]) => (
                    <option key={v} value={v}>
                      {t}
                    </option>
                  ))}
                </select>
              </Field>
              {sample === "ok" && threshold && (
                <Field
                  name={
                    r.kind === "expense" ? "Dépense fictive (" + symbol + ")" : "Nombre fictif de commandes"
                  }
                >
                  <input
                    type="number"
                    min="0"
                    value={Number.isFinite(value) ? value : ""}
                    onChange={(e) => {
                      setMeasure(e.target.valueAsNumber);
                      setTested(false);
                    }}
                  />
                </Field>
              )}
              <button className="soft full" onClick={() => setTested(true)}>
                <Play size={17} />
                Tester la règle
              </button>
              {tested && (
                <div className={"notice " + (sampleOk ? "good" : "")} role="status">
                  {sampleOk ? (
                    <>
                      <CircleCheck />
                      <span>
                        {modes[r.mode].action} {exampleSchedule(r, data.zone)}{" "}
                        {!r.active && "Règle en pause. Aucun déclenchement réel."}
                      </span>
                    </>
                  ) : (
                    <>
                      <Ban />
                      Action ignorée ·{" "}
                      {sample === "ok" ? "Seuil non dépassé" : samples.find((x) => x[0] === sample)?.[1]}
                    </>
                  )}
                </div>
              )}
              <label className="tick">
                <input
                  type="checkbox"
                  checked={r.active}
                  onChange={(e) => update({ active: e.target.checked })}
                />
                Activer la règle après enregistrement
              </label>
            </>
          )}
          {error && <p role="alert">{error}</p>}
          <div className="split">
            <button className="soft" disabled={busy} onClick={() => (step ? move(step - 1) : cancel())}>
              {step ? (
                <>
                  <ArrowLeft />
                  Retour
                </>
              ) : (
                "Annuler"
              )}
            </button>
            <button className="primary" disabled={busy} onClick={next}>
              {step === 2 ? (
                <>
                  <Check />
                  {busy ? "Enregistrement…" : "Enregistrer"}
                </>
              ) : (
                <>
                  Continuer
                  <ArrowRight />
                </>
              )}
            </button>
          </div>
        </section>
        <section className="panel">
          <div className="cap">
            <h2>Aperçu</h2>
            <span className="tag violet">
              <Eye size={15} />
              Simulation
            </span>
          </div>
          <div className="summary">
            <div className="flow">
              <div className="node">
                <SymbolIcon kind={r.kind} />
                <span>
                  <small>Déclencheur</small>
                  <b>{m.event}</b>
                </span>
              </div>
              <div className="node">
                <span className="glyph blue">
                  <Clock3 />
                </span>
                <span>
                  <small>Délai</small>
                  <b>{Number.isFinite(r.days) ? ruleDelay(r) : "À définir"}</b>
                </span>
              </div>
              <div className="node">
                <span className="glyph teal">
                  <Action />
                </span>
                <span>
                  <small>Action</small>
                  <b>{modes[r.mode].action}</b>
                </span>
              </div>
            </div>
            {r.mode === "validate" ? (
              <div className="bubble">
                <b>
                  <MessageCircle size={16} /> WhatsApp · Sophie
                </b>
                <p>{preview}</p>
              </div>
            ) : (
              <div className="notice">
                <BellRing />
                Destinataires ·{" "}
                {["late", "rework", "stock"].includes(r.kind) || m.message
                  ? "Employés habilités du module"
                  : "Propriétaire et responsable"}
              </div>
            )}
          </div>
        </section>
      </div>
    </>
  );
}

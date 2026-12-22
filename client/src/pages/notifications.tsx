import { composeMessage } from "@shared/automations";
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import { useTranslation } from "react-i18next";
import {
  Workflow,
  AlarmClock,
  ArrowLeft,
  ArrowUpRight,
  Bell,
  CalendarClock,
  Check,
  CheckCheck,
  ClipboardX,
  Clock3,
  IdCard,
  Inbox,
  MessageCircle,
  MessageSquareText,
  PackageCheck,
  RefreshCw,
  Settings2,
  Shirt,
  ShoppingBag,
  Wallet,
  WashingMachine,
} from "lucide-react";
import { alertKinds, alertOccurrence, pendingAlert, type AgencyAlert } from "@shared/agency-alerts";
import type { FollowUpDetail } from "@shared/customer-follow-up";
import { useAuth } from "@/hooks/use-auth";
import { notificationUrl, useNotifications } from "@/hooks/use-notifications";
import { useCurrency } from "@/hooks/use-currency";
import { apiRequest } from "@/lib/queryClient";
import {
  classify,
  dateLabel,
  localDay,
  messageFor,
  price,
  refused,
  reminderInstant,
  type Text,
} from "@/lib/customer-relations";
import { formatBusinessDateTime } from "@/lib/date-time";
import { orderWhatsAppPhone } from "@shared/order-whatsapp";
import { alertLabels } from "@/components/agency-alert-bell";
import { OrderIdentity } from "@/components/order-identity";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import "./notifications.css";

const symbols = {
  request: ShoppingBag,
  quote: CheckCheck,
  pickup: Clock3,
  late: WashingMachine,
  rework: Shirt,
  cancel: ClipboardX,
  ready: PackageCheck,
  reminder: AlarmClock,
  renew: IdCard,
  balance: Wallet,
  available:PackageCheck,welcome:IdCard,review:MessageSquareText,sleep:Clock3,stock:ShoppingBag,machine:WashingMachine,cash:Wallet,expense:Wallet,load:Shirt,
};
const colors = {
  request: "blue",
  quote: "green",
  pickup: "blue",
  late: "amber",
  rework: "amber",
  cancel: "red",
  ready: "blue",
  reminder: "red",
  renew: "purple",
  balance: "red",
  available:"green",welcome:"blue",review:"purple",sleep:"amber",stock:"amber",machine:"blue",cash:"green",expense:"red",load:"amber",
};
const stamp = (s: string) =>
  s.length === 10
    ? dateLabel(s)
    : s.length === 16
      ? dateLabel(s.slice(0, 10)) + " · " + s.slice(-5)
      : formatBusinessDateTime(s);
const keyFor = (a: AgencyAlert) => alertOccurrence(a) + "/" + (a.revision ?? 0);
function Identity({ item }: { item: AgencyAlert }) {
  return item.legacyOrderNumber ? (
    <OrderIdentity order={{ legacyOrderNumber: item.legacyOrderNumber, orderReference: item.reference }} />
  ) : (
    <strong>{item.reference}</strong>
  );
}

export function Preview({ item, site, t }: { item: AgencyAlert; site: number; t: Text }) {
  const { user, currentSite, canContactCustomers, canWrite, canAccess } = useAuth();
  const enabled =
    !!item.reason &&
    item.contact === "allowed" &&
    currentSite?.id === site &&
    canAccess("customerFollowUps") &&
    canContactCustomers &&
    canWrite("customerFollowUps");
  const symbol = useCurrency((s) => s.getSymbol());
  const query = useQuery<FollowUpDetail>({
    queryKey: ["/api/customer-follow-ups", "notification", site, user?.id, user?.accessProfile, keyFor(item)],
    queryFn: async () => (await apiRequest("GET", "/api" + item.href + "?relations=1")).json(),
    enabled,
    staleTime: 0,
    refetchInterval: 60000,
  });
  if (!enabled) return null;
  if (query.isLoading) return <p role="status">{t("Préparation du message…", "Preparing the message…")}</p>;
  const c = query.data?.customer;
  const priority = c ? classify(c, new Date()) : null;
  if (
    query.isError ||
    !c ||
    c.siteId !== site ||
    item.href !== "/customer-follow-ups/" + c.id ||
    (item.kind === "reminder" && (!priority?.todo || !priority.scheduled)) ||
    refused(c) ||
    !item.reason ||
    !orderWhatsAppPhone(c.phone) ||
    priority?.later ||
    (!item.automation?.fields && item.reason !== "follow" && !priority?.kinds.includes(item.reason))
  )
    return (
      <p role="alert">
        {t(
          "Message indisponible. Vérifiez la fiche client.",
          "Message unavailable. Check the customer profile.",
        )}
      </p>
    );
  const text = item.automation?.template&&item.automation.fields ? composeMessage(item.automation.template,item.automation.fields,n=>price(n,symbol,t("fr","en")==="fr")) : messageFor(c, item.reason, t, (n) => price(n, symbol, t("fr", "en") === "fr"));
  return (
    <>
      <section className="xn-message">
        <b>
          <MessageCircle size={17} /> WhatsApp
        </b>
        <p>{text}</p>
      </section>
      <small>
        {t(
          "Modifiez et validez le texte avant d’ouvrir WhatsApp.",
          "Edit and review the text before opening WhatsApp.",
        )}
      </small>
      <Button asChild>
        <Link href={item.href + "?via=whatsapp&reason=" + item.reason + (item.automation ? "&auto="+encodeURIComponent(item.key):"")}>
          <MessageCircle />
          {t("Vérifier le message", "Review message")}
        </Link>
      </Button>
    </>
  );
}
export default function Notifications() {
  const { user, currentSite, allSites, userRole } = useAuth();
  const { i18n } = useTranslation();
  const site = currentSite ?? (allSites.length === 1 ? allSites[0] : null);
  if (!site || !user)
    return (
      <div className="p-6" role="status">
        {i18n.language.startsWith("fr")
          ? "Sélectionnez une agence pour consulter ses notifications."
          : "Select a site to view its notifications."}
      </div>
    );
  const roleKey = JSON.stringify([userRole, user.accessProfile, user.saas?.plan, user.planSlug]);
  return (
    <Centre
      key={JSON.stringify([site.id, user.id, roleKey])}
      site={site.id}
      name={site.name}
      id={user.id}
      roleKey={roleKey}
    />
  );
}
function Centre({ site, name, id, roleKey }: { site: number; name: string; id: string; roleKey: string }) {
  const { i18n } = useTranslation(),
    fr = i18n.language.startsWith("fr");
  const t: Text = (f, e) => (fr ? f : e);
  const l = alertLabels[fr ? "fr" : i18n.language.startsWith("pt") ? "pt" : "en"];
  const { currentSite, canWrite, canContactCustomers } = useAuth();
  const { feed, prefs, persist, query, pending, visible } = useNotifications(site, id, roleKey);
  const qc = useQueryClient();
  const [filter, setFilter] = useState(0),
    [chosen, setChosen] = useState(""),
    [limit, setLimit] = useState(12);
  const [modal, setModal] = useState<"prefs" | "handle" | "defer" | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [target, setTarget] = useState<AgencyAlert>();
  const [day, setDay] = useState(""),
    [time, setTime] = useState("09:00");
  const readKey = "xpresspro:read:" + site + ":" + id;
  const [read, setRead] = useState<Set<string>>(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem(readKey) || "[]"));
    } catch {
      return new Set();
    }
  });
  function mark(list: AgencyAlert[]) {
    const next = new Set([...Array.from(read), ...list.map(keyFor)].slice(-1000));
    setRead(next);
    try {
      localStorage.setItem(readKey, JSON.stringify(Array.from(next)));
    } catch {}
  }
  const now = Date.now();
  const groups = [
    pending,
    pending.filter((a) => a.urgent || a.snoozedUntil),
    pending.filter(
      (a) =>
        a.contact === "allowed" &&
        canContactCustomers &&
        canWrite("customerFollowUps") &&
        currentSite?.id === site,
    ),
    visible.filter((a) => !a.handled && !pendingAlert(a, now)),
    visible.filter((a) => a.handled),
  ];
  const titles = [
    t("À traiter", "To do"),
    t("Urgentes", "Urgent"),
    t("À valider", "To review"),
    t("Reportées", "Deferred"),
    t("Traitées", "Handled"),
  ];
  const list = groups[filter],
    item = list.find((a) => a.key === chosen) ?? list[0];
  const detail = !!chosen && chosen === item?.key;
  function switchTo(f: number) {
    setFilter(f);
    setLimit(12);
    setChosen("");
    setError("");
  }
  function open(a: AgencyAlert, mode: "defer" | "handle") {
    setTarget(a);
    setModal(mode);
    setError("");
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    setDay(localDay(tomorrow));
    setTime("09:00");
  }
  async function perform(a: AgencyAlert, action: "defer" | "handle" | "restore") {
    if (busy) return;
    const instant = action === "defer" ? reminderInstant(day, time) : null;
    if (action === "defer" && (!instant || Date.parse(instant) <= Date.now())) {
      setError(t("Choisissez une échéance à venir.", "Choose a future time."));
      return;
    }
    setBusy(true);
    setError("");
    try {
      await apiRequest("POST", notificationUrl(site), {
        action,
        key: a.key,
        revision: a.revision ?? 0,
        until: instant ? new Date(instant).toISOString() : undefined,
      });
      setModal(null);
      setChosen("");
    } catch {
      setError(
        t(
          "Impossible de modifier cette alerte. Vérifiez son état et vos droits.",
          "Could not update this alert. Check its status and your permissions.",
        ),
      );
    } finally {
      await qc.invalidateQueries({ queryKey: ["/api/notifications"] });
      void qc.invalidateQueries({queryKey:["/api/automations"]});
      setBusy(false);
    }
  }
  useEffect(() => {
    if (!detail) return;
    const card = document.querySelector<HTMLElement>(".xn-detail");
    if (card && card.getBoundingClientRect().top < 70) card.scrollIntoView({ block: "start" });
  }, [chosen, detail]);
  useEffect(() => {
    if (
      target &&
      modal &&
      modal !== "prefs" &&
      !busy &&
      !visible.some((x) => x.key === target.key && x.canManage && x.revision === target.revision)
    ) {
      setModal(null);
      setError(t("L’alerte a changé. Vérifiez la liste.", "This alert changed. Review the list."));
    }
  }, [query.dataUpdatedAt, query.isError, busy]);
  const source = (a: AgencyAlert) =>
    !a.reason && !a.href.startsWith("/orders/") && a.kind!=="request" && a.kind!=="quote" ? t("Ouvrir le module","Open module") :
    a.reason
      ? t("Fiche client", "Customer profile")
      : a.kind === "request" || a.kind === "quote"
        ? t("Ouvrir la demande", "View request")
        : a.kind === "cancel"
          ? t("Examiner la demande", "Review request")
          : t("Voir la commande", "View order");
  return (
    <div className="xn" data-detail={detail} data-testid="notification-centre">
      <header>
        <div>
          <h1>{l.centre}</h1>
          <small>
            {name} · {t("Suivi de l’agence", "Agency activity")}
          </small>
        </div>
        <div className="xn-line">
          <Button asChild variant="outline" size="icon"><Link href="/automations" aria-label={t("Automatisations","Automations")}><Workflow /></Link></Button>
          <Button
            variant="outline"
            size="icon"
            aria-label={t("Actualiser", "Refresh")}
            disabled={query.isFetching}
            onClick={() => query.refetch()}
          >
            <RefreshCw />
          </Button>
          <Button variant="outline" aria-label={l.settings} onClick={() => setModal("prefs")}>
            <Settings2 />
            <span className="hidden sm:inline">{t("Préférences", "Preferences")}</span>
          </Button>
        </div>
      </header>
      {query.isError || query.isPaused ? (
        <p role="alert">{l.error}</p>
      ) : !feed ? (
        <p role="status">{l.loading}</p>
      ) : (
        <>
          {feed.unavailable && (
            <p role="status">
              {t(
                "Classement et report indisponibles. Les dossiers restent accessibles.",
                "Triage unavailable. You can still open the source records.",
              )}
            </p>
          )}
          <div className="xn-counters">
            {[Inbox, AlarmClock, MessageSquareText, CalendarClock].map((Icon, i) => (
              <button
                key={i}
                data-testid={"notifications-filter-" + i}
                aria-pressed={filter === i}
                onClick={() => switchTo(i)}
              >
                <span className={"xn-icon " + ["blue", "red", "purple", "amber"][i]}>
                  <Icon />
                </span>
                <span>
                  {titles[i]}
                  <strong>{groups[i].length}</strong>
                </span>
              </button>
            ))}
          </div>
          <div className="xn-grid" data-open={detail}>
            <section className="xn-card xn-list">
              <header>
                <h2>
                  {titles[filter]} · {list.length}
                </h2>
                <div className="xn-line">
                  <Button
                    variant={filter === 4 ? "secondary" : "ghost"}
                    size="sm"
                    onClick={() => switchTo(4)}
                  >
                    {titles[4]} · {groups[4].length}
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={t("Tout marquer comme lu", "Mark all as read")}
                    title={t("Tout marquer comme lu", "Mark all as read")}
                    onClick={() => mark(list)}
                  >
                    <CheckCheck />
                  </Button>
                </div>
              </header>
              {!list.length && <p className="p-6 text-center">{l.empty}</p>}
              {list.slice(0, limit).map((a) => {
                const Icon = symbols[a.kind];
                return (
                  <button
                    className="xn-item"
                    key={a.key}
                    aria-pressed={item === a}
                    onClick={() => {
                      mark([a]);
                      setChosen(a.key);
                      setError("");
                    }}
                  >
                    <span className={"xn-icon " + colors[a.kind]}>
                      <Icon />
                    </span>
                    <span className="xn-grow">
                      <b>
                        {!read.has(keyFor(a)) && <i />}
                        {l[a.kind]}
                      </b>
                      <small>
                        <Identity item={a} />
                      </small>
                      {a.actor && (
                        <small>
                          {t("Par ", "By ")}
                          {a.actor}
                        </small>
                      )}
                    </span>
                    <span className="xn-stamp">
                      {a.snoozedUntil || a.due ? <small>{stamp((a.snoozedUntil || a.due)!)}</small> : null}
                      {pendingAlert(a, now) &&
                        (a.urgent || a.snoozedUntil ? (
                          <em className="red">{t("Urgent", "Urgent")}</em>
                        ) : a.contact === "allowed" ? (
                          <em className="purple">{titles[2]}</em>
                        ) : null)}
                    </span>
                  </button>
                );
              })}
              {limit < list.length && (
                <Button className="w-full" variant="ghost" onClick={() => setLimit((n) => n + 12)}>
                  {t("Afficher la suite", "Show more")}
                </Button>
              )}
            </section>
            {item && (
              <section className="xn-card xn-detail" data-testid="notification-detail" key={keyFor(item)}>
                <button className="xn-back" onClick={() => setChosen("")}>
                  <ArrowLeft size={17} />
                  {titles[filter]}
                </button>
                <em className={item.reason ? "purple" : "blue"}>
                  {item.reason
                    ? t("Relance client", "Customer follow-up")
                    : t("Alerte interne", "Internal alert")}
                </em>
                <h2>{item.automation?.name || l[item.kind]}</h2>
                {item.automation?.mode==="manual" && <small>{t("Tâche à effectuer manuellement","Manual task")}</small>}
                <div className="xn-context">
                  <Identity item={item} />
                  {item.kind === "cancel" && (
                    <small>
                      {t("Demandée par ", "Requested by ")}
                      {item.actor || t("un compte non identifié", "an unidentified user")}
                    </small>
                  )}
                  {item.due && <small>{stamp(item.due)}</small>}
                </div>
                {item.handled ? (
                  <p>
                    {t(
                      "Alerte classée. Le dossier reste inchangé.",
                      "Alert handled. The source is unchanged.",
                    )}
                  </p>
                ) : (
                  item.snoozedUntil && (
                    <p>
                      {t("Rappel · ", "Reminder · ")}
                      {stamp(item.snoozedUntil)}
                    </p>
                  )
                )}
                {item.contact === "invalid" && (
                  <>
                    <Button disabled>
                      <MessageCircle />
                      WhatsApp
                    </Button>
                    <small>
                      {t(
                        "Numéro absent ou invalide. Vérifiez la fiche.",
                        "Missing or invalid number. Check the profile.",
                      )}
                    </small>
                  </>
                )}
                {pendingAlert(item, now) && item.contact === "allowed" && (
                  <Preview item={item} site={site} t={t} />
                )}
                <Button asChild variant="outline">
                  <Link href={item.href}>
                    <ArrowUpRight />
                    {source(item)}
                  </Link>
                </Button>
                {item.canManage && (
                  <div className="xn-actions">
                    {pendingAlert(item, now) ? (
                      <>
                        <Button variant="outline" disabled={busy} onClick={() => open(item, "defer")}>
                          <CalendarClock />
                          {t("Reporter", "Defer")}
                        </Button>
                        <Button variant="outline" disabled={busy} onClick={() => open(item, "handle")}>
                          <Check />
                          {t("Traiter", "Handle")}
                        </Button>
                      </>
                    ) : (
                      <Button variant="outline" disabled={busy} onClick={() => perform(item, "restore")}>
                        {t("Remettre à traiter", "Restore")}
                      </Button>
                    )}
                  </div>
                )}
              </section>
            )}
          </div>
        </>
      )}
      {error && !modal && <p role="alert">{error}</p>}
      <Dialog
        open={!!modal}
        onOpenChange={(x) => {
          if (!x && !busy) {
            setModal(null);
            setError("");
          }
        }}
      >
        <DialogContent className="max-h-[90dvh] overflow-auto">
          <DialogHeader>
            <DialogTitle>
              {modal === "prefs"
                ? l.settings
                : modal === "handle"
                  ? t("Classer cette alerte ?", "Mark as handled?")
                  : t("Reporter l’alerte", "Defer alert")}
            </DialogTitle>
            <DialogDescription>
              {modal === "prefs"
                ? name
                : t(
                    "Cette action est partagée dans l’agence. Elle ne modifie pas le dossier et n’envoie aucun message.",
                    "Shared across this site. No changes to the source record or outgoing messages.",
                  )}
            </DialogDescription>
          </DialogHeader>
          {modal === "prefs" ? (
            <>
              {(feed?.allowedKinds ?? alertKinds).map((k) => (
                <label key={k} className="flex items-center justify-between gap-2 text-sm">
                  {l[k]}
                  <select
                    className="max-w-[50%] rounded-md border bg-background p-2"
                    value={prefs.modes[k]}
                    onChange={(e) => persist({ ...prefs, modes: { ...prefs.modes, [k]: e.target.value } })}
                  >
                    {(["count", "sound", "off"] as const).map((m) => (
                      <option key={m} value={m}>
                        {l[m]}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
              <Button variant="outline" onClick={() => persist({ ...prefs, muted: !prefs.muted })}>
                {prefs.muted ? l.unmute : l.mute}
              </Button>
            </>
          ) : (
            target && (
              <>
                <b>
                  {l[target.kind]} · <Identity item={target} />
                </b>
                {modal === "defer" && (
                  <div className="grid grid-cols-2 gap-3">
                    <label>
                      Date
                      <input
                        className="block w-full rounded-md border bg-background p-2"
                        type="date"
                        value={day}
                        min={localDay(new Date())}
                        onChange={(e) => setDay(e.target.value)}
                      />
                    </label>
                    <label>
                      {t("Heure locale", "Local time")}
                      <input
                        type="time"
                        className="block w-full rounded-md border bg-background p-2"
                        value={time}
                        onChange={(e) => setTime(e.target.value)}
                      />
                    </label>
                  </div>
                )}
                {error && <p role="alert">{error}</p>}
                <Button
                  disabled={busy}
                  onClick={() => perform(target, modal === "defer" ? "defer" : "handle")}
                >
                  {modal === "defer"
                    ? t("Programmer le rappel", "Schedule reminder")
                    : t("Confirmer le classement", "Confirm")}
                </Button>
              </>
            )
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

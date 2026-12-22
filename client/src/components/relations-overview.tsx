import { useMemo, useState } from "react";
import { Link } from "wouter";
import {
  AlarmClock,
  CalendarClock,
  ChevronRight,
  IdCard,
  MessageCircle,
  PackageCheck,
  Plus,
  Search,
  UserRoundX,
  Wallet,
  ArrowRight,
} from "lucide-react";
import { orderWhatsAppPhone } from "@shared/order-whatsapp";
import { orderIdentity } from "@shared/order-identifiers";
import { followUpStatuses } from "@shared/customer-follow-up";
import { phoneProblem } from "@/lib/order-whatsapp";
import { followUpLabels } from "@/lib/follow-up-labels";
import { formatBusinessDateTime } from "@/lib/date-time";
import {
  dateLabel,
  pickupDelay,
  classify,
  labels,
  searchClient,
  price,
  reminderLabel,
  refused,
  base,
  categories,
  type Client,
  type Text,
} from "@/lib/customer-relations";
import { followUpPage } from "./customer-follow-up-notice";
import { FollowUpRevenueSummary } from "./customer-follow-up-revenue";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "./ui/dialog";

export function Avatar({ c }: { c: Client }) {
  return (
    <span className={"rc-avatar hue" + (c.id % 5)}>
      {c.name
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .map((x) => x[0])
        .join("")
        .toUpperCase()}
    </span>
  );
}
const icons = [PackageCheck, Wallet, IdCard, UserRoundX];

export function RelationsOverview({
  clients,
  symbol,
  t,
  canContact,
  orders,
  payments,
  plans,
  allSites,
  now,
}: {
  clients: Client[];
  symbol: string;
  t: Text;
  canContact: boolean;
  orders: boolean;
  payments: boolean;
  plans: boolean;
  allSites: boolean;
  now: Date;
}) {
  const fr = t("fr", "en") === "fr",
    l = followUpLabels(fr),
    mot = labels(t),
    money = (n: number) => price(n, symbol, fr);
  const [query, setQuery] = useState(""),
    [kind, setKind] = useState<(typeof categories)[number] | null>(null),
    [filter, setFilter] = useState("todo"),
    [age, setAge] = useState(30),
    [status, setStatus] = useState(""),
    [page, setPage] = useState(0);
  const [picking, setPicking] = useState(false),
    [pick, setPick] = useState("");
  const rows = useMemo(() => clients.map((c) => classify(c, now)), [clients, now]);
  const todo = rows.filter((x) => x.todo),
    done = rows.filter((x) => x.done),
    scheduled = rows.filter((x) => x.scheduled).sort((a, b) => a.sort - b.sort);
  const handled = done.filter((x) => !x.todo).length;
  const count = handled + todo.length;
  const percent = count ? Math.round((handled / count) * 100) : 0;
  const options = [
    ["todo", t("À traiter", "To do")],
    ["late", t("En retard", "Overdue") + " · " + scheduled.filter((x) => x.late).length],
    ["later", t("À venir", "Upcoming")],
    ["done", t("Traités", "Handled")],
    ["risk", t("À risque", "At risk")],
    ["all", t("Tous les clients", "All customers")],
  ];
  const filtered = rows
    .filter((r) => {
      const visible =
        filter === "all" ||
        (filter === "risk"
          ? r.c.atRisk
          : filter === "todo"
            ? r.todo
            : filter === "later"
              ? r.later
              : filter === "done"
                ? r.done
                : r.late);
      return (
        visible &&
        (!status || r.c.status === status) &&
        (!kind || r.kinds.includes(kind)) &&
        (kind !== "inactive" || (r.c.daysSinceLastVisit ?? 0) >= age) &&
        searchClient(r.c, query)
      );
    })
    .sort(
      (a, b) =>
        a.sort - b.sort ||
        Number(b.c.atRisk) - Number(a.c.atRisk) ||
        (b.c.daysSinceLastVisit ?? 0) - (a.c.daysSinceLastVisit ?? 0),
    );
  const view = followUpPage(filtered, page);
  const summary = filtered.map((x) => x.c);
  const lookup = !picking ? [] : clients.filter((c) => searchClient(c, pick));
  function switchTo(next: string, k: (typeof categories)[number] | null = null) {
    setKind(k);
    setFilter(next);
    setPage(0);
    setAge(30);
    setQuery("");
    setStatus("");
  }
  const titles = [
    t("Retraits", "Pickups"),
    t("Soldes à régler", "Balances"),
    t("Abonnements", "Memberships"),
    t("Inactifs", "Inactive"),
  ];
  return (
    <div className="rc" data-testid="follow-up-list">
      <header className="rc-title">
        <div>
          <h1>{t("Relations clients et relances", "Customer relations and follow-ups")}</h1>
          <small>
            {now.toLocaleDateString(fr ? "fr-FR" : "en-GB", {
              weekday: "long",
              day: "numeric",
              month: "long",
            })}{" "}
            ·{" "}
            {allSites
              ? t("Toutes les agences · lecture seule", "All sites · read only")
              : t("Suivi du jour", "Today’s follow-ups")}
          </small>
        </div>
        {canContact && (
          <button
            className="rc-primary"
            onClick={() => {
              setPick("");
              setPicking(true);
            }}
          >
            <Plus />
            {t("Nouvelle relance", "New follow-up")}
          </button>
        )}
      </header>
      <div className="rc-kpis">
        {categories.map((k, n) => {
          if (![orders, payments, plans, true][n]) return null;
          const items = todo.filter((x) => x.kinds.includes(k)),
            Icon = icons[n];
          return (
            <button
              className="rc-card rc-kpi"
              data-testid={"reason-" + k}
              key={k}
              aria-pressed={kind === k}
              onClick={() => switchTo("todo", kind === k ? null : k)}
            >
              <span className={"rc-tile hue" + n}>
                <Icon />
              </span>
              <span>
                <b>{titles[n]}</b>
                <strong>{items.length}</strong>
                <small>
                  {
                    [
                      t("À récupérer", "Awaiting pickup"),
                      money(items.reduce((sum, x) => sum + (x.c.relations?.orders?.balance ?? 0), 0)),
                      t("À renouveler", "Due for renewal"),
                      t("30 jours et plus", "30+ days"),
                    ][n]
                  }
                </small>
              </span>
            </button>
          );
        })}
      </div>
      <div className="rc-grid">
        <div className="rc-stack">
          <section className="rc-card">
            <div className="rc-pad rc-stack">
              <div className="rc-between">
                <h2>
                  {kind ? titles[categories.indexOf(kind)] : options.find((f) => f[0] === filter)?.[1]}{" "}
                  <em aria-live="polite">{filtered.length}</em>
                </h2>
                <label className="rc-search">
                  <Search />
                  <input
                    type="search"
                    aria-label={t("Recherche", "Search")}
                    placeholder={
                      orders
                        ? t("Nom, téléphone, n°…", "Name, phone, no.…")
                        : t("Nom, téléphone…", "Name or phone…")
                    }
                    value={query}
                    onChange={(e) => {
                      setQuery(e.target.value);
                      setPage(0);
                      if (e.target.value && filter === "todo" && !kind) setFilter("all");
                    }}
                  />
                </label>
              </div>
              <div className="rc-controls">
                {options.map(([v, title]) => (
                  <button
                    key={v}
                    data-testid={"queue-" + v}
                    aria-pressed={v === filter}
                    onClick={() => switchTo(v)}
                  >
                    {title}
                  </button>
                ))}
                <select
                  value={status}
                  aria-label={t("Statut du suivi", "Follow-up status")}
                  onChange={(e) => {
                    setStatus(e.target.value);
                    setPage(0);
                    if (e.target.value) {
                      setFilter("all");
                      setKind(null);
                    }
                  }}
                >
                  <option value="">{t("Tous les statuts", "All statuses")}</option>
                  {followUpStatuses.map((s) => (
                    <option key={s} value={s}>
                      {l.status[s]}
                    </option>
                  ))}
                </select>
                {kind === "inactive" && (
                  <select
                    aria-label={t("Durée sans visite", "Time since last visit")}
                    value={age}
                    onChange={(e) => {
                      setPage(0);
                      setAge(Number(e.target.value));
                    }}
                  >
                    {[30, 60, 90].map((n) => (
                      <option key={n} value={n}>
                        {n} {t("jours et plus", "days or more")}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>
            <div className="rc-row rc-head">
              <span>Client</span>
              <span>{t("Motif de relance", "Reason")}</span>
              <span>{t("Dernier contact", "Last contact")}</span>
              <span>Action</span>
            </div>
            {view.rows.map(({ c, kinds, late, scheduled }) => {
              const o = c.relations?.orders,
                ref = o?.firstReady ?? o?.firstDue ?? o?.recent[0],
                identity = ref && orderIdentity(ref, t("fr", "en"));
              const valid = !!orderWhatsAppPhone(c.phone),
                blocked = refused(c);
              return (
                <div className="rc-row" key={c.id} data-testid={"follow-up-row-" + c.id}>
                  <Link href={base + "/" + c.id} className="rc-who">
                    <Avatar c={c} />
                    <span>
                      <strong>{c.name}</strong>
                      {allSites && <small>{c.relations?.siteName}</small>}
                      {scheduled ? (
                        <small className={late ? "rc-warn" : ""}>
                          {t("Rappel", "Reminder")} · {reminderLabel(c)}
                        </small>
                      ) : identity ? (
                        <small>
                          {identity.primary} {identity.reference}
                        </small>
                      ) : (
                        <small>{c.phone}</small>
                      )}
                    </span>
                  </Link>
                  <div className="rc-motives">
                    <div className="rc-line">
                      {kinds.map((k) => (
                        <span
                          key={k}
                          className={
                            "rc-chip hue" + Math.max(0, categories.indexOf(k as (typeof categories)[number]))
                          }
                        >
                          {mot[k]}
                        </span>
                      ))}
                    </div>
                    <small>
                      {[
                        pickupDelay(c, now, t),
                        o?.balance ? money(o.balance) : "",
                        kinds.includes("inactive") || c.atRisk
                          ? c.daysSinceLastVisit + " " + t("j sans visite", "days since visit")
                          : "",
                        kinds.includes("renew") && c.relations?.membership
                          ? dateLabel(c.relations.membership.expiry)
                          : "",
                        !kinds.length || blocked ? l.status[c.status] : "",
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </small>
                  </div>
                  <div className="rc-last">
                    {c.lastContactAt ? (
                      <>
                        <b>{formatBusinessDateTime(c.lastContactAt)}</b>
                        <small>{l.status[c.status]}</small>
                      </>
                    ) : (
                      <small>{t("Aucun contact", "No contact")}</small>
                    )}
                  </div>
                  <div className="rc-actions">
                    {canContact &&
                      !blocked &&
                      (valid ? (
                        <Link
                          className="rc-wa"
                          href={base + "/" + c.id + "?via=whatsapp" + (kind ? "&reason=" + kind : "")}
                        >
                          <MessageCircle />
                          WhatsApp
                        </Link>
                      ) : (
                        <div>
                          <button className="rc-wa" disabled>
                            <MessageCircle />
                            WhatsApp
                          </button>
                          <small>{phoneProblem(c.phone, t("fr", "en"))}</small>
                        </div>
                      ))}
                    <Link
                      href={base + "/" + c.id}
                      aria-label={t("Fiche de ", "Profile of ") + c.name}
                      className="rc-next"
                    >
                      <ChevronRight />
                    </Link>
                  </div>
                </div>
              );
            })}
            {!view.rows.length && (
              <div className="rc-pad">
                <p>{t("Aucun client pour cette sélection.", "No customers match this selection.")}</p>
                <button className="rc-link" onClick={() => switchTo("all")}>
                  {t("Voir tous les clients", "View all customers")}
                </button>
              </div>
            )}
            {view.pages > 1 && (
              <div className="rc-pad rc-controls">
                <button disabled={!view.current} onClick={() => setPage(view.current - 1)}>
                  {t("Précédent", "Previous")}
                </button>
                {view.from}–{view.to} / {filtered.length}
                <button disabled={view.current + 1 === view.pages} onClick={() => setPage(view.current + 1)}>
                  {t("Suivant", "Next")}
                </button>
              </div>
            )}
          </section>
          <FollowUpRevenueSummary customers={summary} symbol={symbol} />
        </div>
        <div className="rc-stack rc-rail">
          <section className="rc-card rc-pad rc-stack">
            <h2>{t("Suivi du jour", "Today’s progress")}</h2>
            <div className="rc-line">
              <div
                className="rc-ring"
                style={{ background: "conic-gradient(var(--rc-purple) " + percent + "%, var(--rc-soft) 0)" }}
              >
                <b>{percent}%</b>
              </div>
              <div>
                <b>
                  {handled} / {count} {t("traités", "handled")}
                </b>
                <small>
                  {todo.length} {t("à traiter", "to do")}
                </small>
              </div>
            </div>
            <small>
              {t("Un client peut cumuler plusieurs motifs.", "One customer may have several reasons.")}
            </small>
          </section>
          <section className="rc-card">
            <h2 className="rc-between rc-pad">
              {t("Rappels planifiés", "Reminders")}
              <CalendarClock />
            </h2>
            {scheduled.slice(0, 5).map(({ c, late }) => (
              <Link className="rc-agenda" key={c.id} href={base + "/" + c.id}>
                <AlarmClock className={late ? "rc-warn" : ""} />
                <div>
                  <b>{c.name}</b>
                  <small>{reminderLabel(c)}</small>
                </div>
                <ChevronRight />
              </Link>
            ))}
            {!scheduled.length && (
              <p className="rc-pad">{t("Aucun rappel planifié.", "No scheduled reminder.")}</p>
            )}
            <button className="rc-link rc-pad" onClick={() => switchTo("later")}>
              {t("Voir les rappels à venir", "View upcoming reminders")}
              <ArrowRight />
            </button>
          </section>
          <section className="rc-card rc-pad rc-stack">
            <h2>{t("Retours clients", "Customer returns")}</h2>
            {(["return_planned", "returned"] as const).map((k) => (
              <button
                key={k}
                className="rc-between"
                onClick={() => {
                  switchTo("all");
                  setStatus(k);
                }}
              >
                {l.status[k]}
                <em>{rows.filter((x) => x.c.status === k).length}</em>
              </button>
            ))}
            <small>
              {t(
                "Seule une nouvelle commande non annulée après le contact confirme un retour.",
                "Only a new non-cancelled order after the contact confirms a return.",
              )}
            </small>
          </section>
        </div>
      </div>
      <Dialog open={picking} onOpenChange={setPicking}>
        <DialogContent className="max-h-[86dvh] overflow-auto">
          <DialogHeader>
            <DialogTitle>{t("Choisir un client", "Choose a customer")}</DialogTitle>
          </DialogHeader>
          <input
            className="border rounded-lg p-3 w-full"
            type="search"
            aria-label={t("Nom ou numéro", "Name or phone")}
            placeholder={t("Nom ou téléphone", "Name or phone")}
            value={pick}
            onChange={(e) => setPick(e.target.value)}
          />
          {lookup.slice(0, 25).map((c) => (
            <Link
              className="flex justify-between gap-2 border-b py-3"
              key={c.id}
              href={base + "/" + c.id + "?via=whatsapp"}
            >
              {c.name}
              <small>{c.phone}</small>
            </Link>
          ))}
          {!lookup.length && <p>{t("Aucun client trouvé.", "No customer found.")}</p>}
          {lookup.length > 25 && (
            <small>
              {t(
                "Les 25 premiers résultats sont affichés. Affinez votre recherche si nécessaire.",
                "Showing the first 25 results. Refine your search if needed.",
              )}
            </small>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

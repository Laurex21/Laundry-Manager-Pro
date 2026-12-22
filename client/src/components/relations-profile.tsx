import { Link } from "wouter";
import { useTranslation } from "react-i18next";
import {
  MessageCircle,
  Phone,
  MessageSquareText,
  CalendarClock,
  NotebookPen,
  ChevronRight,
  UserRound,
} from "lucide-react";
import { orderIdentity } from "@shared/order-identifiers";
import { followUpChannels, type FollowUpDetail, type FollowUpInput } from "@shared/customer-follow-up";
import { formatBusinessDateTime } from "@/lib/date-time";
import { followUpLabels } from "@/lib/follow-up-labels";
import {
  classify,
  labels,
  pickupDelay,
  price,
  localDay,
  dateLabel,
  reminderLabel,
  refused,
  type Text,
} from "@/lib/customer-relations";
import { phoneProblem } from "@/lib/order-whatsapp";
import { Avatar } from "./relations-overview";
import { FollowUpRevenueAmount } from "./customer-follow-up-revenue";

export const channelIcons = { whatsapp: MessageCircle, call: Phone, sms: MessageSquareText };
export function RelationsProfile({
  data,
  symbol,
  t,
  customerAccess,
  canContact,
  canWrite,
  prepare,
  record,
}: {
  data: FollowUpDetail;
  symbol: string;
  t: Text;
  customerAccess: boolean;
  canContact: boolean;
  canWrite: boolean;
  prepare: (c: FollowUpInput["channel"]) => void;
  record: () => void;
}) {
  const { t: tr, i18n } = useTranslation(),
    fr = t("fr", "en") === "fr",
    l = followUpLabels(fr),
    c = data.customer;
  const o = c.relations?.orders,
    m = c.relations?.membership,
    money = (n: number) => price(n, symbol, fr);
  const now = new Date();
  const action = classify(c, now);
  const problem = refused(c)
    ? t("Refus enregistré. Relances suspendues.", "Customer declined. Follow-ups paused.")
    : phoneProblem(c.phone, i18n.language);
  const history = [
    ...new Map(
      [o?.firstReady, o?.firstDue, ...(o?.recent ?? [])].flatMap((x) => (x ? [[x.id, x] as const] : [])),
    ).values(),
  ];
  const facts = [
    [t("Dernière visite", "Last visit"), c.lastVisitAt ? formatBusinessDateTime(c.lastVisitAt) : "—"],
    [
      t("Sans visite depuis", "Last visit"),
      c.daysSinceLastVisit == null ? "—" : c.daysSinceLastVisit + t(" j", " days"),
    ],
    [
      t("Fréquence habituelle", "Usual interval"),
      c.avgDaysBetweenVisits ? Number(c.avgDaysBetweenVisits.toFixed(1)) + t(" j", " days") : "—",
    ],
    [t("Relances effectuées", "Recorded contacts"), c.contactCount],
  ];
  return (
    <div className="rc-profile">
      <div className="rc-stack">
        <section className="rc-card rc-pad rc-stack">
          <div className="rc-who">
            <Avatar c={c} />
            <div>
              <h2>{c.name}</h2>
              <small>{c.phone || "—"}</small>
              <small>{c.email}</small>
            </div>
          </div>
          <div className="rc-line">
            <span className="rc-chip hue2">{l.status[c.status]}</span>
            {c.atRisk && <span className="rc-chip hue3">{t("À risque", "At risk")}</span>}
          </div>
          {canContact && (
            <>
              <div className="rc-controls">
                {followUpChannels.map((ch) => {
                  const Icon = channelIcons[ch];
                  return (
                    <button
                      key={ch}
                      className={ch === "whatsapp" ? "rc-wa" : ""}
                      onClick={() => prepare(ch)}
                      disabled={!!problem}
                    >
                      <Icon />
                      {ch === "call" ? t("Appeler", "Call") : l.channel[ch]}
                    </button>
                  );
                })}
              </div>
              {problem && <small className="rc-warn">{problem}</small>}
            </>
          )}
          {canWrite && (
            <button onClick={record} className="rc-link">
              <NotebookPen />
              {t("Consigner un échange", "Record a contact")}
            </button>
          )}
          {customerAccess && (
            <Link className="rc-link" href={"/customers/" + c.id}>
              <UserRound />
              {t("Ouvrir la fiche client complète", "Open full customer profile")}
            </Link>
          )}
        </section>
        <section className="rc-card rc-pad rc-stack">
          <h2>{t("Prochaine action", "Next action")}</h2>
          <div className="rc-line">
            <CalendarClock />
            {refused(c)
              ? t("Relances suspendues", "Follow-ups paused")
              : action.scheduled
                ? reminderLabel(c)
                : action.done
                  ? t("Échange enregistré aujourd’hui", "Contact logged today")
                  : action.todo
                    ? t("À contacter", "To contact")
                    : t("Aucun rappel planifié", "No reminder scheduled")}
          </div>
          {!refused(c) && (
            <div className="rc-line">
              {action.kinds.map((k) => (
                <span className="rc-chip hue0" key={k}>
                  {labels(t)[k]}
                </span>
              ))}
              {o?.balance ? <b>{money(o.balance)}</b> : null}
              {o?.firstReady && <small>{pickupDelay(c, now, t)}</small>}
            </div>
          )}
          <small>
            {c.returnedAt
              ? t("Retour confirmé le ", "Return confirmed on ") + formatBusinessDateTime(c.returnedAt)
              : t(
                  "Une promesse ne confirme pas le retour du client.",
                  "A promise does not confirm a return.",
                )}
          </small>
        </section>
        {m !== undefined && (
          <section className="rc-card rc-pad rc-stack">
            <h2>{t("Abonnement", "Membership")}</h2>
            {m ? (
              <>
                <div className="rc-between">
                  <strong>{m.name}</strong>
                  <span className="rc-chip hue2">
                    {tr(
                      "membership_status_" +
                        (m.status === "active" && m.expiry < localDay(new Date()) ? "expired" : m.status),
                      { defaultValue: m.status },
                    )}
                  </span>
                </div>
                <small>
                  {t("Échéance", "Expiry")} · {dateLabel(m.expiry)}
                </small>
                {m.renewal && m.renewal !== m.expiry && (
                  <small>
                    {t("Renouvellement", "Renewal")} · {dateLabel(m.renewal)}
                  </small>
                )}
                {m.status === "active" && m.expiry >= localDay(new Date()) && (
                  <p>
                    {[
                      m.kg != null ? Number(m.kg) + t(" kg restants", " kg left") : "",
                      m.pieces != null ? m.pieces + t(" pièces restantes", " pieces left") : "",
                      m.orders != null ? m.orders + t(" commandes restantes", " orders left") : "",
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                )}
              </>
            ) : (
              <small>{t("Aucune formule", "No membership")}</small>
            )}
          </section>
        )}
      </div>
      <div className="rc-stack">
        {o && (
          <section className="rc-card">
            <div className="rc-facts">
              {[
                [t("Commandes", "Orders"), o.count],
                ...(o.paid != null
                  ? [
                      [t("Montant versé", "Amount paid"), money(o.paid)],
                      [t("Solde à relancer", "Outstanding for follow-up"), money(o.balance ?? 0)],
                    ]
                  : []),
              ].map(([k, v]) => (
                <div key={k}>
                  <small>{k}</small>
                  <strong>{v}</strong>
                </div>
              ))}
            </div>
            <h2 className="rc-pad">
              {t("Commandes à suivre et dernières commandes", "Priority and recent orders")}
            </h2>
            {history.map((row) => {
              const id = orderIdentity(row, i18n.language);
              return (
                <Link key={row.id} href={"/orders/" + row.id} className="rc-agenda">
                  <div>
                    <strong>{id.primary}</strong>
                    <small>{id.reference}</small>
                  </div>
                  <span className="rc-chip hue0">
                    {row.blocked
                      ? t("En reprise", "Rework")
                      : tr("stage_" + row.status, {
                          defaultValue: row.status === "delivered" ? t("Remise", "Delivered") : row.status,
                        })}
                  </span>
                  {row.balance != null && <b>{row.balance ? money(row.balance) : t("Soldée", "Paid")}</b>}
                  <ChevronRight />
                </Link>
              );
            })}
            <small className="rc-pad">
              {t(
                "Hors annulations et demandes en attente. Les reprises ouvertes sont exclues du solde à relancer.",
                "Excludes cancellations and pending requests. Open rework is excluded from balances for follow-up.",
              )}
            </small>
          </section>
        )}
        <section className="rc-card rc-pad">
          <div className="rc-facts">
            {facts.map(([k, v]) => (
              <div key={k}>
                <small>{k}</small>
                <b>{v}</b>
              </div>
            ))}
          </div>
          <FollowUpRevenueAmount customer={c} symbol={symbol} />
        </section>
        <section className="rc-card rc-pad rc-stack">
          <h2>
            {t("Historique des relances", "Contact history")} <em>{data.events.length}</em>
          </h2>
          {!data.events.length && (
            <p>
              {t(
                "Aucune relance enregistrée pour ce client.",
                "No contacts have been recorded for this customer.",
              )}
            </p>
          )}
          {data.events.map((e) => {
            const Icon = channelIcons[e.channel];
            return (
              <article key={e.id} className="rc-event">
                <span className="rc-tile hue4">
                  <Icon />
                </span>
                <div>
                  <div className="rc-between">
                    <b>{l.channel[e.channel]}</b>
                    <small>{formatBusinessDateTime(e.createdAt)}</small>
                  </div>
                  <span className="rc-chip hue2">{l.outcome[e.outcome]}</span>
                  <p className="whitespace-pre-wrap">{e.note}</p>
                  <small>
                    {t("Enregistré par ", "Recorded by ")}
                    {e.actorName}
                    {e.nextReminderDate ? " · " + t("Rappel", "Reminder") + " " + reminderLabel(e) : ""}
                  </small>
                </div>
              </article>
            );
          })}
        </section>
      </div>
    </div>
  );
}

import { useState } from "react";
import { orderWhatsAppPhone } from "@shared/order-whatsapp";
import { followUpChannels, type FollowUpDetail, type FollowUpInput } from "@shared/customer-follow-up";
import { ArrowLeft, RotateCcw } from "lucide-react";
import {
  classify,
  labels,
  localDay,
  messageFor,
  price,
  refused,
  type Reason,
  type Text,
} from "@/lib/customer-relations";
import { followUpLabels } from "@/lib/follow-up-labels";
import { formatBusinessDateTime } from "@/lib/date-time";
import { phoneProblem } from "@/lib/order-whatsapp";
import { useWhatsAppLauncher } from "./whatsapp-launcher";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "./ui/dialog";
import { Avatar } from "./relations-overview";
import { channelIcons } from "./relations-profile";

type Channel = FollowUpInput["channel"];
export function ContactCentre({
  data,
  channel,
  change,
  t,
  symbol,
  initialReason,
  prepared,
  back,
  record,
  reload,
  now,
}: {
  data: FollowUpDetail;
  channel: Channel;
  change: (ch: Channel) => void;
  t: Text;
  symbol: string;
  initialReason: string | null;
  prepared?:string;
  back: () => void;
  record: () => void;
  reload: () => Promise<FollowUpDetail | undefined>;
  now: Date;
}) {
  const fr = t("fr", "en") === "fr",
    c = data.customer,
    l = followUpLabels(fr),
    mot = labels(t),
    { openWhatsApp } = useWhatsAppLauncher();
  const kinds: Reason[] = [...classify(c, now).kinds, "follow"];
  // A custom threshold can be earlier than the default CRM classification.
  if (prepared && (initialReason === "ready" || initialReason === "balance" || initialReason === "renew")
      && !kinds.includes(initialReason)) kinds.unshift(initialReason);
  const template = (reason: Reason) => prepared && reason === initialReason
    ? prepared
    : messageFor(c, reason, t, (v) => price(v, symbol, fr));
  const [reason, setReason] = useState<Reason>(() => kinds.find((k) => k === initialReason) ?? kinds[0]);
  const [draft, setDraft] = useState(() => template(reason));
  const [source, setSource] = useState(() => template(reason));
  const [checking, setChecking] = useState(false),
    [review, setReview] = useState(""),
    [error, setError] = useState(""),
    [opened, setOpened] = useState(false);
  const phone = orderWhatsAppPhone(c.phone);
  const problem = refused(c)
    ? t("Relances suspendues après un refus.", "Customer declined further contact.")
    : phoneProblem(c.phone, fr ? "fr" : "en");
  const stale = !kinds.includes(reason) || source !== template(reason);
  const Icon = channelIcons[channel],
    call = channel === "call";
  const fingerprint = (d: FollowUpDetail) =>
    JSON.stringify([
      d.customer.id,
      d.customer.siteId,
      d.customer.name,
      d.customer.phone,
      d.customer.lastContactAt,
      d.customer.relations,
      d.customer.lastOutcome,
    ]);
  function restore(k: Reason) {
    const next = kinds.includes(k) ? k : kinds[0];
    setReason(next);
    setDraft(template(next));
    setSource(template(next));
    setError("");
    setOpened(false);
  }
  async function check() {
    if (checking || problem || !draft.trim() || stale) return;
    setChecking(true);
    setError("");
    try {
      const updated = await reload();
      if (!updated || fingerprint(updated) !== fingerprint(data)) {
        setError(
          t(
            "La fiche a changé. Vérifiez le message et le destinataire.",
            "Details changed. Check the message and recipient.",
          ),
        );
        return;
      }
      setReview(fingerprint(data));
    } catch {
      setError(t("Vérification impossible. Réessayez en ligne.", "Verification failed. Try again online."));
    } finally {
      setChecking(false);
    }
  }
  function launch() {
    if (!phone || problem || stale || review !== fingerprint(data)) return;
    setReview("");
    setOpened(true);
    if (channel === "whatsapp") openWhatsApp({ phone, text: draft.trim() });
    else if (call) window.location.href = "tel:+" + phone;
    else
      window.location.href =
        "sms:+" +
        phone +
        (/iPhone|iPad|iPod/.test(navigator.userAgent) ? "&" : "?") +
        "body=" +
        encodeURIComponent(draft.trim());
  }
  const last = data.events[0];
  return (
    <div className="rc-compose">
      <section className="rc-card rc-stack rc-pad">
        <div className="rc-between">
          <h2>{t("Préparer la relance", "Prepare follow-up")}</h2>
          <button className="rc-link" onClick={back}>
            <ArrowLeft />
            {t("Fiche client", "Profile")}
          </button>
        </div>
        <div className="rc-who">
          <Avatar c={c} />
          <div>
            <b>{c.name}</b>
            <small>{c.phone}</small>
          </div>
        </div>
        <div className="rc-controls">
          {followUpChannels.map((ch) => {
            const I = channelIcons[ch];
            return (
              <button
                key={ch}
                onClick={() => {
                  change(ch);
                  setOpened(false);
                }}
                aria-pressed={channel === ch}
                disabled={checking || !!problem}
              >
                <I />
                {ch === "call" ? t("Appel", "Call") : l.channel[ch]}
              </button>
            );
          })}
        </div>
        <label>
          {t("Motif", "Reason")}
          <select disabled={checking} value={reason} onChange={(e) => restore(e.target.value as Reason)}>
            {kinds.map((k) => (
              <option key={k} value={k}>
                {mot[k]}
              </option>
            ))}
          </select>
        </label>
        <div>
          <div className="rc-between">
            <label htmlFor="rc-draft">
              {call ? t("Guide d’appel", "Call script") : t("Message personnalisé", "Personal message")}
            </label>
            <button className="rc-link" disabled={checking} onClick={() => restore(reason)}>
              <RotateCcw />
              {t("Modèle", "Template")}
            </button>
          </div>
          <textarea
            id="rc-draft"
            disabled={checking}
            rows={5}
            maxLength={1600}
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              setOpened(false);
            }}
          />
          <small>{draft.length} / 1 600</small>
        </div>
        {last && localDay(new Date(last.createdAt)) === localDay(now) && (
          <small className="rc-warn">
            {t(
              "Déjà contacté aujourd’hui. Vérifiez le dernier échange.",
              "Already contacted today. Check the latest contact.",
            )}
          </small>
        )}
        {(problem || error || stale) && (
          <p role="alert" className="rc-warn">
            {problem ||
              (stale
                ? t(
                    "Données modifiées. Rechargez le modèle avant de continuer.",
                    "Details changed. Reload the template to continue.",
                  )
                : error)}
          </p>
        )}
        <div className="rc-controls">
          <button onClick={record} disabled={checking}>
            {t("Consigner un échange", "Record a contact")}
          </button>
          <button
            className="rc-primary"
            data-testid="review-message"
            disabled={!draft.trim() || !!problem || stale || checking}
            onClick={check}
          >
            <Icon />
            {checking
              ? t("Vérification…", "Checking…")
              : call
                ? t("Vérifier le numéro", "Check number")
                : t("Valider le message", "Review message")}
          </button>
        </div>
        {opened && (
          <p role="status">
            {t(
              "Après l’échange réel, consignez son résultat. L’ouverture ne confirme aucun envoi.",
              "Record the outcome after the actual contact. Opening an app does not confirm sending.",
            )}
          </p>
        )}
      </section>
      <div className="rc-stack">
        <section className="rc-card">
          <h2 className="rc-pad">
            {t("Aperçu", "Preview")} · {l.channel[channel]}
          </h2>
          <div className="rc-chat">
            <p>{draft}</p>
          </div>
          <small className="rc-pad">
            {t(
              "Vous gardez la main sur l’envoi depuis votre appareil.",
              "You control sending from your device.",
            )}
          </small>
        </section>
        {last && (
          <section className="rc-card rc-pad rc-stack">
            <h2>{t("Dernier échange", "Last contact")}</h2>
            <small>
              {l.channel[last.channel]} · {formatBusinessDateTime(last.createdAt)} · {last.actorName}
            </small>
            <b>{l.outcome[last.outcome]}</b>
            <p>{last.note}</p>
          </section>
        )}
      </div>
      <Dialog open={!!review} onOpenChange={(v) => !v && setReview("")}>
        <DialogContent className="max-h-[86dvh] overflow-auto">
          <DialogHeader>
            <DialogTitle>
              {l.channel[channel]} · {c.name}
            </DialogTitle>
            <DialogDescription>
              {c.phone} · {c.relations?.siteName}
            </DialogDescription>
          </DialogHeader>
          <p className="whitespace-pre-wrap break-words">{draft}</p>
          <small>
            {t(
              "L’ouverture de l’application ne crée aucune relance automatique.",
              "Opening the app does not automatically record a contact.",
            )}
          </small>
          {(review !== fingerprint(data) || problem || stale) && (
            <p role="alert">
              {t("La fiche a changé. Relisez le message.", "Details changed. Review the message.")}
            </p>
          )}
          <div className="rc rc-controls">
            <button onClick={() => setReview("")}>{t("Modifier", "Edit")}</button>
            <button
              disabled={!!problem || stale || review !== fingerprint(data)}
              className="rc-primary"
              onClick={launch}
            >
              {call ? t("Appeler", "Call") : t("Ouvrir ", "Open ") + l.channel[channel]}
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

import { useState, useRef, useEffect, type FormEvent } from "react";
import { Link, useParams, useSearch } from "wouter";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useAuth } from "@/hooks/use-auth";
import { useCurrency } from "@/hooks/use-currency";
import { UpgradePrompt } from "@/components/upgrade-prompt";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Loader2, ArrowLeft, Check } from "lucide-react";
import { followUpLabels } from "@/lib/follow-up-labels";
import { clientTimeZoneHeaders } from "@/lib/queryClient";
import { historicalSite } from "@/lib/access-feedback";
import { composeMessage } from "@shared/automations";
import {pendingAlert,type AgencyFeed} from "@shared/agency-alerts";
import {notificationUrl} from "@/hooks/use-notifications";
import { price, localDay, reminderInstant, base } from "@/lib/customer-relations";
import { RelationsOverview } from "@/components/relations-overview";
import { RelationsProfile } from "@/components/relations-profile";
import { ContactCentre } from "@/components/relations-contact";
import {
  followUpChannels,
  followUpOutcomes,
  type FollowUpCustomer,
  type FollowUpDetail,
  type FollowUpInput,
} from "@shared/customer-follow-up";
import "./customer-relations.css";

async function request(url: string, body?: unknown) {
  const response = await fetch(url, {
    credentials: "include",
    headers: {
      ...clientTimeZoneHeaders(),
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    ...(body !== undefined ? { method: "POST", body: JSON.stringify(body) } : {}),
  });
  const value = await response.json();
  if (!response.ok) throw Error(value.code || "FOLLOW_UP_UNAVAILABLE");
  return value;
}
export default function CustomerFollowUps() {
  const { hasFeature, currentSite, user } = useAuth();
  const search = useSearch();
  const { i18n } = useTranslation();
  const fr = i18n.language.startsWith("fr");
  const { id } = useParams<{ id?: string }>();
  if (!hasFeature("analytics"))
    return (
      <UpgradePrompt
        title={fr ? "Suivi des relances clients" : "Customer follow-up"}
        description={
          fr
            ? "Repérez les clients qui tardent à revenir et conservez le résultat de chaque contact."
            : "Identify overdue customers and keep a record of every contact."
        }
        requiredPlan="Pro"
      />
    );
  if (id && (!Number.isSafeInteger(Number(id)) || Number(id) <= 0))
    return <p role="alert">{fr ? "Client introuvable." : "Customer not found."}</p>;
  return (
    <FollowUpWorkspace
      key={JSON.stringify([id, search, currentSite?.id, user?.id, user?.accessProfile])}
      id={id ? Number(id) : null}
    />
  );
}
export function FollowUpWorkspace({ id }: { id: number | null }) {
  const symbol = useCurrency((state) => state.getSymbol());
  const { i18n } = useTranslation();
  const fr = i18n.language.startsWith("fr"),
    text = (a: string, b: string) => (fr ? a : b),
    labels = followUpLabels(fr);
  const { currentSite, user, canWrite, canContactCustomers, canAccess } = useAuth();
  const scope = currentSite?.id ?? "all",
    qc = useQueryClient(),
    params = new URLSearchParams(useSearch());
  const write = !!currentSite && !historicalSite(user) && canWrite("customerFollowUps");
  const contact = write && canContactCustomers;
  const qkey = ["/api/customer-follow-ups", scope, user?.id, user?.accessProfile, "relations"];
  const list = useQuery<FollowUpCustomer[]>({
    queryKey: qkey,
    enabled: id === null,
    queryFn: () => request("/api" + base + "?relations=1"),
    refetchInterval: 60_000,
    refetchOnReconnect: "always",
    refetchOnMount: "always",
  });
  const detail = useQuery<FollowUpDetail>({
    queryKey: [...qkey, id],
    enabled: id !== null,
    queryFn: () => request("/api" + base + "/" + id + "?relations=1"),
    refetchInterval: 60_000,
    refetchOnReconnect: "always",
    refetchOnMount: "always",
  });
  const auto = params.get("auto");
  const resolveDraft = async () => {
    if (!auto || !currentSite || !contact) return;
    const feed: AgencyFeed = await request(notificationUrl(currentSite.id));
    if (feed.siteId !== currentSite.id) return;
    const item=feed.items.find(a=>a.key===auto && a.href===base+"/"+id && a.contact==="allowed" && pendingAlert(a,Date.now()));
    if(!item?.automation || item.automation.mode!=="validate")return;
    return item.automation;
  };
  const rule=useQuery({
    queryKey:[...qkey,id,"automation",auto], enabled:!!(auto && currentSite && contact && id),
    queryFn: async()=> (await resolveDraft())??null, refetchOnMount:"always",refetchInterval:30000,
  });
  const initial = followUpChannels.find((x) => x === params.get("via"));
  const [compose, setCompose] = useState(!!initial),
    [recording, setRecording] = useState(false),
    [time, setTime] = useState("");
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const clock = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(clock);
  }, []);
  const [channel, setChannel] = useState<FollowUpInput["channel"]>(initial ?? "call"),
    [outcome, setOutcome] = useState<FollowUpInput["outcome"]>("contacted"),
    [note, setNote] = useState(""),
    [reminder, setReminder] = useState("");
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [success, setSuccess] = useState("");
  const submitting = useRef(false),
    eventId = useRef(crypto.randomUUID());

  const failures: Record<string, string> = {
    SAAS_FEATURE_REQUIRED: text(
      "Cet espace est réservé aux formules Pro et Business.",
      "This workspace requires Pro or Business.",
    ),
    SAAS_SITE_READ_ONLY: text(
      "Cette boutique est consultable en historique uniquement. Sélectionnez une boutique active.",
      "This site is historical only. Select an active site.",
    ),
    SELECT_SITE_REQUIRED: text(
      "Sélectionnez une boutique précise avant d’enregistrer une relance.",
      "Select a specific site before recording a contact.",
    ),
    CUSTOMER_NOT_FOUND: text(
      "Ce client est introuvable dans les boutiques auxquelles vous avez accès.",
      "This customer was not found in your authorised sites.",
    ),
    REMINDER_IN_PAST: text(
      "Choisissez une date et, si précisée, une heure à venir.",
      "Choose today or a later date and a future time if specified.",
    ),
    FOLLOW_UP_MIGRATION_REQUIRED: text(
      "L’espace de relance est en cours de préparation. L’historique client reste accessible.",
      "The follow-up workspace is being prepared. Customer history remains available.",
    ),
    FOLLOW_UP_CONFLICT: text(
      "Cette relance a peut-être déjà été enregistrée. Vérifiez l’historique avant de recommencer.",
      "This contact may already have been recorded. Check the history before trying again.",
    ),
    INVALID_FOLLOW_UP: text(
      "Vérifiez le moyen de contact, le résultat, le compte rendu et la date de rappel.",
      "Check the channel, outcome, notes and reminder date.",
    ),
  };
  const failure = (code: string) =>
    failures[code] ??
    text(
      "Le suivi n’a pas pu être chargé ou enregistré. Réessayez sans créer un second contact.",
      "The follow-up could not be loaded or saved. Retry without creating a second contact.",
    );
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (submitting.current || !id || !write || detail.data?.customer.siteId !== currentSite?.id) return;
    const next = outcome === "declined" ? "" : reminder;
    const at = reminderInstant(next, time);
    if (next && time && (!at || Date.parse(at) <= Date.now())) {
      setError(failures.REMINDER_IN_PAST);
      return;
    }
    if (note.trim().length < 3 || note.trim().length > 2000) {
      setError(failures.INVALID_FOLLOW_UP);
      return;
    }
    submitting.current = true;
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      await request(`/api/customer-follow-ups/${id}/events`, {
        id: eventId.current,
        channel,
        outcome,
        note: note.trim(),
        nextReminderDate: next || null,
        nextReminderAt: at,
      });
      eventId.current = crypto.randomUUID();
      setNote("");
      setReminder("");
      setTime("");
      setOutcome("contacted");
      setSuccess(
        text(
          "Relance enregistrée. La date et l’auteur ont été sauvegardés.",
          "Contact recorded. The date and author were saved.",
        ),
      );
      setRecording(false);
      void qc.invalidateQueries({queryKey:["/api/notifications"]});
      void qc.invalidateQueries({queryKey:["/api/automations"]});
      setCompose(false);
      await qc.invalidateQueries({ queryKey: ["/api/customer-follow-ups"] });
    } catch (e) {
      setError(failure(e instanceof Error ? e.message : ""));
      await qc.invalidateQueries({ queryKey: ["/api/customer-follow-ups"] });
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }
  const activeQuery = id === null ? list : detail;
  if (activeQuery.isLoading)
    return (
      <p className="flex items-center gap-2 p-5">
        <Loader2 className="h-5 w-5 animate-spin" />
        {text("Chargement des relances…", "Loading follow-ups…")}
      </p>
    );
  if (
    activeQuery.error &&
    (!activeQuery.data ||
      [
        "SAAS_FEATURE_REQUIRED",
        "TEAM_ACCESS_DENIED",
        "AGENCY_ACCESS_REVOKED",
        "CUSTOMER_NOT_FOUND",
        "AUTH_REQUIRED",
      ].includes(activeQuery.error.message))
  )
    return (
      <Card>
        <CardContent className="space-y-4 p-6">
          <p role="alert">{failure(activeQuery.error.message)}</p>
          <Button variant="outline" onClick={() => void activeQuery.refetch()}>
            {text("Réessayer", "Retry")}
          </Button>
          <Link className="block text-primary underline" href="/customers">
            {text("Voir les clients", "View customers")}
          </Link>
        </CardContent>
      </Card>
    );

  const canOrders = canAccess("customers") && canAccess("orders");
  const staleNotice = activeQuery.error ? (
    <p role="alert" className="bg-amber-100 text-amber-950 rounded-lg p-3">
      {text(
        "Actualisation impossible. Dernières données disponibles.",
        "Refresh failed. Showing previous data.",
      )}{" "}
      <button className="underline" onClick={() => void activeQuery.refetch()}>
        {text("Réessayer", "Retry")}
      </button>
    </p>
  ) : null;
  if (id === null)
    return (
      <>
        {staleNotice}
        <RelationsOverview
          clients={list.data ?? []}
          symbol={symbol}
          t={text}
          canContact={contact}
          orders={canOrders}
          payments={canOrders && canAccess("payments")}
          plans={canAccess("customers") && canAccess("memberships")}
          allSites={!currentSite}
          now={now}
        />
      </>
    );
  const data = detail.data;
  if (!data) return null;
  const here = write && currentSite?.id === data.customer.siteId,
    centre = compose && contact && here;
  const author =
    [user?.firstName, user?.lastName].filter(Boolean).join(" ") ||
    text("Votre compte connecté", "Your signed-in account");
  const record = () => {
    setSuccess("");
    setError("");
    setRecording(true);
  };
  return (
    <div className="rc" data-testid="follow-up-detail">
      {staleNotice}
      <Link className="rc-link mb-3" href={base}>
        <ArrowLeft />
        {text("Relations clients et relances", "Customer relations and follow-ups")}
      </Link>
      <header className="rc-title">
        <div>
          <h1>
            {centre
              ? text("Centre de communication", "Communication centre")
              : text("Fiche client", "Customer profile")}
          </h1>
          <small>{data.customer.relations?.siteName}</small>
        </div>
      </header>
      {!here && (
        <p className="rc-pad" role="status">
          {!currentSite ? failures.SELECT_SITE_REQUIRED : text("Consultation seule", "Read only")}
        </p>
      )}
      {success && (
        <p role="status" className="rc-pad text-emerald-700">
          {success}
        </p>
      )}
      {centre && auto && (!rule.data || rule.isError) ? (
        <p role="status">{rule.isLoading?text("Vérification…","Checking…"):text("Ce rappel n’est plus disponible. Revenez aux notifications.","Reminder unavailable. Return to notifications.")} <Link href="/notifications">Notifications</Link></p>
      ) : centre ? (
        <ContactCentre
          key={auto||"manual"}
          prepared={rule.data?.fields && rule.data.template ? composeMessage(rule.data.template,rule.data.fields,n=>price(n,symbol,text("fr","en")==="fr")) : undefined}
          data={data}
          channel={channel}
          change={setChannel}
          now={now}
          initialReason={params.get("reason")}
          t={text}
          symbol={symbol}
          back={() => setCompose(false)}
          record={record}
          reload={async () => {
            if(auto && JSON.stringify(await resolveDraft())!==JSON.stringify(rule.data)) {
              void rule.refetch();
              return undefined;
            }
            return (await detail.refetch({throwOnError:true})).data;
          }}
        />
      ) : (
        <RelationsProfile
          data={data}
          symbol={symbol}
          t={text}
          customerAccess={canAccess("customers")}
          canContact={contact && here}
          canWrite={here}
          prepare={(ch) => {
            setChannel(ch);
            setCompose(true);
            setSuccess("");
            window.scrollTo({ top: 0 });
          }}
          record={record}
        />
      )}
      <Dialog
        open={recording && here}
        onOpenChange={(v) => {
          if (!busy) setRecording(v);
        }}
      >
        <DialogContent className="max-h-[90dvh] overflow-auto">
          <DialogHeader>
            <DialogTitle>
              {text("Consigner un échange", "Record a contact")} · {data.customer.name}
            </DialogTitle>
          </DialogHeader>
          <small>
            {text("Date et auteur enregistrés automatiquement", "Date and author saved automatically")} ·{" "}
            {author}
          </small>
          <form onSubmit={submit} className="space-y-4">
            <fieldset disabled={busy || !write} className="space-y-4">
              <legend className="sr-only">{text("Nouvelle relance", "New contact")}</legend>
              <label className="block text-sm font-medium">
                {text("Moyen de contact", "Contact channel")}
                <select
                  className="mt-2 min-h-11 w-full rounded-md border bg-background px-3"
                  value={channel}
                  onChange={(e) => setChannel(e.target.value as typeof channel)}
                >
                  {followUpChannels.map((s) => (
                    <option key={s} value={s}>
                      {labels.channel[s]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-sm font-medium">
                {text("Résultat de l’échange", "Contact outcome")}
                <select
                  className="mt-2 min-h-11 w-full rounded-md border bg-background px-3"
                  value={outcome}
                  onChange={(e) => setOutcome(e.target.value as typeof outcome)}
                >
                  {followUpOutcomes.map((s) => (
                    <option key={s} value={s}>
                      {labels.outcome[s]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-sm font-medium">
                {text("Compte rendu", "Notes")}
                <Textarea
                  className="mt-2 min-h-28"
                  minLength={3}
                  maxLength={2000}
                  required
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder={text(
                    "Ce qui a été dit, disponibilité du client, suite à donner…",
                    "What was discussed, customer availability, next steps…",
                  )}
                />
              </label>
              <label className="block text-sm font-medium">
                {text("Prochain rappel (facultatif)", "Next reminder (optional)")}
                <Input
                  className="mt-2"
                  type="date"
                  disabled={outcome === "declined"}
                  min={localDay(now)}
                  value={reminder}
                  onInput={(e) => setReminder(e.currentTarget.value)}
                  onChange={(e) => setReminder(e.target.value)}
                />
              </label>
              {reminder && outcome !== "declined" && (
                <label className="block text-sm font-medium">
                  {text("Heure locale (facultative)", "Local time (optional)")}
                  <Input type="time" value={time} onChange={(e) => setTime(e.target.value)} />
                </label>
              )}
              {outcome === "declined" && (
                <small>{text("Les relances seront suspendues.", "Further contacts will be paused.")}</small>
              )}
              <Button
                className="h-auto min-h-12 w-full whitespace-normal"
                type="submit"
                disabled={busy || !write}
              >
                {busy ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <Check className="mr-2 h-4 w-4" />
                )}
                {busy ? text("Enregistrement…", "Saving…") : text("Enregistrer la relance", "Save contact")}
              </Button>
            </fieldset>
          </form>
          {error && (
            <p role="alert" className="rounded-md bg-red-50 p-3 text-sm text-red-800">
              {error}
            </p>
          )}
          {success && (
            <p role="status" className="rounded-md bg-green-50 p-3 text-sm text-green-900">
              {success}
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            {text(
              "Ouvrir WhatsApp ou lancer un appel ne crée aucune relance automatiquement. Aucun message n’est envoyé par cet enregistrement.",
              "Opening WhatsApp or starting a call does not record a contact automatically. Saving this record sends no message.",
            )}
          </p>
        </DialogContent>
      </Dialog>
    </div>
  );
}

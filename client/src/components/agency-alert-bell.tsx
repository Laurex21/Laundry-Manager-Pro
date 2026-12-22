import { OrderIdentity } from "@/components/order-identity";
import { AgencyPushSettings } from "./agency-push-settings";
import { useEffect, useRef, useState } from "react";
import {useNotifications} from "@/hooks/use-notifications";
import { useTranslation } from "react-i18next";
import { Link } from "wouter";
import { Bell, Volume2, VolumeX } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { alertKinds, alertOccurrence } from "@shared/agency-alerts";
import { createRequestChime } from "@/lib/request-chime";
import { nextAlertSound, type AlertMode, type AlertPreferences } from "@/lib/agency-alert-preferences";

export const alertLabels = {
  fr: {
    available:"Commande prête",welcome:"Nouveau client",review:"Avis après retrait",sleep:"Client inactif",stock:"Stock faible",machine:"Entretien machine",cash:"Clôture de caisse",expense:"Dépense importante",load:"Charge de travail",
    title: "Alertes de l’agence", empty: "Aucune alerte à traiter.", loading: "Chargement des alertes…",
    error: "Impossible d’actualiser les alertes.", settings: "Préférences sur cet appareil",
    centre: "Centre de notifications", late: "Retard de production", cancel: "Annulation demandée", rework: "Reprise à contrôler", reminder: "Rappel client", ready: "Retrait en attente", balance: "Solde à régler", renew: "Fin d’abonnement",
    request: "Nouvelle demande boutique", quote: "Devis accepté", pickup: "Retrait prévu aujourd’hui",
    sound: "Compteur + son", count: "Compteur seul", off: "Désactivée",
    mute: "Couper tous les sons", unmute: "Réactiver les sons", test: "Tester le son", audioError: "Son indisponible sur cet appareil.",
  },
  en: {
    available:"Order ready",welcome:"New customer",review:"After collection",sleep:"Inactive customer",stock:"Low stock",machine:"Maintenance",cash:"Cash closing",expense:"High expense",load:"Workload",
    title: "Agency alerts", empty: "No alerts to handle.", loading: "Loading alerts…",
    error: "Unable to refresh alerts.", settings: "Preferences on this device",
    centre: "Notification centre", late: "Production overdue", cancel: "Cancellation requested", rework: "Rework to check", reminder: "Customer reminder", ready: "Awaiting collection", balance: "Outstanding balance", renew: "Plan expiring",
    request: "New shop request", quote: "Quote accepted", pickup: "Pickup due today",
    sound: "Count + sound", count: "Count only", off: "Off",
    mute: "Mute all sounds", unmute: "Unmute sounds", test: "Test sound", audioError: "Sound unavailable on this device.",
  },
  pt: {
    available:"Pedido pronto",welcome:"Novo cliente",review:"Após a retirada",sleep:"Cliente inativo",stock:"Estoque baixo",machine:"Manutenção",cash:"Fechamento de caixa",expense:"Despesa elevada",load:"Carga de trabalho",
    title: "Alertas da agência", empty: "Nenhum alerta pendente.", loading: "A carregar alertas…",
    error: "Não foi possível atualizar os alertas.", settings: "Preferências neste dispositivo",
    centre: "Centro de notificações", late: "Produção atrasada", cancel: "Cancelamento solicitado", rework: "Revisar retrabalho", reminder: "Lembrete de cliente", ready: "Aguardando retirada", balance: "Saldo pendente", renew: "Fim da assinatura",
    request: "Novo pedido da loja", quote: "Orçamento aceite", pickup: "Recolha prevista para hoje",
    sound: "Contador + som", count: "Só contador", off: "Desativado",
    mute: "Silenciar todos os sons", unmute: "Reativar os sons", test: "Testar som", audioError: "Som indisponível neste dispositivo.",
  },
};

let audio: AudioContext | undefined;
async function unlockSound() {
  try {
    audio ??= new AudioContext();
    if (audio.state === "suspended") await audio.resume();
    return audio.state === "running";
  } catch { return false; }
}
let requestChime: AudioBuffer | undefined;
function playTone(sound: "request" | "standard") {
  if (audio?.state !== "running") return;
  if (sound === "request") {
    requestChime ??= createRequestChime(audio);
    const source = audio.createBufferSource();
    source.buffer = requestChime;
    source.connect(audio.destination);
    source.onended = () => {
      source.disconnect();
      console.debug("Xpress Pro · double note jouée");
    };
    source.start();
    return;
  }
  const oscillator = audio.createOscillator();
  const gain = audio.createGain();
  const now = audio.currentTime;
  oscillator.frequency.value = 700;
  gain.gain.setValueAtTime(0.001, now);
  gain.gain.exponentialRampToValueAtTime(0.08, now + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.20);
  oscillator.connect(gain).connect(audio.destination);
  oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
  oscillator.start(now);
  oscillator.stop(now + 0.21);
}

export function AgencyAlertBell({ userId, siteId, roleKey }: { userId: string; siteId: number; roleKey: string }) {
  const { i18n } = useTranslation();
  const language = i18n.language.split("-")[0];
  const t = alertLabels[language === "en" || language === "pt" ? language : "fr"];
  const {prefs,persist,feed,query,pending:items}=useNotifications(siteId,userId,roleKey,true)
  const [open, setOpen] = useState(false);
  const [audioError, setAudioError] = useState(false);
  const previous = useRef<Set<string>>();
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  useEffect(() => {
    if (!feed) return;
    const sound = nextAlertSound(items, previous.current, prefsRef.current);
    previous.current = new Set(items.map(alertOccurrence));
    if (sound && document.hasFocus()) playTone(sound);
  }, [feed,query.dataUpdatedAt]);
  const soundEnabled = !prefs.muted && Object.values(prefs.modes).includes("sound");
  useEffect(() => {
    if (!soundEnabled) return;
    const unlock = () => { void unlockSound(); };
    window.addEventListener("pointerdown", unlock, { once: true });
    window.addEventListener("keydown", unlock, { once: true });
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, [soundEnabled]);
  function save(next: AlertPreferences) {
    persist(next);
    if (!next.muted && Object.values(next.modes).includes("sound")) void unlockSound().then(ok => setAudioError(!ok));
  }

  const Volume = prefs.muted ? VolumeX : Volume2;
  return <Popover open={open} onOpenChange={setOpen}>
    <PopoverTrigger asChild><Button variant="ghost" size="icon" className="relative h-9 w-9" aria-label={`${t.title} (${items.length})`}>
      <Bell className="h-5 w-5" aria-hidden="true" />
      {items.length > 0 && <span aria-hidden="true" className="absolute -right-1 -top-1 rounded-full bg-primary px-1.5 text-[10px] font-semibold leading-4 text-primary-foreground">{items.length > 99 ? "99+" : items.length}</span>}
    </Button></PopoverTrigger>
    <PopoverContent align="end" aria-label={t.title} className="w-[min(23rem,calc(100vw-1rem))] max-h-[75dvh] overflow-auto space-y-3">
      <h2 className="font-semibold">{t.title} · {items.length}</h2>
      <Link href="/notifications" onClick={()=>setOpen(false)} className="block rounded-lg bg-primary px-3 py-2.5 text-center text-sm font-semibold text-primary-foreground" data-testid="open-notifications">{t.centre} →</Link>
      {items.length > 0 ? <ul className="max-h-48 overflow-auto divide-y">
        {items.map(item => <li key={item.key}><Link className="block rounded-sm py-2 text-sm hover:underline focus:underline" href={item.href} onClick={() => setOpen(false)}>
          {t[item.kind]} · {item.legacyOrderNumber ? <OrderIdentity order={{orderNumber: item.reference, legacyOrderNumber: item.legacyOrderNumber}} /> : <strong>{item.reference}</strong>}
        </Link></li>)}
      </ul> : <p role="status" className="text-sm text-muted-foreground">{query.isPending ? t.loading : query.isError ? t.error : t.empty}</p>}
      <Button variant="outline" size="sm" aria-pressed={prefs.muted} onClick={() => save({ ...prefs, muted: !prefs.muted })}>
        <Volume className="mr-2 h-4 w-4" />{prefs.muted ? t.unmute : t.mute}
      </Button>
      <details className="border-t pt-2 text-sm"><summary className="cursor-pointer py-1 font-medium">{t.settings}</summary>
        <div className="space-y-3 pt-2">
          {(feed?.allowedKinds ?? alertKinds.filter(kind => (kind !== "request" && kind !== "quote") || feed?.storefront)).map(kind =>
            <label key={kind} className="flex items-center justify-between gap-2">{t[kind]}
              <select className="rounded-md border bg-background p-1.5" value={prefs.modes[kind]} onChange={e => save({ ...prefs, modes: { ...prefs.modes, [kind]: e.target.value as AlertMode } })}>
                {(["count", "sound", "off"] as const).map(mode => <option value={mode} key={mode}>{t[mode]}</option>)}
              </select>
            </label>)}
          <Button size="sm" variant="outline" disabled={prefs.muted} onClick={async () => {
            const ok = await unlockSound(); setAudioError(!ok); if (ok && !prefsRef.current.muted) playTone(feed?.storefront ? "request" : "standard");
          }}>{t.test}</Button>
          {audioError && <p role="status">{t.audioError}</p>}
        </div>
      </details>
      {feed?.storefront && <AgencyPushSettings siteId={siteId} prefs={prefs} />}
    </PopoverContent>
  </Popover>;
}

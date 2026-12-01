import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import type { AlertPreferences } from "@/lib/agency-alert-preferences";

const guides = {
  PC: "Ouvrez Xpress Pro dans votre navigateur habituel. Cliquez sur « Activer sur cet appareil », puis sur « Autoriser » dans le navigateur.",
  Android: "Ouvrez Xpress Pro dans Chrome. Touchez « Activer sur cet appareil », puis « Autoriser ». Si aucune alerte n’apparaît, vérifiez aussi les notifications de Chrome dans les paramètres du téléphone.",
  iPhone: "Avec iOS 16.4 ou plus récent, ouvrez Xpress Pro dans Safari. Touchez Partager, puis « Sur l’écran d’accueil ». Ouvrez Xpress Pro depuis cette icône, connectez-vous, puis activez les notifications dans la cloche."
};
const supported = () => window.isSecureContext && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
type State = { active: boolean; publicKey: string | null };

export function AgencyPushSettings({ siteId, prefs }: { siteId: number; prefs: AlertPreferences }) {
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const [guide, setGuide] = useState<keyof typeof guides>(ios ? "iPhone" : /Android/i.test(navigator.userAgent) ? "Android" : "PC");
  const [state, setState] = useState<State>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const endpoint = useRef<string | null>(null);
  const pending = useRef(Promise.resolve());
  const [reload, setReload] = useState(0);
  const enabled = prefs.modes.request !== "off";
  const silent = prefs.muted || prefs.modes.request !== "sound";
  const installed = matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone;
  async function api(action: string, fields: object = {}) {
    const res = await fetch("/api/storefront/admin/push", { method: "POST", credentials: "same-origin",
      headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, siteId, ...fields }) });
    const data = await res.json();
    if (!res.ok) throw new Error(data.message || "Vérifiez votre connexion et réessayez.");
    return data;
  }
  useEffect(() => {
    let live = true;
    (async () => {
      const reg = supported() ? await navigator.serviceWorker.getRegistration("/") : undefined;
      const sub = await reg?.pushManager.getSubscription();
      const status = await api("status", { endpoint: sub?.endpoint ?? null });
      if (live) { endpoint.current = sub?.endpoint ?? null; setState(status); }
    })().catch(() => { if (live) setMessage("Impossible de vérifier l’activation. Réessayez."); });
    return () => { live = false; };
  }, [siteId, reload]);
  useEffect(() => {
    if (!state?.active || !endpoint.current) return;
    const device = endpoint.current;
    pending.current = pending.current.then(async () => {
      const result = await api("preferences", { endpoint: device, preferences: { enabled, silent } });
      if (!result.active) setReload(n => n + 1);
    }).catch(() => setMessage("La synchronisation des préférences a échoué. Rouvrez la cloche pour réessayer."));
  }, [enabled, silent, state?.active, siteId]);
  useEffect(() => {
    if (!state?.active || !supported()) return;
    function confirmed(event: MessageEvent) {
      if (event.data?.type === "agency-push-test-shown" && event.data.siteId === siteId)
        setMessage("Test reçu sur cet appareil.");
    }
    navigator.serviceWorker.addEventListener("message", confirmed);
    return () => navigator.serviceWorker.removeEventListener("message", confirmed);
  }, [siteId, state?.active]);
  async function act(action: "enable" | "disable" | "test") {
    setBusy(true); setMessage("");
    try {
      if (action === "enable" && state?.publicKey) {
        setMessage("Dans la demande du navigateur, choisissez « Autoriser ».");
        // iOS requires the permission prompt to start inside the user's click.
        if (await Notification.requestPermission() !== "granted") throw new Error("Autorisez les notifications dans les réglages de cet appareil, puis réessayez.");
        await navigator.serviceWorker.register("/sw.js");
        const reg = await navigator.serviceWorker.ready;
        const key = Uint8Array.from(atob(state.publicKey.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
        let sub = await reg.pushManager.getSubscription();
        if (sub?.options.applicationServerKey && String(new Uint8Array(sub.options.applicationServerKey)) !== String(key)) {
          await sub.unsubscribe(); sub = null;
        }
        sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
        await api(action, { subscription: sub.toJSON(), preferences: { enabled, silent } });
        endpoint.current = sub.endpoint; setState({ ...state, active: true });
        setMessage("Cet appareil est connecté aux alertes de cette agence.");
      } else {
        await pending.current;
        await api(action, { endpoint: endpoint.current });
        if (action === "test") setMessage("Test programmé. Mettez Xpress Pro en arrière-plan. L’alerte partira dans quelques secondes.");
        else { setState(s => s && ({ ...s, active: false })); setMessage("Les envois sont désactivés sur cet appareil pour cette agence."); }
      }
    } catch (err) { setMessage(err instanceof Error ? err.message : "L’opération a échoué. Réessayez."); }
    finally { setBusy(false); }
  }
  const canActivate = supported() && (!ios || installed) && !!state?.publicKey;
  return <section className="border-t pt-2 space-y-2 text-sm" aria-label="Notifications sur cet appareil">
    <h3 className="font-medium">Notifications sur cet appareil</h3>
    <p>Recevez les nouvelles commandes de cette agence même après avoir fermé l’onglet Xpress Pro.</p>
    <details><summary className="cursor-pointer">Comment activer les notifications ?</summary>
      <label className="mt-2 flex gap-2 items-center">Mon appareil
        <select className="rounded border bg-background p-1" value={guide} onChange={e => setGuide(e.target.value as keyof typeof guides)}>
          {Object.keys(guides).map(name => <option key={name}>{name}</option>)}
        </select></label>
      <p className="my-2">{guides[guide]}</p>
      <p>Si vous avez déjà refusé, ouvrez les autorisations du site dans le navigateur ou les réglages Notifications de l’appareil. Vérifiez aussi le mode « Ne pas déranger ».</p>
    </details>
    {ios && !installed ? <p>Ouvrez Xpress Pro depuis l’écran d’accueil pour activer les alertes.</p> :
      !supported() ? <p>Ce navigateur ne prend pas en charge les notifications sur cet appareil.</p> :
      state && !state.publicKey ? <p>Le service d’envoi est indisponible dans cet environnement.</p> : null}
    <div className="flex flex-wrap gap-2">
      <Button size="sm" variant="outline" disabled={busy || (!state?.active && !canActivate)} onClick={() => act(state?.active ? "disable" : "enable")}>
        {state?.active ? "Désactiver sur cet appareil" : "Activer sur cet appareil"}</Button>
      <Button size="sm" variant="outline" disabled={busy || !state?.active} onClick={() => act("test")}>Tester la notification</Button>
    </div>
    {state?.active && !enabled && <p>Les nouvelles commandes sont désactivées dans vos préférences.</p>}
    {message && <p role="status">{message}</p>}
    {!state && message && <button className="underline" onClick={() => setReload(n => n + 1)}>Réessayer</button>}
  </section>;
}

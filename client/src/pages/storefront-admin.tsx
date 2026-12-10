import { useAuth } from "@/hooks/use-auth";
import { useSearch } from "wouter";
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { GARMENT_LABELS, REQUEST_LABELS, SIZE_LABELS, type ReviewInput } from "@shared/storefront";
import type { StorefrontService } from "../../../server/lib/storefront-service";
import { Message, QuoteSummary, money, storefrontApi, useStorefrontAction } from "@/components/storefront-ui";
import { Configuration } from "@/components/storefront-configuration";
type Admin = Awaited<ReturnType<StorefrontService["admin"]>>;
type Detail = Awaited<ReturnType<StorefrontService["detail"]>>;
const base = "/api/storefront/admin";

export default function StorefrontAdmin() {
  const search = useSearch();
  const { canWrite } = useAuth();
  const manage = canWrite("storefront");
  const [tab, setTab] = useState("requests"), [selected, setSelected] = useState<string | null>(null);
  const config = useQuery<Admin>({ queryKey: [base, "current"], queryFn: () => storefrontApi(`${base}/current`), retry: false });
  const inbox = useQuery<Awaited<ReturnType<StorefrontService["inbox"]>>>({ queryKey: [base, "requests"], queryFn: () => storefrontApi(`${base}/requests`), enabled: !!config.data, refetchInterval: 15_000 });
  const siteId = config.data?.site.id;
  useEffect(() => {
    const params = new URLSearchParams(search);
    const id = params.get("demande");
    const linked = siteId && params.get("site") === String(siteId) && id && /^[0-9a-f-]{36}$/i.test(id) ? id : null;
    setSelected(linked);
    if (linked) setTab("requests");
    else if (manage && config.data && !config.data.shop) setTab("config");
  }, [siteId, search, manage]);
  return <main className="sf sf-admin"><span className="sf-eyebrow">Xpress Pro · Boutique WhatsApp</span><h1>Votre pressing, à portée de téléphone.</h1><p className="sf-muted">Configurez votre vitrine et transformez les demandes reçues en commandes vérifiées.</p>
    {config.isPending && <Message>Chargement de votre agence…</Message>}{config.error && <Message error>{config.error.message}</Message>}
    {config.data && <><span className="sf-pill">{config.data.site.name} · {config.data.shop?.published ? "Boutique ouverte" : "Boutique fermée"}</span><div className="sf-actions sf-tabs"><button className="sf-secondary" aria-pressed={tab === "requests"} onClick={() => setTab("requests")}>Demandes ({inbox.data?.filter(r => !["converted", "cancelled", "rejected"].includes(r.status)).length ?? 0})</button>{manage && <button className="sf-secondary" aria-pressed={tab === "config"} onClick={() => setTab("config")}>Configurer ma boutique</button>}</div>
    {manage && tab === "config" ? <Configuration key={config.data.site.id} data={config.data} onSaved={() => config.refetch()} /> : <div className="sf-grid"><section className="sf-card"><div className="sf-row"><h2>Boîte de réception</h2><button className="sf-secondary" onClick={() => inbox.refetch()}>Actualiser</button></div><small>Les 100 dernières demandes, de la plus récente à la plus ancienne.</small>{inbox.error && <Message error>{inbox.error.message}</Message>}{inbox.data?.length === 0 && <Message>Votre boîte est vide. Ouvrez votre boutique puis partagez son lien.</Message>}<ul className="sf-list">{inbox.data?.map(r => <li key={r.id}><div className="sf-row"><div><strong>{r.customerName}</strong><small>{r.reference}</small><small>{new Date(r.createdAt).toLocaleString("fr-FR")}</small></div><span className="sf-pill">{REQUEST_LABELS[r.status]}</span></div><div className="sf-row" style={{ marginTop: 10 }}><span>Estimé : {money(r.estimate.total, r.estimate.currency)}</span><button className="sf-secondary" onClick={() => setSelected(r.id)}>Examiner la demande</button></div></li>)}</ul></section><div>{selected ? <RequestDetail key={selected} id={selected} /> : <section className="sf-card"><h2>Du panier à la commande</h2><ol style={{ paddingLeft: 20, listStyle: "decimal" }}><li>Acceptez ou refusez le dépôt.</li><li>Vérifiez les vêtements à leur arrivée.</li><li>Pesez le lot ou confirmez le forfait.</li><li>Le client accepte le devis sur son suivi.</li><li>Créez la commande et encaissez dans Xpress Pro.</li></ol></section>}</div></div>}</>}
  </main>;
}
function RequestDetail({ id }: { id: string }) {
  const { canWrite, canAccess } = useAuth();
  const manage = canWrite("storefront");
  const convert = manage && canWrite("orders") && canWrite("customers");

  const cache = useQueryClient(), action = useStorefrontAction();
  const query = useQuery<Detail>({ queryKey: [base, "request", id], queryFn: () => storefrontApi(`${base}/requests/${id}`), refetchInterval: 15_000 });
  const [note, setNote] = useState(""), [received, setReceived] = useState(false), [basis, setBasis] = useState<ReviewInput["basis"]>("measured"), [weights, setWeights] = useState<Record<string, string>>({}), [rates, setRates] = useState<Record<string, string>>({}), [customer, setCustomer] = useState("");
  const mutate = (path: string, body: unknown) => action.run(async () => { await storefrontApi(`${base}/requests/${id}/${path}`, body); await cache.invalidateQueries({ queryKey: [base] }); });
  const d = query.data;
  if (!d) return <Message error={!!query.error}>{query.error?.message ?? "Chargement de la demande…"}</Message>;
  return <section className="sf-card sf-stack"><div><span className="sf-eyebrow">{d.reference}</span><h2>{d.customerName}</h2><p>{d.phone}</p><span className="sf-pill">{REQUEST_LABELS[d.status]}</span></div>{d.note && <Message>{d.note}</Message>}<ul className="sf-list">{d.lines.map((l, i) => <li key={i}>{l.count} × {GARMENT_LABELS[l.garment]} · {SIZE_LABELS[l.size]}<small>{d.serviceSnapshot.find(s => s.id === l.serviceId)?.name}</small></li>)}</ul><QuoteSummary quote={d.finalQuote ?? d.estimate} />
    {manage && d.status === "submitted" && <><label>Message visible par le client<textarea value={note} minLength={2} maxLength={600} onChange={e => setNote(e.target.value)} placeholder="Dépôt accepté aux heures d’ouverture…" /></label><div className="sf-actions"><button disabled={action.busy || note.trim().length < 2} onClick={() => mutate("disposition", { expectedVersion: d.version, accept: true, note })}>Accepter le dépôt</button><button className="sf-danger" disabled={action.busy || note.trim().length < 2} onClick={() => mutate("disposition", { expectedVersion: d.version, accept: false, note })}>Refuser</button></div></>}
    {manage && ["awaiting_dropoff", "awaiting_customer_approval", "ready_to_convert"].includes(d.status) && <details open={d.status === "awaiting_dropoff"}><summary>Vérifier le dépôt et établir le devis</summary><form className="sf-stack" onSubmit={e => { e.preventDefault(); void mutate("review", { expectedVersion: d.version, received: true, basis, measuredGrams: Object.fromEntries(Object.entries(weights).filter(([, v]) => v !== "").map(([k, v]) => [k, Math.round(Number(v.replace(",", ".")) * 1000)])), customRates: rates, note }); }}><label className="sf-check"><input type="checkbox" required checked={received} onChange={e => setReceived(e.target.checked)} />Les vêtements sont reçus et correspondent aux quantités et types ci-dessus.</label><small>En cas d’écart sur les articles, ne validez pas ce dépôt : une nouvelle demande corrigée est nécessaire dans cette version.</small><label>Base du devis<select value={basis} onChange={e => setBasis(e.target.value as ReviewInput["basis"])}><option value="measured">Poids net sec mesuré au pressing</option><option value="conventional">Forfait selon le poids conventionnel</option></select></label>{d.estimate.lots.filter(l => l.mode === "kg" && basis === "measured").map(l => <label key={l.serviceId}>Poids net sec : {l.name} (kg)<input required type="number" min="0.001" max="500" step="0.001" value={weights[l.serviceId] ?? ""} onChange={e => setWeights({ ...weights, [l.serviceId]: e.target.value })} /></label>)}{d.estimate.lots.filter(l => l.mode === "quote").map(l => <label key={l.serviceId}>Prix par pièce : {l.name} ({d.estimate.currency})<input required type="number" min="0" step="0.01" value={rates[l.serviceId] ?? ""} onChange={e => setRates({ ...rates, [l.serviceId]: e.target.value })} /></label>)}<label>Explication visible par le client<textarea required minLength={2} maxLength={600} value={note} onChange={e => setNote(e.target.value)} placeholder="Poids vérifié sans le sac…" /></label><button disabled={action.busy || !received} type="submit">Soumettre ce devis à l’accord du client</button><small>Toute révision annule l’accord précédent. Le client accepte le nouveau devis sur son lien de suivi.</small></form></details>}
    {d.status === "awaiting_customer_approval" && <Message>En attente de l’accord du client sur son lien de suivi. Aucun message automatique n’est envoyé.</Message>}
    {convert && d.status === "ready_to_convert" && <div className="sf-stack"><Message>Le client a accepté la version {d.version} du devis.</Message><label>Dossier client<select value={customer} onChange={e => setCustomer(e.target.value)}><option value="">Créer un nouveau dossier</option>{d.matches.map(c => <option value={c.id} key={c.id}>{c.name} · {c.phone} — vérifier l’identité</option>)}</select></label><small>Un numéro identique ne suffit pas à identifier une personne. Vérifiez son dossier au comptoir.</small><button disabled={action.busy} onClick={() => mutate("convert", { expectedVersion: d.version, ...(customer ? { customerId: Number(customer) } : {}) })}>Créer la commande Xpress Pro</button></div>}
    {d.convertedOrderId && canAccess("orders") && <a className="sf-button" href={`/orders/${d.convertedOrderId}`}>Ouvrir la commande pour encaisser</a>}{action.error && <Message error>{action.error}</Message>}
    <details><summary>Historique de validation</summary>{d.history.map(h => <p key={h.id}><small>{new Date(h.createdAt).toLocaleString("fr-FR")} · version {h.version} · {h.action}</small>{h.note}</p>)}</details>
  </section>;
}

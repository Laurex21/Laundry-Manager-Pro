import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { consultingProductNames, consultingStatuses } from "@shared/consulting-offers";
import { Button } from "@/components/ui/button";
import { apiRequest } from "@/lib/queryClient";

const api = "/api/platform-admin/consulting-purchases";
type Purchase = {
  checkout_id: string; email: string | null; product: keyof typeof consultingProductNames;
  status: keyof typeof consultingStatuses; created_at: string; confirmed_at: string | null;
  amount_xaf: number; settlement: { country: string; currency: string; amount: string } | null;
  original_amount_xaf: number; discount_xaf: number; promo_code: string | null;
};
const number = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 });
const date = (value: string) => new Date(value).toLocaleString("fr-FR");
const field = "block h-10 w-full rounded-md border bg-white px-3 text-sm";
export function ConsultingPurchasesAdmin() {
  const [product,setProduct] = useState("");
  const [status,setStatus] = useState("");
  const [search,setSearch] = useState("");
  const [draft,setDraft] = useState("");
  const [page,setPage] = useState(1);
  const params = new URLSearchParams({product,status,search,page:String(page)});
  const url = api + "?" + params;
  const query = useQuery<{items:Purchase[];hasNext:boolean;mode:string}>({
    queryKey:[url], queryFn: async () => (await apiRequest("GET",url)).json(), refetchOnMount:"always",
  });
  return <section className="space-y-4 rounded-xl border bg-white p-4 sm:p-6">
    <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-xl font-bold">Achats Xpress Consulting</h2>
      <Button variant="outline" disabled={query.isFetching} onClick={() => query.refetch()}>Actualiser</Button></div>
    {query.data?.mode === "sandbox" && <p className="text-sm">Environnement de test</p>}
    <form className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1.5fr_auto]" onSubmit={e=>{
      e.preventDefault(); setPage(1); setSearch(draft.trim());
    }}>
      <label>Offre<select aria-label="Offre" className={field} value={product} onChange={e=>{setPage(1);setProduct(e.target.value);}}>
        <option value="">Toutes les offres</option>{Object.entries(consultingProductNames).map(([key,label])=><option value={key} key={key}>{label}</option>)}</select></label>
      <label>Statut<select aria-label="Statut" className={field} value={status} onChange={e=>{setPage(1);setStatus(e.target.value);}}>
        <option value="">Tous les statuts</option>{Object.entries(consultingStatuses).map(([key,label])=><option value={key} key={key}>{label}</option>)}</select></label>
      <label>Email ou référence de paiement<input className={field} type="search" maxLength={150} value={draft} onChange={e=>setDraft(e.target.value)}/></label>
      <Button type="submit" variant="outline">Rechercher</Button>
    </form>
    {query.isLoading && <p role="status">Chargement des achats…</p>}
    {query.isError && <p role="alert">Impossible de charger les achats. Réessayez avec « Actualiser ».</p>}
    {query.data?.items.length === 0 && <p>Aucun achat pour ces critères.</p>}
    {!!query.data?.items.length && <div className="divide-y border-y">{query.data.items.map(p=>
      <article key={p.product+p.checkout_id} className="grid gap-2 py-4 sm:grid-cols-[2fr_1fr_1fr]">
        <div className="min-w-0"><h3 className="font-semibold">{consultingProductNames[p.product]}</h3><p className="break-all">{p.email}</p>
          <p className="break-all text-xs text-slate-600">Réf. {p.checkout_id}</p></div>
        <div><strong>{consultingStatuses[p.status]}</strong><p className="text-sm">Créé le {date(p.created_at)}</p>
          {p.confirmed_at && <p className="text-sm">Confirmé le {date(p.confirmed_at)}</p>}</div>
        <div>{p.promo_code && <><p>Tarif initial · {number.format(p.original_amount_xaf)} FCFA</p><p className="text-emerald-700">Code {p.promo_code} · −{number.format(p.discount_xaf)} FCFA</p></>}
          <p>{p.promo_code ? "Après réduction" : "Tarif"} · {number.format(p.amount_xaf)} FCFA</p>{p.settlement && <p className="font-medium">
          Payé · {number.format(Number(p.settlement.amount))} {p.settlement.currency} ({p.settlement.country})</p>}</div>
      </article>)}</div>}
    {(page > 1 || query.data?.hasNext) && <nav aria-label="Pages des achats" className="flex items-center gap-3">
      <Button variant="outline" disabled={page===1} onClick={()=>setPage(page-1)}>Précédent</Button>
      <span>Page {page}</span><Button variant="outline" disabled={!query.data?.hasNext} onClick={()=>setPage(page+1)}>Suivant</Button></nav>}
  </section>;
}

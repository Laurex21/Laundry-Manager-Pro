import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { consultingProductNames } from "@shared/consulting-offers";
import { createConsultingPromo, type ConsultingPromo, type PromoProduct } from "@shared/consulting-promos";
import { apiRequest } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { consultingErrorMessage } from "@/lib/consulting-errors";

const api = "/api/platform-admin/consulting-promos";
const field = "block mt-1 h-10 w-full rounded-md border bg-white px-3 text-sm";
const money = new Intl.NumberFormat("fr-FR");
export function ConsultingPromosAdmin() {
  const cache = useQueryClient();
  const [page,setPage] = useState(1);
  const [code,setCode] = useState("");
  const [kind,setKind] = useState<"percentage"|"fixed">("percentage");
  const [value,setValue] = useState("");
  const [products,setProducts] = useState<PromoProduct[]>(["course","coaching"]);
  const [active,setActive] = useState(true);
  const [formError,setFormError] = useState("");
  const [notice,setNotice] = useState("");
  const list = useQuery<{items:ConsultingPromo[];hasNext:boolean;mode:string}>({
    queryKey:[api,page], queryFn: async () => (await apiRequest("GET",`${api}?page=${page}`)).json(), refetchOnMount:"always",
  });
  const refresh = () => cache.invalidateQueries({queryKey:[api]});
  const create = useMutation({
    mutationFn: async (input: ReturnType<typeof createConsultingPromo.parse>) => (await apiRequest("POST",api,input)).json() as Promise<ConsultingPromo>,
    onSuccess: async promo => {setCode("");setValue("");setPage(1);setNotice(`Le code ${promo.code} a été créé${promo.active ? " et activé" : " (inactif)"}.`);await refresh();},
  });
  const toggle = useMutation({
    mutationFn: async (promo:ConsultingPromo) => (await apiRequest("PATCH",`${api}/${promo.id}`,{active:!promo.active,version:promo.version})).json() as Promise<ConsultingPromo>,
    onSuccess: async promo => {setNotice(`Le code ${promo.code} est ${promo.active ? "actif" : "désactivé"}.`);await refresh();},
    onError: () => {void refresh();},
  });
  return <section className="space-y-5 rounded-xl border bg-white p-4 sm:p-6">
    <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-xl font-bold">Codes promo · Formations et accompagnement</h2>
      <Button variant="outline" disabled={list.isFetching} onClick={()=>list.refetch()}>Actualiser</Button></div>
    <p className="text-sm text-slate-600">Choisissez les offres concernées et une réduction en pourcentage ou en FCFA. Ces codes sont distincts de ceux des abonnements à la plateforme.</p>
    {list.data?.mode === "sandbox" && <p className="text-sm font-medium">Environnement de test</p>}
    <form className="space-y-4 rounded-lg border bg-slate-50 p-4" onSubmit={event=>{
      event.preventDefault();setFormError("");setNotice("");create.reset();
      const parsed = createConsultingPromo.safeParse({code,kind,value:Number(value),products,active});
      if (!parsed.success) {setFormError(parsed.error.issues[0].message);return;}
      create.mutate(parsed.data);
    }}>
      <h3 className="font-semibold">Créer un code promo</h3>
      <fieldset disabled={create.isPending} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-3">
          <label className="text-sm font-medium">Code<input className={field} required minLength={3} maxLength={32} placeholder="Ex. FORMATION20" autoCapitalize="characters" value={code} onChange={e=>setCode(e.target.value.toUpperCase())}/></label>
          <label className="text-sm font-medium">Type de réduction<select className={field} value={kind} onChange={e=>setKind(e.target.value as typeof kind)}><option value="percentage">Pourcentage (%)</option><option value="fixed">Montant fixe (FCFA)</option></select></label>
          <label className="text-sm font-medium">{kind === "percentage" ? "Réduction (%)" : "Réduction (FCFA)"}<input className={field} required type="number" min={1} max={kind === "percentage" ? 99 : 149999} step={1} value={value} onChange={e=>setValue(e.target.value)}/></label>
        </div>
        <fieldset><legend className="mb-2 text-sm font-medium">Offres concernées</legend><div className="grid gap-3 sm:grid-cols-2">
          {Object.entries(consultingProductNames).map(([key,label])=><label key={key} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={products.includes(key as PromoProduct)} onChange={e=>setProducts(current=>e.target.checked ? [...current,key as PromoProduct] : current.filter(p=>p!==key))}/>{label}</label>)}
        </div></fieldset>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={active} onChange={e=>setActive(e.target.checked)}/>Activer dès la création</label>
        <p className="text-xs text-slate-600">Un code par achat. Le montant à payer doit rester supérieur à zéro.</p>
        <Button type="submit">{create.isPending ? "Création…" : "Créer le code"}</Button>
      </fieldset>
      {(formError || create.isError) && <p role="alert" className="text-sm text-red-700">{formError || consultingErrorMessage(create.error)}</p>}
    </form>
    {notice && <p role="status" className="text-sm text-emerald-700">{notice}</p>}
    {toggle.isError && <p role="alert" className="text-sm text-red-700">{consultingErrorMessage(toggle.error)}</p>}
    <p className="text-sm text-slate-600">La désactivation bloque les nouveaux paiements avec ce code. Les liens de paiement déjà créés conservent leur réduction jusqu’à leur expiration.</p>
    {list.isLoading && <p role="status">Chargement des codes…</p>}
    {list.isError && <p role="alert">Impossible de charger les codes. Utilisez « Actualiser » pour réessayer.</p>}
    {list.data?.items.length === 0 && <p>Aucun code promo pour le moment.</p>}
    <div className="divide-y">{list.data?.items.map(promo=><article key={promo.id} className="flex flex-col justify-between gap-3 py-4 sm:flex-row sm:items-center">
      <div className="min-w-0 space-y-1"><p className="flex flex-wrap items-center gap-2"><strong className="break-all font-mono">{promo.code}</strong><span className={`rounded-full px-2 py-0.5 text-xs ${promo.active ? "bg-emerald-100 text-emerald-800" : "bg-slate-100 text-slate-600"}`}>{promo.active ? "Actif" : "Désactivé"}</span></p>
        <p className="text-sm">Réduction : {money.format(promo.value)} {promo.kind === "percentage" ? "%" : "FCFA"}</p>
        <p className="text-sm text-slate-600">{promo.products.map(p=>consultingProductNames[p]).join(" · ")}</p></div>
      <Button variant="outline" disabled={toggle.isPending} aria-label={`${promo.active ? "Désactiver" : "Activer"} ${promo.code}`} onClick={()=>{setNotice("");toggle.mutate(promo);}}>{promo.active ? "Désactiver" : "Activer"}</Button>
    </article>)}</div>
    {(page > 1 || list.data?.hasNext) && <nav aria-label="Pages des codes promo" className="flex items-center gap-3"><Button variant="outline" disabled={page===1} onClick={()=>setPage(page-1)}>Précédent</Button><span>Page {page}</span><Button variant="outline" disabled={!list.data?.hasNext} onClick={()=>setPage(page+1)}>Suivant</Button></nav>}
  </section>;
}

import { LaunchProject } from "@/components/launch-project";
import { advisoryOffers, coachingDescription } from "@shared/consulting-offers";
import "@/components/consulting-offers.css";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import { useEffect, useState } from "react";
import type { ConsultingQuote } from "@shared/consulting-promos";
import { consultingErrorMessage } from "@/lib/consulting-errors";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/use-auth";
import { apiRequest } from "@/lib/queryClient";


type Course = {
  mode: "sandbox" | "live";
  title: string;
  amount: number;
  checkoutAmount: number;
  promo: ConsultingQuote | null;
  status: "UNPAID" | "PENDING" | "FAILED" | "CANCELLED" | "EXPIRED" | "COMPLETED";
  verificationDelayed: boolean;
  lastAttemptFailed: boolean;
  materialAvailable?: boolean;
  contact?: string | null;
  themes?: { id: string; title: string; lessons: { id: string; title: string }[] }[];
};

const francs = new Intl.NumberFormat("fr-FR");
function formatPrice(amount: number) {
  return francs.format(amount) + " FCFA";
}

export function ConsultationPage() { return <ConsultingPurchase product="consultation" />; }
export function LaunchPage() { return <ConsultingPurchase product="launch" />; }
export function CoachingPage() {
  return <ConsultingPurchase product="coaching" />;
}
export default function MyCourses() {
  return <ConsultingPurchase product="course" />;
}

function ConsultingPurchase({ product }: { product: "coaching" | "course" | keyof typeof advisoryOffers }) {
  const coaching = product === "coaching";
  const advisory = product === "launch" || product === "consultation" ? advisoryOffers[product] : null;
  const api = "/api/consulting-pilot" + (product === "course" ? "" : "/" + product);
  const { user } = useAuth();
  const cache = useQueryClient();
  const [reviewOpen, setReviewOpen] = useState(false);
  const [promoCode, setPromoCode] = useState("");
  const [appliedPromo, setAppliedPromo] = useState<ConsultingQuote | null>(null);
  const queryKey = [api, user?.id];
  const course = useQuery<Course>({
    queryKey,
    queryFn: async () => (await apiRequest("GET", api)).json(),
    enabled: !!user,
    refetchOnMount: "always",
    refetchOnWindowFocus: "always",
    refetchInterval: q => q.state.data?.status === "PENDING" ? 15000 : false,
  });
  const payment = useMutation({
    mutationFn: async () => (await apiRequest("POST", api + "/checkout", {
      ...(activePromo?.code ? {promoCode:activePromo.code} : {}), expectedAmount:totalAmount,
    })).json(),
    onSuccess: async result => {
      if (result.redirectUrl) window.location.assign(result.redirectUrl);
      else {
        setReviewOpen(false);
        await cache.invalidateQueries({ queryKey });
      }
    },
    onError: () => {void course.refetch();},
  });
  const promo = useMutation({
    mutationFn: async () => (await apiRequest("POST", api + "/quote", {promoCode:promoCode.trim()})).json() as Promise<ConsultingQuote>,
    onSuccess: quote => {setAppliedPromo(quote);setPromoCode(quote.code ?? "");payment.reset();},
  });
  useEffect(() => {setPromoCode("");setAppliedPromo(null);setReviewOpen(false);promo.reset();payment.reset();}, [user?.id, product]);
  const data = course.data;
  const activePromo = data?.status === "PENDING" ? data.promo : appliedPromo;
  const totalAmount = activePromo?.totalAmount ?? data?.checkoutAmount;
  const sandbox = data?.mode === "sandbox";
  const lessonCount = data?.themes?.reduce((sum, theme) => sum + theme.lessons.length, 0);
  const description = advisory ? advisory.description : coaching ? "Après confirmation du paiement, contactez Xpress Consulting pour convenir d’un rendez-vous."
    : data?.themes && `${data.themes.length} thèmes · ${lessonCount} leçons`;
  return <main className="xc-space space-y-4">
    <Link href="/formation" className="text-sm font-medium text-primary underline">Toutes les formations</Link>
    <h1 className="text-3xl font-bold">{advisory ? advisory.title : coaching ? "Accompagnement standard" : "Gestion du pressing"}</h1>
    {course.isLoading && <p role="status">Chargement…</p>}
    {course.isError && <p role="alert">Chargement impossible. <button className="underline" onClick={() => course.refetch()}>Réessayer</button></p>}
    {data && <section className="xc-detail">
      <div className="xc-detail-banner">
        <div>
          <p>{data.status === "COMPLETED" ? "Paiement confirmé" : advisory ? advisory.meta : coaching ? "Conseil individuel · Un mois" : "Formation en ligne"}</p>
          <h2>{data.title}</h2>
          <p>{coaching ? coachingDescription : description}</p>
        </div>
        <img alt="" src={advisory ? advisory.image : coaching ? "/formation/budget.webp" : "/formation/atelier.webp"} />
      </div>
      <div className="xc-detail-inner">
      {data.status !== "COMPLETED" && <p><strong>{formatPrice(data.checkoutAmount)}</strong> · {advisory ? "Paiement unique" : coaching ? "Paiement unique pour un mois" : "Paiement unique pour toute la formation"}</p>}
      {data.status === "PENDING" && <p role="status">{data.lastAttemptFailed ? "Votre tentative a été refusée. Vous pouvez réessayer avec le même lien." : "Votre paiement est en attente. Vous pouvez revenir sur cette page pour retrouver le résultat."}</p>}
      {data.status === "FAILED" && <p role="status">Le paiement a été refusé. Vous pouvez réessayer.</p>}
      {data.status === "EXPIRED" && <p role="status">Le lien de paiement a expiré. Vous pouvez en demander un nouveau.</p>}
      {data.status === "CANCELLED" && <p role="status">Le paiement a été annulé.</p>}
      {data.verificationDelayed && <p role="status">La vérification auprès de pawaPay reprend dans quelques instants.</p>}
      {data.status !== "COMPLETED" && <Dialog open={reviewOpen} onOpenChange={setReviewOpen}>
        <DialogTrigger asChild><Button>{data.status === "PENDING" ? (sandbox ? "Reprendre le paiement de test" : "Reprendre le paiement") : advisory ? advisory.action : coaching ? "Acheter l’accompagnement" : "Acheter la formation"}</Button></DialogTrigger>
        <DialogContent className="max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] overflow-y-auto sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Récapitulatif de votre achat</DialogTitle>
            <DialogDescription>Paiement unique par Mobile Money{sandbox && " · pawaPay Sandbox"}</DialogDescription>
          </DialogHeader>
          <div>
            <p className="font-semibold">{data.title}</p>
            <p>{coaching ? "Un mois d’accompagnement · Budget et préparation du projet" : description}</p>
          </div>
          {data.status !== "PENDING" && <div className="space-y-2 rounded-lg border bg-slate-50 p-3">
            <label htmlFor="consulting-promo-code" className="text-sm font-medium">Code promo (facultatif)</label>
            <div className="flex gap-2"><input id="consulting-promo-code" className="min-w-0 flex-1 rounded-md border bg-white px-3 py-2 text-sm" placeholder="Votre code promo" maxLength={32} autoCapitalize="characters" value={promoCode} disabled={promo.isPending || payment.isPending} onChange={e=>{setPromoCode(e.target.value.toUpperCase());setAppliedPromo(null);promo.reset();payment.reset();}}/>
              <Button variant="outline" disabled={!promoCode.trim() || promo.isPending || payment.isPending || !!appliedPromo} onClick={()=>promo.mutate()}>{promo.isPending ? "Vérification…" : "Appliquer"}</Button></div>
            {promo.isError && <p role="alert" className="text-sm text-red-700">{consultingErrorMessage(promo.error)}</p>}
            {appliedPromo && <p role="status" className="text-sm text-emerald-700">Code {appliedPromo.code} appliqué : −{formatPrice(appliedPromo.discountAmount)}.</p>}
            {promoCode && <button type="button" className="text-sm underline" disabled={promo.isPending || payment.isPending} onClick={()=>{setPromoCode("");setAppliedPromo(null);promo.reset();payment.reset();}}>Retirer le code</button>}
          </div>}
          {activePromo && <div className="space-y-1 text-sm"><div className="flex justify-between gap-3"><span>Tarif initial</span><span>{formatPrice(activePromo.originalAmount)}</span></div>
            <div className="flex justify-between gap-3 text-emerald-700"><span>Réduction · {activePromo.code}</span><span>−{formatPrice(activePromo.discountAmount)}</span></div></div>}
          <div className="flex items-center justify-between gap-3 border-t pt-3">
            <span>Total à payer</span><strong>{formatPrice(totalAmount ?? data.checkoutAmount)}</strong>
          </div>
          <p>Sur la page Mobile Money, choisissez le pays de votre portefeuille. Le montant dans la devise proposée s’affiche avant votre confirmation.</p>
          {data.status === "PENDING" && <p className="text-sm text-muted-foreground">Ce lien conserve le tarif et le code promo de sa création. Pour utiliser un autre code, attendez l’expiration du paiement en cours.</p>}
          <p className="text-sm text-muted-foreground">{sandbox ? "Vous allez ouvrir la page de test Mobile Money. Aucun débit réel." : advisory ? advisory.next : coaching ? "Validez votre paiement sur votre téléphone pour accéder au contact de rendez-vous." : "Validez votre paiement sur votre téléphone. Retrouvez ensuite vos 57 leçons ici."}</p>
          {payment.isError && <p role="alert" className="text-sm text-red-700">{consultingErrorMessage(payment.error)}</p>}
          <DialogFooter>
            <Button disabled={payment.isPending || promo.isPending || (data.status !== "PENDING" && !!promoCode.trim() && !appliedPromo)} onClick={() => payment.mutate()}>
              {payment.isPending ? "Ouverture…" : "Continuer vers Mobile Money"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>}
      {(coaching || product === "consultation") && data.status === "COMPLETED" && data.contact && <div className="space-y-2">
        <p>Contact Xpress Consulting · +{data.contact}</p>
        <Button asChild><a href={`https://wa.me/${data.contact}?text=${encodeURIComponent("Bonjour, je souhaite fixer le rendez-vous pour " + data.title + ".")}`} target="_blank" rel="noreferrer">Fixer mon rendez-vous sur WhatsApp</a></Button>
      </div>}
      {product === "launch" && data.status === "COMPLETED" && <LaunchProject userId={user!.id} />}
      {product === "course" && data.status === "COMPLETED" && data.materialAvailable && <div className="xc-manual"><div><strong>Le manuel de formation</strong><span>Gardez les méthodes de travail à portée de main.</span></div><Button asChild variant="outline">
        <a href={api + "/document"} download aria-label="Télécharger le manuel Xpress Consulting (PDF)">Télécharger le manuel (PDF)</a>
      </Button></div>}
      {data.themes && <div className="xc-program"><h3>Programme de la formation</h3>{data.themes.map(theme =>
        <details key={theme.id} className="py-1">
          <summary className="cursor-pointer py-3 font-medium">
            {theme.title} <span className="text-sm text-muted-foreground">({theme.lessons.length})</span>
          </summary>
          <ol className="list-decimal space-y-2 pb-3 pl-7">{theme.lessons.map(lesson =>
            <li key={lesson.id}>{data.status === "COMPLETED"
              ? <a href={api + "/modules/" + lesson.id} target="_blank" rel="noreferrer" className="inline-block py-1 font-medium text-primary underline">{lesson.title}</a>
              : lesson.title}</li>)}</ol>
        </details>)}</div>}
      </div>
    </section>}
  </main>;
}

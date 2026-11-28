import { Link } from "wouter";
import { ArrowRight, MonitorPlay } from "lucide-react";
import { TRAINING_VISIBLE } from "@/lib/training-availability";
import { ConsultingOfferCards } from "@/components/consulting-offer-cards";

export default function FormationHub() {
  return <main className="xc-space">
    <header className="xc-intro"><h1>Formation</h1><p>Choisissez ce que vous souhaitez apprendre ou préparer avec un conseiller.</p></header>
    {TRAINING_VISIBLE && <section className="xc-free">
      <MonitorPlay aria-hidden size={30}/>
      <div><h2>Utiliser XpressPro</h2><p>Tutoriels gratuits sur ordinateur et téléphone.</p></div>
      <Link href="/formation/xpresspro">Accéder aux tutoriels <ArrowRight size={16}/></Link>
    </section>}
    <ConsultingOfferCards />
  </main>;
}

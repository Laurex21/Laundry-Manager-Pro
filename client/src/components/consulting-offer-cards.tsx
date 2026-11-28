import { ArrowRight, BookOpen, CalendarDays } from "lucide-react";
import { Link } from "wouter";
import { advisoryOffers, coursePrice, coachingPrice, coachingDescription } from "@shared/consulting-offers";
import "./consulting-offers.css";

const format = (amount: number) => new Intl.NumberFormat("fr-FR").format(amount) + " FCFA";

export function ConsultingOfferCards({ publicPage = false }: { publicPage?: boolean }) {
  const courseUrl = publicPage ? "/auth?formation=cours" : "/mes-formations";
  const coachingUrl = publicPage ? "/auth?formation=accompagnement" : "/formation/accompagnement";
  return <div className="xc-offers">
    <article className="xc-card">
      <img className="xc-cover" src="/formation/atelier.webp" alt="Démonstration d’inspection d’un vêtement en atelier" />
      <div className="xc-body">
        <p className="xc-meta"><BookOpen size={16} /> 57 leçons · 7 thèmes · Manuel PDF</p>
        <h2>Gestion du pressing</h2>
        <p>Apprenez les gestes du métier, de l’accueil du client au repassage, avec des démonstrations en vidéo.</p>
        <div className="xc-price"><strong>{format(coursePrice)}</strong><small>Paiement unique</small></div>
        <Link className="xc-action" href={courseUrl}>Voir la formation <ArrowRight size={17} /></Link>
        {publicPage && <Link className="xc-return" href={courseUrl}>Reprendre ma formation</Link>}
      </div>
    </article>
    <article className="xc-card">
      <img className="xc-cover" src="/formation/budget.webp" alt="Un porteur de projet et une conseillère examinent un budget" />
      <div className="xc-body">
        <p className="xc-meta"><CalendarDays size={16} /> Conseil individuel · 1 mois</p>
        <h2>Accompagnement standard</h2>
        <p>{coachingDescription}</p>
        <div className="xc-price"><strong>{format(coachingPrice)}</strong><small>En une fois pour un mois</small></div>
        <Link className="xc-action" href={coachingUrl}>Voir l’accompagnement <ArrowRight size={17} /></Link>
      </div>
    </article>
    {Object.values(advisoryOffers).map(offer => <article className="xc-card" key={offer.entry}>
      <img className="xc-cover" src={offer.image} alt="" loading="lazy" />
      <div className="xc-body">
        <p className="xc-meta">{offer.meta}</p><h2>{offer.title}</h2><p>{offer.description}</p>
        <div className="xc-price"><strong>{format(offer.price)}</strong><small>Paiement unique</small></div>
        <Link className="xc-action" href={publicPage ? "/auth?formation=" + offer.entry : offer.path}>{offer.action} <ArrowRight size={17}/></Link>
      </div>
    </article>)}
  </div>;
}

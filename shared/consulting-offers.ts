export const coursePrice = 150_000;
export const coachingPrice = 50_000;
export const consultingWhatsApp = "237651638889";
export const coachingDescription = "Pendant un mois, nous vous aidons à chiffrer votre projet, à prioriser vos achats et à préparer les prochaines étapes de votre pressing.";

export const advisoryOffers = {
  consultation: {
    title: "Consultation personnalisée", price: 10_000, path: "/formation/consultation", entry: "consultation",
    image: "/formation/consultation.webp", meta: "Entretien individuel · 45 minutes",
    description: "Échangez avec un conseiller sur votre projet de pressing et repartez avec des recommandations concrètes.",
    next: "Après confirmation, contactez votre conseiller sur WhatsApp pour fixer un rendez-vous.",
    action: "Choisir la consultation",
  },
  launch: {
    title: "Plan de lancement de pressing", price: 25_000, path: "/formation/plan-de-lancement", entry: "lancement",
    image: "/formation/lancement.webp", meta: "Plan personnalisé · Document PDF",
    description: "Préparez votre ouverture avec une sélection d’équipements, un budget de démarrage et des priorités d’achat.",
    next: "Après confirmation, décrivez votre projet. Retrouvez ici le plan PDF préparé par votre conseiller.",
    action: "Commander mon plan",
  },
} as const;

export const consultingProductNames = {
  course: "Formation complète aux métiers du pressing",
  coaching: "Accompagnement standard",
  consultation: advisoryOffers.consultation.title,
  launch: advisoryOffers.launch.title,
} as const;

export const consultingStatuses = {
  COMPLETED: "Confirmé", PENDING: "En attente", FAILED: "Échoué", EXPIRED: "Expiré", CANCELLED: "Annulé",
} as const;

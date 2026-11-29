export const publicOrigin = "https://app.xpressclean.cm";

export const publicPages = {
  "/": {
    fr: ["XpressClean au Cameroun | Pressing, logiciel et formation", "Découvrez le pressing Xpress Clean à Douala, le logiciel de gestion XpressPro et les formations Xpress Consulting pour ouvrir et gérer un pressing."],
    en: ["XpressClean Cameroon | Laundry services, software and training", "Explore Xpress Clean garment care in Douala, XpressPro laundry management software and Xpress Consulting training for laundry businesses."],
  },
  "/xpresspro": {
    fr: ["XpressPro | Logiciel de gestion de pressing au Cameroun", "Suivez les commandes, les clients et les encaissements de votre pressing avec XpressPro. Découvrez les formules et l’essai Business de 30 jours."],
    en: ["XpressPro | Laundry management software in Cameroon", "Track orders, customers and payments with XpressPro. Explore the plans and the 30-day Business trial."],
  },
  "/xpress-consulting": {
    fr: ["Xpress Consulting | Formation en ligne pour ouvrir et gérer un pressing", "Formez-vous aux métiers du pressing en 57 leçons avec un manuel PDF. Découvrez aussi le conseil individuel et l’accompagnement pour lancer votre projet."],
    en: ["Xpress Consulting | Online training to open and run a laundry", "Learn the laundry trade in 57 video lessons with a PDF manual. Explore individual consulting and support to launch your business."],
  },
} as const;

export type PublicPath = keyof typeof publicPages;
export function publicPath(pathname: string): PublicPath | undefined {
  const path = pathname.replace(/\/$/, "") || "/";
  return Object.hasOwn(publicPages, path) ? path as PublicPath : undefined;
}

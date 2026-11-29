import type { Express } from "express";
import { advisoryOffers, coachingPrice, coursePrice } from "../../shared/consulting-offers";
import { publicOrigin, publicPages, type PublicPath } from "../../shared/public-seo";

const paths = Object.keys(publicPages) as PublicPath[];
const money = (amount: number) => new Intl.NumberFormat("fr-FR").format(amount) + " FCFA";
const escapeHtml = (value: string) => value.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

// This public overview is also the usable page when JavaScript is unavailable.
// React takes over the same root for the interactive experience.
const overview: Record<PublicPath, string> = {
  "/": `<h2>Choisissez votre activité</h2><ul>
<li><a href="/xpresspro">XpressPro</a> — gérer clients, commandes et encaissements.</li>
<li><a href="/xpress-consulting">Xpress Consulting</a> — se former et préparer l’ouverture d’un pressing.</li>
<li><a href="/xpress-clean">Xpress Clean</a> — faire entretenir son linge à Douala.</li></ul>
<p><a href="/calculateur">Estimer mon budget de démarrage</a> · <a href="/diagnostic">Faire le diagnostic de mon pressing</a></p>`,
  "/xpresspro": `<h2>Du dépôt au retrait</h2><p>Enregistrez les articles, remettez un reçu au client et suivez les étapes de traitement. Retrouvez les acomptes, les soldes et les impayés dans votre tableau de bord.</p>
<h2>Formules XpressPro</h2><p>Découvrez Starter, Pro, Business et la formule personnalisée.</p>
<p><a href="/auth?tab=register">Créer mon compte</a> · <a href="/auth">Me connecter</a> · <a href="/">Accueil XpressClean</a></p>`,
  "/xpress-consulting": `<h2>Formation complète aux métiers du pressing</h2><p>57 leçons vidéo en 7 thèmes, du dépôt au repassage, et un manuel PDF téléchargeable après achat. Paiement unique de ${money(coursePrice)}.</p>
<p><a href="/auth?formation=cours">Accéder à la formation</a></p><h2>Préparer votre projet</h2><ul>
<li><a href="/auth?formation=accompagnement">Accompagnement standard</a> — un mois pour budgétiser le projet, ${money(coachingPrice)} en une fois.</li>
${Object.values(advisoryOffers).map(offer => `<li><a href="/auth?formation=${escapeHtml(offer.entry)}">${escapeHtml(offer.title)}</a> — ${money(offer.price)}. ${escapeHtml(offer.description)}</li>`).join("\n")}</ul>
<p><a href="/">Accueil XpressClean</a></p>`,
};

export function registerPublicSeo(app: Express, loadTemplate: (url: string) => Promise<string>) {
  const officialHost = new URL(publicOrigin).hostname;
  app.use((req, res, next) => {
    if (process.env.NODE_ENV !== "production" || req.hostname !== officialHost) res.set("X-Robots-Tag", "noindex");
    next();
  });

  app.get("/robots.txt", (req, res) => {
    const rules = process.env.NODE_ENV === "production" && req.hostname === officialHost
      ? `Allow: /\nDisallow: /api/\nDisallow: /platform-admin\nDisallow: /superadmin\nSitemap: ${publicOrigin}/sitemap.xml`
      : "Disallow: /";
    res.type("text/plain").send(`User-agent: *\n${rules}\n`);
  });

  app.get("/sitemap.xml", (_req, res) => {
    const urls = paths.map(path => `  <url><loc>${publicOrigin}${path}</loc></url>`).join("\n");
    res.type("application/xml").send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`);
  });

  for (const path of paths) {
    app.get(path, async (req, res, next) => {
      if (req.hostname.startsWith("superadmin.")) return next();
      const [title, description] = publicPages[path].fr.map(escapeHtml);
      const url = publicOrigin + path;
      const head = `<title data-public-seo>${title}</title>
<meta data-public-seo name="description" content="${description}">
<link data-public-seo rel="canonical" href="${url}">
<meta data-public-seo property="og:title" content="${title}">
<meta data-public-seo property="og:description" content="${description}">
<meta data-public-seo property="og:url" content="${url}">
<meta data-public-seo property="og:type" content="website">`;
      const body = `<main><h1>${title}</h1><p>${description}</p>${overview[path]}</main>`;
      const html = (await loadTemplate(req.originalUrl))
        .replace('<html lang="en">', '<html lang="fr">')
        .replace("</head>", () => head + "\n</head>")
        .replace('<div id="root"></div>', () => `<div id="root">${body}</div>`);
      res.type("html").send(html);
    });
  }
}

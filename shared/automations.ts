import { z } from "zod";
import type { AgencyAlert } from "./agency-alerts";
const catalogue = [
  [
    "ready",
    "Retrait en attente",
    "Shirt",
    "violet",
    "Clients",
    "Commande prête",
    3,
    "Relancer le client si les vêtements attendent toujours.",
    "Bonjour {prénom}, votre commande N° {commande} est prête chez {agence}. Quand souhaitez-vous passer la retirer ?",
  ],
  [
    "balance",
    "Solde impayé",
    "Wallet",
    "amber",
    "Paiements",
    "Commande remise",
    7,
    "Rappeler le solde après la remise des vêtements.",
    "Bonjour {prénom}, il reste {solde} à régler pour la commande N° {commande}. Merci de votre confiance. — {agence}",
  ],
  [
    "renew",
    "Fin d’abonnement",
    "CalendarClock",
    "blue",
    "Abonnements",
    "Expiration de la formule",
    5,
    "Prévenir le client avant la fin de sa formule.",
    "Bonjour {prénom}, votre abonnement arrive à échéance le {date}. Souhaitez-vous le renouveler ? — {agence}",
  ],
  [
    "late",
    "Retard de production",
    "AlarmClock",
    "red",
    "Atelier",
    "Heure de retrait dépassée",
    0,
    "Avertir l’atelier si la commande est encore en cours.",
  ],
  [
    "cancel",
    "Demande d’annulation",
    "ClipboardX",
    "blue",
    "Commandes",
    "Annulation demandée",
    0,
    "Prévenir le responsable et indiquer qui a fait la demande.",
  ],
  [
    "rework",
    "Reprise à contrôler",
    "ListChecks",
    "teal",
    "Atelier",
    "Vêtement renvoyé en traitement",
    0,
    "Signaler une reprise non résolue au contrôle qualité.",
  ],
  [
    "sleep",
    "Client inactif",
    "UserRound",
    "violet",
    "Clients",
    "Dernière visite",
    30,
    "Proposer un retour aux clients sans commande récente.",
    "Bonjour {prénom}, nous serions heureux de vous revoir chez {agence}. Avez-vous besoin d’un ramassage ?",
  ],
  [
    "available",
    "Commande prête",
    "PackageCheck",
    "teal",
    "Clients",
    "Passage au statut prêt",
    0,
    "Annoncer que la commande est disponible au retrait.",
    "Bonjour {prénom}, votre commande N° {commande} est disponible chez {agence}. À bientôt !",
  ],
  [
    "welcome",
    "Nouveau client",
    "UserRoundPlus",
    "blue",
    "Clients",
    "Création de la fiche client",
    0,
    "Préparer un mot de bienvenue après l’inscription.",
    "Bonjour {prénom}, bienvenue chez {agence} ! Comment pouvons-nous vous aider ?",
  ],
  [
    "review",
    "Avis après retrait",
    "Star",
    "amber",
    "Clients",
    "Retrait des vêtements",
    1,
    "Demander un avis après la remise des vêtements.",
    "Bonjour {prénom}, comment s’est passé le retrait de votre commande N° {commande} ? Votre avis nous aide à améliorer le service chez {agence}.",
  ],
  [
    "request",
    "Demande boutique",
    "ShoppingBag",
    "violet",
    "Commandes",
    "Demande boutique reçue",
    0,
    "Prévenir la direction dès la réception d’une demande.",
  ],
  [
    "stock",
    "Stock faible",
    "Boxes",
    "teal",
    "Stocks",
    "Seuil du produit atteint",
    0,
    "Utiliser le seuil défini sur la fiche du consommable.",
  ],
  [
    "machine",
    "Entretien des machines",
    "Wrench",
    "blue",
    "Atelier",
    "Date d’entretien prévue",
    1,
    "Prévenir la direction avant l’entretien prévu selon l’intervalle en jours.",
  ],
  [
    "cash",
    "Clôture de caisse",
    "Landmark",
    "teal",
    "Paiements",
    "Fin de journée",
    0,
    "Rappeler à la direction de finaliser le rapport de caisse du jour.",
  ],
  [
    "expense",
    "Dépense importante",
    "ReceiptText",
    "amber",
    "Paiements",
    "Dépense enregistrée",
    0,
    "Alerter la direction au-delà du montant choisi.",
  ],
  [
    "load",
    "Charge de travail",
    "UsersRound",
    "red",
    "Atelier",
    "Commandes par employé",
    0,
    "Avertir le responsable quand le nombre de dossiers dépasse la limite.",
  ],
] as const;
export type RuleKind = (typeof catalogue)[number][0];
export const models = catalogue.map(
  ([kind, name, icon, color, category, event, days, description, message]) => ({
    kind,
    name,
    icon,
    color,
    category,
    event,
    days,
    description,
    message: message || "",
  }),
);
export const model = (kind: RuleKind) => models.find((m) => m.kind === kind)!;
export const ruleKinds = models.map((x) => x.kind);
export const isRule = (k: string): k is RuleKind => ruleKinds.some((x) => x === k);
export const defaults: RuleKind[] = ["ready", "balance", "renew", "late", "cancel", "rework"];
export const variables = (kind: RuleKind) => [
  "prénom",
  "agence",
  ...(["ready", "balance", "review", "available"].includes(kind) ? ["commande"] : []),
  ...(kind === "balance" ? ["solde"] : []),
  ...(kind === "renew" ? ["date"] : []),
];
export const ruleSchema = z
  .object({
    kind: z.enum(ruleKinds),
    name: z.string().trim().min(1).max(50),
    active: z.boolean(),
    days: z.number().int().min(0).max(365),
    at: z.string().regex(/^(?:|(?:[01]\d|2[0-3]):[0-5]\d)$/),
    usePlan: z.boolean(),
    repeat: z.boolean(),
    threshold: z.number().int().min(1).max(999999999),
    mode: z.enum(["manual", "validate", "internal"]),
    message: z.string().trim().max(600),
    revision: z.number().int().min(0).max(2147483646),
  })
  .strict()
  .refine((r) => {
    if (r.mode === "validate" && (!model(r.kind).message || !r.message)) return false;
    if (!model(r.kind).message && r.message) return false;
    if (r.repeat && (r.kind !== "ready" || r.days >= 7)) return false;
    if (r.usePlan && r.kind !== "renew") return false;
    if (r.kind === "cash" && (!r.at || r.days !== 0)) return false;
    return !/[{}]/.test(variables(r.kind).reduce((s, k) => s.replaceAll("{" + k + "}", ""), r.message));
  });
export type Rule = z.infer<typeof ruleSchema>;
export type RuleSet = Partial<Record<RuleKind, Rule>>;
export function newRule(kind: RuleKind): Rule {
  const m = model(kind);
  return {
    kind,
    name: m.name,
    active: true,
    days: m.days,
    at: kind === "cash" ? "18:00" : "",
    usePlan: kind === "renew",
    repeat: false,
    threshold: kind === "expense" ? 50000 : 10,
    mode: m.message ? "validate" : "internal",
    message: m.message,
    revision: 0,
  };
}
export function ruleDelay(r: Rule) {
  const base = r.usePlan
    ? "Délai de la formule"
    : r.repeat
      ? "J+" + r.days + ", J+7 et J+14"
      : r.kind === "cash"
        ? "Chaque jour"
        : !r.days
          ? r.at
            ? "Le jour même"
            : "Immédiatement"
          : r.days +
            " jour" +
            (r.days > 1 ? "s" : "") +
            (["machine", "renew"].includes(r.kind) ? " avant" : " après");
  return base + (r.at ? " · " + r.at.replace(":", "h") : "");
}
export type DraftFields = { name: string; site: string; number?: number; amount?: number; expiry?: string };
export function composeMessage(template: string, v: DraftFields, money: (n: number) => string) {
  const fields: Record<string, string> = {
    prénom: v.name.trim().split(/\s+/)[0],
    agence: v.site,
    commande: String(v.number ?? ""),
    solde: v.amount == null ? "" : money(v.amount),
    date: v.expiry?.split("-").reverse().join("/") ?? "",
  };
  return template.replace(/{([^{}]+)}/g, (_, key) => fields[key] ?? "");
}
export type RunState =
  | "pending"
  | "blocked"
  | "handled"
  | "deferred"
  | "task"
  | "internal"
  | "expired"
  | "error";
export type Run = {
  key: string;
  kind: RuleKind;
  name: string;
  time: string;
  mode: Rule["mode"];
  state: RunState;
  item?: AgencyAlert;
};
export type AutomationPage = {
  background?: {
    status: "waiting" | "ok" | "late" | "failed" | "paused" | "inactive" | "unavailable";
    lastSuccess: string | null;
  };
  siteId: number;
  zone: string;
  canEdit: boolean;
  allowed: RuleKind[];
  rules: Rule[];
  runs: Run[];
  truncated: boolean;
  today: number;
  unavailable?: boolean;
};

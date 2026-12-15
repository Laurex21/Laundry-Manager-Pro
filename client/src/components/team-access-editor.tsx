import { useId } from "react";
import { useTranslation } from "react-i18next";
import { readOnlyTeamModules, teamModuleGroups, teamModuleLabels, type TeamAssignment, type TeamModule, type AccessLevel } from "@shared/team-access";
import { Input } from "@/components/ui/input";

const messages = {
  fr: {
    storefront: "Boutique WhatsApp", groups: ["Activité de l’agence", "Production et qualité", "Pilotage et finances"],
    owner: "Réservés au propriétaire", ownerOptions: "Paramètres de l’entreprise, gestion des accès de l’équipe et abonnement Xpress Pro",
    operator: "Opérateur", manager: "Manager (gérant)", custom: "Personnalisé",
    operatorHint: "Traite les commandes, gère les abonnements des clients et enregistre les paiements.",
    managerHint: "Supervise l’activité, le personnel et les dépenses, et consulte les rapports.",
    customHint: "Choisissez un titre et les accès à cette boutique.",
    title: "Titre du membre", example: "Responsable de caisse",
    none: "Aucun accès", read: "Consulter", write: "Enregistrer et modifier", role: "Responsabilités et accès",
    dependencies: "Enregistrer un paiement nécessite de consulter les commandes. Créer une commande nécessite de consulter les clients et le catalogue. Gérer la qualité nécessite de consulter les commandes. Gérer les abonnements nécessite de consulter les clients et encaisser exige le droit de modifier les paiements.",
  },
  en: {
    storefront: "WhatsApp Store", groups: ["Agency operations", "Production and quality", "Reports and finances"],
    owner: "Owner-only", ownerOptions: "Business settings, team permissions and Xpress Pro subscription",
    operator: "Operator", manager: "Manager", custom: "Custom",
    operatorHint: "Processes orders, manages customer subscriptions, and records payments.",
    managerHint: "Oversees operations, staff and expenses, and views reports.",
    customHint: "Choose a title and access for this location.",
    title: "Member title", example: "Cash supervisor",
    none: "No access", read: "View", write: "Record and edit", role: "Responsibilities and access",
    dependencies: "Recording payments requires viewing orders. Creating orders requires viewing customers and the catalogue. Managing quality cases requires order access. Managing memberships requires customer access, and collecting subscription payments requires payment write access.",
  },
  pt: {
    storefront: "Loja no WhatsApp", groups: ["Atividade da agência", "Produção e qualidade", "Gestão e finanças"],
    owner: "Reservado ao proprietário", ownerOptions: "Definições da empresa, acessos da equipa e assinatura Xpress Pro",
    operator: "Operador", manager: "Gerente", custom: "Personalizado",
    operatorHint: "Processa pedidos, gere as assinaturas dos clientes e regista pagamentos.",
    managerHint: "Supervisiona a atividade, o pessoal e as despesas e consulta relatórios.",
    customHint: "Escolha um título e os acessos para esta loja.",
    title: "Título do membro", example: "Responsável de caixa",
    none: "Sem acesso", read: "Consultar", write: "Registar e editar", role: "Responsabilidades e acessos",
    dependencies: "Registar pagamentos requer acesso de leitura aos pedidos. Criar pedidos requer acesso de leitura aos clientes e ao catálogo. Gerir a qualidade requer acesso aos pedidos. Gerir assinaturas requer acesso aos clientes, e receber pagamentos exige permissão de edição dos pagamentos.",
  },
};
export function TeamAccessEditor({ value, onChange }: { value: TeamAssignment; onChange: (next: TeamAssignment) => void }) {
  const { t, i18n } = useTranslation();
  const copy = messages[i18n.language.split("-")[0] as keyof typeof messages] ?? messages.en;
  const name = useId();
  const profile = value.accessProfile ?? { title: "", permissions: {} };
  function permissionRow(module: TeamModule) {
    const minimalRead = module === "orders" && (profile.permissions.payments === "write" || profile.permissions.qualityOperations === "write")
      || (module === "customers" || module === "services") && profile.permissions.orders === "write"
      || module === "customers" && profile.permissions.memberships === "write";
    return <label key={module} className="flex items-center justify-between gap-2 border-b py-2 text-sm">
      {module === "storefront" ? copy.storefront : t(teamModuleLabels[module] ?? module)}
      <select className="max-w-[60%] rounded-md border bg-background px-2 py-1.5" value={profile.permissions[module] ?? "none"}
        onChange={event => {
          const level = event.target.value as AccessLevel;
          const permissions = { ...profile.permissions, [module]: level };
          const ensureRead = (key: TeamModule) => { if (!permissions[key] || permissions[key] === "none") permissions[key] = "read"; };
          if ((module === "payments" || module === "qualityOperations") && level === "write") ensureRead("orders");
          if (module === "memberships" && level === "write") ensureRead("customers");
          if (module === "orders" && level === "write") { ensureRead("customers"); ensureRead("services"); }
          onChange({ role: "custom", accessProfile: { ...profile, permissions } });
        }}>
        <option value="none" disabled={minimalRead}>{copy.none}</option>
        <option value="read">{copy.read}</option>
        {!readOnlyTeamModules.includes(module) && <option value="write">{copy.write}</option>}
      </select>
    </label>;
  }
  return <fieldset className="min-w-0 space-y-3">
    <legend className="text-sm font-semibold">{copy.role}</legend>
    <div className="grid gap-2 sm:grid-cols-3">
      {(["operator", "manager", "custom"] as const).map(role => <label key={role}
        className={'cursor-pointer rounded-lg border p-3 text-sm ' + (value.role === role ? "border-primary bg-primary/5" : "border-border")}>
        <span className="flex items-center gap-2 font-semibold"><input type="radio" name={name} checked={value.role === role}
          onChange={() => onChange(role === "custom" ? { role, accessProfile: profile } : { role, accessProfile: null })}/>{copy[role]}</span>
        <span className="mt-1 block text-xs text-muted-foreground">{copy[(role + "Hint") as "operatorHint" | "managerHint" | "customHint"]}</span>
      </label>)}
    </div>
    {value.role === "custom" && <div className="space-y-3 rounded-lg border p-3">
      <label className="block text-sm font-medium">{copy.title}<Input required maxLength={60} value={profile.title} placeholder={copy.example}
        onChange={event => onChange({ role: "custom", accessProfile: { ...profile, title: event.target.value } })}/></label>
      {teamModuleGroups.map((modules, index) => <fieldset key={modules[0]}>
        <legend className="text-sm font-semibold">{copy.groups[index]}</legend>
        {modules.map(permissionRow)}
      </fieldset>)}
      <p className="text-xs text-muted-foreground"><strong>{copy.owner}</strong> · {copy.ownerOptions}</p>
      <p className="text-xs text-muted-foreground">{copy.dependencies}</p>
    </div>}
  </fieldset>;
}

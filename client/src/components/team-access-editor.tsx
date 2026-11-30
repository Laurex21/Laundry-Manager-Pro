import { useId } from "react";
import { useTranslation } from "react-i18next";
import { teamModules, type TeamAssignment, type TeamModule, type AccessLevel } from "@shared/team-access";
import { Input } from "@/components/ui/input";

const messages = {
  fr: {
    operator: "Opérateur", manager: "Manager (gérant)", custom: "Personnalisé",
    operatorHint: "Traite les commandes, suit les clients et enregistre les paiements.",
    managerHint: "Supervise l’activité, le personnel et les dépenses, et consulte les rapports.",
    customHint: "Choisissez un titre et les accès à cette boutique.",
    title: "Titre du membre", example: "Responsable de caisse", more: "Autres fonctionnalités",
    none: "Aucun accès", read: "Consulter", write: "Enregistrer et modifier", role: "Responsabilités et accès",
    dependencies: "Enregistrer un paiement nécessite de consulter les commandes. Créer une commande nécessite de consulter les clients et le catalogue.",
  },
  en: {
    operator: "Operator", manager: "Manager", custom: "Custom",
    operatorHint: "Processes orders, follows up with customers and records payments.",
    managerHint: "Oversees operations, staff and expenses, and views reports.",
    customHint: "Choose a title and access for this location.",
    title: "Member title", example: "Cash supervisor", more: "Other features",
    none: "No access", read: "View", write: "Record and edit", role: "Responsibilities and access",
    dependencies: "Recording payments requires viewing orders. Creating orders requires viewing customers and the catalogue.",
  },
  pt: {
    operator: "Operador", manager: "Gerente", custom: "Personalizado",
    operatorHint: "Processa pedidos, acompanha clientes e regista pagamentos.",
    managerHint: "Supervisiona a atividade, o pessoal e as despesas e consulta relatórios.",
    customHint: "Escolha um título e os acessos para esta loja.",
    title: "Título do membro", example: "Responsável de caixa", more: "Outras funcionalidades",
    none: "Sem acesso", read: "Consultar", write: "Registar e editar", role: "Responsabilidades e acessos",
    dependencies: "Registar pagamentos requer acesso de leitura aos pedidos. Criar pedidos requer acesso de leitura aos clientes e ao catálogo.",
  },
};
export function TeamAccessEditor({ value, onChange }: { value: TeamAssignment; onChange: (next: TeamAssignment) => void }) {
  const { t, i18n } = useTranslation();
  const copy = messages[i18n.language.split("-")[0] as keyof typeof messages] ?? messages.en;
  const name = useId();
  const profile = value.accessProfile ?? { title: "", permissions: {} };
  function permissionRow(module: TeamModule) {
    const minimalRead = module === "orders" && profile.permissions.payments === "write"
      || (module === "customers" || module === "services") && profile.permissions.orders === "write";
    return <label key={module} className="flex items-center justify-between gap-2 border-b py-2 text-sm">
      {t(module)}
      <select className="max-w-[60%] rounded-md border bg-background px-2 py-1.5" value={profile.permissions[module] ?? "none"}
        onChange={event => {
          const level = event.target.value as AccessLevel;
          const permissions = { ...profile.permissions, [module]: level };
          const ensureRead = (key: TeamModule) => { if (!permissions[key] || permissions[key] === "none") permissions[key] = "read"; };
          if (module === "payments" && level === "write") ensureRead("orders");
          if (module === "orders" && level === "write") { ensureRead("customers"); ensureRead("services"); }
          onChange({ role: "custom", accessProfile: { ...profile, permissions } });
        }}>
        <option value="none" disabled={minimalRead}>{copy.none}</option>
        <option value="read">{copy.read}</option>
        {module !== "services" && module !== "reports" && <option value="write">{copy.write}</option>}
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
      <div>{teamModules.slice(0, 4).map(permissionRow)}</div>
      <details><summary className="cursor-pointer text-sm font-medium">{copy.more}</summary>{teamModules.slice(4).map(permissionRow)}</details>
      <p className="text-xs text-muted-foreground">{copy.dependencies}</p>
    </div>}
  </fieldset>;
}

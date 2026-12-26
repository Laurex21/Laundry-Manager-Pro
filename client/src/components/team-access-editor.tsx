import { useId } from "react";
import { useTranslation } from "react-i18next";
import { noOrderActions, orderActions, permits, type OrderAction, type TeamProfile, readOnlyTeamModules, teamModuleGroups, teamModuleLabels, type TeamAssignment, type TeamModule, type AccessLevel } from "@shared/team-access";
import { Input } from "@/components/ui/input";

const messages = {
  fr: {
    actions:"Actions autorisées", cancellation:"Demander une annulation", contact:"Contacter un client sur WhatsApp", invoice:"Envoyer une facture sur WhatsApp",
    cancelHint:"Lecture des commandes requise. Seuls le propriétaire et le responsable décident.",
    contactHint:"Lecture des clients requise. Le message de suivi de commande ne contient aucun montant.",
    invoiceHint:"Lecture des commandes, des clients et des paiements requise. Le téléchargement reste indépendant.",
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
    actions:"Allowed actions", cancellation:"Request an order cancellation", contact:"Contact a customer on WhatsApp", invoice:"Send an invoice on WhatsApp",
    cancelHint:"Requires order access. Only owners and managers can decide.",
    contactHint:"Requires customer access. Order status messages exclude amounts.",
    invoiceHint:"Requires order, customer and payment access. Downloading is separate.",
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
    actions:"Ações permitidas", cancellation:"Pedir o cancelamento de um pedido", contact:"Contactar cliente pelo WhatsApp", invoice:"Enviar fatura pelo WhatsApp",
    cancelHint:"Exige consulta dos pedidos. Só o proprietário e o gerente podem decidir.",
    contactHint:"Exige consulta dos clientes. Mensagens de estado não incluem valores.",
    invoiceHint:"Exige consulta de pedidos, clientes e pagamentos. A transferência é independente.",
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
  const profile:TeamProfile = value.accessProfile ?? { title: "", permissions: {}, actions:noOrderActions };
  const actions = orderActions(profile);
  const options: [OrderAction,string,string,boolean][] = [
    ["requestCancellation",copy.cancellation,copy.cancelHint,permits(profile,"orders")],
    ["contactCustomer",copy.contact,copy.contactHint,permits(profile,"customers")],
    ["sendInvoice",copy.invoice,copy.invoiceHint,permits(profile,"orders") && permits(profile,"customers") && permits(profile,"payments")],
  ];
  function permissionRow(module: TeamModule) {
    const minimalRead = module === "orders" && (profile.permissions.payments === "write" || profile.permissions.qualityOperations === "write")
      || (module === "customers" || module === "services") && profile.permissions.orders === "write"
      || module === "customers" && profile.permissions.memberships === "write";
    return <label key={module} className="flex items-center justify-between gap-2 border-b py-2 text-sm">
      {module === "purchases" ? (i18n.language.startsWith("fr") ? "Achats et fournisseurs" : i18n.language.startsWith("pt") ? "Compras e fornecedores" : "Purchases and suppliers") : module === "storefront" ? copy.storefront : t(teamModuleLabels[module] ?? module)}
      <select className="max-w-[60%] rounded-md border bg-background px-2 py-1.5" value={profile.permissions[module] ?? "none"}
        onChange={event => {
          const level = event.target.value as AccessLevel;
          const permissions = { ...profile.permissions, [module]: level };
          if (module === "purchases" && level === "write") permissions.inventory = "write";
          if (module === "inventory" && level === "none") permissions.purchases = "none";
          if (module === "inventory" && level === "read" && permissions.purchases === "write") permissions.purchases = "read";
          const ensureRead = (key: TeamModule) => { if (!permissions[key] || permissions[key] === "none") permissions[key] = "read"; };
          if (module === "purchases" && level === "read") ensureRead("inventory");
          if ((module === "payments" || module === "qualityOperations") && level === "write") ensureRead("orders");
          if (module === "memberships" && level === "write") ensureRead("customers");
          if (module === "orders" && level === "write") { ensureRead("customers"); ensureRead("services"); }
          const updated = { ...profile, permissions, actions };
          onChange({ role:"custom", accessProfile:{...updated,actions:orderActions(updated)} });
        }}>
        <option value="none" disabled={minimalRead}>{copy.none}</option>
        <option value="read">{copy.read}</option>
        {!readOnlyTeamModules.includes(module) && <option value="write">{module==="cashControl" ? (i18n.language.startsWith("fr")?"Compter et transmettre":i18n.language.startsWith("pt")?"Contar e enviar":"Count and submit") : copy.write}</option>}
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
        {index===2 && <p className="py-2 text-xs text-muted-foreground">{i18n.language.startsWith("fr")
          ? "Le contrôle de caisse donne accès aux soldes Espèces et Mobile Money de l’agence et à ses propres comptages. Seuls le propriétaire et le responsable peuvent valider."
          : i18n.language.startsWith("pt") ? "O controlo mostra os saldos de caixa e Mobile Money da agência e as próprias contagens. Apenas o proprietário ou gestor pode validar."
          : "Cash control shows site cash and mobile balances and the employee’s own counts. Only owners and managers can approve."}</p>}
        {index===0 && <fieldset className="my-3 rounded-lg bg-muted/50 px-3 py-1">
          <legend className="text-sm font-semibold">{copy.actions}</legend>
          {options.map(([key,title,hint,enabled])=><label key={key} className="flex min-h-12 items-start gap-3 py-2">
            <input type="checkbox" className="mt-1 h-4 w-4 shrink-0 accent-primary" data-testid={"team-action-"+key}
              disabled={!enabled} checked={actions[key]} onChange={e=>onChange({role:"custom",
                accessProfile:{...profile,actions:{...actions,[key]:e.target.checked}}})}/>
            <span className="text-sm">{title}<small className="block text-xs text-muted-foreground">{hint}</small></span>
          </label>)}
        </fieldset>}
      </fieldset>)}
      <p className="text-xs text-muted-foreground"><strong>{copy.owner}</strong> · {copy.ownerOptions}</p>
      <p className="text-xs text-muted-foreground">{copy.dependencies}</p>
    </div>}
  </fieldset>;
}

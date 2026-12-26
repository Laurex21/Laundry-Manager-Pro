import { useState } from "react";
import { ArrowRight, ChevronDown } from "lucide-react";
import { Link } from "wouter";
import { type MarginStep, serviceKey } from "@shared/production-margins";
import { useInventoryLabels } from "./inventory-model";

export function focusRate(key: string) {
  const input = document.getElementById("pm-rate-" + key);
  const panel = input?.closest("details");
  if (!input || !panel) return;
  panel.open = true;
  input.focus({ preventScroll: true });
  input.scrollIntoView({ block: "center" });
}

type Translate = ReturnType<typeof useInventoryLabels>["l"];
export function stepLabel(step: MarginStep, l: Translate) {
  const { kind, rate } = step;
  switch (kind) {
    case "estimate":
      return rate
        ? (rate.unit === "kg"
            ? l("Coût par kg", "Cost per kg", "Custo por kg")
            : l("Coût par pièce", "Cost per piece", "Custo por peça")) +
            " · " +
            rate.name
        : l("Coût unitaire manquant", "Missing unit cost", "Custo unitário em falta");
    case "cycle":
      return l("Cycle de production à associer", "Link a production cycle", "Associar ciclo de produção");
    case "cancelled":
      return l("Commande annulée sans cycle", "Cancelled order without cycle", "Pedido cancelado sem ciclo");
    case "inProgress":
      return l("Cycle à terminer", "Finish cycle", "Concluir ciclo");
    case "approval":
      return l("Dosages à valider", "Approve doses", "Validar dosagens");
    case "weight":
      return l("Poids à vérifier", "Check weights", "Conferir pesos");
    case "charges":
      return l("Charges du cycle à renseigner", "Enter cycle expenses", "Preencher custos do ciclo");
    case "price":
      return l("Coût du produit à vérifier", "Check product cost", "Verificar custo do produto");
    case "subscription":
      return l("Part de l’abonnement à vérifier", "Check membership share", "Verificar parcela do plano");
    case "pricing":
      return l("Service et tarif à vérifier", "Check service and price", "Verificar serviço e preço");
    case "pending":
      return l("Demande d’annulation en attente", "Pending cancellation request", "Cancelamento pendente");
  }
}

function Step({ step, site, owner }: { step: MarginStep; site: number; owner: boolean }) {
  const { l } = useInventoryLabels();
  const { kind, rate, cycleId, order } = step;
  const orderLink = "/orders/" + order.id;
  const cycleLink = cycleId ? "/atelier?dosing=" + cycleId + "&site=" + site : "/atelier";
  const instructions: Record<MarginStep["kind"], string> = {
    estimate: owner
      ? l(
          "Indiquez le coût de production hors transport, puis enregistrez.",
          "Enter the production cost excluding transport and save.",
          "Informe o custo sem transporte e salve.",
        )
      : l(
          "Demandez au propriétaire de saisir ce coût pour le mois sélectionné.",
          "Ask the owner to enter the cost for this month.",
          "Peça ao proprietário para inserir o custo deste mês.",
        ),
    cycle: l(
      "Dans l’Atelier, associez la commande à un cycle et renseignez son poids.",
      "In Workshop, link the order to a cycle and enter its weight.",
      "Na Oficina, associe o pedido a um ciclo e informe o peso.",
    ),
    cancelled: l(
      "Aucune saisie requise. Sans cycle enregistré, cette commande reste hors calcul.",
      "No action needed. Without a recorded cycle, this order is excluded.",
      "Nenhuma ação necessária. Sem ciclo, o pedido fica fora do cálculo.",
    ),
    inProgress: l(
      "Terminez le cycle dans l’Atelier avant de calculer son coût.",
      "Finish the cycle in Workshop before costing it.",
      "Conclua o ciclo na Oficina antes de calcular o custo.",
    ),
    approval: l(
      "Dans l’Atelier, vérifiez les quantités de produits consommés et validez les dosages.",
      "In Workshop, check the quantities used and approve the doses.",
      "Na Oficina, confira o consumo e valide as dosagens.",
    ),
    weight: l(
      "Vérifiez que la somme des poids des commandes correspond au poids total du cycle.",
      "Check that order weights add up to the cycle weight.",
      "Confira se a soma dos pesos corresponde ao peso do ciclo.",
    ),
    charges: owner
      ? l(
          "Dans Coûts par cycle, renseignez l’eau, l’électricité, la main-d’œuvre, l’emballage et les charges réparties.",
          "Enter water, electricity, labour, packaging and overhead in Cycle costs.",
          "Em Custos por ciclo, informe água, energia, mão de obra, embalagem e custos rateados.",
        )
      : l(
          "Demandez au propriétaire de renseigner les charges dans Coûts par cycle.",
          "Ask the owner to fill in Cycle costs.",
          "Peça ao proprietário que preencha os Custos por ciclo.",
        ),
    price: l(
      "Vérifiez dans Stocks le coût unitaire des produits consommés sur ce cycle.",
      "In Stock, check the unit costs of products used for this cycle.",
      "No Estoque, verifique os custos unitários dos produtos consumidos neste ciclo.",
    ),
    subscription: l(
      "Vérifiez la formule, ses quotas et les versements de la période dans Clients et abonnés.",
      "Check the plan, quotas and payments for this period in Customers and members.",
      "Confira o plano, as cotas e os pagamentos em Clientes e assinantes.",
    ),
    pricing: l(
      "Vérifiez les prestations, les quantités, le tarif et les frais de transport sur la fiche de commande.",
      "Check services, quantities, prices and transport fees in the order.",
      "Confira serviços, quantidades, preços e transporte no pedido.",
    ),
    pending: l(
      "Examinez la demande d’annulation avant de calculer la marge.",
      "Review the cancellation request before calculating the margin.",
      "Analise o cancelamento antes de calcular a margem.",
    ),
  };
  const href =
    kind === "price"
      ? "/inventory"
      : kind === "subscription"
        ? "/membership-plans?view=subscribers"
        : kind === "cycle" || kind === "inProgress"
          ? "/atelier"
          : cycleId
            ? cycleLink
            : orderLink;
  const label =
    kind === "price"
      ? l("Stocks", "Stock", "Estoque")
      : kind === "subscription"
        ? l("Abonnements", "Memberships", "Assinaturas")
        : href.startsWith("/atelier")
          ? l("Atelier", "Workshop", "Oficina")
          : l("Commande", "Order", "Pedido");
  return (
    <li>
      <span>
        <b>
          {stepLabel(step, l)}
          {cycleId
            ? " · " + l("Cycle", "Cycle", "Ciclo") + " № " + cycleId
            : !rate && kind !== "cancelled"
              ? " · № " + order.number
              : ""}
        </b>
        <small>{instructions[kind]}</small>
      </span>
      {kind === "estimate"
        ? owner &&
          rate && (
            <button
              type="button"
              aria-label={l("Saisir le coût", "Enter cost", "Inserir custo") + " · " + rate.name}
              onClick={() => focusRate(serviceKey(rate))}
            >
              {l("Saisir le coût", "Enter cost", "Inserir custo")} <ArrowRight />
            </button>
          )
        : kind !== "cancelled" && (
            <Link href={href}>
              {label} <ArrowRight />
            </Link>
          )}
    </li>
  );
}

export function MarginGuidance({
  steps,
  site,
  owner,
  compact = false,
}: {
  steps: MarginStep[];
  site: number;
  owner: boolean;
  compact?: boolean;
}) {
  const { l } = useInventoryLabels();
  const [expanded, setExpanded] = useState(false);
  if (!steps.length) return null;
  const list = (
    <ul>
      {steps.map((s) => (
        <Step
          key={s.kind + "-" + (s.rate ? serviceKey(s.rate) : (s.cycleId ?? s.order.id))}
          step={s}
          site={site}
          owner={owner}
        />
      ))}
    </ul>
  );
  return (
    <div className="pm-guide">
      {compact && steps.length > 1 ? (
        <details onToggle={(e) => setExpanded(e.currentTarget.open)}>
          <summary>
            <span>
              {l("À vérifier", "Check", "Verificar")} · {stepLabel(steps[0], l)} <b>+ {steps.length - 1}</b>
            </span>
            <ChevronDown />
          </summary>
          {expanded && list}
        </details>
      ) : (
        list
      )}
    </div>
  );
}

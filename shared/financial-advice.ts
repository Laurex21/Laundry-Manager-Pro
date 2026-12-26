import { breakEven, classify, progress, roundMoney, type FinancialPlan } from "./financial-plan";
import type { forecast } from "./financial-forecast";

export const adviceRules = [
  "sales",
  "receipts",
  "goals",
  "pricing",
  "pending",
  "provisional",
  "costs",
  "categories",
  "threshold",
  "lowGoal",
  "energy",
  "profit",
  "cash",
  "balance",
  "forecast",
  "uncosted",
  "actual",
  "estimated",
  "collections",
  "salesForecast",
] as const;
export type Rule = (typeof adviceRules)[number];
export type Destination =
  | "sales"
  | "receipts"
  | "threshold"
  | "forecast"
  | "loss"
  | "pending"
  | "treasury"
  | "allocation"
  | "energy";
export type Advice = {
  rule: Rule;
  priority: "urgent" | "attention" | "setup" | "good";
  destination: Destination;
  evidence: string;
  title: string;
  text: string;
};
type Context = {
  result: ReturnType<typeof forecast>;
  error: boolean;
  balance: "ready" | "loading" | "unavailable" | "unallocated" | "opening" | "currency" | "error";
  l: (fr: string, en: string, pt: string) => string;
  money: (n: number) => string;
  number: (n: number, digits?: number) => string;
};

// Evidence uses machine values, so changing language never reopens an item.
// Each rule responds to its own inputs, independently of the other cards.
export function financialAdvice(p: FinancialPlan, { result, error, balance, l, money: m, number }: Context) {
  const cards: Advice[] = [];
  const add = (
    rule: Rule,
    priority: Advice["priority"],
    destination: Destination,
    facts: unknown[],
    title: string,
    text: string,
  ) => {
    cards.push({ rule, priority, destination, evidence: JSON.stringify([1, rule, ...facts]), title, text });
  };
  const { settings: s, activity: a, energy } = p;
  const future = p.month > p.today.slice(0, 7),
    past = p.month < p.today.slice(0, 7);
  const unclassified = classify(p.categories, s.rules).unclassified;
  if (a.incomplete)
    add(
      "pricing",
      "urgent",
      "pending",
      [a.incomplete],
      l("Prévision suspendue", "Forecast paused", "Previsão suspensa"),
      l(
        "Vérifiez les tarifs et les parts d’abonnement. Commandes incomplètes",
        "Check prices and membership allocations. Incomplete orders",
        "Verifique preços e repartições de planos. Pedidos incompletos",
      ) +
        " · " +
        a.incomplete,
    );
  if (a.pending)
    add(
      "pending",
      "attention",
      "pending",
      [a.pending],
      l("Annulations en attente", "Cancellations pending", "Cancelamentos pendentes") + " · " + a.pending,
      l(
        "Ces commandes sont exclues des ventes. Vérifiez leur statut avant de conclure le mois.",
        "Excluded from sales. Review their status before month end.",
        "Excluídos das vendas. Verifique o estado antes de fechar o mês.",
      ),
    );
  if (a.provisional)
    add(
      "provisional",
      "attention",
      "pending",
      [a.provisional, a.membership],
      l("Parts d’abonnement provisoires", "Provisional membership shares", "Partes provisórias de planos") +
        " · " +
        a.provisional,
      l(
        "Les ventes peuvent évoluer à la clôture des formules. Vérifiez les prestations couvertes.",
        "Sales may change when plans close. Review covered services.",
        "As vendas podem mudar no fim dos planos. Verifique os serviços cobertos.",
      ),
    );
  if (a.uncosted > 0)
    add(
      "uncosted",
      "setup",
      "pending",
      [a.uncosted, a.pendingRevenue],
      l("Marges à compléter", "Incomplete margins", "Margens incompletas") + " · " + a.uncosted,
      l("Revenus hors calcul des marges", "Revenue excluded from margins", "Receitas fora das margens") +
        " · " +
        m(a.pendingRevenue) +
        ". " +
        l(
          "Vérifiez les cycles, les dosages ou le coût unitaire des anciens services.",
          "Check cycles, dosages or historical unit costs.",
          "Verifique ciclos, dosagens ou custos unitários históricos.",
        ),
    );
  for (const basis of ["actual", "estimated"] as const) {
    const loss = a.losses[basis];
    if (!loss.count) continue;
    add(
      basis,
      basis === "actual" ? "urgent" : "attention",
      "loss",
      [loss.count, loss.number, loss.worst],
      (basis === "actual"
        ? l("Marge réelle négative", "Negative actual margin", "Margem real negativa")
        : l("Marge estimée négative", "Negative estimated margin", "Margem estimada negativa")) +
        " · " +
        m(loss.worst),
      l("Commande nº ", "Order #", "Pedido nº ") +
        loss.number +
        " · " +
        l("Commandes à perte", "Loss-making orders", "Pedidos com prejuízo") +
        " · " +
        loss.count +
        ". " +
        l(
          "Vérifiez le coût, les remises et la part couverte par l’abonnement.",
          "Check costs, discounts and membership coverage.",
          "Verifique custos, descontos e cobertura do plano.",
        ),
    );
  }

  if (!s.sales || !s.receipts)
    add(
      "goals",
      "setup",
      !s.sales ? "sales" : "receipts",
      [s.sales, s.receipts],
      !s.sales && !s.receipts
        ? l("Objectifs du mois à définir", "Set monthly goals", "Definir metas mensais")
        : !s.sales
          ? l("Objectif de ventes manquant", "Sales goal missing", "Falta a meta de vendas")
          : l("Objectif d’encaissements manquant", "Receipts goal missing", "Falta a meta de recebimentos"),
      p.canEdit
        ? l(
            "Renseignez les cibles souhaitées et vérifiez les jours d’ouverture pour calculer le rythme quotidien.",
            "Enter targets and check open days for daily pacing.",
            "Defina metas e verifique os dias de abertura para calcular o ritmo diário.",
          )
        : l(
            "Demandez au propriétaire de confirmer les cibles et le calendrier.",
            "Ask the owner to confirm the goals and calendar.",
            "Peça ao proprietário para confirmar metas e calendário.",
          ),
    );
  for (const key of ["sales", "receipts"] as const) {
    const v = progress(p, key);
    if (!v.goal || future || (key === "sales" && a.incomplete)) continue;
    const diff = roundMoney(v.actual - v.expected!);
    const name = key === "sales" ? l("Ventes", "Sales", "Vendas") : l("Encaissements", "Receipts", "Recebimentos");
    const facts = [v.actual, v.goal, v.remaining, v.used];
    if (v.rest && !v.remaining) {
      add(
        key,
        "urgent",
        key,
        facts,
        name + " · " + m(v.rest) + " " + l("sous la cible", "below target", "abaixo da meta"),
        l(
          "Aucun jour ouvert restant. Revoyez la cible et le calendrier du prochain mois.",
          "No open days left. Review next month’s goal and calendar.",
          "Sem dias abertos restantes. Reveja a meta e o calendário do próximo mês.",
        ),
      );
    } else if (diff < 0) {
      add(
        key,
        "attention",
        key,
        facts,
        name + " · " + m(-diff) + " " + l("de retard", "behind pace", "de atraso"),
        (key === "sales"
          ? l("À vendre par jour", "Sell per day", "Vender por dia")
          : l("À encaisser par jour", "Collect per day", "Receber por dia")) +
          " · " +
          m(v.daily!) +
          " · " +
          l("Jours ouverts restants", "Open days left", "Dias abertos restantes") +
          " · " +
          v.remaining +
          ".",
      );
    } else if (v.used || !v.rest) {
      add(
        key,
        "good",
        key,
        facts,
        name +
          " · " +
          (v.rest
            ? l("En bonne voie", "On track", "No bom caminho")
            : l("Objectif atteint", "Goal met", "Meta atingida")),
        l("Réalisé", "Actual", "Realizado") +
          " · " +
          m(v.actual) +
          " · " +
          l("Objectif", "Target", "Meta") +
          " · " +
          m(v.goal),
      );
    }
  }

  if (!s.costs)
    add(
      "costs",
      "setup",
      "threshold",
      [],
      l("Seuil à compléter", "Complete break-even inputs", "Completar o limiar"),
      (p.canEdit
        ? l("Validez", "Confirm", "Valide")
        : l("Le propriétaire doit valider", "The owner must confirm", "O proprietário deve validar")) +
        l(
          " le loyer, les salaires, les contrats, les autres charges fixes et le taux variable.",
          " rent, payroll, contracts, other fixed costs and the variable rate.",
          " renda, salários, contratos, outros custos fixos e taxa variável.",
        ),
    );
  else {
    const b = breakEven(s.costs, a.sales);
    if (b.limit === null)
      add(
        "threshold",
        "urgent",
        "threshold",
        [b.fixed, s.costs.variable],
        l("Seuil impossible à atteindre", "Unreachable break-even", "Limiar inatingível"),
        l(
          "Les coûts variables absorbent 100 % des ventes. Vérifiez leur classement et le taux.",
          "Variable costs absorb 100% of sales. Check categories and rate.",
          "Os custos variáveis absorvem 100% das vendas. Verifique categorias e taxa.",
        ),
      );
    else {
      if (s.sales !== null && s.sales < b.limit)
        add(
          "lowGoal",
          "attention",
          "sales",
          [s.sales, b.limit],
          l("Objectif inférieur au seuil", "Goal below break-even", "Meta abaixo do limiar"),
          l("Écart à couvrir", "Gap to cover", "Diferença a cobrir") +
            " " +
            m(roundMoney(b.limit - s.sales)) +
            ". " +
            l(
              "Vérifiez les tarifs et les charges fixes.",
              "Check prices and fixed costs.",
              "Verifique preços e custos fixos.",
            ),
        );
      if (!a.incomplete && !future)
        add(
          "threshold",
          b.need ? "attention" : "good",
          "threshold",
          [a.sales, b.limit, b.fixed, s.costs.variable],
          b.need
            ? m(b.need) +
                " " +
                l("de ventes avant l’équilibre", "in sales to break even", "em vendas até ao equilíbrio")
            : l("Seuil atteint", "Break-even reached", "Limiar alcançado"),
          l("Seuil", "Break-even", "Limiar") +
            " · " +
            m(b.limit) +
            " · " +
            l("Charges fixes restant à couvrir", "Uncovered fixed costs", "Custos fixos por cobrir") +
            " · " +
            m(Math.max(0, b.gap)),
        );
    }
  }
  if (unclassified.length)
    add(
      "categories",
      "setup",
      "threshold",
      [unclassified.length, unclassified.map((x) => x.amount)],
      l("Dépenses à classer", "Classify expenses", "Classificar despesas") + " · " + unclassified.length,
      l(
        "Distinguez charges fixes, variables et dépenses hors calcul pour éviter de compter deux fois les mêmes coûts.",
        "Separate fixed, variable and excluded expenses to avoid double counting.",
        "Separe despesas fixas, variáveis e excluídas para evitar duplicações.",
      ),
    );
  if (
    energy &&
    energy.previous > 0 &&
    Math.round(energy.current * 100) * 100 > Math.round(energy.previous * 100) * 105
  ) {
    const pct = number(100 * (energy.current / energy.previous - 1), 2);
    add(
      "energy",
      "attention",
      "energy",
      [energy.days, energy.previous, energy.current],
      l("Électricité", "Electricity", "Eletricidade") + " · +" + pct + " %",
      l("Du 1er au", "Days 1 to", "Do dia 1 ao") +
        " " +
        energy.days +
        " · " +
        m(energy.current) +
        " " +
        l("contre", "vs", "contra") +
        " " +
        m(energy.previous) +
        " " +
        l(
          "le mois précédent. Comparez les factures et le nombre de cycles.",
          "last month. Compare bills and cycle counts.",
          "no mês anterior. Compare faturas e ciclos.",
        ),
    );
  }
  if (!past && balance !== "ready" && balance !== "loading") {
    const reason = {
      unavailable: l("Solde de départ manquant", "Opening balance missing", "Falta o saldo inicial"),
      opening: l("Solde futur à préciser", "Set a future opening balance", "Indique o saldo futuro"),
      currency: l("Devises différentes", "Currency mismatch", "Moedas diferentes"),
      error: l("Trésorerie indisponible", "Treasury unavailable", "Tesouraria indisponível"),
      unallocated: l("Mouvements à attribuer", "Unassigned transactions", "Movimentos por atribuir"),
    }[balance];
    add(
      "balance",
      "setup",
      future ? "forecast" : balance === "unallocated" ? "allocation" : "treasury",
      [balance],
      reason,
      future
        ? l(
            "Indiquez un solde de début de mois dans la simulation.",
            "Enter opening cash in the simulation.",
            "Indique um saldo inicial na simulação.",
          )
        : l(
            "Vérifiez les comptes, leur devise et les mouvements à attribuer. Vous pouvez aussi simuler un solde dans Prévisions.",
            "Check balances, currencies and unassigned transactions, or simulate a balance in Forecasts.",
            "Verifique contas, moeda e movimentos por atribuir ou simule um saldo em Previsões.",
          ),
    );
  }
  if (!result && !a.incomplete && !past)
    add(
      "forecast",
      "setup",
      "forecast",
      [error],
      error
        ? l("Hypothèse invalide", "Invalid input", "Hipótese inválida")
        : l("Rythme de ventes manquant", "Sales pace missing", "Falta o ritmo de vendas"),
      l(
        "Vérifiez les champs de la simulation et la moyenne de ventes par jour ouvert.",
        "Check scenario inputs and sales per open day.",
        "Verifique os campos e a média de vendas por dia aberto.",
      ),
    );
  if (result) {
    const { profit, cash, receiptsGap } = result;
    if (cash !== null && cash < 0)
      add(
        "cash",
        "urgent",
        "forecast",
        [cash],
        l("Déficit de trésorerie prévu", "Projected cash shortfall", "Défice de tesouraria previsto") +
          " · " +
          m(-cash),
        l(
          "Vérifiez les créances à encaisser et les échéances de prêts avant de confirmer un achat.",
          "Review collections and loan payments before committing to a purchase.",
          "Reveja cobranças e prestações antes de confirmar uma compra.",
        ),
      );
    if (profit !== null)
      add(
        "profit",
        profit < 0 ? "urgent" : "good",
        "forecast",
        [profit, result.sales, past],
        (profit < 0
          ? l("Perte estimée", "Estimated loss", "Perda estimada")
          : l("Résultat estimé", "Estimated result", "Resultado estimado")) +
          " · " +
          m(Math.abs(profit)),
        l("Ventes nettes", "Net sales", "Vendas líquidas") +
          " · " +
          m(result.sales) +
          ". " +
          (profit < 0
            ? past
              ? l(
                  "Examinez le bilan et vérifiez les charges de ce mois.",
                  "Review this month’s results and expenses.",
                  "Reveja os resultados e despesas deste mês.",
                )
              : l(
                  "Comparez les scénarios et vérifiez le taux variable.",
                  "Compare scenarios and check the variable rate.",
                  "Compare cenários e verifique a taxa variável.",
                )
            : l("Estimation selon les coûts validés.", "Based on confirmed costs.", "Com base nos custos validados.")),
      );
    if (!past && result.salesGap !== null && result.salesGap < 0 && progress(p, "sales").remaining > 0) {
      add(
        "salesForecast",
        "attention",
        "forecast",
        [result.sales, s.sales, result.dailyTarget],
        l("Ventes prévues sous la cible", "Projected sales below target", "Vendas previstas abaixo da meta") +
          " · " +
          m(-result.salesGap),
        result.dailyTarget !== null
          ? l(
              "Ventes par jour ouvert pour atteindre l’objectif et couvrir les charges",
              "Sales per open day to reach the goal and cover costs",
              "Vendas por dia aberto para atingir a meta e cobrir custos",
            ) +
              " · " +
              m(result.dailyTarget)
          : l(
              "Comparez le rythme de ventes prévu et l’objectif mensuel.",
              "Compare projected sales pace with the monthly goal.",
              "Compare o ritmo previsto com a meta mensal.",
            ),
      );
    }
    if (!past && receiptsGap !== null && receiptsGap < 0)
      add(
        "collections",
        "attention",
        "forecast",
        [receiptsGap, s.receipts],
        l(
          "Encaissements prévus sous la cible",
          "Projected receipts below target",
          "Recebimentos previstos abaixo da meta",
        ) +
          " · " +
          m(-receiptsGap),
        l(
          "Vérifiez la part encaissée sur les ventes à venir et les créances recouvrables.",
          "Check collection rates and outstanding receivables.",
          "Verifique a cobrança de novas vendas e os créditos a receber.",
        ),
      );
  }
  const rank = { urgent: 0, attention: 1, setup: 2, good: 3 };
  return cards.sort((a, b) => rank[a.priority] - rank[b.priority]);
}

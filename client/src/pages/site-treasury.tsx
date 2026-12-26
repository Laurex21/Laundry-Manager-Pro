import { lazy, useRef, useState, type FormEvent } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Link, useSearch, useLocation } from "wouter";
import { ArrowDown, ArrowRight, ArrowRightLeft, Banknote, CircleAlert, Landmark, Plus, Smartphone, Wallet } from "lucide-react";
import { AccessNotice } from "@/components/access-notice";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/hooks/use-auth";
import { useCurrency } from "@/hooks/use-currency";
import { ApiResponseError } from "@/lib/access-feedback";
import { apiRequest } from "@/lib/queryClient";
import { cleanTreasuryMoney as cleanMoney, treasuryLocalTime as localInputValue, treasuryInstant as toInstant, treasuryMoney } from "@/lib/treasury-format";
import { cn } from "@/lib/utils";
import {
  treasuryAccounts, treasuryAllocationInput, treasuryMovementAmountInput, treasuryMovementInput, treasuryMovementKinds, treasuryOpeningInput, treasuryPageSize,
  type TreasuryAccount, type TreasuryEntry, type TreasuryHistoryQuery, type TreasuryMovementInput, type TreasuryMovementKind, type TreasuryReport,
} from "@shared/site-treasury";
import { EmbeddedSiteInvestment } from "./site-investment";
import { TreasuryLoans } from "./treasury-loans";

const CashControl = lazy(() => import("./cash-control"));
export const treasurySections = ["accounts", "movements", "cash", "investment", "loans"] as const;
export type TreasurySection = typeof treasurySections[number];
type Site = {id: number; name: string};
type Copy = typeof fr;
type HistoryFilters = Omit<TreasuryHistoryQuery, "offset">;

const fr = {
  title: "Trésorerie", site: "Pressing", selectSite: "Choisir un pressing", noSite: "Sélectionne un pressing pour voir ses comptes.",
  accounts: "Vue d’ensemble", movements: "Mouvements", investment: "Investissement", balance: "Solde total des comptes",
  loans: "Prêts", loan_receipt: "Fonds de prêt reçus", loan_repayment: "Remboursement de prêt",
  cash: "Caisse", bank: "Banque", mobile: "Mobile Money", opening: "Soldes d’ouverture",
  openedAt: "Date et heure de départ", start: "Démarrer la trésorerie", setOpening: "Saisir les soldes de départ", loading: "Chargement…",
  openingHelp: "Saisis les soldes juste avant cette heure. Les paiements et dépenses enregistrés à partir de cette heure s’ajouteront automatiquement.",
  openingSince: "Suivi depuis le",
  contribution: "Apport du propriétaire", transfer: "Transfert entre comptes", receipt: "Encaissement client",
  order_payment: "Paiement de commande", membership_payment: "Paiement d’abonnement", overpayment: "Trop-perçu client", expense: "Dépense",
  addContribution: "Ajouter un apport", addTransfer: "Transférer", transferTitle: "Transférer entre comptes", bankDeposit: "Dépôt en banque",
  contributionHelp: "Indique le compte qui a reçu l’argent.",
  transferHelp: "Enregistre un transfert déjà effectué entre les comptes du pressing.",
  source: "Compte de départ", destination: "Compte d’arrivée", target: "Compte crédité", date: "Date et heure du mouvement",
  amount: "Montant", reference: "Référence ou motif (facultatif)", addReference: "Ajouter une référence", save: "Enregistrer",
  saveTransfer: "Enregistrer le transfert", transferSaved: "Transfert enregistré.", cancel: "Annuler",
  noMovements: "Aucun mouvement enregistré.", noUnassigned: "Aucun mouvement à attribuer.", recent: "Derniers mouvements", viewAll: "Voir tout", account: "Compte",
  unchanged: "Solde total inchangé", assign: "Attribuer", changeAccount: "Changer de compte",
  assignTitle: "Attribuer le mouvement à un compte", assignHelp: "Le mouvement existant sera rattaché au compte choisi.",
  unallocated: "À attribuer", unallocatedHelp: "Les mouvements à attribuer sont ajoutés aux soldes des comptes dès que tu choisis leur compte.",
  oneUnassigned: "mouvement à attribuer", manyUnassigned: "mouvements à attribuer", next: "Suivant", back: "Précédent",
  history: "Historique des mouvements", period: "Période", movementType: "Type de mouvement", movement: "Mouvement", movementDate: "Date",
  allPeriods: "Toutes les périodes", allAccounts: "Tous les comptes", allTypes: "Tous les types", resetFilters: "Réinitialiser les filtres",
  noMatch: "Aucun mouvement ne correspond aux filtres.", actions: "Actions",
  invalid: "Vérifie les champs et le montant.", future: "Choisis une date et une heure déjà passées.",
  beforeOpening: "Ce mouvement doit être daté après le début du suivi.", duplicate: "La trésorerie de ce pressing est déjà ouverte. Actualise la page.",
  conflict: "Ce mouvement a déjà été enregistré avec d’autres informations.", unavailable: "La trésorerie est momentanément indisponible.",
  retry: "Réessayer", recorded: "Mouvement enregistré.", openingSaved: "Soldes d’ouverture enregistrés.", allocated: "Compte attribué.",
};
const en: Copy = {
  title: "Cash management", site: "Laundry site", selectSite: "Select a site", noSite: "Select a site to see its accounts.",
  accounts: "Overview", movements: "Transactions", investment: "Investment", balance: "Total account balance",
  loans: "Loans", loan_receipt: "Loan proceeds", loan_repayment: "Loan repayment",
  cash: "Cash", bank: "Bank", mobile: "Mobile Money", opening: "Opening balances",
  openedAt: "Start date and time", start: "Start tracking cash", setOpening: "Enter opening balances", loading: "Loading…",
  openingHelp: "Enter the balances just before this time. Recorded payments and expenses from this time onward are included automatically.",
  openingSince: "Tracking since",
  contribution: "Owner contribution", transfer: "Account transfer", receipt: "Customer receipt",
  order_payment: "Order payment", membership_payment: "Membership payment", overpayment: "Customer overpayment", expense: "Expense",
  addContribution: "Add a contribution", addTransfer: "Transfer", transferTitle: "Transfer between accounts", bankDeposit: "Bank deposit",
  contributionHelp: "Select the account that received the money.", transferHelp: "Record a transfer already made between this site’s accounts.",
  source: "From account", destination: "To account", target: "Receiving account", date: "Transaction date and time",
  amount: "Amount", reference: "Reference or note (optional)", addReference: "Add a reference", save: "Save",
  saveTransfer: "Record transfer", transferSaved: "Transfer recorded.", cancel: "Cancel",
  noMovements: "No transactions recorded.", noUnassigned: "No unassigned transactions.", recent: "Recent transactions", viewAll: "View all", account: "Account",
  unchanged: "Total balance unchanged", assign: "Assign", changeAccount: "Change account",
  assignTitle: "Assign transaction to an account", assignHelp: "The existing transaction will be assigned to the selected account.",
  unallocated: "Unassigned", unallocatedHelp: "Assign these transactions to include them in the account balances.",
  oneUnassigned: "transaction to assign", manyUnassigned: "transactions to assign", next: "Next", back: "Previous",
  history: "Transaction history", period: "Period", movementType: "Transaction type", movement: "Transaction", movementDate: "Date",
  allPeriods: "All periods", allAccounts: "All accounts", allTypes: "All types", resetFilters: "Reset filters",
  noMatch: "No transactions match the filters.", actions: "Actions",
  invalid: "Check the fields and amount.", future: "Choose a date and time in the past.",
  beforeOpening: "The transaction must be dated after the tracking start.", duplicate: "This site’s accounts are already open. Refresh the page.",
  conflict: "This transaction already exists with different details.", unavailable: "Cash management is temporarily unavailable.",
  retry: "Retry", recorded: "Transaction recorded.", openingSaved: "Opening balances saved.", allocated: "Account assigned.",
};
const pt: Copy = {
  title: "Tesouraria", site: "Lavandaria", selectSite: "Selecionar uma lavandaria", noSite: "Seleciona uma lavandaria para ver as contas.",
  accounts: "Visão geral", movements: "Movimentos", investment: "Investimento", balance: "Saldo total das contas",
  loans: "Empréstimos", loan_receipt: "Fundos de empréstimo recebidos", loan_repayment: "Reembolso de empréstimo",
  cash: "Caixa", bank: "Banco", mobile: "Mobile Money", opening: "Saldos de abertura",
  openedAt: "Data e hora de início", start: "Iniciar a tesouraria", setOpening: "Introduzir os saldos iniciais", loading: "A carregar…",
  openingHelp: "Introduz os saldos imediatamente antes desta hora. Os pagamentos e despesas a partir deste momento serão incluídos automaticamente.",
  openingSince: "Acompanhamento desde",
  contribution: "Aporte do proprietário", transfer: "Transferência entre contas", receipt: "Recebimento de cliente",
  order_payment: "Pagamento de pedido", membership_payment: "Pagamento de assinatura", overpayment: "Excedente do cliente", expense: "Despesa",
  addContribution: "Adicionar aporte", addTransfer: "Transferir", transferTitle: "Transferir entre contas", bankDeposit: "Depósito bancário",
  contributionHelp: "Seleciona a conta que recebeu o dinheiro.", transferHelp: "Regista uma transferência já efetuada entre as contas da lavandaria.",
  source: "Conta de origem", destination: "Conta de destino", target: "Conta creditada", date: "Data e hora do movimento",
  amount: "Valor", reference: "Referência ou nota (opcional)", addReference: "Adicionar referência", save: "Guardar",
  saveTransfer: "Registar transferência", transferSaved: "Transferência registada.", cancel: "Cancelar",
  noMovements: "Sem movimentos registados.", noUnassigned: "Sem movimentos por atribuir.", recent: "Movimentos recentes", viewAll: "Ver todos", account: "Conta",
  unchanged: "Saldo total inalterado", assign: "Atribuir", changeAccount: "Alterar conta",
  assignTitle: "Atribuir movimento a uma conta", assignHelp: "O movimento existente será atribuído à conta selecionada.",
  unallocated: "Por atribuir", unallocatedHelp: "Atribui estes movimentos para os incluir nos saldos das contas.",
  oneUnassigned: "movimento por atribuir", manyUnassigned: "movimentos por atribuir", next: "Seguinte", back: "Anterior",
  history: "Histórico de movimentos", period: "Período", movementType: "Tipo de movimento", movement: "Movimento", movementDate: "Data",
  allPeriods: "Todos os períodos", allAccounts: "Todas as contas", allTypes: "Todos os tipos", resetFilters: "Repor filtros",
  noMatch: "Nenhum movimento corresponde aos filtros.", actions: "Ações",
  invalid: "Verifica os campos e o valor.", future: "Seleciona uma data e hora anteriores ao momento atual.",
  beforeOpening: "O movimento deve ser posterior ao início do acompanhamento.", duplicate: "As contas desta lavandaria já estão abertas. Atualiza a página.",
  conflict: "Este movimento já existe com dados diferentes.", unavailable: "A tesouraria está temporariamente indisponível.",
  retry: "Tentar de novo", recorded: "Movimento registado.", openingSaved: "Saldos de abertura guardados.", allocated: "Conta atribuída.",
};

const field = "w-full min-h-11 rounded-md border bg-background px-3 text-sm";
const icons = {cash: Banknote, bank: Landmark, mobile: Smartphone};
function errorText(error: unknown, t: Copy) {
  if (!(error instanceof ApiResponseError)) return t.unavailable;
  switch (error.code) {
    case "TREASURY_INVALID": return t.invalid;
    case "TREASURY_FUTURE": return t.future;
    case "TREASURY_BEFORE_OPENING": return t.beforeOpening;
    case "TREASURY_ALREADY_OPEN": return t.duplicate;
    case "TREASURY_CONFLICT": return t.conflict;
    default: return t.unavailable;
  }
}
function AccountSelect({name, label, value, t, onChange, exclude}: {
  name: string; label: string; value?: TreasuryAccount; t: Copy;
  onChange?: (account: TreasuryAccount) => void; exclude?: TreasuryAccount;
}) {
  return <label className="space-y-1.5 text-sm font-medium">
    <span>{label}</span>
    <select className={cn(field, "text-base sm:text-sm")} name={name} value={onChange ? value : undefined} defaultValue={onChange ? undefined : value}
      onChange={event => onChange?.(event.target.value as TreasuryAccount)}>
      {treasuryAccounts.filter(account => account !== exclude).map(account => <option key={account} value={account}>{t[account]}</option>)}
    </select>
  </label>;
}

function OpeningForm({endpoint, site, t, onSaved}: {endpoint: string; site: Site; t: Copy; onSaved: () => void}) {
  const {currency} = useCurrency();
  const [at] = useState(localInputValue);
  const [invalid, setInvalid] = useState(false);
  const save = useMutation({
    mutationFn: (payload: unknown) => apiRequest("PUT", endpoint, payload),
    onSuccess: onSaved,
  });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (save.isPending) return;
    const data = new FormData(event.currentTarget);
    const parsed = treasuryOpeningInput.safeParse({
      openedAt: toInstant(data.get("openedAt")), currency,
      cash: cleanMoney(data.get("cash")), bank: cleanMoney(data.get("bank")), mobile: cleanMoney(data.get("mobile")),
    });
    setInvalid(!parsed.success);
    if (parsed.success) save.mutate(parsed.data);
  }
  return <Card>
    <CardHeader>
      <CardTitle className="text-lg">{t.setOpening}</CardTitle>
      <p className="text-sm font-medium">{site.name}</p>
      <p className="text-sm text-muted-foreground">{t.openingHelp}</p>
    </CardHeader>
    <CardContent>
      <form onSubmit={submit} className="space-y-4">
        <div className="space-y-1.5"><Label htmlFor="treasury-opened-at">{t.openedAt}</Label>
          <Input id="treasury-opened-at" name="openedAt" type="datetime-local" step="1" defaultValue={at} required className="sm:max-w-64" />
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          {treasuryAccounts.map(account => <div className="space-y-1.5" key={account}>
            <Label htmlFor={`treasury-opening-${account}`}>{t[account]} ({currency})</Label>
            <Input id={`treasury-opening-${account}`} name={account} inputMode={account === "bank" ? "text" : "decimal"} defaultValue="0" maxLength={24} required />
          </div>)}
        </div>
        {(invalid || save.isError) && <p role="alert" className="text-sm text-destructive">{invalid ? t.invalid : errorText(save.error, t)}</p>}
        <Button type="submit" disabled={save.isPending}>{save.isPending ? t.loading : t.start}</Button>
      </form>
    </CardContent>
  </Card>;
}

function MovementDialog({kind, endpoint, close, onSaved, currency, t, money, opener}: {
  kind: "contribution" | "transfer"; endpoint: string; close: () => void; onSaved: () => void;
  currency: string; t: Copy; money: (value: string) => string; opener: HTMLButtonElement | null;
}) {
  const isTransfer = kind === "transfer";
  const titleRef = useRef<HTMLHeadingElement>(null);
  const [id] = useState(() => crypto.randomUUID());
  const [at] = useState(localInputValue);
  const [debit, setDebit] = useState<TreasuryAccount>("cash");
  const [credit, setCredit] = useState<TreasuryAccount>(isTransfer ? "bank" : "cash");
  const [amount, setAmount] = useState("");
  const [invalid, setInvalid] = useState(false);
  const preview = treasuryMovementAmountInput.safeParse(cleanMoney(amount));
  const save = useMutation({
    mutationFn: (payload: TreasuryMovementInput) => apiRequest("PUT", `${endpoint}/movements/${id}`, payload),
    onSuccess: onSaved,
  });
  const referenceField = <div className="space-y-1.5">
    <Label htmlFor="treasury-movement-reference">{t.reference}</Label>
    <Input id="treasury-movement-reference" name="reference" maxLength={160} className="min-h-11 text-base sm:text-sm" />
  </div>;
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (save.isPending) return;
    const values = new FormData(event.currentTarget);
    const parsed = treasuryMovementInput.safeParse({
      kind, credit, amount: cleanMoney(values.get("amount")), occurredAt: toInstant(values.get("date")),
      reference: values.get("reference"), ...(isTransfer ? {debit} : {}),
    });
    setInvalid(!parsed.success);
    if (parsed.success) save.mutate(parsed.data);
  }
  return <Dialog open onOpenChange={open => {if (!open && !save.isPending) close();}}>
    <DialogContent className={cn(
      "flex max-h-[calc(100dvh-2rem)] flex-col gap-0 rounded-xl p-0",
      isTransfer && "max-sm:bottom-0 max-sm:left-0 max-sm:top-auto max-sm:max-h-[calc(100dvh-0.75rem)] max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-b-none max-sm:rounded-t-2xl max-sm:!animate-none max-sm:[&>button:last-child]:right-2 max-sm:[&>button:last-child]:flex max-sm:[&>button:last-child]:size-11 max-sm:[&>button:last-child]:items-center max-sm:[&>button:last-child]:justify-center",
    )} onOpenAutoFocus={event => {
      if (!isTransfer) return;
      event.preventDefault();
      titleRef.current?.focus();
    }} onCloseAutoFocus={event => {
      if (!opener?.isConnected) return;
      event.preventDefault();
      opener.focus();
    }}>
      <DialogHeader className="shrink-0 px-4 pb-3 pr-14 pt-5 text-left sm:px-6 sm:pr-14">
        {isTransfer && <div aria-hidden="true" className="absolute left-1/2 top-2 h-1 w-9 -translate-x-1/2 rounded-full bg-muted-foreground/35 sm:hidden" />}
        <DialogTitle ref={titleRef} tabIndex={isTransfer ? -1 : undefined} className="text-xl focus:outline-none">{isTransfer ? t.transferTitle : t[kind]}</DialogTitle>
        <DialogDescription>{isTransfer ? t.transferHelp : t.contributionHelp}</DialogDescription>
      </DialogHeader>
      <form onSubmit={submit} className="flex min-h-0 flex-col">
        <div className="space-y-3 overflow-y-auto overscroll-contain px-4 pb-4 pt-1 sm:px-6">
          {isTransfer && <>
            <AccountSelect name="debit" label={t.source} t={t} value={debit} onChange={account => {
              setDebit(account);
              if (credit === account) setCredit(debit);
            }} />
            <ArrowDown className="mx-auto size-4 text-muted-foreground" aria-hidden="true" />
          </>}
          <AccountSelect name="credit" label={isTransfer ? t.destination : t.target} t={t} value={credit} onChange={setCredit} exclude={isTransfer ? debit : undefined} />
          <div className="space-y-1.5">
            <Label htmlFor="treasury-movement-amount">{t.amount} <span className="sr-only">{currency}</span></Label>
            <div className="relative">
              <Input id="treasury-movement-amount" name="amount" inputMode="decimal" value={amount}
                onChange={event => setAmount(event.target.value)} maxLength={24} required className="min-h-11 pr-20 text-base tabular-nums" />
              <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-muted-foreground">{currency}</span>
            </div>
          </div>
          {isTransfer && <div className="rounded-lg border border-primary/15 bg-primary/5 p-3 text-sm">
            {preview.success && <dl className="mb-2 space-y-1 border-b border-primary/15 pb-2 font-medium tabular-nums">
              <div className="flex flex-wrap justify-between gap-x-3"><dt>{t[debit]}</dt><dd>−{money(preview.data)}</dd></div>
              <div className="flex flex-wrap justify-between gap-x-3"><dt>{t[credit]}</dt><dd className="text-emerald-700 dark:text-emerald-400">+{money(preview.data)}</dd></div>
            </dl>}
            <p className="font-medium">{t.unchanged}</p>
          </div>}
          <div className="space-y-1.5"><Label htmlFor="treasury-movement-date">{t.date}</Label>
            <Input id="treasury-movement-date" name="date" type="datetime-local" step="1" defaultValue={at} required className="min-h-11 text-base sm:text-sm" />
          </div>
          {isTransfer ? <details className="space-y-1">
            <summary className="w-fit cursor-pointer rounded-sm py-1 text-sm font-medium text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{t.addReference}</summary>
            {referenceField}
          </details> : referenceField}
          {(invalid || save.isError) && <p role="alert" className="text-sm text-destructive">{invalid ? t.invalid : errorText(save.error, t)}</p>}
        </div>
        <div className="flex shrink-0 items-center justify-end gap-2 border-t px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:px-6 sm:pb-4">
          {!isTransfer && <Button type="button" variant="outline" onClick={close} disabled={save.isPending}>{t.cancel}</Button>}
          <Button type="submit" className={isTransfer ? "min-h-11 w-full sm:w-auto" : undefined} disabled={save.isPending}>
            {save.isPending ? t.loading : isTransfer ? t.saveTransfer : t.save}
          </Button>
        </div>
      </form>
    </DialogContent>
  </Dialog>;
}

function AllocationDialog({entry, endpoint, close, onSaved, t}: {
  entry: TreasuryEntry; endpoint: string; close: () => void; onSaved: () => void; t: Copy;
}) {
  const save = useMutation({mutationFn: (data: unknown) => apiRequest("PUT", `${endpoint}/allocation`, data), onSuccess: onSaved});
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (save.isPending) return;
    const payload = treasuryAllocationInput.parse({source: entry.source, sourceId: entry.sourceId, account: new FormData(event.currentTarget).get("account")});
    save.mutate(payload);
  }
  return <Dialog open onOpenChange={open => {if (!open && !save.isPending) close();}}>
    <DialogContent>
      <DialogHeader><DialogTitle>{t.assignTitle}</DialogTitle><DialogDescription>{t.assignHelp}</DialogDescription></DialogHeader>
      <form onSubmit={submit} className="space-y-4">
        <AccountSelect name="account" label={t.account} value={entry.debit ?? entry.credit ?? "cash"} t={t} />
        {save.isError && <p role="alert" className="text-sm text-destructive">{errorText(save.error,t)}</p>}
        <div className="flex justify-end gap-2"><Button type="button" variant="outline" disabled={save.isPending} onClick={close}>{t.cancel}</Button>
          <Button type="submit" disabled={save.isPending}>{save.isPending ? t.loading : t.save}</Button>
        </div>
      </form>
    </DialogContent>
  </Dialog>;
}

function movementDisplay(entry: TreasuryEntry, t: Copy, money: (value: string) => string) {
  const account = entry.debit ?? entry.credit;
  const isTransfer = entry.kind === "transfer";
  const isDeposit = isTransfer && entry.debit === "cash" && entry.credit === "bank";
  const label = isDeposit ? t.bankDeposit : entry.source ? t[entry.source] : t[entry.kind];
  const accountLabel = entry.debit && entry.credit ? `${t[entry.debit]} → ${t[entry.credit]}` : account ? t[account] : t.unallocated;
  const incoming = !isTransfer && Number(entry.net) > 0;
  const amount = isTransfer ? money(entry.amount) : `${incoming ? "+" : ""}${money(entry.net)}`;
  return { account, accountLabel, label, incoming, amount };
}

function MovementList({entries, dates, money, t}: {
  entries: TreasuryEntry[]; dates: Intl.DateTimeFormat; money: (value: string) => string;
  t: Copy;
}) {
  if (entries.length === 0) return <p className="text-sm text-muted-foreground">{t.noMovements}</p>;
  return <ul className="divide-y">
    {entries.map(entry => {
      const {account, accountLabel, label, incoming, amount} = movementDisplay(entry, t, money);
      const detail = entry.kind === "expense" && entry.description;
      return <li className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-2 py-3 sm:items-center" key={entry.id}>
        <div className="min-w-0">
          <p className="break-words font-medium">{detail || label}</p>
          <p className="break-words text-sm text-muted-foreground">
            <time dateTime={entry.occurredAt}>{dates.format(new Date(entry.occurredAt))}</time>
            {" · "}<span className={account ? undefined : "font-medium text-amber-700 dark:text-amber-400"}>{accountLabel}</span>
            {!detail && entry.description && ` · ${entry.description}`}
          </p>
        </div>
        <strong className={cn("max-w-[11rem] break-words text-right text-sm tabular-nums sm:max-w-none", incoming && "text-emerald-700 dark:text-emerald-400")}>{amount}</strong>
      </li>;
    })}
  </ul>;
}

function monthOptions(openedAt: string, timeZone: string, locale: string) {
  const siteMonth = new Intl.DateTimeFormat("en-US", {timeZone, year:"numeric", month:"numeric"});
  const monthIndex = (date: Date) => {
    const parts = siteMonth.formatToParts(date);
    return Number(parts.find(part => part.type === "year")?.value) * 12 + Number(parts.find(part => part.type === "month")?.value) - 1;
  };
  const first = monthIndex(new Date(openedAt));
  const last = monthIndex(new Date());
  const label = new Intl.DateTimeFormat(locale, {timeZone:"UTC", month:"long", year:"numeric"});
  return Array.from({length: last - first + 1}, (_, offset) => {
    const index = last - offset;
    const date = new Date(Date.UTC(Math.floor(index / 12), index % 12, 1));
    return {value: date.toISOString().slice(0, 7), label: label.format(date)};
  });
}

function MovementFilters({filters, update, info, locale, t, loading}: {
  filters: HistoryFilters; update: (filters: HistoryFilters) => void;
  info: TreasuryReport; locale: string; t: Copy; loading: boolean;
}) {
  const onlyUnassigned = filters.filter === "unallocated";
  return <div className="grid items-end gap-3 sm:grid-cols-2 xl:grid-cols-[repeat(3,minmax(0,1fr))_auto]">
    <label className="min-w-0 space-y-1.5 text-sm font-medium"><span>{t.period}</span>
      <select className={field} value={filters.month ?? ""} onChange={event => update({...filters, month: event.target.value || undefined})}>
        <option value="">{t.allPeriods}</option>
        {monthOptions(info.openedAt, info.timeZone, locale).map(month => <option key={month.value} value={month.value}>{month.label}</option>)}
      </select>
    </label>
    <label className="min-w-0 space-y-1.5 text-sm font-medium"><span>{t.account}</span>
      <select className={field} value={filters.account ?? ""} onChange={event => {
        const account = event.target.value as TreasuryAccount | "";
        update({...filters, account: account || undefined, filter: account ? "all" : filters.filter});
      }}>
        <option value="">{t.allAccounts}</option>
        {treasuryAccounts.map(account => <option key={account} value={account}>{t[account]}</option>)}
      </select>
    </label>
    <label className="min-w-0 space-y-1.5 text-sm font-medium"><span>{t.movementType}</span>
      <select className={field} value={filters.kind ?? ""} onChange={event => {
        const kind = event.target.value as TreasuryMovementKind | "";
        update({...filters, kind: kind || undefined});
      }}>
        <option value="">{t.allTypes}</option>
        {treasuryMovementKinds.map(kind => <option key={kind} value={kind}>{t[kind]}</option>)}
      </select>
    </label>
    <Button type="button" variant={onlyUnassigned ? "default" : "outline"} aria-pressed={onlyUnassigned}
      className={cn("min-h-11", !onlyUnassigned && "border-primary/30 text-primary hover:bg-primary/5")}
      onClick={() => update({...filters, account: undefined, filter: onlyUnassigned ? "all" : "unallocated"})}>
      <CircleAlert aria-hidden="true" />{t.unallocated}{!loading && ` · ${info.unallocated.count}`}
    </Button>
  </div>;
}

function MovementHistory({entries, dates, money, t, onAssign}: {
  entries: TreasuryEntry[]; dates: Intl.DateTimeFormat; money: (value: string) => string;
  t: Copy; onAssign: (entry: TreasuryEntry) => void;
}) {
  return <table aria-label={t.history} role="table" className="block w-full text-sm lg:table">
    <thead className="hidden border-b bg-muted/40 text-left lg:table-header-group">
      <tr>
        <th scope="col" className="px-3 py-2.5">{t.movementDate}</th>
        <th scope="col" className="px-3 py-2.5">{t.movement}</th>
        <th scope="col" className="px-3 py-2.5">{t.account}</th>
        <th scope="col" className="px-3 py-2.5 text-right">{t.amount}</th>
        <th scope="col" className="px-3 py-2.5"><span className="sr-only">{t.actions}</span></th>
      </tr>
    </thead>
    <tbody role="rowgroup" className="block divide-y lg:table-row-group">
      {entries.map(entry => {
        const {account, accountLabel, label, incoming, amount} = movementDisplay(entry, t, money);
        const hasExpenseDescription = entry.kind === "expense" && entry.description;
        return <tr role="row" key={entry.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 px-3 py-3 align-middle lg:table-row lg:p-0">
          <td role="cell" className="col-start-1 row-start-2 text-muted-foreground lg:px-3 lg:py-3">
            <time dateTime={entry.occurredAt}>{dates.format(new Date(entry.occurredAt))}</time>
          </td>
          <td role="cell" className="col-start-1 row-start-1 min-w-0 break-words lg:px-3 lg:py-3">
            <p className="font-medium">{hasExpenseDescription || label}</p>
            {entry.description && <p className="text-muted-foreground">{hasExpenseDescription ? label : entry.description}</p>}
          </td>
          <td role="cell" className={cn("col-start-1 row-start-3 min-w-0 break-words lg:px-3 lg:py-3", !account && "font-medium text-amber-700 dark:text-amber-400")}>{accountLabel}</td>
          <td role="cell" className={cn("col-start-2 row-start-1 max-w-[11rem] break-words text-right font-semibold tabular-nums lg:max-w-none lg:px-3 lg:py-3", incoming && "text-emerald-700 dark:text-emerald-400")}>{amount}</td>
          <td role="cell" className="col-start-2 row-span-2 row-start-2 self-center text-right lg:px-3 lg:py-3">
            {entry.source && <Button type="button" variant="outline" size="sm" onClick={() => onAssign(entry)}>{account ? t.changeAccount : t.assign}</Button>}
          </td>
        </tr>;
      })}
    </tbody>
  </table>;
}

function TreasuryLedger({site, section, t, locale, startUnallocated}: {site: Site; section: "accounts" | "movements"; t: Copy; locale: string; startUnallocated: boolean}) {
  const endpoint = `/api/reports/treasury/${site.id}`;
  const client = useQueryClient();
  const [page, setPage] = useState(0);
  const [filters, setFilters] = useState<HistoryFilters>({filter: startUnallocated ? "unallocated" : "all"});
  const [movement, setMovement] = useState<"contribution" | "transfer" | null>(null);
  const movementOpener = useRef<HTMLButtonElement | null>(null);
  const [allocation, setAllocation] = useState<TreasuryEntry | null>(null);
  const [message, setMessage] = useState("");
  const isOverview = section === "accounts";
  const history: HistoryFilters = isOverview ? {filter: "all"} : filters;
  const params = new URLSearchParams({offset: String((isOverview ? 0 : page) * treasuryPageSize), filter: history.filter});
  if (history.month) params.set("month", history.month);
  if (history.account) params.set("account", history.account);
  if (history.kind) params.set("kind", history.kind);
  const search = params.toString();
  const query = useQuery<TreasuryReport | null>({
    queryKey: [endpoint, search],
    queryFn: async () => (await apiRequest("GET", `${endpoint}?${search}`)).json(),
    placeholderData: keepPreviousData,
    staleTime: 0, refetchOnWindowFocus: true,
  });
  function updateFilters(next: HistoryFilters) {
    setFilters(next);
    setPage(0);
  }
  function saved(text: string) {
    setMessage(text);
    void client.invalidateQueries({queryKey: [endpoint]});
  }
  function openMovement(kind: "contribution" | "transfer", opener: HTMLButtonElement) {
    movementOpener.current = opener;
    setMessage("");
    setMovement(kind);
  }
  if (query.isPending || (isOverview && query.isPlaceholderData)) return <p role="status" className="text-sm">{t.loading}</p>;
  if (query.error instanceof ApiResponseError && [401,403].includes(query.error.status)) return <AccessNotice error={query.error} />;
  if (query.isError) return <div role="alert" className="space-y-3"><p>{errorText(query.error, t)}</p><Button variant="outline" onClick={() => void query.refetch()}>{t.retry}</Button></div>;
  const info = query.data;
  if (!info) return <OpeningForm endpoint={endpoint} site={site} t={t} onSaved={() => saved(t.openingSaved)} />;

  const {symbol, format:money} = treasuryMoney(info.currency, locale);
  const dates = new Intl.DateTimeFormat(locale, {dateStyle:"short", timeStyle:"short", timeZone:info.timeZone});
  const clientZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const actions = <div className="flex flex-wrap gap-2">
    <Button className="min-h-11 grow sm:grow-0" onClick={event => openMovement("transfer", event.currentTarget)}><ArrowRightLeft aria-hidden="true" />{t.addTransfer}</Button>
    <Button variant="outline" className="min-h-11 grow border-primary/30 bg-card text-primary hover:bg-primary/5 sm:grow-0"
      onClick={event => openMovement("contribution", event.currentTarget)}><Plus aria-hidden="true" />{t.addContribution}</Button>
  </div>;
  const historyHref = "/pilotage?view=treasury&section=movements";
  const onlyUnassigned = filters.filter === "unallocated";
  const hasFilters = !!(filters.month || filters.account || filters.kind || onlyUnassigned);
  return <div className="space-y-4">
    {message && <p role="status" className="text-sm font-medium text-emerald-700 dark:text-emerald-400">{message}</p>}
    {isOverview ? <>
      <div className="flex flex-col gap-4 rounded-xl border border-primary/15 bg-primary/[0.08] p-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:p-5">
        <div className="flex min-w-0 items-center gap-3">
          <span className="rounded-lg bg-primary/10 p-3 text-primary"><Wallet className="size-5" aria-hidden="true" /></span>
          <div className="min-w-0">
            <h3 className="text-sm font-medium">{t.balance}</h3>
            <p className="break-words text-2xl font-bold tracking-tight tabular-nums sm:text-3xl">{money(info.balance)}</p>
          </div>
        </div>
        {actions}
      </div>
      <dl className="grid gap-2 sm:grid-cols-3">
        {treasuryAccounts.map(account => {
          const Icon = icons[account];
          const balance = info.accounts[account].balance;
          return <div key={account} className="flex min-w-0 items-center gap-3 rounded-xl border bg-card p-3 sm:p-4">
            <span className="rounded-lg bg-muted p-2 text-primary"><Icon className="size-5" aria-hidden="true" /></span>
            <div className="min-w-0">
              <dt className="text-sm font-medium">{t[account]}</dt>
              <dd className={cn("break-words text-lg font-semibold tabular-nums", Number(balance) < 0 && "text-destructive")}>{money(balance)}</dd>
            </div>
          </div>;
        })}
      </dl>
    </> : <div className="flex flex-wrap items-center justify-end">{actions}</div>}
    {isOverview && info.unallocated.count > 0 && <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-xl border border-amber-300/70 bg-amber-50 px-4 py-2.5 text-sm text-amber-950 dark:border-amber-500/30 dark:bg-amber-950/60 dark:text-amber-100">
      <div className="flex items-start gap-2">
        <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <p className="font-semibold">{info.unallocated.count} {info.unallocated.count === 1 ? t.oneUnassigned : t.manyUnassigned}</p>
      </div>
      <Link href={`${historyHref}&filter=unallocated`} className="inline-flex min-h-9 items-center font-semibold underline underline-offset-4">{t.assign}</Link>
    </div>}
    {isOverview ? <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-3 space-y-0 px-4 pb-2 sm:px-6">
        <CardTitle className="text-lg">{t.recent}</CardTitle>
        <Link href={historyHref} className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-sm text-sm font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {t.viewAll}<ArrowRight className="size-4" aria-hidden="true" />
        </Link>
      </CardHeader>
      <CardContent className="px-4 sm:px-6"><MovementList entries={info.entries.slice(0, 3)} dates={dates} money={money} t={t} /></CardContent>
    </Card> : <Card>
      <CardHeader className="space-y-3 px-4 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-lg">{t.history}</CardTitle>
          {hasFilters && <Button type="button" variant="ghost" size="sm" className="text-primary hover:bg-primary/5"
            onClick={() => updateFilters({filter:"all"})}>{t.resetFilters}</Button>}
        </div>
        <MovementFilters filters={filters} update={updateFilters} info={info} locale={locale} t={t} loading={query.isPlaceholderData} />
      </CardHeader>
      <CardContent className="px-4 sm:px-6">
        {query.isPlaceholderData ? <p role="status" className="text-sm text-muted-foreground">{t.loading}</p> : <>
          {onlyUnassigned && info.unallocated.count > 0 && <p className="mb-3 text-sm text-muted-foreground">{t.unallocatedHelp}</p>}
          {info.entries.length ? <div className="overflow-hidden rounded-lg border">
            <MovementHistory entries={info.entries} dates={dates} money={money} t={t} onAssign={entry => {setMessage("");setAllocation(entry);}} />
          </div> : <p role="status" className="text-sm text-muted-foreground">{onlyUnassigned ? t.noUnassigned : hasFilters ? t.noMatch : t.noMovements}</p>}
          {(page > 0 || info.hasMore) && <div className="mt-3 flex justify-end gap-2">
            <Button variant="outline" disabled={page === 0} onClick={() => setPage(page - 1)}>{t.back}</Button>
            <Button variant="outline" disabled={!info.hasMore} onClick={() => setPage(page + 1)}>{t.next}</Button>
          </div>}
        </>}
      </CardContent>
    </Card>}
    {isOverview && <details className="rounded-lg border bg-card px-4 py-2.5 text-sm text-muted-foreground">
      <summary className="w-fit cursor-pointer rounded-sm font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{t.opening}</summary>
      <p className="mt-2">{t.openingSince} {dates.format(new Date(info.openedAt))}{info.timeZone !== clientZone ? ` · ${info.timeZone}` : ""}</p>
      <dl className="mt-2 grid gap-2 sm:grid-cols-3">
        {treasuryAccounts.map(account => <div key={account}>
          <dt>{t[account]}</dt><dd className="font-medium tabular-nums text-foreground">{money(info.accounts[account].opening)}</dd>
        </div>)}
      </dl>
    </details>}
    {movement && <MovementDialog kind={movement} endpoint={endpoint} currency={symbol} close={() => setMovement(null)} t={t} money={money} opener={movementOpener.current}
      onSaved={() => {setMovement(null);setPage(0);saved(movement === "transfer" ? t.transferSaved : t.recorded);}} />}
    {allocation && <AllocationDialog entry={allocation} endpoint={endpoint} close={() => setAllocation(null)} t={t}
      onSaved={() => {setAllocation(null);setPage(0);saved(t.allocated);}} />}
    {!isOverview && <p className="text-xs text-muted-foreground">{t.openingSince} {dates.format(new Date(info.openedAt))}{info.timeZone !== clientZone ? ` · ${info.timeZone}` : ""}</p>}
  </div>;
}

export default function SiteTreasury({section, onSelect, startUnallocated, cashOnly}: {
  cashOnly?: boolean;
  section: TreasurySection; startUnallocated: boolean; onSelect: (section: TreasurySection) => void;
}) {
  const {i18n} = useTranslation();
  const {currentSite, allSites, user, switchSite, isSwitchingSite} = useAuth();
  const [switchFailed, setSwitchFailed] = useState(false);
  const locale = i18n.language || "fr";
  const t = locale.startsWith("pt") ? pt : locale.startsWith("en") ? en : fr;
  const activeIds = user?.saas?.activeSiteIds;
  const sites: Site[] = activeIds ? allSites.filter(site => activeIds.includes(site.id)) : allSites;
  const params=new URLSearchParams(useSearch());
  const [,navigate]=useLocation();
  const reportSite=section==="cash" ? Number(params.get("site")) : 0;
  const site = reportSite ? sites.find(s=>s.id===reportSite) : sites.find(site => site.id === currentSite?.id) ?? (sites.length === 1 ? sites[0] : null);
  return <section className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">{cashOnly ? t.cash : t.title}</h2>
      <label className="max-w-full text-sm font-medium"><span className="sr-only">{t.site}</span>
        <select className={field} value={site?.id ?? ""} disabled={isSwitchingSite} onChange={event => {
          setSwitchFailed(false);
          switchSite(Number(event.target.value), {onSuccess:()=>{if(section==="cash")navigate("/pilotage?view=treasury&section=cash")},onError: () => setSwitchFailed(true)});
        }}>
          {!site && <option value="">{t.selectSite}</option>}
          {sites.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </label>
    </div>
    {!cashOnly && <nav aria-label={t.title} className="flex flex-wrap gap-x-2 border-b sm:gap-x-5">
      {treasurySections.map(tab =>
        <button key={tab} type="button" aria-current={tab === section ? "page" : undefined} onClick={() => {
          if (reportSite && site && currentSite?.id!==site.id && tab!=="cash") {
            switchSite(site.id, {onSuccess:()=>onSelect(tab),onError:()=>setSwitchFailed(true)});
          } else onSelect(tab);
        }}
          className={cn("-mb-px min-h-11 border-b-2 px-2 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:px-3",
          tab === section ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground")}>{t[tab]}</button>)}
    </nav>}
    {switchFailed && <p role="alert" className="text-sm text-destructive">{t.unavailable}</p>}
    {!site ? <p className="text-sm text-muted-foreground">{t.noSite}</p>
      : section === "cash" || cashOnly ? <CashControl key={[site.id,user?.id,user?.role,params.get("day"),user?.accessProfile?.permissions.cashControl].join("/")} site={site.id} />
      : section === "investment" ? <EmbeddedSiteInvestment key={site.id} site={site} />
        : section === "loans" ? <TreasuryLoans key={site.id} siteId={site.id} locale={locale} common={t} openAccounts={() => onSelect("accounts")} />
        : <TreasuryLedger key={`${site.id}/${startUnallocated}`} site={site} section={section} t={t} locale={locale} startUnallocated={startUnallocated} />}
  </section>;
}

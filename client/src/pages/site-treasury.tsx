import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Link } from "wouter";
import { ArrowRightLeft, Banknote, Landmark, Smartphone } from "lucide-react";
import { AccessNotice } from "@/components/access-notice";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/hooks/use-auth";
import { useCurrency } from "@/hooks/use-currency";
import { ApiResponseError } from "@/lib/access-feedback";
import { currencyByCode, normalizeCurrency } from "@/lib/currency-registry";
import { apiRequest } from "@/lib/queryClient";
import {
  treasuryAccounts, treasuryAllocationInput, treasuryMovementInput, treasuryOpeningInput, treasuryPageSize,
  type TreasuryAccount, type TreasuryEntry, type TreasuryReport,
} from "@shared/site-treasury";
import { EmbeddedSiteInvestment } from "./site-investment";

export type TreasurySection = "accounts" | "movements" | "investment";
type Site = {id: number; name: string};
type Copy = typeof fr;

const fr = {
  title: "Trésorerie", site: "Pressing", selectSite: "Choisir un pressing", noSite: "Sélectionne un pressing pour voir ses comptes.",
  accounts: "Comptes", movements: "Mouvements", investment: "Investissement", balance: "Solde des comptes",
  cash: "Caisse", bank: "Banque", mobile: "Mobile Money", opening: "Soldes d’ouverture",
  openedAt: "Date et heure de départ", start: "Démarrer la trésorerie", loading: "Chargement…",
  openingHelp: "Saisis les soldes juste avant cette heure. Les paiements et dépenses enregistrés à partir de cette heure s’ajouteront automatiquement.",
  currency: "Devise", openingSince: "Suivi depuis le", openingBalance: "Solde d’ouverture",
  contribution: "Apport du propriétaire", transfer: "Transfert entre comptes", receipt: "Encaissement client",
  order_payment: "Paiement de commande", membership_payment: "Paiement d’abonnement", overpayment: "Trop-perçu client", expense: "Dépense",
  addContribution: "Enregistrer un apport", addTransfer: "Enregistrer un transfert",
  contributionHelp: "Indique le compte qui a reçu l’argent.",
  transferHelp: "Enregistre un transfert déjà effectué entre les comptes du pressing.",
  source: "Compte débité", target: "Compte crédité", date: "Date et heure du mouvement",
  amount: "Montant", reference: "Référence ou motif (facultatif)", save: "Enregistrer", cancel: "Annuler",
  noMovements: "Aucun mouvement sur cette période.", dateColumn: "Date", operation: "Mouvement", account: "Compte",
  unchanged: "Effet sur le solde total : 0", assign: "Attribuer", changeAccount: "Changer de compte",
  assignTitle: "Attribuer le mouvement à un compte", assignHelp: "Le mouvement existant sera rattaché au compte choisi.",
  unallocated: "À attribuer", unallocatedHelp: "Les mouvements à attribuer sont ajoutés aux soldes des comptes dès que tu choisis leur compte.",
  showUnallocated: "Voir les mouvements à attribuer", all: "Tous les mouvements", next: "Suivant", back: "Précédent",
  invalid: "Vérifie les champs et le montant.", future: "Choisis une date et une heure déjà passées.",
  beforeOpening: "Ce mouvement doit être daté après le début du suivi.", duplicate: "La trésorerie de ce pressing est déjà ouverte. Actualise la page.",
  conflict: "Ce mouvement a déjà été enregistré avec d’autres informations.", unavailable: "La trésorerie est momentanément indisponible.",
  retry: "Réessayer", recorded: "Mouvement enregistré.", openingSaved: "Soldes d’ouverture enregistrés.", allocated: "Compte attribué.",
};
const en: Copy = {
  title: "Cash management", site: "Laundry site", selectSite: "Select a site", noSite: "Select a site to see its accounts.",
  accounts: "Accounts", movements: "Transactions", investment: "Investment", balance: "Account balance",
  cash: "Cash", bank: "Bank", mobile: "Mobile Money", opening: "Opening balances",
  openedAt: "Start date and time", start: "Start tracking cash", loading: "Loading…",
  openingHelp: "Enter the balances just before this time. Recorded payments and expenses from this time onward are included automatically.",
  currency: "Currency", openingSince: "Tracking since", openingBalance: "Opening balance",
  contribution: "Owner contribution", transfer: "Account transfer", receipt: "Customer receipt",
  order_payment: "Order payment", membership_payment: "Membership payment", overpayment: "Customer overpayment", expense: "Expense",
  addContribution: "Record a contribution", addTransfer: "Record a transfer",
  contributionHelp: "Select the account that received the money.", transferHelp: "Record a transfer already made between this site’s accounts.",
  source: "From account", target: "To account", date: "Transaction date and time",
  amount: "Amount", reference: "Reference or note (optional)", save: "Save", cancel: "Cancel",
  noMovements: "No transactions in this period.", dateColumn: "Date", operation: "Transaction", account: "Account",
  unchanged: "Change in total balance: 0", assign: "Assign", changeAccount: "Change account",
  assignTitle: "Assign transaction to an account", assignHelp: "The existing transaction will be assigned to the selected account.",
  unallocated: "Unassigned", unallocatedHelp: "Assign these transactions to include them in the account balances.",
  showUnallocated: "Show unassigned transactions", all: "All transactions", next: "Next", back: "Previous",
  invalid: "Check the fields and amount.", future: "Choose a date and time in the past.",
  beforeOpening: "The transaction must be dated after the tracking start.", duplicate: "This site’s accounts are already open. Refresh the page.",
  conflict: "This transaction already exists with different details.", unavailable: "Cash management is temporarily unavailable.",
  retry: "Retry", recorded: "Transaction recorded.", openingSaved: "Opening balances saved.", allocated: "Account assigned.",
};
const pt: Copy = {
  title: "Tesouraria", site: "Lavandaria", selectSite: "Selecionar uma lavandaria", noSite: "Seleciona uma lavandaria para ver as contas.",
  accounts: "Contas", movements: "Movimentos", investment: "Investimento", balance: "Saldo das contas",
  cash: "Caixa", bank: "Banco", mobile: "Mobile Money", opening: "Saldos de abertura",
  openedAt: "Data e hora de início", start: "Iniciar a tesouraria", loading: "A carregar…",
  openingHelp: "Introduz os saldos imediatamente antes desta hora. Os pagamentos e despesas a partir deste momento serão incluídos automaticamente.",
  currency: "Moeda", openingSince: "Acompanhamento desde", openingBalance: "Saldo de abertura",
  contribution: "Aporte do proprietário", transfer: "Transferência entre contas", receipt: "Recebimento de cliente",
  order_payment: "Pagamento de pedido", membership_payment: "Pagamento de assinatura", overpayment: "Excedente do cliente", expense: "Despesa",
  addContribution: "Registar aporte", addTransfer: "Registar transferência",
  contributionHelp: "Seleciona a conta que recebeu o dinheiro.", transferHelp: "Regista uma transferência já efetuada entre as contas da lavandaria.",
  source: "Conta debitada", target: "Conta creditada", date: "Data e hora do movimento",
  amount: "Valor", reference: "Referência ou nota (opcional)", save: "Guardar", cancel: "Cancelar",
  noMovements: "Sem movimentos neste período.", dateColumn: "Data", operation: "Movimento", account: "Conta",
  unchanged: "Efeito no saldo total: 0", assign: "Atribuir", changeAccount: "Alterar conta",
  assignTitle: "Atribuir movimento a uma conta", assignHelp: "O movimento existente será atribuído à conta selecionada.",
  unallocated: "Por atribuir", unallocatedHelp: "Atribui estes movimentos para os incluir nos saldos das contas.",
  showUnallocated: "Ver movimentos por atribuir", all: "Todos os movimentos", next: "Seguinte", back: "Anterior",
  invalid: "Verifica os campos e o valor.", future: "Seleciona uma data e hora anteriores ao momento atual.",
  beforeOpening: "O movimento deve ser posterior ao início do acompanhamento.", duplicate: "As contas desta lavandaria já estão abertas. Atualiza a página.",
  conflict: "Este movimento já existe com dados diferentes.", unavailable: "A tesouraria está temporariamente indisponível.",
  retry: "Tentar de novo", recorded: "Movimento registado.", openingSaved: "Saldos de abertura guardados.", allocated: "Conta atribuída.",
};

const field = "w-full min-h-11 rounded-md border bg-background px-3 text-sm";
const icons = {cash: Banknote, bank: Landmark, mobile: Smartphone};
const cleanMoney = (value: FormDataEntryValue | null) => String(value ?? "").trim().replace(",", ".");
function localInputValue() {
  const today = new Date();
  return new Date(today.getTime() - today.getTimezoneOffset() * 60000).toISOString().slice(0, 19);
}
function toInstant(value: FormDataEntryValue | null) {
  const time = new Date(String(value ?? ""));
  return Number.isNaN(time.getTime()) ? "" : time.toISOString();
}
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
    <select className={field} name={name} value={onChange ? value : undefined} defaultValue={onChange ? undefined : value}
      onChange={event => onChange?.(event.target.value as TreasuryAccount)}>
      {treasuryAccounts.filter(account => account !== exclude).map(account => <option key={account} value={account}>{t[account]}</option>)}
    </select>
  </label>;
}

function OpeningForm({endpoint, t, onSaved}: {endpoint: string; t: Copy; onSaved: () => void}) {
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
    <CardHeader><CardTitle className="text-lg">{t.opening}</CardTitle><p className="text-sm text-muted-foreground">{t.openingHelp}</p></CardHeader>
    <CardContent>
      <form onSubmit={submit} className="space-y-4">
        <div className="space-y-1.5"><Label htmlFor="treasury-opened-at">{t.openedAt}</Label>
          <Input id="treasury-opened-at" name="openedAt" type="datetime-local" step="1" defaultValue={at} required className="sm:max-w-64" />
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          {treasuryAccounts.map(account => <div className="space-y-1.5" key={account}>
            <Label htmlFor={`treasury-opening-${account}`}>{t[account]} ({currency})</Label>
            <Input id={`treasury-opening-${account}`} name={account} inputMode={account === "bank" ? "text" : "decimal"} defaultValue="0" maxLength={20} required />
          </div>)}
        </div>
        {(invalid || save.isError) && <p role="alert" className="text-sm text-destructive">{invalid ? t.invalid : errorText(save.error, t)}</p>}
        <Button type="submit" disabled={save.isPending}>{save.isPending ? t.loading : t.start}</Button>
      </form>
    </CardContent>
  </Card>;
}

function MovementDialog({kind, endpoint, close, onSaved, currency, t, money}: {
  kind: "contribution" | "transfer"; endpoint: string; close: () => void; onSaved: () => void;
  currency: string; t: Copy; money: (value: string) => string;
}) {
  const [id] = useState(() => crypto.randomUUID());
  const [at] = useState(localInputValue);
  const [debit, setDebit] = useState<TreasuryAccount>("cash");
  const [credit, setCredit] = useState<TreasuryAccount>(kind === "transfer" ? "bank" : "cash");
  const [amount, setAmount] = useState("");
  const [invalid, setInvalid] = useState(false);
  const save = useMutation({
    mutationFn: (payload: unknown) => apiRequest("PUT", `${endpoint}/movements/${id}`, payload),
    onSuccess: onSaved,
  });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (save.isPending) return;
    const values = new FormData(event.currentTarget);
    const parsed = treasuryMovementInput.safeParse({
      kind, credit, amount: cleanMoney(values.get("amount")), occurredAt: toInstant(values.get("date")),
      reference: values.get("reference"), ...(kind === "transfer" ? {debit} : {}),
    });
    setInvalid(!parsed.success);
    if (parsed.success) save.mutate(parsed.data);
  }
  return <Dialog open onOpenChange={open => {if (!open && !save.isPending) close();}}>
    <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
      <DialogHeader><DialogTitle>{t[kind]}</DialogTitle><DialogDescription>{kind === "transfer" ? t.transferHelp : t.contributionHelp}</DialogDescription></DialogHeader>
      <form onSubmit={submit} className="space-y-4">
        {kind === "transfer" && <AccountSelect name="debit" label={t.source} t={t} value={debit}
          onChange={account => {setDebit(account); if (credit === account) setCredit(treasuryAccounts.find(other => other !== account)!);}} />}
        <AccountSelect name="credit" label={t.target} t={t} value={credit} onChange={setCredit} exclude={kind === "transfer" ? debit : undefined} />
        <div className="space-y-1.5"><Label htmlFor="treasury-movement-amount">{t.amount} ({currency})</Label>
          <Input id="treasury-movement-amount" name="amount" inputMode="decimal" value={amount} onChange={event => setAmount(event.target.value)} maxLength={19} required />
        </div>
        <div className="space-y-1.5"><Label htmlFor="treasury-movement-date">{t.date}</Label>
          <Input id="treasury-movement-date" name="date" type="datetime-local" step="1" defaultValue={at} required />
        </div>
        <div className="space-y-1.5"><Label htmlFor="treasury-movement-reference">{t.reference}</Label>
          <Input id="treasury-movement-reference" name="reference" maxLength={160} />
        </div>
        {kind === "transfer" && <div className="rounded-md bg-secondary p-3 text-sm">
          {!!amount && Number(cleanMoney(amount)) > 0 && <p className="flex flex-wrap gap-x-5 font-medium tabular-nums">
            <span>{t[debit]} −{money(cleanMoney(amount))}</span><span>{t[credit]} +{money(cleanMoney(amount))}</span>
          </p>}
          <p>{t.unchanged}</p>
        </div>}
        {(invalid || save.isError) && <p role="alert" className="text-sm text-destructive">{invalid ? t.invalid : errorText(save.error, t)}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="outline" onClick={close} disabled={save.isPending}>{t.cancel}</Button>
          <Button type="submit" disabled={save.isPending}>{save.isPending ? t.loading : t.save}</Button>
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

function TreasuryLedger({site, section, t, locale, startUnallocated}: {site: Site; section: "accounts" | "movements"; t: Copy; locale: string; startUnallocated: boolean}) {
  const endpoint = `/api/reports/treasury/${site.id}`;
  const client = useQueryClient();
  const [page, setPage] = useState(0);
  const [onlyUnallocated, setOnlyUnallocated] = useState(startUnallocated);
  const [movement, setMovement] = useState<"contribution" | "transfer" | null>(null);
  const [allocation, setAllocation] = useState<TreasuryEntry | null>(null);
  const [message, setMessage] = useState("");
  const filter = section === "movements" && onlyUnallocated ? "unallocated" : "all";
  const currentPage = section === "accounts" ? 0 : page;
  const query = useQuery<TreasuryReport | null>({
    queryKey: [endpoint, filter, currentPage],
    queryFn: async () => (await apiRequest("GET", `${endpoint}?offset=${currentPage * treasuryPageSize}&filter=${filter}`)).json(),
    staleTime: 0, refetchOnWindowFocus: true,
  });
  function saved(text: string) {
    setMessage(text);
    void client.invalidateQueries({queryKey: [endpoint]});
  }
  if (query.isPending) return <p role="status" className="text-sm">{t.loading}</p>;
  if (query.error instanceof ApiResponseError && [401,403].includes(query.error.status)) return <AccessNotice error={query.error} />;
  if (query.isError) return <div role="alert" className="space-y-3"><p>{errorText(query.error, t)}</p><Button variant="outline" onClick={() => void query.refetch()}>{t.retry}</Button></div>;
  const info = query.data;
  if (!info) return <OpeningForm endpoint={endpoint} t={t} onSaved={() => saved(t.openingSaved)} />;

  const formatter = new Intl.NumberFormat(locale, {style:"currency", currency:info.currency});
  const money = (amount: string) => formatter.formatToParts(Number(amount)).map(part =>
    part.type === "currency" && normalizeCurrency(info.currency) === info.currency ? currencyByCode(normalizeCurrency(info.currency)).symbol : part.value).join("");
  const dates = new Intl.DateTimeFormat(locale, {dateStyle:"short", timeStyle:"short", timeZone:info.timeZone});
  const clientZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return <div className="space-y-4">
    {message && <p role="status" className="text-sm font-medium text-emerald-700 dark:text-emerald-400">{message}</p>}
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-sm text-muted-foreground">{t.openingSince} {dates.format(new Date(info.openedAt))}</p>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={() => {setMessage("");setMovement("contribution");}}><Banknote aria-hidden="true" />{t.addContribution}</Button>
        <Button onClick={() => {setMessage("");setMovement("transfer");}}><ArrowRightLeft aria-hidden="true" />{t.addTransfer}</Button>
      </div>
    </div>
    {section === "accounts" && <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
      <Card><CardContent className="p-4"><p className="text-sm text-muted-foreground">{t.balance}</p>
        <p className="mt-1 break-words text-lg font-semibold tabular-nums">{money(info.balance)}</p></CardContent></Card>
      {treasuryAccounts.map(account => {
        const Icon = icons[account]; const values = info.accounts[account];
        return <Card key={account}><CardContent className="p-4">
          <p className="flex items-center gap-2 text-sm text-muted-foreground"><Icon className="size-4" aria-hidden="true"/>{t[account]}</p>
          <p className={`mt-1 break-words text-lg font-semibold tabular-nums ${Number(values.balance)<0 ? "text-destructive" : ""}`}>{money(values.balance)}</p>
          <p className="mt-1 text-xs text-muted-foreground">{t.openingBalance} · {money(values.opening)}</p>
        </CardContent></Card>;
      })}
    </div>}
    {info.unallocated.count > 0 && <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
      <div><p className="font-medium">{t.unallocated} · {info.unallocated.count} · {money(info.unallocated.net)}</p><p>{t.unallocatedHelp}</p></div>
      {section === "accounts" && <Link href="/pilotage?view=treasury&section=movements&filter=unallocated" className="font-medium underline">{t.showUnallocated}</Link>}
    </div>}
    {section === "movements" && <Card>
      <CardHeader className="gap-2 sm:flex-row sm:items-center sm:justify-between">
        <CardTitle className="text-lg">{t.movements}</CardTitle>
        <div className="flex flex-wrap gap-2">
          <Button variant={onlyUnallocated ? "outline" : "default"} onClick={() => {setPage(0); setOnlyUnallocated(false);}}>{t.all}</Button>
          <Button variant={onlyUnallocated ? "default" : "outline"} onClick={() => {setPage(0); setOnlyUnallocated(true);}}>{t.unallocated}</Button>
        </div>
      </CardHeader>
      <CardContent>
        {info.entries.length === 0 ? <p className="text-sm text-muted-foreground">{t.noMovements}</p> :
          <ul className="divide-y">{info.entries.map(entry => {
            const account = entry.debit ?? entry.credit;
            const accountLabel = entry.debit && entry.credit ? `${t[entry.debit]} → ${t[entry.credit]}` : account ? t[account] : t.unallocated;
            const amount = entry.kind === "transfer" ? money(entry.amount) : `${Number(entry.net)>0 ? "+" : ""}${money(entry.net)}`;
            return <li className="flex flex-wrap items-center justify-between gap-2 py-3" key={entry.id}>
              <div className="min-w-0"><p className="font-medium">{entry.source ? t[entry.source] : t[entry.kind]}</p>
                <p className="break-words text-sm text-muted-foreground">{[dates.format(new Date(entry.occurredAt)), accountLabel, entry.description].filter(Boolean).join(" · ")}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <strong className="text-sm tabular-nums">{amount}</strong>
                {entry.source && <Button variant="outline" size="sm" onClick={() => {setMessage("");setAllocation(entry);}}>{account ? t.changeAccount : t.assign}</Button>}
              </div>
            </li>;
          })}</ul>}
        {(page > 0 || info.hasMore) && <div className="mt-3 flex justify-end gap-2">
          <Button variant="outline" disabled={page === 0} onClick={() => setPage(page - 1)}>{t.back}</Button>
          <Button variant="outline" disabled={!info.hasMore} onClick={() => setPage(page + 1)}>{t.next}</Button>
        </div>}
      </CardContent>
    </Card>}
    {movement && <MovementDialog kind={movement} endpoint={endpoint} currency={info.currency} close={() => setMovement(null)} t={t} money={money}
      onSaved={() => {setMovement(null);setPage(0);setOnlyUnallocated(false);saved(t.recorded);}} />}
    {allocation && <AllocationDialog entry={allocation} endpoint={endpoint} close={() => setAllocation(null)} t={t}
      onSaved={() => {setAllocation(null);setPage(0);saved(t.allocated);}} />}
    {info.timeZone !== clientZone && <p className="text-xs text-muted-foreground">{info.timeZone}</p>}
  </div>;
}

export default function SiteTreasury({section, onSelect, startUnallocated}: {
  section: TreasurySection; startUnallocated: boolean; onSelect: (section: TreasurySection) => void;
}) {
  const {i18n} = useTranslation();
  const {currentSite, allSites, user, switchSite, isSwitchingSite} = useAuth();
  const [switchFailed, setSwitchFailed] = useState(false);
  const locale = i18n.language || "fr";
  const t = locale.startsWith("pt") ? pt : locale.startsWith("en") ? en : fr;
  const activeIds = user?.saas?.activeSiteIds;
  const sites: Site[] = activeIds ? allSites.filter(site => activeIds.includes(site.id)) : allSites;
  const site = sites.find(site => site.id === currentSite?.id) ?? (sites.length === 1 ? sites[0] : null);
  return <section className="space-y-4">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <h2 className="text-xl font-semibold">{t.title}</h2>
      <label className="space-y-1.5 text-sm font-medium"><span>{t.site}</span>
        <select className={field} value={site?.id ?? ""} disabled={isSwitchingSite} onChange={event => {
          setSwitchFailed(false);
          switchSite(Number(event.target.value), {onError: () => setSwitchFailed(true)});
        }}>
          {!site && <option value="">{t.selectSite}</option>}
          {sites.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </label>
    </div>
    <nav aria-label={t.title} className="flex flex-wrap gap-1 rounded-lg border bg-card p-1">
      {(["accounts", "movements", "investment"] as const).map(tab =>
        <Button key={tab} type="button" variant={tab === section ? "default" : "ghost"} aria-current={tab === section ? "page" : undefined}
          onClick={() => onSelect(tab)}>{t[tab]}</Button>)}
    </nav>
    {switchFailed && <p role="alert" className="text-sm text-destructive">{t.unavailable}</p>}
    {!site ? <p className="text-sm text-muted-foreground">{t.noSite}</p>
      : section === "investment" ? <EmbeddedSiteInvestment key={site.id} site={site} />
        : <TreasuryLedger key={`${site.id}/${startUnallocated}`} site={site} section={section} t={t} locale={locale} startUnallocated={startUnallocated} />}
  </section>;
}

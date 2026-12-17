import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDownToLine, ArrowUpFromLine, Plus } from "lucide-react";
import { AccessNotice } from "@/components/access-notice";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiResponseError } from "@/lib/access-feedback";
import { apiRequest } from "@/lib/queryClient";
import { cleanTreasuryMoney, treasuryInstant, treasuryLocalTime, treasuryMoney } from "@/lib/treasury-format";
import { treasuryAccounts, treasuryPageSize, type TreasuryAccount } from "@shared/site-treasury";
import {
  treasuryLoanInput, treasuryLoanTransactionInput,
  type TreasuryLoan, type TreasuryLoanHistory, type TreasuryLoanInput, type TreasuryLoanReport,
  type TreasuryLoanTotals, type TreasuryLoanTransactionInput,
} from "@shared/site-treasury-loans";

type Common = Record<TreasuryAccount, string> & {
  loading: string; unavailable: string; retry: string; invalid: string; future: string; conflict: string;
  date: string; reference: string; save: string; cancel: string; account: string; back: string; next: string;
  loan_receipt: string; loan_repayment: string;
};
type FormMode = "create" | "loan_receipt" | "loan_repayment";
type Labels = typeof fr;

const fr = {
  title: "Prêts d’investissement", add: "Nouveau prêt", addFunds: "Enregistrer des fonds reçus", repay: "Enregistrer un remboursement",
  label: "Nom du prêt", select: "Prêt", received: "Capital reçu", repaid: "Capital remboursé", remaining: "Reste à rembourser",
  interest: "Intérêts et frais payés", optionalInterest: "Intérêts et frais payés (facultatif)", totalPaid: "Total payé", selectAccount: "Choisir un compte",
  credited: "Compte crédité", debited: "Compte débité", active: "En cours", completed: "Capital soldé", history: "Historique du prêt", totals: "Total des prêts",
  empty: "Enregistre le premier versement reçu pour commencer le suivi d’un prêt.", noEntries: "Aucune opération dans cet historique.",
  noBook: "Saisis les soldes de départ de la trésorerie pour rattacher les prêts aux comptes du pressing.", openBook: "Ouvrir la trésorerie",
  receiveHelp: "Saisis le montant déjà reçu et le compte qui l’a reçu.", repayHelp: "Indique la part de capital et les intérêts ou frais du versement effectué.",
  beforeBook: "Cette opération met à jour le prêt. Elle précède les soldes de départ des comptes.", historical: "Avant le début du suivi des comptes",
  excess: "Le capital remboursé dépasserait le capital reçu à cette date ou après un remboursement déjà enregistré.",
  missing: "Ce prêt n’est plus disponible. Actualise la page.", saved: "Opération enregistrée.",
};
const en: Labels = {
  title: "Investment loans", add: "New loan", addFunds: "Record funds received", repay: "Record a repayment",
  label: "Loan name", select: "Loan", received: "Principal received", repaid: "Principal repaid", remaining: "Principal remaining",
  interest: "Interest and fees paid", optionalInterest: "Interest and fees paid (optional)", totalPaid: "Total paid", selectAccount: "Choose an account",
  credited: "Receiving account", debited: "Paying account", active: "In progress", completed: "Principal paid off", history: "Loan history", totals: "All loans",
  empty: "Record the first funds received to start tracking a loan.", noEntries: "No transactions in this history.",
  noBook: "Enter the opening cash balances to link loans to this laundry site’s accounts.", openBook: "Open cash management",
  receiveHelp: "Enter the amount already received and the account that received it.", repayHelp: "Enter the principal and any interest or fees included in the payment made.",
  beforeBook: "This transaction updates the loan. It predates the opening account balances.", historical: "Before account tracking started",
  excess: "Principal repayments would exceed funds received on this date or after a repayment already recorded.",
  missing: "This loan is unavailable. Refresh the page.", saved: "Transaction recorded.",
};
const pt: Labels = {
  title: "Empréstimos de investimento", add: "Novo empréstimo", addFunds: "Registar fundos recebidos", repay: "Registar um reembolso",
  label: "Nome do empréstimo", select: "Empréstimo", received: "Capital recebido", repaid: "Capital reembolsado", remaining: "Capital por reembolsar",
  interest: "Juros e encargos pagos", optionalInterest: "Juros e encargos pagos (opcional)", totalPaid: "Total pago", selectAccount: "Selecionar uma conta",
  credited: "Conta creditada", debited: "Conta debitada", active: "Em curso", completed: "Capital liquidado", history: "Histórico do empréstimo", totals: "Total dos empréstimos",
  empty: "Regista o primeiro valor recebido para começar a acompanhar um empréstimo.", noEntries: "Não existem movimentos neste histórico.",
  noBook: "Introduz os saldos iniciais da tesouraria para associar empréstimos às contas da lavandaria.", openBook: "Abrir a tesouraria",
  receiveHelp: "Introduz o valor recebido e a conta que recebeu o dinheiro.", repayHelp: "Indica a parte de capital e os juros ou encargos do pagamento efetuado.",
  beforeBook: "Este movimento atualiza o empréstimo. É anterior aos saldos iniciais das contas.", historical: "Antes do início do acompanhamento das contas",
  excess: "O capital reembolsado ultrapassaria o capital recebido nessa data ou após um reembolso já registado.",
  missing: "Este empréstimo já não está disponível. Atualiza a página.", saved: "Movimento registado.",
};

const selectClass = "min-h-11 w-full rounded-md border bg-background px-3 text-sm";
type Money = (value: string) => string;

function loanError(error: unknown, t: Labels, common: Common) {
  if (!(error instanceof ApiResponseError)) return common.unavailable;
  switch (error.code) {
    case "TREASURY_INVALID": return common.invalid;
    case "TREASURY_FUTURE": return common.future;
    case "TREASURY_CONFLICT": return common.conflict;
    case "TREASURY_LOAN_NO_BOOK": return t.noBook;
    case "TREASURY_LOAN_NOT_FOUND": return t.missing;
    case "TREASURY_LOAN_EXCESS": return t.excess;
    default: return common.unavailable;
  }
}

function LoanAmounts({data, t, money}: {data: TreasuryLoanTotals; t: Labels; money: Money}) {
  return <>
    <dl className="grid gap-2 sm:grid-cols-3">
      {(["received", "repaid", "remaining"] as const).map(key => <div key={key} className={`min-w-0 rounded-lg border p-3 ${key === "remaining" ? "border-primary/20 bg-primary/5" : "bg-card"}`}>
        <dt className="text-sm text-muted-foreground">{t[key]}</dt>
        <dd className="mt-1 break-words text-lg font-semibold tabular-nums">{money(data[key])}</dd>
      </div>)}
    </dl>
    {Number(data.interest) > 0 && <p className="text-sm text-muted-foreground">{t.interest} · {money(data.interest)}</p>}
  </>;
}

function LoanForm({mode, loan, endpoint, openedAt, symbol, t, common, close, saved}: {
  mode: FormMode; loan: TreasuryLoan | undefined; endpoint: string; openedAt: string; symbol: string;
  t: Labels; common: Common; close: () => void; saved: (loanId: string) => void;
}) {
  const [id] = useState(() => crypto.randomUUID());
  const [date, setDate] = useState(treasuryLocalTime);
  const [invalid, setInvalid] = useState(false);
  const isNew = mode === "create";
  const repayment = mode === "loan_repayment";
  const occurredAt = treasuryInstant(date);
  const url = isNew ? `${endpoint}/${id}` : `${endpoint}/${loan!.id}/transactions/${id}`;
  const mutation = useMutation({
    mutationFn: (payload: TreasuryLoanInput | TreasuryLoanTransactionInput) => apiRequest("PUT", url, payload),
    onSuccess: () => saved(isNew ? id : loan!.id),
  });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (mutation.isPending) return;
    const form = new FormData(event.currentTarget);
    const fields = {
      account: form.get("account"), occurredAt, reference: form.get("reference"),
      principal: cleanTreasuryMoney(form.get("principal")) || (repayment ? "0" : ""),
    };
    const parsed = isNew ? treasuryLoanInput.safeParse({...fields, label: form.get("label")}) :
      treasuryLoanTransactionInput.safeParse({...fields, kind: mode, ...(repayment ? {interest: cleanTreasuryMoney(form.get("interest")) || "0"} : {})});
    setInvalid(!parsed.success);
    if (parsed.success) mutation.mutate(parsed.data);
  }
  return <Dialog open onOpenChange={open => {if (!open && !mutation.isPending) close();}}>
    <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
      <DialogHeader>
        <DialogTitle>{isNew ? t.add : repayment ? t.repay : t.addFunds}</DialogTitle>
        <DialogDescription>{repayment ? t.repayHelp : t.receiveHelp}</DialogDescription>
      </DialogHeader>
      <form className="space-y-3" onSubmit={submit}>
        {loan && !isNew && <p className="break-words text-sm font-medium">{loan.label}</p>}
        {isNew && <div className="space-y-1.5"><Label htmlFor="treasury-loan-label">{t.label}</Label>
          <Input id="treasury-loan-label" name="label" required maxLength={120} />
        </div>}
        <div className="space-y-1.5"><Label htmlFor="treasury-loan-account">{repayment ? t.debited : t.credited}</Label>
          <select id="treasury-loan-account" name="account" className={selectClass} defaultValue="" required>
            <option value="" disabled>{t.selectAccount}</option>
            {treasuryAccounts.map(account => <option key={account} value={account}>{common[account]}</option>)}
          </select>
        </div>
        <div className={repayment ? "grid gap-3 sm:grid-cols-2" : undefined}>
          <div className="space-y-1.5"><Label htmlFor="treasury-loan-principal">{repayment ? t.repaid : t.received} ({symbol})</Label>
            <Input id="treasury-loan-principal" name="principal" inputMode="decimal" maxLength={24} required={!repayment} defaultValue={repayment ? "0" : undefined} />
          </div>
          {repayment && <div className="space-y-1.5"><Label htmlFor="treasury-loan-interest">{t.optionalInterest} ({symbol})</Label>
            <Input id="treasury-loan-interest" name="interest" inputMode="decimal" maxLength={24} placeholder="0" />
          </div>}
        </div>
        <div className="space-y-1.5"><Label htmlFor="treasury-loan-date">{common.date}</Label>
          <Input id="treasury-loan-date" type="datetime-local" step="1" required value={date} onChange={event => setDate(event.target.value)} />
          {occurredAt && Date.parse(occurredAt) < Date.parse(openedAt) && <p className="text-sm text-muted-foreground">{t.beforeBook}</p>}
        </div>
        <div className="space-y-1.5"><Label htmlFor="treasury-loan-reference">{common.reference}</Label>
          <Input id="treasury-loan-reference" name="reference" maxLength={160} />
        </div>
        {(invalid || mutation.isError) && <p role="alert" className="text-sm text-destructive">{invalid ? common.invalid : loanError(mutation.error, t, common)}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="outline" disabled={mutation.isPending} onClick={close}>{common.cancel}</Button>
          <Button type="submit" disabled={mutation.isPending}>{mutation.isPending ? common.loading : common.save}</Button>
        </div>
      </form>
    </DialogContent>
  </Dialog>;
}

function LoanHistory({loanId, endpoint, openedAt, dates, t, common, money}: {
  loanId: string; endpoint: string; openedAt: string; dates: Intl.DateTimeFormat; t: Labels; common: Common; money: Money;
}) {
  const [page, setPage] = useState(0);
  const query = useQuery<TreasuryLoanHistory>({
    queryKey: [endpoint, loanId, page],
    queryFn: async () => (await apiRequest("GET", `${endpoint}/${loanId}/transactions?offset=${page * treasuryPageSize}`)).json(),
    staleTime: 0,
  });
  if (query.isPending) return <p role="status" className="text-sm text-muted-foreground">{common.loading}</p>;
  if (query.isError) return <div role="alert" className="space-y-2"><p>{loanError(query.error,t,common)}</p>
    <Button variant="outline" onClick={() => void query.refetch()}>{common.retry}</Button></div>;
  const {entries, hasMore} = query.data;
  return <div className="space-y-3">
    <h4 className="font-semibold">{t.history}</h4>
    {entries.length ? <ul className="divide-y rounded-lg border px-3">{entries.map(entry => {
      const incoming = entry.kind === "loan_receipt";
      return <li key={entry.id} className="flex flex-wrap justify-between gap-x-3 gap-y-1 py-3 text-sm">
        <div className="min-w-0">
          <p className="font-medium">{common[entry.kind]}</p>
          <p className="break-words text-muted-foreground">
            <time dateTime={entry.occurredAt}>{dates.format(new Date(entry.occurredAt))}</time> · {common[entry.account]}
            {entry.reference && ` · ${entry.reference}`}
          </p>
          {!incoming && Number(entry.interest) > 0 && <p className="text-muted-foreground">{t.repaid} · {money(entry.principal)} / {t.interest} · {money(entry.interest)}</p>}
          {Date.parse(entry.occurredAt) < Date.parse(openedAt) && <p className="text-muted-foreground">{t.historical}</p>}
        </div>
        <p className={`font-semibold tabular-nums ${incoming ? "text-emerald-700 dark:text-emerald-400" : ""}`} aria-label={incoming ? undefined : `${t.totalPaid} ${money(entry.amount)}`}>
          {incoming ? "+" : "−"}{money(entry.amount)}
        </p>
      </li>;
    })}</ul> : <p className="text-sm text-muted-foreground">{t.noEntries}</p>}
    {(page > 0 || hasMore) && <div className="flex justify-end gap-2">
      <Button variant="outline" disabled={page === 0} onClick={() => setPage(page - 1)}>{common.back}</Button>
      <Button variant="outline" disabled={!hasMore} onClick={() => setPage(page + 1)}>{common.next}</Button>
    </div>}
  </div>;
}

export function TreasuryLoans({siteId, locale, common, openAccounts}: {
  siteId: number; locale: string; common: Common; openAccounts: () => void;
}) {
  const t = locale.startsWith("en") ? en : locale.startsWith("pt") ? pt : fr;
  const ledger = `/api/reports/treasury/${siteId}`;
  const endpoint = `${ledger}/loans`;
  const client = useQueryClient();
  const [selected, setSelected] = useState<string>();
  const [form, setForm] = useState<FormMode | null>(null);
  const [message, setMessage] = useState("");
  const query = useQuery<TreasuryLoanReport | null>({
    queryKey: [endpoint],
    queryFn: async () => (await apiRequest("GET", endpoint)).json(),
    staleTime: 0,
  });
  if (query.isPending) return <p role="status" className="text-sm">{common.loading}</p>;
  if (query.error instanceof ApiResponseError && [401,403].includes(query.error.status)) return <AccessNotice error={query.error} />;
  if (query.isError) return <div role="alert" className="space-y-2"><p>{loanError(query.error,t,common)}</p>
    <Button variant="outline" onClick={() => void query.refetch()}>{common.retry}</Button></div>;
  const data = query.data;
  if (!data) return <Card><CardHeader><CardTitle>{t.title}</CardTitle></CardHeader><CardContent className="space-y-3">
    <p className="text-sm text-muted-foreground">{t.noBook}</p><Button onClick={openAccounts}>{t.openBook}</Button>
  </CardContent></Card>;
  const loan = data.loans.find(item => item.id === selected) ?? data.loans[0];
  const dates = new Intl.DateTimeFormat(locale, {dateStyle:"short", timeStyle:"short", timeZone:data.timeZone});
  const {symbol, format:money} = treasuryMoney(data.currency, locale);
  function openForm(mode: FormMode) {
    setMessage("");
    setForm(mode);
  }
  function saved(loanId: string) {
    setForm(null);
    setSelected(loanId);
    setMessage(t.saved);
    void client.invalidateQueries({queryKey:[endpoint]});
    void client.invalidateQueries({queryKey:[ledger]});
  }
  return <div className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h3 className="text-xl font-semibold">{t.title}</h3>
      <Button className="min-h-11" onClick={() => openForm("create")}><Plus aria-hidden="true" />{t.add}</Button>
    </div>
    {message && <p role="status" className="text-sm font-medium text-emerald-700 dark:text-emerald-400">{message}</p>}
    {!loan && <p className="rounded-lg border bg-card p-4 text-sm text-muted-foreground">{t.empty}</p>}
    {data.loans.length > 1 && <div className="space-y-2">
      <h4 className="font-semibold">{t.totals}</h4><LoanAmounts data={data.totals} t={t} money={money} />
    </div>}
    {loan && <Card>
      <CardHeader className="space-y-3">
        {data.loans.length > 1 && <div className="space-y-1.5 sm:max-w-md"><Label htmlFor="treasury-loan">{t.select}</Label>
          <select id="treasury-loan" className={selectClass} value={loan.id} onChange={event => {setSelected(event.target.value);setMessage("");}}>
            {data.loans.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
        </div>}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="break-words text-lg">{loan.label}</CardTitle>
          <span className="rounded-full bg-muted px-2.5 py-1 text-xs font-medium">{Number(loan.remaining) > 0 ? t.active : t.completed}</span>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <LoanAmounts data={loan} t={t} money={money} />
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" className="min-h-11" onClick={() => openForm("loan_receipt")}><ArrowDownToLine aria-hidden="true" />{t.addFunds}</Button>
          <Button variant="outline" className="min-h-11" onClick={() => openForm("loan_repayment")}><ArrowUpFromLine aria-hidden="true" />{t.repay}</Button>
        </div>
        <LoanHistory key={loan.id} loanId={loan.id} endpoint={endpoint} openedAt={data.openedAt} dates={dates} t={t} common={common} money={money} />
      </CardContent>
    </Card>}
    {form && <LoanForm mode={form} loan={loan} endpoint={endpoint} openedAt={data.openedAt} symbol={symbol} t={t} common={common}
      close={() => setForm(null)} saved={saved} />}
  </div>;
}

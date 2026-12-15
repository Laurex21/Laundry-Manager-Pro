import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Link } from "wouter";
import { useTranslation } from "react-i18next";
import { AccessNotice } from "@/components/access-notice";
import { ApiResponseError } from "@/lib/access-feedback";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/hooks/use-auth";
import { useReportMoney } from "@/hooks/use-report-money";
import { apiRequest } from "@/lib/queryClient";
import { investmentCategories, investmentCostInput, type InvestmentCategory, type InvestmentCost, type InvestmentReport } from "@shared/site-investment";

type Site = {id: number; name: string};
type Expense = {id: number; label: string; amount: string; paidOn: string};
type Form = {
  id: string; source: "manual" | "expense"; label: string; category: InvestmentCategory;
  amount: string; paidOn: string; expenseId: number | null; documentReference: string;
};

const copy = {
  fr: {
    title: "Investissement et rentabilité", site: "Pressing", selectSite: "Choisir un pressing",
    noSite: "Choisis le pressing dont tu veux suivre l’investissement.", settings: "Début du suivi",
    startingDate: "Date de début d’activité suivie", setupHint: "Les encaissements et charges sont calculés à partir de cette date.",
    setup: "Démarrer le suivi", editDate: "Modifier la date", save: "Enregistrer", close: "Annuler",
    invested: "Mise de départ", recovered: "Mise récupérée", remaining: "Reste à récupérer", monthly: "Solde du mois",
    noCosts: "Ajoute le montant global investi ou détaille tes achats de démarrage.",
    noMovement: "Aucune écriture", loading: "Chargement…", error: "Impossible de charger le suivi.", retry: "Réessayer",
    writeError: "Enregistrement impossible. Vérifie les données puis réessaie.",
    duplicate: "Cette dépense est déjà rattachée à l’investissement.",
    costs: "Dépenses de démarrage", add: "Ajouter une dépense", edit: "Modifier", remove: "Retirer",
    removeTitle: "Retirer cette dépense de l’investissement ?", removeHint: "La mise de départ et la courbe seront recalculées.",
    source: "Source", manual: "Saisir le montant", expense: "Rattacher une dépense existante",
    expenseSearch: "Rechercher par libellé ou catégorie", expenseChoice: "Dépense enregistrée",
    chooseExpense: "Choisir une dépense", linkedExpense: "Dépense rattachée", noExpenses: "Aucune dépense disponible.",
    expenseError: "Impossible de charger les dépenses.", label: "Libellé", category: "Catégorie", amount: "Montant payé", date: "Date du paiement",
    reference: "Référence du justificatif (facultatif)", curve: "Récupération de la mise",
    curveHint: "La courbe démarre à l’opposé du montant investi. À zéro, la mise est récupérée.",
    months: "Bilan mensuel", month: "Mois", receipts: "Encaissements", expenses: "Charges", net: "Solde", balance: "Cumul après investissement",
    costsLink: "Compléter les charges dans Dépenses", allMonths: "Voir tous les mois", recentMonths: "Voir les six derniers mois",
    partial: "Période partielle", dataHint: "Le bilan reprend les paiements et les charges enregistrés pour ce pressing.",
    horizon: "Mois restants estimés", rate: "Solde moyen des 3 derniers mois complets", recoveredIn: "Mise récupérée depuis",
    noForecast: "L’estimation apparaît après trois mois complets consécutifs avec encaissements, charges et un solde moyen positif.",
    categories: ["Machines et matériel", "Local et aménagement", "Stock initial", "Formation", "Communication", "Autre"],
  },
  en: {
    title: "Investment and payback", site: "Laundry site", selectSite: "Select a laundry site",
    noSite: "Select the site whose investment you want to track.", settings: "Tracking start",
    startingDate: "Operating history start date", setupHint: "Collections and expenses are counted from this date.",
    setup: "Start tracking", editDate: "Change date", save: "Save", close: "Cancel",
    invested: "Initial investment", recovered: "Investment recovered", remaining: "Still to recover", monthly: "This month’s cash surplus",
    noCosts: "Enter your total starting investment or add each startup cost.",
    noMovement: "No recorded activity", loading: "Loading…", error: "Unable to load the report.", retry: "Retry",
    writeError: "Unable to save. Check the information and try again.", duplicate: "This expense is already linked.",
    costs: "Startup costs", add: "Add cost", edit: "Edit", remove: "Remove",
    removeTitle: "Remove this startup cost?", removeHint: "Your investment total and payback chart will be recalculated.",
    source: "Source", manual: "Enter an amount", expense: "Link an existing expense",
    expenseSearch: "Search by name or category", expenseChoice: "Recorded expense",
    chooseExpense: "Select an expense", linkedExpense: "Linked expense", noExpenses: "No available expenses.",
    expenseError: "Unable to load expenses.", label: "Description", category: "Category", amount: "Amount paid", date: "Payment date",
    reference: "Document reference (optional)", curve: "Investment payback",
    curveHint: "The line starts below zero by the amount invested. Zero marks full payback.",
    months: "Monthly cash summary", month: "Month", receipts: "Collections", expenses: "Expenses", net: "Cash surplus", balance: "Cumulative after investment",
    costsLink: "Record missing costs in Expenses", allMonths: "Show all months", recentMonths: "Show last six months",
    partial: "Partial period", dataHint: "This summary uses payments and expenses recorded for this site.",
    horizon: "Estimated months remaining", rate: "Average cash surplus over the last 3 full months", recoveredIn: "Investment recovered since",
    noForecast: "The estimate requires three consecutive full months with collections, expenses and a positive average surplus.",
    categories: ["Equipment", "Premises and fit-out", "Opening stock", "Training", "Marketing", "Other"],
  },
  pt: {
    title: "Investimento e recuperação", site: "Lavandaria", selectSite: "Selecionar uma lavandaria",
    noSite: "Seleciona a lavandaria cujo investimento pretendes acompanhar.", settings: "Início do acompanhamento",
    startingDate: "Data de início da atividade acompanhada", setupHint: "Os recebimentos e despesas são calculados a partir desta data.",
    setup: "Iniciar acompanhamento", editDate: "Alterar data", save: "Guardar", close: "Cancelar",
    invested: "Investimento inicial", recovered: "Investimento recuperado", remaining: "Falta recuperar", monthly: "Saldo deste mês",
    noCosts: "Introduz o total investido ou acrescenta cada custo inicial.",
    noMovement: "Sem movimentos", loading: "A carregar…", error: "Não foi possível carregar o relatório.", retry: "Tentar de novo",
    writeError: "Não foi possível guardar. Verifica os dados e tenta novamente.", duplicate: "Esta despesa já está associada.",
    costs: "Despesas iniciais", add: "Adicionar despesa", edit: "Editar", remove: "Remover",
    removeTitle: "Remover esta despesa do investimento?", removeHint: "O investimento e o gráfico serão recalculados.",
    source: "Origem", manual: "Introduzir um valor", expense: "Associar uma despesa existente",
    expenseSearch: "Pesquisar por descrição ou categoria", expenseChoice: "Despesa registada",
    chooseExpense: "Selecionar uma despesa", linkedExpense: "Despesa associada", noExpenses: "Sem despesas disponíveis.",
    expenseError: "Não foi possível carregar as despesas.", label: "Descrição", category: "Categoria", amount: "Valor pago", date: "Data do pagamento",
    reference: "Referência do comprovativo (opcional)", curve: "Recuperação do investimento",
    curveHint: "A linha começa abaixo de zero pelo valor investido. Zero indica a recuperação total.",
    months: "Resumo mensal de caixa", month: "Mês", receipts: "Recebimentos", expenses: "Despesas", net: "Saldo", balance: "Acumulado após investimento",
    costsLink: "Registar despesas em Despesas", allMonths: "Ver todos os meses", recentMonths: "Ver os últimos seis meses",
    partial: "Período parcial", dataHint: "O resumo utiliza os pagamentos e as despesas registados nesta lavandaria.",
    horizon: "Meses restantes estimados", rate: "Saldo médio dos últimos 3 meses completos", recoveredIn: "Investimento recuperado desde",
    noForecast: "A estimativa precisa de três meses completos consecutivos com recebimentos, despesas e saldo médio positivo.",
    categories: ["Equipamento", "Instalações e obras", "Stock inicial", "Formação", "Marketing", "Outros"],
  },
};

type Labels = typeof copy.fr;
const fieldClass = "min-h-11 w-full rounded-md border border-input bg-background px-3 text-sm";
const localToday = () => new Intl.DateTimeFormat("en-CA").format(new Date());

function InvestmentCostDialog({form, update, close, endpoint, today, money, labels}: {
  form: Form; update: (form: Form) => void; close: () => void;
  endpoint: string; today: string; money: (amount: number) => string; labels: Labels;
}) {
  const client = useQueryClient();
  const [search, setSearch] = useState("");
  const [invalid, setInvalid] = useState(false);
  const expenseQuery = useQuery<Expense[]>({
    queryKey: [endpoint, "expenses", search],
    queryFn: async () => (await apiRequest("GET", `${endpoint}/expenses?search=${encodeURIComponent(search)}`)).json(),
    enabled: form.source === "expense",
  });
  const save = useMutation({
    mutationFn: async (input: unknown) => apiRequest("PUT", `${endpoint}/costs/${form.id}`, input),
    onSuccess: () => { void client.invalidateQueries({queryKey: [endpoint]}); close(); },
  });
  const set = <K extends keyof Form>(key: K, value: Form[K]) => update({...form, [key]: value});
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const {source, category, label, documentReference} = form;
    const input = investmentCostInput.safeParse({
      source, category, label, documentReference,
      ...(source === "manual" ? {amount: form.amount.trim().replace(",", "."), paidOn: form.paidOn} : {expenseId: form.expenseId}),
    });
    setInvalid(!input.success);
    if (input.success) save.mutate(input.data);
  };
  const options = expenseQuery.data ?? [];
  const keepCurrentOption = form.expenseId !== null && !options.some(item => item.id === form.expenseId);
  return <Dialog open onOpenChange={open => { if (!open && !save.isPending) close(); }}>
    <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
      <DialogHeader><DialogTitle>{labels.costs}</DialogTitle></DialogHeader>
      <form onSubmit={submit} className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="investment-source">{labels.source}</Label>
          <select id="investment-source" className={fieldClass} value={form.source}
            onChange={event => set("source", event.target.value === "expense" ? "expense" : "manual")}>
            <option value="manual">{labels.manual}</option><option value="expense">{labels.expense}</option>
          </select>
        </div>
        {form.source === "expense" && <div className="space-y-2">
          <Label htmlFor="investment-expense-search">{labels.expenseSearch}</Label>
          <Input id="investment-expense-search" value={search} onChange={event => setSearch(event.target.value)} maxLength={100} />
          <Label htmlFor="investment-expense">{labels.expenseChoice}</Label>
          <select id="investment-expense" className={fieldClass} required value={form.expenseId ?? ""}
            onChange={event => {
              const item = options.find(item => item.id === Number(event.target.value));
              update({...form, expenseId: item?.id ?? null, label: item ? item.label.slice(0, 160) : form.label});
            }}>
            <option value="">{labels.chooseExpense}</option>
            {keepCurrentOption && <option value={form.expenseId!}>{form.label} · {money(Number(form.amount))}</option>}
            {options.map(item => <option key={item.id} value={item.id}>{item.paidOn} · {item.label} · {money(Number(item.amount))}</option>)}
          </select>
          {expenseQuery.isFetching && <p role="status" className="text-sm text-muted-foreground">{labels.loading}</p>}
          {expenseQuery.isError && <p role="alert" className="text-sm text-destructive">{labels.expenseError}</p>}
          {expenseQuery.isSuccess && options.length === 0 && !keepCurrentOption && <p className="text-sm text-muted-foreground">{labels.noExpenses}</p>}
        </div>}
        <div className="space-y-1.5"><Label htmlFor="investment-label">{labels.label}</Label>
          <Input id="investment-label" value={form.label} maxLength={160} required onChange={event => set("label", event.target.value)} /></div>
        <div className="space-y-1.5"><Label htmlFor="investment-category">{labels.category}</Label>
          <select id="investment-category" className={fieldClass} value={form.category} onChange={event => set("category", event.target.value as InvestmentCategory)}>
            {investmentCategories.map((category, index) => <option key={category} value={category}>{labels.categories[index]}</option>)}
          </select></div>
        {form.source === "manual" && <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5"><Label htmlFor="investment-amount">{labels.amount}</Label>
            <Input id="investment-amount" inputMode="decimal" value={form.amount} maxLength={19} required onChange={event => set("amount", event.target.value)} /></div>
          <div className="space-y-1.5"><Label htmlFor="investment-paid-date">{labels.date}</Label>
            <Input id="investment-paid-date" type="date" min="1900-01-01" max={today} required value={form.paidOn} onChange={event => set("paidOn", event.target.value)} /></div>
        </div>}
        <div className="space-y-1.5"><Label htmlFor="investment-reference">{labels.reference}</Label>
          <Input id="investment-reference" value={form.documentReference} maxLength={180} onChange={event => set("documentReference", event.target.value)} /></div>
        {(save.isError || invalid) && <p role="alert" className="text-sm text-destructive">
          {save.error instanceof ApiResponseError && save.error.code === "INVESTMENT_EXPENSE_LINKED" ? labels.duplicate : labels.writeError}
        </p>}
        <div className="flex justify-end gap-2">
          <Button variant="outline" type="button" onClick={close} disabled={save.isPending}>{labels.close}</Button>
          <Button type="submit" disabled={save.isPending}>{save.isPending ? labels.loading : labels.save}</Button>
        </div>
      </form>
    </DialogContent>
  </Dialog>;
}

function InvestmentDetails({data, endpoint, labels, locale}: {data: InvestmentReport; endpoint: string; labels: Labels; locale: string}) {
  const queryClient = useQueryClient();
  const money = useReportMoney();
  const monthFormat = new Intl.DateTimeFormat(locale, {month: "short", year: "numeric", timeZone: "UTC"});
  const monthLabel = (month: string) => month === "start" ? labels.invested : monthFormat.format(new Date(`${month}-01T00:00:00Z`));
  const [form, setForm] = useState<Form | null>(null);
  const [removed, setRemoved] = useState<InvestmentCost | null>(null);
  const [allMonths, setAllMonths] = useState(false);
  const remove = useMutation({
    mutationFn: (cost: InvestmentCost) => apiRequest("DELETE", `${endpoint}/costs/${cost.id}`),
    onSuccess: () => { void queryClient.invalidateQueries({queryKey: [endpoint]}); setRemoved(null); },
  });
  const edit = (cost?: InvestmentCost) => setForm({
    id: cost?.id ?? crypto.randomUUID(), source: cost?.expenseId ? "expense" : "manual",
    label: cost?.label ?? "", category: cost?.category ?? "equipment", amount: cost?.amount ?? "",
    paidOn: cost?.paidOn ?? data.today, expenseId: cost?.expenseId ?? null, documentReference: cost?.documentReference ?? "",
  });
  const current = data.months.at(-1);
  const chart = [{month: "start", balance: -data.invested}, ...data.months];
  const recent = (allMonths ? data.months : data.months.slice(-6)).slice().reverse();
  const progress = Math.min(data.recoveryPercent / 100, data.remaining > 0 ? 0.999 : 1);
  const percent = new Intl.NumberFormat(locale, {style: "percent", maximumFractionDigits: 1}).format(progress);
  return <div className="space-y-4">
    <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
      {[[labels.invested, money(data.invested)], [labels.recovered, data.invested ? `${money(data.recovered)} · ${percent}` : "—"],
        [labels.remaining, data.invested ? money(data.remaining) : "—"], [labels.monthly, current?.hasData ? money(current.net) : "—"]].map(([label, value]) =>
        <Card key={label}><CardContent className="p-3 sm:p-4"><p className="text-sm text-muted-foreground">{label}</p>
          <p className="mt-1 break-words text-lg font-semibold tabular-nums">{value}</p></CardContent></Card>,
      )}
    </div>
    <Card>
      <CardHeader><CardTitle className="text-lg">{labels.curve}</CardTitle><p className="text-sm text-muted-foreground">{labels.curveHint}</p></CardHeader>
      <CardContent className="min-w-0">
        {data.invested > 0 ? <>
          <div className="h-60 w-full sm:h-72" role="img" aria-label={labels.curve}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chart} margin={{right: 8, top: 8}}>
                <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
                <XAxis dataKey="month" tickFormatter={monthLabel} tick={{fontSize: 11}} minTickGap={24} />
                <YAxis width={62} tick={{fontSize: 11}} tickFormatter={value => new Intl.NumberFormat(locale, {notation: "compact", maximumFractionDigits: 1}).format(value)} />
                <Tooltip labelFormatter={monthLabel} formatter={value => [money(Number(value)), labels.balance]} />
                <ReferenceLine y={0} stroke="hsl(var(--muted-foreground))" strokeDasharray="4 4" />
                <Line type="linear" dataKey="balance" stroke="hsl(var(--primary))" strokeWidth={3} dot={chart.length <= 13} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-2 text-sm">
            {data.recoveredMonth && <p className="font-medium">{labels.recoveredIn} {monthLabel(data.recoveredMonth)}.</p>}
            {data.projection && <p><strong>{labels.horizon} · {data.projection.monthsLeft}</strong><br />
              <span className="text-muted-foreground">{labels.rate} · {money(data.projection.monthlyAverage)}</span></p>}
            {!data.recoveredMonth && !data.projection && <p className="text-muted-foreground">{labels.noForecast}</p>}
          </div>
        </> : <p className="text-sm text-muted-foreground">{labels.noCosts}</p>}
      </CardContent>
    </Card>
    <Card>
      <CardHeader><CardTitle className="text-lg">{labels.months}</CardTitle><p className="text-sm text-muted-foreground">{labels.dataHint}</p></CardHeader>
      <CardContent className="space-y-3">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[540px] text-sm tabular-nums">
            <thead><tr className="border-b text-left text-muted-foreground">
              {[labels.month, labels.receipts, labels.expenses, labels.net, labels.balance].map((label, index) => <th key={label} scope="col" className={`px-2 py-2 ${index ? "text-right" : ""}`}>{label}</th>)}
            </tr></thead>
            <tbody>{recent.map(month => <tr key={month.month} className="border-b last:border-0">
              <th scope="row" className="px-2 py-3 text-left font-medium">{monthLabel(month.month)}
                {(month.partial || !month.hasData) && <small className="block text-muted-foreground">
                  {[month.partial && labels.partial, !month.hasData && labels.noMovement].filter(Boolean).join(" · ")}
                </small>}</th>
              <td className="px-2 text-right">{month.hasData ? money(month.receipts) : "—"}</td>
              <td className="px-2 text-right">{month.hasData ? money(month.expenses) : "—"}</td>
              <td className={`px-2 text-right ${month.net < 0 ? "text-destructive" : ""}`}>{month.hasData ? money(month.net) : "—"}</td>
              <td className="px-2 text-right">{data.invested ? money(month.balance) : "—"}</td>
            </tr>)}</tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {data.months.length > 6 && <Button variant="outline" onClick={() => setAllMonths(!allMonths)}>{allMonths ? labels.recentMonths : labels.allMonths}</Button>}
          <Link href="/expenses" className="text-sm font-medium text-primary underline">{labels.costsLink}</Link>
        </div>
      </CardContent>
    </Card>
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0">
        <CardTitle className="text-lg">{labels.costs}</CardTitle><Button onClick={() => edit()}>{labels.add}</Button>
      </CardHeader>
      <CardContent>
        {data.costs.length === 0 && <p className="text-sm text-muted-foreground">{labels.noCosts}</p>}
        <ul className="divide-y">{data.costs.map(cost => <li key={cost.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
          <div className="min-w-0 grow">
            <p className="break-words font-medium">{cost.label} · {money(Number(cost.amount))}</p>
            <p className="break-words text-sm text-muted-foreground">
              {[cost.paidOn, labels.categories[investmentCategories.indexOf(cost.category)], cost.expenseId && labels.linkedExpense, cost.documentReference].filter(Boolean).join(" · ")}
            </p>
          </div>
          <div className="flex gap-1">
            <Button variant="ghost" onClick={() => edit(cost)}>{labels.edit}</Button>
            <Button variant="ghost" onClick={() => {remove.reset(); setRemoved(cost);}}>{labels.remove}</Button>
          </div>
        </li>)}</ul>
      </CardContent>
    </Card>
    {form && <InvestmentCostDialog form={form} update={setForm} close={() => setForm(null)} endpoint={endpoint} today={data.today} money={money} labels={labels} />}
    {removed && <Dialog open onOpenChange={open => { if (!open && !remove.isPending) setRemoved(null); }}>
      <DialogContent>
        <DialogHeader><DialogTitle>{labels.removeTitle}</DialogTitle></DialogHeader>
        <p className="text-sm">{removed.label} · {money(Number(removed.amount))}</p>
        <p className="text-sm text-muted-foreground">{labels.removeHint}</p>
        {remove.isError && <p role="alert" className="text-sm text-destructive">{labels.writeError}</p>}
        <div className="flex justify-end gap-2"><Button variant="outline" disabled={remove.isPending} onClick={() => setRemoved(null)}>{labels.close}</Button>
          <Button variant="destructive" disabled={remove.isPending} onClick={() => remove.mutate(removed)}>{labels.remove}</Button></div>
      </DialogContent>
    </Dialog>}
  </div>;
}

function SiteInvestmentReport({site, labels, locale}: {site: Site; labels: Labels; locale: string}) {
  const queryClient = useQueryClient();
  const endpoint = `/api/reports/investment/${site.id}`;
  const report = useQuery<InvestmentReport | null>({queryKey: [endpoint], staleTime: 0, refetchOnWindowFocus: true});
  const [startedOn, setStartedOn] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: (date: string) => apiRequest("PUT", endpoint, {startedOn: date}),
    onSuccess: async () => { await queryClient.invalidateQueries({queryKey: [endpoint]}); setStartedOn(null); },
  });
  if (report.isPending) return <p role="status" className="text-sm">{labels.loading}</p>;
  if (report.error instanceof ApiResponseError && [401, 403].includes(report.error.status)) return <AccessNotice error={report.error} />;
  if (report.isError) return <div role="alert" className="space-y-2"><p>{labels.error}</p><Button variant="outline" onClick={() => void report.refetch()}>{labels.retry}</Button></div>;
  const date = startedOn ?? report.data?.startedOn ?? localToday();
  const showForm = !report.data || startedOn !== null;
  return <div className="space-y-4">
    <Card><CardContent className="p-4">
      {showForm ? <form className="flex flex-wrap items-end gap-3" onSubmit={event => {event.preventDefault(); save.mutate(date);}}>
        <div className="space-y-1.5">
          <Label htmlFor="investment-started-on">{labels.startingDate}</Label>
          <Input id="investment-started-on" type="date" min="1900-01-01" max={report.data?.today ?? localToday()} required value={date} onChange={event => setStartedOn(event.target.value)} />
        </div>
        <Button type="submit" disabled={save.isPending}>{report.data ? labels.save : labels.setup}</Button>
        {report.data && <Button type="button" variant="outline" disabled={save.isPending} onClick={() => {save.reset(); setStartedOn(null);}}>{labels.close}</Button>}
        <p className="w-full text-sm text-muted-foreground">{labels.setupHint}</p>
        {save.isError && <p role="alert" className="w-full text-sm text-destructive">{labels.writeError}</p>}
      </form> : <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm">{labels.settings} · <strong>{date}</strong></p>
        <Button variant="outline" onClick={() => setStartedOn(date)}>{labels.editDate}</Button>
      </div>}
    </CardContent></Card>
    {report.data && <InvestmentDetails data={report.data} endpoint={endpoint} labels={labels} locale={locale} />}
  </div>;
}

export default function SiteInvestment() {
  const {i18n} = useTranslation();
  const {currentSite, allSites, user, switchSite, isSwitchingSite} = useAuth();
  const locale = i18n.language || "fr";
  const language = locale.split("-")[0];
  const labels = copy[language === "en" || language === "pt" ? language : "fr"];
  const activeIds = user?.saas?.activeSiteIds;
  const sites: Site[] = activeIds ? allSites.filter(site => activeIds.includes(site.id)) : allSites;
  const [switchFailed, setSwitchFailed] = useState(false);
  const site = sites.find(site => site.id === currentSite?.id) ?? (sites.length === 1 ? sites[0] : null);
  return <section className="space-y-4">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <h2 className="text-xl font-semibold">{labels.title}</h2>
      <div className="space-y-1.5"><Label htmlFor="investment-site">{labels.site}</Label>
        <select id="investment-site" value={site?.id ?? ""} className={fieldClass} disabled={isSwitchingSite} onChange={event => {
          setSwitchFailed(false);
          switchSite(Number(event.target.value), {onError: () => setSwitchFailed(true)});
        }}>
          {!site && <option value="">{labels.selectSite}</option>}{sites.map(site => <option key={site.id} value={site.id}>{site.name}</option>)}
        </select>
      </div>
    </div>
    {switchFailed && <p role="alert" className="text-sm text-destructive">{labels.error}</p>}
    {site ? <SiteInvestmentReport key={site.id} site={site} labels={labels} locale={locale} /> : <p className="text-sm text-muted-foreground">{labels.noSite}</p>}
  </section>;
}

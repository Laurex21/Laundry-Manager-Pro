import { useState, type ReactNode } from "react";
import { Link, useSearch, useLocation } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Wallet,
  Smartphone,
  ClipboardCheck,
  History,
  ShieldCheck,
  RefreshCw,
  ArrowDownLeft,
  ArrowUpRight,
  ArrowRightLeft,
  FileText,
  Send,
  CheckCircle2,
} from "lucide-react";
import Decimal from "decimal.js";
import { useAuth } from "@/hooks/use-auth";
import { apiRequest } from "@/lib/queryClient";
import { ApiResponseError, historicalSite } from "@/lib/access-feedback";
import { cashPath, useCashHistory, useCashLabels } from "@/lib/cash-control";
import { financialRefresh } from "@/lib/financial-queries";
import { cleanTreasuryMoney } from "@/lib/treasury-format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  amount,
  billTotal,
  cashDay,
  cashStatuses,
  denominations,
  difference,
  hasGap,
  needsMobile,
  type CashAction,
  type CashEvent,
  type CashSnapshot,
  type CashSummary,
  type CashView,
} from "@shared/cash-control";

const panel = "rounded-2xl border bg-card p-3 shadow-sm sm:p-5 space-y-4 min-w-0";
const grid = "grid gap-4 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] items-start";
const muted = "text-xs text-muted-foreground";
const title = "font-display font-bold text-lg";
const note = "rounded-xl bg-primary/5 p-3 text-sm text-primary";
const alert = "rounded-xl bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100";
const tone = (gap: string) =>
  Number(gap) < 0 ? "text-red-600" : Number(gap) > 0 ? "text-amber-700" : "text-emerald-700";
const sum = (...values: string[]) => values.reduce((total, x) => total.plus(x), new Decimal(0)).toFixed();
const accounts = ["cash", "mobile"] as const;
type Pane = "day" | "count" | "review" | "history";
type Task = CashAction extends infer A
  ? A extends CashAction
    ? Omit<A, "stamp" | "revision" | "day">
    : never
  : never;
type Props = { view: CashView; send: (input: Task) => void; pending: boolean };
function Status({ record }: { record: CashSummary }) {
  const { status } = useCashLabels();
  return (
    <span
      className={
        "inline-flex rounded-full px-2 py-1 text-xs font-semibold " +
        (["anomaly", "returned"].includes(record.status)
          ? "bg-red-100 text-red-800"
          : record.status === "pending"
            ? "bg-amber-100 text-amber-800"
            : "bg-emerald-100 text-emerald-800")
      }
    >
      {status[record.status]}
    </span>
  );
}
function Metric({
  label,
  value,
  sub,
  primary = false,
  icon,
}: {
  label: string;
  value: string;
  sub: string;
  primary?: boolean;
  icon?: ReactNode;
}) {
  return (
    <div
      className={
        "min-w-0 rounded-2xl border p-3 sm:p-5 " +
        (primary ? "bg-gradient-to-r from-[#082d5b] to-[#293670] text-white" : "bg-card")
      }
    >
      <div className="flex items-center justify-between gap-1 text-xs font-semibold">
        {label}
        {icon}
      </div>
      <p className="my-2 text-lg font-bold leading-tight tracking-tight sm:text-2xl">{value}</p>
      <div className="text-xs opacity-80">{sub}</div>
    </div>
  );
}
function Comparison({ live, cash, mobile }: { live: CashSnapshot; cash: string; mobile: string }) {
  const { tr, accounts: labels, signed, number, symbol } = useCashLabels(live.currency);
  const expected = sum(live.cash.expected, live.mobile.expected);
  const total = cash && mobile ? sum(cash, mobile) : "";
  const rows = [
    [labels.cash, live.cash.expected, cash],
    [labels.mobile, live.mobile.expected, mobile],
    ["Total", expected, total],
  ];
  const gap = total && difference(total, expected);
  const issue = total && rows.some(([, x, c]) => Number(difference(c, x)));
  return (
    <div className="space-y-3" aria-live="polite">
      <table className="w-full table-fixed text-right text-xs sm:text-sm">
        <thead className="text-muted-foreground">
          <tr>
            {[
              symbol,
              tr("Attendu", "Expected", "Esperado"),
              tr("Relevé", "Count", "Contado"),
              tr("Écart", "Gap", "Diferença"),
            ].map((h, i) => (
              <th key={i} className="py-2 first:text-left">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, x, c]) => {
            const d = c && difference(c, x);
            return (
              <tr className="border-t last:font-bold" key={label}>
                <th className="py-3 text-left">{label}</th>
                <td>{number(x)}</td>
                <td>{c ? number(c) : "—"}</td>
                <td className={d ? tone(d) : ""}>{d ? signed(d) : "—"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {total && (
        <p className={issue ? alert : note}>
          {!issue ? (
            tr("Comptes équilibrés", "Accounts balanced", "Contas equilibradas")
          ) : Number(gap) === 0 ? (
            tr(
              "Écarts opposés à justifier sur les deux comptes.",
              "Explain the offsetting differences in both accounts.",
              "Justifique as diferenças opostas nas duas contas.",
            )
          ) : (
            <>
              {Number(gap) < 0 ? tr("Manquant", "Shortage", "Falta") : tr("Excédent", "Surplus", "Excesso")} ·{" "}
              <strong>
                {signed(gap)} {symbol}
              </strong>
            </>
          )}
        </p>
      )}
    </div>
  );
}
function Check({ label, value, set }: { label: string; value: boolean; set: (v: boolean) => void }) {
  return (
    <label className="flex min-h-11 items-center gap-3 text-sm">
      <input
        type="checkbox"
        className="h-5 w-5 shrink-0 accent-primary"
        checked={value}
        onChange={(e) => set(e.target.checked)}
      />
      {label}
    </label>
  );
}
function Count({ view, send, pending, site }: { site: number } & Props) {
  const { live, events, day } = view;
  const { tr, symbol, money } = useCashLabels(live.currency);
  const { user } = useAuth();
  const key = ["xp-count", site, user?.id, day, events[0].revision].join("/");
  const [initial] = useState(() => {
    try {
      return JSON.parse(sessionStorage.getItem(key) || "null");
    } catch {
      return null;
    }
  });
  const [cash, setCash] = useState<string>(initial?.cash ?? "");
  const [mobile, setMobile] = useState<string>(initial?.mobile ?? (needsMobile(live) ? "" : "0"));
  const [reference, setRef] = useState<string>(initial?.reference ?? "");
  const [reason, setReason] = useState<string>(initial?.reason ?? "");
  const [agreed, setAgreed] = useState(false);
  const [saved, setSaved] = useState("");
  const [byBill, setMethod] = useState<boolean>(initial?.byBill ?? false);
  const [qty, setQty] = useState<string[]>(initial?.qty ?? denominations.map(() => ""));
  const [stamp, setStamp] = useState(initial?.stamp ?? live.stamp);
  const bills = qty.map(Number);
  const c = byBill ? String(billTotal(bills)) : cleanTreasuryMoney(cash);
  const m = cleanTreasuryMoney(mobile);
  const validC = amount.safeParse(c).success,
    validM = amount.safeParse(m).success;
  const needsNote =
    !["open", "returned"].includes(events[0].status) ||
    (validC && Number(difference(c, live.cash.expected)) !== 0) ||
    (validM && Number(difference(m, live.mobile.expected)) !== 0);
  const mustRef = needsMobile(live) || Number(m) > 0;
  const ready =
    validC &&
    validM &&
    (!mustRef || reference.trim().length >= 3) &&
    (!needsNote || reason.trim().length >= 3) &&
    agreed &&
    stamp === live.stamp;
  function save() {
    try {
      sessionStorage.setItem(key, JSON.stringify({ cash, mobile, reference, qty, reason, byBill, stamp }));
      setSaved(
        tr(
          "Brouillon conservé dans cet onglet.",
          "Draft saved in this tab.",
          "Rascunho guardado neste separador.",
        ),
      );
    } catch {
      setSaved(tr("Enregistrement impossible", "Save failed", "Erro ao guardar"));
    }
  }
  return (
    <form
      className={grid}
      onChange={() => {
        setSaved("");
        setAgreed(false);
      }}
      onSubmit={(e) => {
        e.preventDefault();
        if (!ready || pending) return;
        send({
          action: "submit",
          cash: c,
          mobile: m,
          note: reason,
          reference,
          bills: byBill ? bills : undefined,
          confirmed: true,
        });
      }}
    >
      <div className="min-w-0 space-y-4">
        {view.supervisor && (
          <p className={note}>
            {tr(
              "Après votre envoi, une autre personne habilitée devra valider.",
              "A different reviewer must approve your count.",
              "Outra pessoa deverá validar a sua contagem.",
            )}
          </p>
        )}
        {events[0].status === "returned" && (
          <div className={alert}>
            {events[0].actor} · {events[0].note}
          </div>
        )}
        <section className={panel}>
          <h4 className={title}>1. {tr("Compter les espèces", "Count cash", "Contar numerário")}</h4>
          <p className={muted}>
            {tr("Attendu", "Expected", "Esperado")} · {money(live.cash.expected)}
          </p>
          {["XAF", "XOF"].includes(live.currency) && (
            <div className="flex flex-wrap gap-2">
              {["Total", tr("Billets et pièces", "Notes and coins", "Notas e moedas")].map((label, i) => (
                <Button
                  key={label}
                  type="button"
                  variant={byBill === !!i ? "default" : "outline"}
                  onClick={() => {
                    setMethod(!!i);
                    setAgreed(false);
                    setSaved("");
                  }}
                >
                  {label}
                </Button>
              ))}
            </div>
          )}
          {byBill ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {denominations.map((d, i) => (
                <label key={d} className="text-sm font-semibold">
                  {money(String(d))}
                  <Input
                    inputMode="numeric"
                    placeholder="0"
                    value={qty[i]}
                    onChange={(e) => {
                      const v = e.target.value;
                      if (/^\d{0,6}$/.test(v)) setQty(qty.map((q, j) => (i === j ? v : q)));
                    }}
                  />
                </label>
              ))}
              <b>Total · {money(c)}</b>
            </div>
          ) : (
            <label className="block text-sm font-semibold">
              {tr("Montant compté", "Cash counted", "Montante contado")} · {symbol}
              <Input
                name="cash"
                inputMode="decimal"
                required
                value={cash}
                onChange={(e) => setCash(e.target.value)}
              />
            </label>
          )}
        </section>
        <section className={panel}>
          <h4 className={title}>
            2. {tr("Vérifier Mobile Money", "Check Mobile Money", "Verificar Mobile Money")}
          </h4>
          <p className={muted}>
            {tr("Attendu", "Expected", "Esperado")} · {money(live.mobile.expected)}
          </p>
          <div className="grid gap-3 text-sm font-semibold sm:grid-cols-2">
            <label>
              {tr("Solde du relevé", "Statement balance", "Saldo do extrato")} · {symbol}
              <Input
                name="mobile"
                required
                inputMode="decimal"
                value={mobile}
                onChange={(e) => setMobile(e.target.value)}
              />
            </label>
            <label>
              {tr("Référence du relevé", "Statement reference", "Referência do extrato")}
              {mustRef ? " *" : ""}
              <Input
                name="reference"
                required={mustRef}
                maxLength={100}
                value={reference}
                onChange={(e) => setRef(e.target.value)}
              />
            </label>
          </div>
        </section>
        <section className={panel}>
          <h4 className={title}>3. {tr("Confirmer le relevé", "Confirm count", "Confirmar contagem")}</h4>
          <label className="block text-sm font-semibold">
            {tr("Justification du relevé", "Explanation", "Justificação")}
            {needsNote ? " *" : ""}
            <Textarea name="note" maxLength={600} value={reason} onChange={(e) => setReason(e.target.value)} />
          </label>
        </section>
      </div>
      <div className={panel}>
        <h4 className={title}>{tr("Rapprochement", "Reconciliation", "Conciliação")}</h4>
        <Comparison live={live} cash={validC ? c : ""} mobile={validM ? m : ""} />
        {((cash && !validC) || (mobile && !validM)) && (
          <p className={alert}>
            {tr("Vérifiez les montants saisis.", "Check the amounts.", "Verifique os valores.")}
          </p>
        )}
        {stamp !== live.stamp && (
          <button
            className={alert}
            type="button"
            onClick={() => {
              setStamp(live.stamp);
              setAgreed(false);
            }}
          >
            {tr(
              "Les mouvements ont changé. Revoir les soldes et recompter.",
              "Movements changed. Review balances and recount.",
              "Movimentos alterados. Reveja e reconte.",
            )}
          </button>
        )}
        <div onChange={(e) => e.stopPropagation()}>
          <Check
            label={tr(
              "J’ai vérifié les espèces et le relevé Mobile Money.",
              "I checked cash and Mobile Money.",
              "Verifiquei o numerário e o extrato Mobile Money.",
            )}
            value={agreed}
            set={setAgreed}
          />
        </div>
        {((needsNote && reason.trim().length < 3) || (mustRef && reference.trim().length < 3)) && (
          <p className={muted}>
            {tr("À compléter", "Required", "A preencher")} ·{" "}
            {[
              needsNote && reason.trim().length < 3 && tr("justification", "explanation", "justificação"),
              mustRef &&
                reference.trim().length < 3 &&
                tr("référence Mobile Money", "Mobile Money reference", "referência Mobile Money"),
            ]
              .filter(Boolean)
              .join(", ")}{" "}
            (3 {tr("caractères minimum", "characters minimum", "caracteres no mínimo")})
          </p>
        )}
        <Button className="min-h-11 w-full whitespace-normal" disabled={!ready || pending}>
          <Send size={16} />
          {tr("Transmettre pour validation", "Submit for review", "Enviar para validação")}
        </Button>
        <Button type="button" className="min-h-11 w-full" variant="outline" onClick={save}>
          {tr("Garder en brouillon", "Save draft", "Guardar rascunho")}
        </Button>
        {saved && (
          <p role="status" className={note}>
            {saved}
          </p>
        )}
        <p className={muted}>
          {tr(
            "Le relevé sera lié au rapport du jour. Aucun solde ne sera modifié.",
            "Linked to the daily report. No balance changes.",
            "Associado ao relatório diário. Os saldos não mudam.",
          )}
        </p>
      </div>
    </form>
  );
}

function Decision({ view, send, pending }: Props) {
  const { tr } = useCashLabels();
  const last = view.events[0];
  const [comment, setComment] = useState("");
  const [checked, set] = useState(false);
  if (!last) return null;
  const resolve = last.status === "anomaly" && view.owner;
  if (!resolve && last.status !== "pending") return null;
  if (!resolve && last.mine)
    return (
      <p className={alert}>
        {tr(
          "Une autre personne habilitée doit contrôler ce relevé.",
          "A different reviewer is required.",
          "Outra pessoa deve validar este registo.",
        )}
      </p>
    );
  const changed = !resolve && view.live.stamp !== last.snapshot.stamp;
  return (
    <section className={panel}>
      <h4 className={title}>
        {resolve ? tr("Régularisation", "Resolution", "Regularização") : tr("Décision", "Decision", "Decisão")}
      </h4>
      {changed && (
        <p className={alert}>
          {tr(
            "Mouvements modifiés après transmission. Demandez un nouveau comptage.",
            "Movements changed. Request a recount.",
            "Movimentos alterados. Solicite uma recontagem.",
          )}
        </p>
      )}
      <label className="block text-sm font-semibold">
        {resolve
          ? tr(
              "Référence du justificatif vérifié",
              "Verified document reference",
              "Referência do comprovativo verificado",
            )
          : tr("Commentaire de contrôle", "Review comment", "Comentário de controlo")}
        <Textarea
          name="comment"
          maxLength={600}
          value={comment}
          onChange={(e) => {
            setComment(e.target.value);
            set(false);
          }}
        />
      </label>
      {!changed && (
        <Check
          value={checked}
          set={set}
          label={
            resolve
              ? tr(
                  "J’ai vérifié la correction. Aucun mouvement ne sera créé.",
                  "I verified the correction. No posting will be created.",
                  "Verifiquei a correção. Nenhum movimento será criado.",
                )
              : hasGap(last)
                ? tr(
                    "Justification vérifiée. L’écart restera à régulariser.",
                    "Checked. The discrepancy will remain open.",
                    "Verificado. A diferença ficará em aberto.",
                  )
                : tr("J’ai vérifié les deux soldes.", "I verified both balances.", "Verifiquei os dois saldos.")
          }
        />
      )}
      {!resolve && (
        <p className={muted}>
          {tr(
            "Un commentaire est requis pour demander une correction ou accepter un écart.",
            "Comment to request a recount or accept a difference.",
            "Comente para pedir uma recontagem ou aceitar uma diferença.",
          )}
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        {resolve ? (
          <Button
            disabled={!checked || pending || comment.trim().length < 4}
            className="h-auto min-h-11 whitespace-normal"
            onClick={() => send({ action: "resolve", note: comment, confirmed: true })}
          >
            {tr("Confirmer la régularisation", "Confirm resolution", "Confirmar regularização")}
          </Button>
        ) : (
          <>
            <Button
              variant="outline"
              className="h-auto min-h-11 whitespace-normal"
              disabled={pending || comment.trim().length < 3}
              onClick={() => send({ action: "return", note: comment })}
            >
              {tr("Demander une correction", "Request a recount", "Pedir correção")}
            </Button>
            {!changed && (
              <Button
                className="min-h-11"
                disabled={pending || !checked || (hasGap(last) && comment.trim().length < 3)}
                onClick={() => send({ action: "approve", note: comment, confirmed: true })}
              >
                {tr("Valider le relevé", "Approve count", "Validar contagem")}
              </Button>
            )}
          </>
        )}
      </div>
    </section>
  );
}

function Timeline({ events }: { events: CashEvent[] }) {
  const { tr, status, locale, money } = useCashLabels(events[0].currency);
  return (
    <div className="space-y-3">
      {events.map((e) => (
        <div key={e.revision} className="space-y-1 border-l-2 border-primary/40 pl-3 text-sm">
          <strong>
            {status[e.status]} · {e.actor}
          </strong>
          <p className={muted}>
            {new Date(e.at).toLocaleString(locale, { timeZone: e.snapshot.zone })} · {e.snapshot.zone}
          </p>
          {e.note && <p className="whitespace-pre-wrap">{e.note}</p>}
          {e.action === "submit" && e.counted && (
            <details>
              <summary className="cursor-pointer text-primary">
                {tr("Comptage", "Count", "Contagem")} · {money(e.counted.cash)} + {money(e.counted.mobile)}
              </summary>
              <Comparison live={e.snapshot} cash={e.counted.cash} mobile={e.counted.mobile} />
              {e.counted.reference && <p>Mobile Money · {e.counted.reference}</p>}
              {e.counted.bills?.map((n, i) =>
                n > 0 ? (
                  <span key={i} className="mr-3 inline-block">
                    {n} × {money(String(denominations[i]))}
                  </span>
                ) : null,
              )}
            </details>
          )}
        </div>
      ))}
    </div>
  );
}

function Journal({
  rows,
  select,
  day,
  children,
  review,
  currency,
}: {
  rows: CashSummary[];
  select: (day: string) => void;
  day: string;
  children: ReactNode;
  review: boolean;
  currency: string;
}) {
  const { tr, status, money, date, signed, symbol } = useCashLabels(currency);
  const [period, setPeriod] = useState(""),
    [person, setPerson] = useState(""),
    [filter, setFilter] = useState("");
  const shown = review
    ? rows.filter((r) => r.status === "pending")
    : rows.filter(
        (r) =>
          (!period || r.day.startsWith(period)) &&
          (!person || r.counter === person) &&
          (!filter || (filter === "gap" ? hasGap(r) : r.status === filter)),
      );
  const gaps = shown.flatMap((r) => [r.cashGap, r.mobileGap]).filter((v): v is string => !!v);
  const missing = sum(...gaps.filter((v) => Number(v) < 0)),
    extra = sum(...gaps.filter((v) => Number(v) > 0));
  const input = "min-h-11 min-w-0 rounded-xl border bg-card px-3 text-sm";
  const badge = tr("Avec écart", "With differences", "Com diferenças");
  return (
    <div className={review ? "grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]" : "space-y-4"}>
      {!review && (
        <>
          <div className="grid gap-2 sm:grid-cols-3">
            <select
              className={input}
              aria-label={tr("Période", "Period", "Período")}
              value={period}
              onChange={(e) => setPeriod(e.target.value)}
            >
              <option value="">{tr("Toutes les périodes", "All months", "Todos os meses")}</option>
              {[...new Set(rows.map((r) => r.day.slice(0, 7)))].map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
            <select
              className={input}
              aria-label={tr("Auteur", "Author", "Autor")}
              value={person}
              onChange={(e) => setPerson(e.target.value)}
            >
              <option value="">{tr("Tous les auteurs", "All counters", "Todos os autores")}</option>
              {[...new Set(rows.map((r) => r.counter))].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
            <select
              className={input}
              aria-label={tr("État", "Status", "Estado")}
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            >
              <option value="">{tr("Tous les états", "All statuses", "Todos os estados")}</option>
              <option value="gap">{badge}</option>
              {cashStatuses.map((x) => (
                <option key={x} value={x}>
                  {status[x]}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            <div className="col-span-2 grid sm:col-span-1">
              <Metric
                primary
                label={badge}
                value={shown.filter(hasGap).length + " / " + shown.length}
                sub={tr("Sur la sélection", "Selected records", "Na seleção")}
              />
            </div>
            <Metric
              label={tr("Manquants", "Shortages", "Faltas")}
              value={money(missing.replace("-", ""))}
              sub={tr("Au comptage", "At count", "Na contagem")}
            />
            <Metric
              label={tr("Excédents", "Surpluses", "Excessos")}
              value={money(extra)}
              sub={tr("Au comptage", "At count", "Na contagem")}
            />
          </div>
        </>
      )}
      <div className={panel + " self-start"}>
        <div className="flex flex-wrap justify-between">
          <h4 className={title}>
            {review
              ? tr("À examiner", "To review", "Para rever")
              : tr("Journal des clôtures", "Closing log", "Registo de fechos")}
          </h4>
          <span>{shown.length}</span>
        </div>
        {!shown.length && <p className={muted}>{tr("Aucun relevé", "No records", "Sem registos")}</p>}
        {shown.map((r) => (
          <div key={r.day} className="border-t pt-2">
            <button
              className={
                "flex w-full flex-wrap items-center justify-between gap-2 rounded-xl p-2 text-left text-sm hover:bg-muted " +
                (r.day === day ? "bg-primary/5 ring-1 ring-primary" : "")
              }
              onClick={() => select(day === r.day && !review ? "" : r.day)}
              aria-expanded={r.day === day}
            >
              <span>
                <b>{date(r.day)}</b>
                <span className="block">{r.counter}</span>
              </span>
              {!review && r.cash && r.mobile && (
                <span>
                  <span className={muted}>{tr("Relevé", "Count", "Contagem")}</span>
                  <br />
                  {money(sum(r.cash, r.mobile))}
                </span>
              )}
              {r.cashGap && r.mobileGap && (
                <span className="text-xs">
                  <span className={tone(r.cashGap)}>
                    {tr("Espèces", "Cash", "Numerário")} {signed(r.cashGap)}
                  </span>{" "}
                  ·{" "}
                  <span className={tone(r.mobileGap)}>
                    Mobile {signed(r.mobileGap)} {symbol}
                  </span>
                </span>
              )}
              <Status record={r} />
            </button>
            {!review && r.day === day && <div className="mt-4">{children}</div>}
          </div>
        ))}
      </div>
      {review && !!shown.length && children}
    </div>
  );
}

function Point({ live }: { live: CashSnapshot }) {
  const { tr, accounts: labels, money } = useCashLabels(live.currency);
  return (
    <section className={panel}>
      <h4 className={title}>{tr("Point de caisse", "Cash breakdown", "Resumo de caixa")}</h4>
      {accounts.map((k) => (
        <details key={k} open={k === "cash"}>
          <summary className="cursor-pointer rounded-lg bg-muted/50 p-2 text-sm font-semibold">
            {labels[k]} · {money(live[k].expected)}
          </summary>
          {(
            [
              ["opening", tr("Ouverture", "Opening", "Abertura")],
              ["incoming", tr("Entrées", "In", "Entradas")],
              ["outgoing", tr("Sorties", "Out", "Saídas")],
              ["expected", tr("Attendu", "Expected", "Esperado")],
            ] as const
          ).map(([item, label]) => (
            <div
              key={item}
              className="flex flex-wrap justify-between gap-1 py-2 text-sm last:border-t last:font-bold"
            >
              {label}
              <span
                className={item === "outgoing" ? "text-red-600" : item === "incoming" ? "text-emerald-700" : ""}
              >
                {money(live[k][item])}
              </span>
            </div>
          ))}
        </details>
      ))}
    </section>
  );
}

function Day({ live }: { live: CashSnapshot }) {
  const { tr, money, accounts: labels, labels: types } = useCashLabels(live.currency);
  const [filter, setFilter] = useState("");
  const rows = live.movements.filter((r) => !filter || filter === r.credit || filter === r.debit);
  const receipts = sum(...live.movements.filter((r) => r.kind === "receipt").map((r) => r.amount));
  return (
    <>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-4">
        <div className="col-span-2 grid sm:col-span-1">
          <Metric
            primary
            icon={<Wallet size={18} />}
            label={tr("Espèces attendues", "Expected cash", "Numerário esperado")}
            value={money(live.cash.expected)}
            sub={tr("Fonds initial", "Opening float", "Fundo inicial") + " · " + money(live.cash.opening)}
          />
        </div>
        <Metric
          icon={<Smartphone size={18} />}
          label="Mobile Money"
          value={money(live.mobile.expected)}
          sub={tr("Solde initial", "Opening", "Saldo inicial") + " · " + money(live.mobile.opening)}
        />
        <Metric
          icon={<ArrowDownLeft size={18} />}
          label={types.receipt}
          value={money(receipts)}
          sub={labels.cash + " + Mobile"}
        />
      </div>
      <div className={grid}>
        <section className={panel}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className={title}>{tr("Mouvements du jour", "Daily movements", "Movimentos do dia")}</h4>
            <div className="flex flex-wrap gap-1">
              {["", "cash", "mobile"].map((k, i) => (
                <Button
                  size="sm"
                  key={k}
                  variant={filter === k ? "default" : "ghost"}
                  onClick={() => setFilter(k)}
                >
                  {[tr("Tous", "All", "Todos"), labels.cash, "Mobile"][i]}
                </Button>
              ))}
            </div>
          </div>
          {rows.length === 0 && (
            <p className={muted}>
              {tr("Aucun mouvement attribué", "No allocated movements", "Sem movimentos atribuídos")}
            </p>
          )}
          {rows.map((r, i) => {
            const internal = r.debit && r.credit && r.debit !== "bank" && r.credit !== "bank" && !filter;
            const incoming = filter ? r.credit === filter : !!r.credit && r.credit !== "bank";
            const Icon = r.kind === "transfer" ? ArrowRightLeft : incoming ? ArrowDownLeft : ArrowUpRight;
            return (
              <div key={i} className="flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-sm">
                <div className="flex items-center gap-2">
                  <Icon className="shrink-0 text-primary" size={18} />
                  <div>
                    <b>
                      {types[r.source ?? r.kind]} · {r.count}
                    </b>
                    <p className={muted}>
                      {[r.debit && labels[r.debit], r.credit && labels[r.credit]].filter(Boolean).join(" → ")}
                    </p>
                  </div>
                </div>
                <b className={internal ? "text-primary" : incoming ? "text-emerald-700" : "text-red-600"}>
                  {internal ? "" : incoming ? "+" : "−"}
                  {money(r.amount)}
                </b>
              </div>
            );
          })}
        </section>
        <Point live={live} />
      </div>
    </>
  );
}
export default function CashControl({ site }: { site: number }) {
  const { user, userRole, canAccess, currentSite, switchSite } = useAuth();
  const { tr, date, status } = useCashLabels();
  const history = useCashHistory(site);
  const [, navigate] = useLocation();
  const client = useQueryClient();
  const params = new URLSearchParams(useSearch());
  const start = cashDay.safeParse(params.get("day"));
  const [pane, setPane] = useState<Pane>(start.success ? "history" : "day");
  const [selected, setDay] = useState(start.success ? start.data : "");
  const [message, setMessage] = useState("");
  const rows = history.isError ? [] : (history.data ?? []);
  const queue = rows.filter((r) => r.status === "pending");
  const day =
    pane === "day"
      ? ""
      : pane === "review"
        ? (queue.find((r) => r.day === selected)?.day ?? queue[0]?.day ?? "")
        : selected;
  const endpoint = cashPath(site);
  const allowed = canAccess("cashControl") && !historicalSite(user, site);
  const data = useQuery<CashView | null>({
    queryKey: [endpoint, user?.id, userRole, day],
    enabled: allowed,
    queryFn: async () => (await apiRequest("GET", endpoint + (day ? "?day=" + day : ""))).json(),
    ...financialRefresh,
  });
  const view = data.data;
  const last = view?.events[0];
  const save = useMutation({
    mutationFn: async (input: CashAction) =>
      (await apiRequest("POST", endpoint, input)).json() as Promise<{ status: CashEvent["status"] }>,
    onSuccess: async (result, input) => {
      if (input.action === "submit")
        try {
          sessionStorage.removeItem(["xp-count", site, user?.id, input.day, input.revision].join("/"));
        } catch {}
      await client.invalidateQueries({ queryKey: [endpoint] });
      setMessage(tr("Relevé enregistré", "Record saved", "Registo guardado") + " · " + status[result.status]);
      setDay(input.action === "open" ? "" : input.day);
      setPane(input.action === "open" ? "day" : "history");
    },
    onError: async () => {
      await client.invalidateQueries({ queryKey: [endpoint] });
    },
  });
  if (!allowed) return null;
  function go(tab: Pane, d = "") {
    setDay(d);
    setPane(tab);
    save.reset();
    setMessage("");
  }
  function ledger(path: string) {
    if (currentSite?.id === site) navigate(path);
    else
      switchSite(site, {
        onSuccess: () => navigate(path),
        onError: () => setMessage(tr("Agence indisponible", "Site unavailable", "Agência indisponível")),
      });
  }
  const tabs = [
    ["day", tr("Caisse", "Cash", "Caixa"), tr("Caisse du jour", "Daily cash", "Caixa do dia"), Wallet],
    [
      "count",
      tr("Clôture", "Close", "Fecho"),
      tr("Clôture de caisse", "Close cash register", "Fecho de caixa"),
      ClipboardCheck,
    ],
    [
      "review",
      tr("Validation", "Review", "Validar"),
      tr("Contrôle et validation", "Review and approval", "Controlo e validação"),
      ShieldCheck,
    ],
    [
      "history",
      tr("Historique", "History", "Histórico"),
      tr("Historique et anomalies", "History and discrepancies", "Histórico e anomalias"),
      History,
    ],
  ] as const;
  const supervisor = userRole === "owner" || userRole === "manager";
  const canCount = supervisor || user?.accessProfile?.permissions.cashControl === "write";
  const error = save.error instanceof ApiResponseError ? save.error.code : "";
  const refresh = () => client.invalidateQueries({ queryKey: [endpoint] });
  function content(v: CashView) {
    const { busy, live, events } = v;
    const changed = last && last.snapshot.stamp !== live.stamp;
    const canSubmit =
      !busy &&
      v.write &&
      last &&
      (["open", "returned"].includes(last.status) ||
        (changed && ["approved", "resolved"].includes(last.status)));
    const send = (input: Task) =>
      save.mutate({ ...input, revision: last?.revision ?? 0, day: v.day, stamp: live.stamp });
    const controls = { view: v, send, pending: save.isPending };
    const report = canAccess("dailyReports") && (
      <Link
        className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-primary"
        href={"/pilotage?view=daily&site=" + site + "&day=" + v.day}
      >
        <FileText size={16} />
        {tr("Rapport journalier", "Daily report", "Relatório diário")} ↗
      </Link>
    );
    const unassigned = !!live.unallocated && (
      <div className={alert}>
        {live.unallocated} ·{" "}
        {tr(
          "Mouvements à attribuer depuis l’ouverture de la trésorerie. Transmission bloquée.",
          "Unallocated movements since treasury opening. Submission blocked.",
          "Movimentos por atribuir desde a abertura. Envio bloqueado.",
        )}{" "}
        {v.supervisor && (
          <button
            className="min-h-11 font-bold underline"
            onClick={() => ledger("/pilotage?view=treasury&section=movements&filter=unallocated")}
          >
            {tr("À attribuer", "Assign", "Atribuir")}
          </button>
        )}
      </div>
    );
    const open = !last && !busy && v.write && v.day === v.today && (
      <Button disabled={save.isPending} onClick={() => send({ action: "open" })}>
        {tr("Ouvrir la caisse", "Open register", "Abrir caixa")}
      </Button>
    );
    const edit = canSubmit && (
      <Button className="min-h-11" onClick={() => go("count", v.day)}>
        <ClipboardCheck size={16} />
        {tr("Préparer la clôture", "Prepare closing", "Preparar fecho")}
      </Button>
    );
    const again = changed && last?.counted && (
      <p className={alert}>
        {tr(
          "Les mouvements ont changé depuis le comptage. Le relevé initial est conservé.",
          "Movements changed after counting. The original count is preserved.",
          "Movimentos alterados após a contagem. O original foi preservado.",
        )}
      </p>
    );
    const heading = (
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {date(v.day)} · {live.zone} {last && <Status record={last} />}{" "}
          {busy && tr("Déjà prise en charge", "Handled by another user", "Já em tratamento")}
        </div>
        {open}
        {pane === "day" && edit}
        {last?.mine && v.supervisor && last.status === "pending" && (
          <p className={alert}>
            {tr(
              "Une autre personne habilitée doit valider ce relevé.",
              "Another reviewer is required.",
              "Outra pessoa tem de validar.",
            )}
          </p>
        )}
        {last && !canSubmit && (
          <Button variant="outline" onClick={() => go("history", v.day)}>
            {tr("Voir le relevé", "View record", "Ver registo")}
          </Button>
        )}
      </div>
    );
    if (pane === "day")
      return (
        <>
          {heading}
          {unassigned}
          {again}
          {!!live.cancelled && (
            <p className={alert}>
              {live.cancelled} ·{" "}
              {tr(
                "Paiements de commandes annulées exclus du solde. Vérifiez les remboursements dans le journal.",
                "Cancelled order payments excluded. Check refunds in the ledger.",
                "Pagamentos de pedidos cancelados excluídos. Verifique os reembolsos.",
              )}
            </p>
          )}
          <Day live={live} />
          <div className="flex flex-wrap items-center gap-4 text-sm font-semibold text-primary">
            {events.length > 0 && (
              <span className={muted}>
                {tr("Ouverture", "Opening", "Abertura")} · {events[events.length - 1].actor} ·{" "}
                {new Date(events[events.length - 1].at).toLocaleTimeString([], {
                  timeZone: live.zone,
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </span>
            )}
            {v.supervisor && (
              <button className="min-h-11" onClick={() => ledger("/pilotage?view=treasury&section=movements")}>
                {tr("Tous les mouvements", "All movements", "Todos os movimentos")} ↗
              </button>
            )}
            {canAccess("payments") && (
              <Link href="/payments?view=history">
                {tr("Journal des paiements", "Payment ledger", "Registo de pagamentos")} ↗
              </Link>
            )}
            {report}
          </div>
        </>
      );
    if (pane === "count")
      return (
        <>
          {heading}
          {unassigned}
          {again}
          {canSubmit && !live.unallocated ? (
            <Count key={v.day + "/" + last.revision} site={site} {...controls} />
          ) : (
            !last && !busy && <Point live={live} />
          )}
        </>
      );
    return last ? (
      <div className="min-w-0 space-y-4">
        <div className={panel}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <b>
              {last.counter} · {date(v.day)}
            </b>
            <Status record={last} />
          </div>
          {last.counted && (
            <Comparison live={last.snapshot} cash={last.counted.cash} mobile={last.counted.mobile} />
          )}
          {again}
          {pane === "review" ? (
            <>
              <p className={note}>{last.note || tr("Aucun commentaire", "No comment", "Sem comentário")}</p>
              {last.counted?.reference && <p>Mobile Money · {last.counted.reference}</p>}
            </>
          ) : (
            <Timeline events={events} />
          )}
          <div className="flex flex-wrap gap-3">
            {report}
            {edit}
            {pane === "history" && last.status === "pending" && v.supervisor && (
              <Button onClick={() => go("review", v.day)}>{tr("Examiner", "Review", "Rever")}</Button>
            )}
          </div>
        </div>
        {(pane === "review" || last.status === "anomaly") && (
          <Decision key={v.day + "/" + last.revision} {...controls} />
        )}
      </div>
    ) : null;
  }
  const loading = <div role="status" className="h-28 animate-pulse rounded-xl bg-muted" />;
  const failure = (
    <div role="alert" className={alert}>
      {tr("Relevé indisponible", "Record unavailable", "Registo indisponível")}{" "}
      <button
        className="min-h-11 underline"
        onClick={() => {
          go("day");
          refresh();
        }}
      >
        {tr("Réessayer", "Retry", "Tentar novamente")}
      </button>
    </div>
  );
  const detail = data.isError ? (
    failure
  ) : data.isLoading ? (
    loading
  ) : !view ? (
    <div className={note}>
      {tr(
        "La trésorerie doit être initialisée par un responsable.",
        "A manager must initialize treasury.",
        "Um responsável deve iniciar a tesouraria.",
      )}
      {supervisor && (
        <button className="ml-2 underline" onClick={() => ledger("/pilotage?view=treasury")}>
          {tr("Comptes", "Accounts", "Contas")}
        </button>
      )}
    </div>
  ) : (
    content(view)
  );
  return (
    <div className="space-y-4 break-words tabular-nums [overflow-wrap:anywhere]" data-testid="cash-control">
      <nav className="flex rounded-xl border bg-card p-1 text-xs font-semibold sm:text-sm">
        {tabs.map(([id, label, , Icon]) =>
          (id === "review" && !supervisor) || (id === "count" && !canCount) ? null : (
            <button
              key={id}
              disabled={save.isPending}
              aria-current={pane === id ? "page" : undefined}
              data-testid={"cash-" + id}
              className={
                "flex min-h-12 min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-lg p-1 sm:flex-row sm:gap-2 " +
                (pane === id ? "bg-primary/10 text-primary" : "text-muted-foreground")
              }
              onClick={() => go(id)}
            >
              <Icon size={17} />
              <span>
                {label}
                {id === "review" && !!queue.length ? " · " + queue.length : ""}
              </span>
            </button>
          ),
        )}
      </nav>
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-display text-xl font-bold sm:text-2xl">{tabs.find((t) => t[0] === pane)?.[2]}</h3>
        <Button
          size="icon"
          variant="outline"
          aria-label={tr("Actualiser", "Refresh", "Atualizar")}
          onClick={() => refresh()}
        >
          <RefreshCw className={data.isFetching ? "animate-spin" : ""} size={16} />
        </Button>
      </div>
      {message && (
        <div className={note + " flex items-center gap-2"} role="status">
          <CheckCircle2 size={16} />
          {message}
        </div>
      )}
      {save.isError && (
        <div className={alert} role="alert">
          {error === "CHANGED" || error === "RECOUNT"
            ? tr(
                "Le relevé a changé. Vérifiez les soldes avant de poursuivre.",
                "Record changed. Check balances.",
                "Registo alterado. Verifique os saldos.",
              )
            : tr(
                "Action non confirmée. Actualisez et vérifiez les droits et les montants.",
                "Action not confirmed. Refresh and verify permissions and amounts.",
                "Ação não confirmada. Atualize e verifique permissões e valores.",
              )}
        </div>
      )}
      {pane === "history" || pane === "review" ? (
        history.isError ? (
          failure
        ) : history.isLoading ? (
          loading
        ) : (
          <Journal
            key={pane}
            review={pane === "review"}
            day={day}
            rows={rows}
            select={setDay}
            currency={rows[0]?.currency ?? "XAF"}
          >
            {detail}
          </Journal>
        )
      ) : (
        detail
      )}
    </div>
  );
}

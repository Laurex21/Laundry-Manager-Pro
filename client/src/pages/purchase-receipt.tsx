import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Decimal } from "decimal.js";
import { PackageCheck, Plus, X } from "lucide-react";
import { compatibleUnits, convertStockQuantity, quantityStep, stockBalance, type Unit } from "@shared/inventory-units";
import {
  debt,
  receiptValue,
  reference,
  remaining,
  type Purchase,
  type PurchaseAction,
  type Purchases,
  type Supplier,
} from "@shared/inventory-purchases";
import { treasuryAccounts, type TreasuryAccount, type TreasuryReport } from "@shared/site-treasury";
import { ProductName } from "./inventory-dialog";
import { Amount, Back, NewProduct, Pane } from "./purchase-forms";
import { pollStock, type Item, useInventoryLabels } from "./inventory-model";

type Entry = { productId: number; unit: Unit; quantity: number; extraPrice?: number };
export function Receipt({
  o,
  payOnly,
  data,
  items,
  site,
  vendor,
  save,
  close,
  done,
}: {
  o: Purchase;
  payOnly: boolean;
  data: Purchases;
  items: Item[];
  site: number;
  vendor?: Supplier;
  save: (action: PurchaseAction, next: (id: number) => void) => void;
  close: () => void;
  done: () => void;
}) {
  const { l, money, qty, unit, price, currency, noGroup } = useInventoryLabels();
  const [entries, setEntries] = useState<Entry[]>(() =>
    payOnly
      ? []
      : o.lines
          .filter((r) => remaining(o, r) > 0)
          .map((r) => ({ productId: r.productId, unit: r.unit, quantity: remaining(o, r) })),
  );
  const [review, setReview] = useState(false),
    [fresh, setFresh] = useState(false),
    [selected, setSelected] = useState(0);
  const [paid, setPaid] = useState(payOnly ? debt(o) : 0),
    [account, setAccount] = useState<TreasuryAccount>("cash");
  const book = useQuery<TreasuryReport | null>({
    queryKey: ["/api/reports/treasury/" + site, "purchase", data.treasury],
    enabled: data.treasury,
    ...pollStock,
  });
  const labels = { cash: l("Caisse", "Cash", "Caixa"), bank: l("Banque", "Bank", "Banco"), mobile: "Mobile Money" };
  const available = items.filter(
    (p) => !entries.some((r) => r.productId === p.id) && !o.lines.some((r) => r.productId === p.id),
  );
  const update = (r: Entry, fields: Partial<Entry>) =>
    setEntries(entries.map((row) => (row === r ? { ...row, ...fields } : row)));
  const add = (productId: number, quantity: number, extraPrice: number, u?: Unit) => {
    const p = items.find((p) => p.id === productId);
    setEntries((prev) => [{ productId, quantity, unit: p?.unit ?? u ?? "piece", extraPrice }, ...prev]);
    setSelected(0);
    setFresh(false);
  };
  const rows = entries.map((r) => {
    const p = items.find((x) => x.id === r.productId);
    const ordered = o.lines.find((x) => x.productId === r.productId);
    const q = p ? convertStockQuantity(r.quantity, r.unit, p.unit) : null;
    const limit = ordered ? remaining(o, ordered) : null;
    const c = ordered?.price ?? r.extraPrice ?? 0;
    return {
      r,
      p,
      limit,
      q,
      c,
      valid: q !== null && q >= 0 && (limit === null ? q > 0 && c > 0 : q <= limit),
      line: {
        name: p?.name ?? "",
        unit: p?.unit ?? r.unit,
        quantity: q ?? 0,
        price: c || 0,
        productId: r.productId,
        extra: !ordered,
      },
    };
  });
  const amount = receiptValue(
    o,
    rows.map((row) => row.line),
  );
  const due = new Decimal(debt(o))
    .plus(amount)
    .minus(paid || 0)
    .toNumber();
  const balance = book.data ? Number(book.data.accounts[account].balance) : 0;
  const payable = payOnly ? debt(o) : amount;
  const ready = !data.treasury || (book.isSuccess && (!book.data || book.data.currency === o.currency));
  const invalid =
    rows.some((x) => !x.valid) ||
    (!payOnly && !rows.some((x) => x.q)) ||
    !Number.isFinite(paid) ||
    paid > payable ||
    paid < 0 ||
    (payOnly && paid === 0) ||
    (!!paid && (!ready || (!!book.data && paid > balance)));
  const title =
    (payOnly ? l("Règlement", "Payment", "Pagamento") : l("Réception", "Receipt", "Recebimento")) +
    " · " +
    reference(o.id);
  const payment = { amount: paid, account: book.data ? account : null };
  if (fresh)
    return (
      <NewProduct
        items={items}
        categories={data.categories}
        supplier={vendor}
        context={title}
        receive
        save={save}
        close={() => setFresh(false)}
        added={add}
      />
    );
  return (
    <Pane title={title} extra={<Back onClick={review ? () => setReview(false) : close} />}>
      <form
        className="po-body"
        onSubmit={(e) => {
          e.preventDefault();
          if (invalid) return;
          if (!review) {
            setReview(true);
            document.querySelector('[data-testid="purchases"]')?.scrollIntoView({ block: "start" });
            return;
          }
          const ids = { id: o.id, revision: o.revision };
          save(
            payOnly
              ? { kind: "pay", ...ids, payment }
              : {
                  kind: "receive",
                  ...ids,
                  lines: entries.filter((r) => r.quantity > 0),
                  payment: paid ? payment : undefined,
                },
            done,
          );
        }}
      >
        <div className="po-between">
          <b>{o.supplierName}</b>
          <span className="tag violet">{review ? l("À confirmer", "Review", "Confirmar") : o.dueOn}</span>
        </div>
        {!payOnly && !review && (
          <>
            <div className="po-between">
              <h3>{l("Article imprévu", "Unexpected item", "Item imprevisto")}</h3>
              <button type="button" className="po-soft" onClick={() => setFresh(true)}>
                <Plus size={16} />
                {l("Nouveau produit", "New product", "Novo produto")}
              </button>
            </div>
            {!!available.length && (
              <div className="po-flex">
                <select
                  className="po-grow"
                  aria-label={l("Catalogue", "Catalogue", "Catálogo")}
                  value={selected}
                  onChange={(e) => setSelected(+e.target.value)}
                >
                  <option value={0}>{l("Catalogue", "Catalogue", "Catálogo")}</option>
                  {available.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="po-soft"
                  disabled={!selected}
                  onClick={() => {
                    const p = available.find((x) => x.id === selected);
                    if (p) add(selected, 1, vendor?.rates[selected] ?? +p.unit_cost);
                  }}
                >
                  {l("Ajouter", "Add", "Adicionar")}
                </button>
              </div>
            )}
          </>
        )}
        {rows.map(({ r, p, q, c, limit, valid, line }) =>
          !p ? (
            <p role="alert" key={r.productId}>
              {l("Produit indisponible", "Product unavailable", "Produto indisponível")}
            </p>
          ) : review && !q ? null : (
            <div key={r.productId} className={"po-delivery " + (line.extra ? "po-note" : "")}>
              {line.extra && (
                <div className="po-between">
                  <span className="tag amber">{l("Hors bon", "Extra", "Fora do pedido")}</span>
                  {!review && (
                    <button
                      type="button"
                      aria-label={l("Retirer", "Remove", "Remover") + " " + p.name}
                      onClick={() => setEntries(entries.filter((x) => x !== r))}
                    >
                      <X size={17} />
                    </button>
                  )}
                </div>
              )}
              <ProductName
                p={p}
                sub={
                  (limit === null
                    ? p.category || noGroup
                    : l("Attendu", "Expected", "Esperado") + " · " + qty(p.unit, limit)) +
                  " · " +
                  price(c || 0, p.unit)
                }
              />
              {!review ? (
                <div className="po-grid">
                  <Amount
                    label={l("Quantité reçue", "Received", "Recebido")}
                    step={quantityStep(r.unit, p.unit)}
                    value={r.quantity}
                    change={(quantity) => update(r, { quantity })}
                  />
                  <label>
                    {l("Unité", "Unit", "Unidade")}
                    <select value={r.unit} onChange={(e) => update(r, { unit: e.target.value as Unit })}>
                      {compatibleUnits(p.unit).map((u) => (
                        <option key={u} value={u}>
                          {unit(u, 1)}
                        </option>
                      ))}
                    </select>
                  </label>
                  {line.extra && (
                    <Amount
                      label={l("Prix", "Price", "Preço") + " / " + unit(p.unit, 1)}
                      value={c}
                      min={0.000001}
                      change={(extraPrice) => update(r, { extraPrice })}
                    />
                  )}
                </div>
              ) : (
                <b>
                  {qty(r.unit, r.quantity)} · {money(receiptValue(o, [line]))}
                </b>
              )}
              {valid && q !== null ? (
                <small>
                  Stock · {qty(p.unit, +p.current_quantity)} → {qty(p.unit, stockBalance(p.current_quantity, q))}
                </small>
              ) : (
                <small role="alert">
                  {l("Vérifiez la quantité et le prix.", "Check quantity and price.", "Verifique quantidade e preço.")}
                </small>
              )}
            </div>
          ),
        )}
        <div className="po-total">
          {payOnly
            ? l("Reste dû", "Balance due", "Saldo devido")
            : l("Valeur reçue", "Received value", "Valor recebido")}
          <strong>{money(payable)}</strong>
        </div>
        {data.owner && !review && (
          <>
            <div className="po-grid">
              <Amount
                label={l("Versement", "Payment", "Pagamento") + " (" + currency.trim() + ")"}
                min={payOnly ? 0.01 : 0}
                step={0.01}
                max={payable}
                value={paid}
                change={setPaid}
              />
              {book.data && (
                <label>
                  {l("Compte débité", "Account", "Conta")}
                  <select value={account} onChange={(e) => setAccount(e.target.value as TreasuryAccount)}>
                    {treasuryAccounts.map((a) => (
                      <option key={a} value={a}>
                        {labels[a]}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
            {!ready ? (
              <small role="alert">
                {l(
                  "Vérifiez la trésorerie et sa devise avant de régler.",
                  "Check treasury and currency before paying.",
                  "Confira tesouraria e moeda antes de pagar.",
                )}
              </small>
            ) : !book.data ? (
              <small>
                {l(
                  "Versement enregistré en Dépenses uniquement, sans compte de trésorerie actif.",
                  "Expense only, no active treasury account.",
                  "Somente despesa, sem conta de tesouraria ativa.",
                )}
              </small>
            ) : null}
          </>
        )}
        {!!paid && (
          <div className="po-between">
            <span>{book.data ? labels[account] : l("Dépenses", "Expenses", "Despesas")}</span>
            <b>− {money(paid)}</b>
          </div>
        )}
        {!!paid && book.data && (
          <p className="po-note">
            {money(balance)} → {money(balance - paid)}
          </p>
        )}
        <div className="po-between">
          {l("Solde fournisseur sur ce bon", "Balance on order", "Saldo do pedido")}
          <b>{money(due)}</b>
        </div>
        {invalid && (
          <p role="alert">
            {l(
              "Vérifiez les quantités, le versement et le solde disponible.",
              "Check quantities, payment and funds.",
              "Confira quantidades, pagamento e saldo.",
            )}
          </p>
        )}
        <button className="mainAction" disabled={invalid}>
          <PackageCheck size={18} />
          {review
            ? payOnly
              ? l("Enregistrer le paiement", "Record payment", "Registrar pagamento")
              : l("Confirmer la réception", "Confirm receipt", "Confirmar recebimento")
            : l("Vérifier", "Review", "Revisar")}
        </button>
      </form>
    </Pane>
  );
}

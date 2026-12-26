import { UnitApproval, UnitAudit } from "./inventory-unit-approval";
import { compatibleUnits, convertStockQuantity, quantityStep, stockBalance, type Unit } from "@shared/inventory-units";
import { useState, type ReactNode, type FormEvent } from "react";
import {
  ArrowRight,
  Boxes,
  FlaskConical,
  History,
  Package,
  Pencil,
  Plus,
  Power,
  ShoppingBag,
  Droplets,
} from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import {
  condition,
  units,
  type Text,
  type Item,
  type Product,
  type Panel,
  type Kind,
  type Change,
  type Cycle,
} from "./inventory-model";

export function ProductName({ p, sub, name }: { p?: Product; sub?: string; name?: string }) {
  const Icon =
    p?.unit === "piece"
      ? ShoppingBag
      : p?.unit === "l"
        ? Droplets
        : p?.unit === "ml"
          ? FlaskConical
          : p?.unit === "kg"
            ? Package
            : Boxes;
  return (
    <span className="product">
      <span className={"pic " + ["violet", "blue", "teal", "amber"][(p?.id ?? 0) % 4]}>
        <Icon size={23} />
      </span>
      <span>
        <b>{name || p?.name}</b>
        {sub && <small>{sub}</small>}
      </span>
    </span>
  );
}
export function StockState({ p, text }: { p: Item; text: Text }) {
  const key = condition(p);
  return <span className={"tag " + key}>{text.states[key]}</span>;
}
type Props = {
  text: Text;
  panel: Panel;
  open: (p: Panel | null) => void;
  items: Item[];
  active: Item[];
  writable: Item[];
  permission: (id: number, manage?: boolean) => boolean;
  create: boolean;
  ownerSite?: number | null;
  history: (id: number) => void;
  displayName: (p: Product) => string;
  categories: string[];
  lead: number;
  cover: number;
  setLead: (n: number) => void;
  setCover: (n: number) => void;
  machines: boolean;
  cycles: Cycle[];
  planError: boolean;
  cycleError: boolean;
  retryCycles: () => void;
  retryPlan: () => void;
  pending: boolean;
  save: (c: Change) => void;
  error: string;
};
function pairs(rows: [string, ReactNode][]) {
  return rows.map(([name, value]) => (
    <div key={name} className="pair">
      <span>{name}</span>
      <b>{value}</b>
    </div>
  ));
}
const numeric = { type: "number", step: 0.000001, max: 99999999.999999, min: 0, required: true } as const;

export function InventoryDialog(props: Props) {
  const { text, panel, open, permission, displayName, pending, save, items, active, writable } = props;
  const { l, t, money, days, qty, cycleName, kinds } = text;
  const p = "id" in panel ? items.find((x) => x.id === panel.id) : undefined;
  const [id, setId] = useState(p?.id || 0);
  const target = writable.find((x) => x.id === id);
  const [type, setType] = useState<Kind>(
    (p ? permission(p.site_id, true) : writable.some((x) => permission(x.site_id, true))) ? "receipt" : "consumption",
  );
  const [amount, setAmount] = useState(""),
    [note, setNote] = useState("");
  const manage = target ? permission(target.site_id, true) : writable.some((x) => permission(x.site_id, true));
  const reason = type === "adjustment" || type === "loss";
  const [selectedUnit, setSelectedUnit] = useState<Unit | null>(null);
  const base = target?.unit ?? "ml";
  const inputUnit = selectedUnit ?? base;
  const step = quantityStep(inputUnit, base);
  const maxInput = step === 1 ? 99999999 : step === 0.001 ? 99999999.999 : numeric.max;
  const converted = convertStockQuantity(+amount, inputUnit, base);
  const delta = converted === null ? 0 : type === "consumption" || type === "loss" ? -Math.abs(converted) : converted;
  const after = target ? stockBalance(target.current_quantity, delta) : 0;
  const [category, setCategory] = useState(p?.category ?? "");
  const [name, setName] = useState(p?.name ?? "");
  const [unit, setUnit] = useState(p?.unit ?? "ml");
  const canChange = p && permission(p.site_id, true);
  const button = (label: string, disabled = false) => (
    <button type="submit" className="mainAction" disabled={pending || disabled}>
      {pending ? t("loading") : label}
    </button>
  );
  const cancel = (
    <button type="button" disabled={pending} onClick={() => open(null)}>
      {t("cancel")}
    </button>
  );
  const invalid = converted === null || after < 0 || after >= 1e8 || (type !== "adjustment" && +amount < 0);
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending) return;
    const fields = new FormData(e.currentTarget);
    if (
      panel.type === "move" &&
      target &&
      target.is_active &&
      amount &&
      delta !== 0 &&
      !invalid &&
      (manage || type === "consumption") &&
      (!reason || note.trim().length >= 8)
    ) {
      save({
        path: "/products/" + id + "/movements",
        data: {
          movementType: type,
          quantity: Number(amount),
          unit: inputUnit,
          notes: note.trim(),
          productionCycleId: props.machines && fields.get("cycle") ? Number(fields.get("cycle")) : null,
        },
        success: t("inventory_movement_saved"),
      });
    } else if (panel.type === "edit" && (panel.id ? canChange : props.create) && name.trim().length >= 2) {
      save({
        path: p ? "/products/" + p.id : "/products",
        method: p ? "PATCH" : "POST",
        data: {
          name: name.trim(),
          category: category.trim() || null,
          unit,
          unitCost: Number(fields.get("cost")),
          reorderLevel: Number(fields.get("threshold")),
          ...(!p ? { currentQuantity: Number(fields.get("initial")) } : {}),
        },
        success: p ? t("inventory_product_updated") : t("inventory_product_created"),
      });
    } else if (panel.type === "status" && p && canChange) {
      save({
        path: "/products/" + p.id + "/status",
        data: { isActive: !p.is_active },
        success: t("inventory_product_updated"),
      });
    }
  }
  function render(title: string, children: ReactNode) {
    return (
      <Dialog
        open
        onOpenChange={(o) => {
          if (!o && !pending) open(null);
        }}
      >
        <DialogContent className="stock-modal" aria-describedby={undefined}>
          <DialogTitle>{title}</DialogTitle>
          <form onSubmit={submit}>
            {children}
            {props.error && (
              <p className="negative" role="alert">
                {props.error}
              </p>
            )}
          </form>
        </DialogContent>
      </Dialog>
    );
  }
  if (panel.type === "correct") {
    const m = panel.event;
    const product = items.find((x) => x.id === m.productId && x.site_id === m.siteId);
    if (!product || !m.unknownUnit || m.correction || props.ownerSite !== m.siteId || !permission(m.siteId, true))
      return render(text.checkUnit, cancel);
    return (
      <UnitApproval
        key={product.current_quantity}
        event={m}
        product={product}
        text={text}
        pending={pending}
        save={save}
        error={props.error}
        close={() => open(null)}
      />
    );
  }
  if (panel.type === "event") {
    const m = panel.event,
      product = items.find((x) => x.id === m.productId);
    return render(
      kinds[m.movementType],
      <>
        <ProductName p={product} name={product ? displayName(product) : m.productName} sub={text.date(m.createdAt)} />
        {m.unknownUnit && (
          <div className="notice amber">
            <b>{text.checkUnit}</b>
            <small>{l(
              "L’unité d’origine n’a pas été enregistrée. Vérifiez la note et le coût historique avant toute correction.",
              "The original unit was not recorded. Check the note and historical cost before making corrections.",
              "A unidade original não foi registrada. Confira a nota e o custo histórico antes de corrigir.",
            )}</small>
          </div>
        )}
        {m.inputUnit && m.inputQuantity && m.inputUnit !== m.unit && pairs([
          [l("Quantité saisie", "Entered quantity", "Quantidade informada"), qty(m.inputUnit, +m.inputQuantity)],
        ])}
        {pairs([
          [t("quantity"), m.unknownUnit ? text.number(+m.quantity) : qty(m.unit, +m.quantity)],
          [t("inventory_unit_cost"), m.unknownUnit ? text.number(+m.unitCost) + " " + text.currency : text.price(+m.unitCost, m.unit)],
          [l("Valeur", "Value", "Valor"), text.value(+m.quantity, m.unitCost)],
          [t("production_cycle"), [cycleName(m.productionCycleId), m.machineName].filter(Boolean).join(" · ")],
          [l("Enregistré par", "Recorded by", "Registrado por"), m.authorName || "—"],
          [t("notes"), m.notes || "—"],
        ])}
        {m.correction && <UnitAudit event={m} text={text} />}
        {product && m.unknownUnit && !m.correction && permission(m.siteId, true) && (
          props.ownerSite === m.siteId ? (
            <button type="button" className="mainAction" onClick={() => open({ type: "correct", event: m })}>
              {l("Régulariser l’unité", "Confirm unit", "Regularizar unidade")}
            </button>
          ) : props.ownerSite === null && (
            <small>{l("Sélectionnez cette agence pour régulariser l’unité.", "Select this branch to confirm the unit.", "Selecione esta agência para regularizar a unidade.")}</small>
          )
        )}
        {product && (
          <button type="button" onClick={() => open({ type: "product", id: product.id })}>
            {t("product")}
            <ArrowRight size={16} />
          </button>
        )}
      </>,
    );
  }
  if (panel.type === "plan") {
    const daysField = (key: string, value: number, min: number, set: (v: number) => void) => (
      <label>
        {t(key)}
        <input
          type="number"
          inputMode="numeric"
          min={min}
          max={365}
          defaultValue={value}
          onChange={(e) => {
            if (e.target.value && e.target.validity.valid) set(+e.target.value);
          }}
          onBlur={(e) => {
            e.target.value = String(value);
          }}
        />
      </label>
    );
    return render(
      t("stock_planning"),
      <>
        <p>{t("stock_planning_note")}</p>
        <div className="cols">
          {daysField("stock_lead_days", props.lead, 0, props.setLead)}
          {daysField("stock_cover_days", props.cover, 1, props.setCover)}
        </div>
        {props.planError && (
          <button type="button" onClick={() => props.retryPlan()}>
            {t("decision_retry")}
          </button>
        )}
        {active.length === 0 && <p>{t("stock_no_products")}</p>}
        {[...active]
          .sort((a, b) => Number(b.urgent) - Number(a.urgent))
          .map((x) => (
            <section className="planRow" key={x.id}>
              <ProductName p={x} name={displayName(x)} sub={qty(x.unit, +x.current_quantity)} />
              {pairs([
                [t("stock_days_remaining"), days(x)],
                [t("stock_suggested_quantity"), x.buy === null ? t("insufficient_data") : qty(x.unit, x.buy)],
                [
                  l("Budget estimé", "Estimated cost", "Custo estimado"),
                  x.buy === null ? "—" : money(x.buy * +x.unit_cost),
                ],
              ])}
              {x.unknownConsumptionUnit && <small className="amber">{l(
                "Prévision suspendue. Une consommation des 30 derniers jours n’a pas d’unité confirmée.",
                "Forecast unavailable. A consumption in the past 30 days has no confirmed unit.",
                "Previsão suspensa. Há consumo sem unidade confirmada nos últimos 30 dias.",
              )}</small>}
              {x.pending > 0 && <small>{l("Déjà commandé","On order","Já encomendado")} · {qty(x.unit,x.pending)}</small>}
              {x.days !== null && x.days <= props.lead && (x.buy ?? 0) > 0 && <small className="amber">{t("stock_order_now")}</small>}
            </section>
          ))}
      </>,
    );
  }
  if (panel.type === "move") {
    const canSave =
      !!target && !!+amount && !invalid && (!reason || note.trim().length >= 8) && (manage || type === "consumption");
    return render(
      t("inventory_record_movement"),
      <>
        <label>
          {t("product")}
          <select
            required
            value={id || ""}
            onChange={(e) => {
              const next = +e.target.value;
              setId(next);
              setSelectedUnit(null);
              setAmount("");
              const x = writable.find((x) => x.id === next);
              if (x && !permission(x.site_id, true)) setType("consumption");
            }}
          >
            <option value="" disabled>
              {t("select")}
            </option>
            {writable.map((x) => (
              <option value={x.id} key={x.id}>
                {displayName(x)} · {qty(x.unit, +x.current_quantity)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t("movement_type")}
          <select
            value={type}
            onChange={(e) => {
              setType(e.target.value as Kind);
              setAmount("");
            }}
          >
            {Object.entries(kinds)
              .filter(([k]) => manage || k === "consumption")
              .map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
          </select>
        </label>
        <div className="cols">
          <label>
            {t("quantity")}
            <input
              {...numeric}
              disabled={!target}
              min={type === "adjustment" ? -maxInput : step}
              step={step}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </label>
          <label>
            {l("Unité de saisie", "Input unit", "Unidade de entrada")}
            <select
              name="unit"
              value={target ? inputUnit : ""}
              disabled={!target || base === "piece"}
              onChange={(e) => setSelectedUnit(e.target.value as Unit)}
            >
              {!target && <option value="">—</option>}
              {target && compatibleUnits(base).map((u) => (
                <option key={u} value={u}>{text.unit(u, 1)}</option>
              ))}
            </select>
          </label>
        </div>
        {type === "adjustment" && (
          <small>
            {l(
              "Indiquez l’écart signé, par exemple −2 ou 3.",
              "Enter the signed difference, e.g. −2 or 3.",
              "Indique a diferença com sinal, por exemplo −2 ou 3.",
            )}
          </small>
        )}
        {target && (
          <div aria-live="polite" className={"notice stock-preview " + (invalid ? "negative" : "")}>
            <small>{l("Coût unitaire", "Unit cost", "Custo unitário")} · {text.price(+target.unit_cost, base)}</small>
            {converted === null ? (
              <b>{l("Quantité hors limite ou trop précise.", "Quantity out of range or too precise.", "Quantidade fora do limite ou precisa demais.")}</b>
            ) : (
              <>
                {amount && inputUnit !== base && (
                  <strong>{qty(inputUnit, +amount)} = {qty(base, converted)}</strong>
                )}
                <div>{qty(base, +target.current_quantity)} <ArrowRight size={17} /> <b>{qty(base, after)}</b></div>
                {!!delta && !invalid && <small>{l("Valeur du mouvement", "Movement value", "Valor da movimentação")} · {text.value(delta, target.unit_cost)}</small>}
                {after < 0 && l("Stock insuffisant", "Insufficient stock", "Estoque insuficiente")}
                {after >= 1e8 && l("Limite de stock dépassée", "Stock limit exceeded", "Limite de estoque excedido")}
              </>
            )}
          </div>
        )}
        {props.machines && (
          <label>
            {t("production_cycle_optional")}
            <select key={id} name="cycle" disabled={!target} defaultValue="">
              <option value="">{t("none")}</option>
              {props.cycles
                .filter((c) => c.siteId === target?.site_id)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    #{c.id} · {c.machineName} · {t(c.stage, c.stage)}
                  </option>
                ))}
            </select>
          </label>
        )}
        {props.machines && props.cycleError && (
          <button type="button" onClick={() => props.retryCycles()}>
            {t("production_cycle")} · {t("decision_retry")}
          </button>
        )}
        <label>
          {reason
            ? l(
                "Motif obligatoire · 8 caractères minimum",
                "Reason required · at least 8 characters",
                "Motivo obrigatório · mínimo de 8 caracteres",
              )
            : t("notes")}
          <textarea
            maxLength={1000}
            rows={2}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            required={reason}
          />
        </label>
        <div className="actions">
          {cancel}
          {button(t("save"), !canSave)}
        </div>
      </>,
    );
  }
  if (panel.type === "edit" && (panel.id ? canChange : props.create)) {
    const unitsList = units.map((u) => (
      <option key={u} value={u}>
        {text.unit(u, 1)}
      </option>
    ));
    return render(
      t(p ? "inventory_edit_product" : "inventory_add_product"),
      <>
        <label>
          {t("name")}
          <input minLength={2} maxLength={255} required value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label>
          {text.category} · {l("facultatif", "optional", "opcional")}
          <input
            list="stock-categories"
            maxLength={80}
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          />
          <datalist id="stock-categories">
            {props.categories.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </label>
        <div className="cols">
          <label>
            {t("unit")}
            <select value={unit} disabled={!!p} onChange={(e) => setUnit(e.target.value as typeof unit)}>
              {unitsList}
            </select>
          </label>
          {!p && (
            <label>
              {t("inventory_initial_quantity")} ({text.unit(unit, 1)})
              <input {...numeric} step={unit === "piece" ? 1 : numeric.step} name="initial" defaultValue="0" />
            </label>
          )}
          <label>
            {t("inventory_reorder_level")} ({text.unit(unit, 1)})
            <input {...numeric} name="threshold" defaultValue={Number(p?.reorder_level || 0)} />
          </label>
          <label>
            {t("inventory_unit_cost")} ({text.currency}/{text.unit(unit, 1)})
            <input {...numeric} name="cost" defaultValue={Number(p?.unit_cost || 0)} />
          </label>
        </div>
        <div className="actions">
          {cancel}
          {button(t("save"), name.trim().length < 2)}
        </div>
      </>,
    );
  }
  if (!p) return render(t("product"), cancel);
  const heading = (
    <div className="spread">
      <ProductName p={p} name={displayName(p)} sub={p.category || text.noGroup} />
      <StockState p={p} text={text} />
    </div>
  );
  const status = p.is_active ? t("deactivate") : t("activate");
  if (panel.type === "status" && canChange)
    return render(
      status + " ?",
      <>
        {heading}
        <p>{l("L’historique sera conservé.", "History will be preserved.", "O histórico será mantido.")}</p>
        <div className="actions">
          {cancel}
          {button(status)}
        </div>
      </>,
    );
  return render(
    l("Fiche produit", "Product details", "Ficha do produto"),
    <>
      {heading}
      {pairs([
        [t("stock"), qty(p.unit, +p.current_quantity)],
        [t("inventory_reorder_level"), qty(p.unit, +p.reorder_level)],
        [t("inventory_unit_cost"), text.price(+p.unit_cost, p.unit)],
        [t("inventory_value"), money(+p.stockValue)],
      ])}
      {p.is_active &&
        pairs([
          [t("stock_days_remaining"), days(p)],
          [t("stock_suggested_quantity"), p.buy === null ? t("insufficient_data") : qty(p.unit, p.buy)],
        ])}
      <div className="actions">
        <button type="button" onClick={() => props.history(p.id)}>
          <History size={16} />
          {l("Historique", "History", "Histórico")}
        </button>
        {p.is_active && permission(p.site_id) && (
          <button type="button" className="mainAction" onClick={() => open({ type: "move", id: p.id })}>
            <Plus size={16} />
            {canChange ? l("Mouvement", "Movement", "Movimento") : kinds.consumption}
          </button>
        )}
      </div>
      {canChange && (
        <div className="spread">
          <button type="button" className="link" onClick={() => open({ type: "edit", id: p.id })}>
            <Pencil size={16} />
            {t("edit")}
          </button>
          <button type="button" className="link" onClick={() => open({ type: "status", id: p.id })}>
            <Power size={16} />
            {status}
          </button>
        </div>
      )}
    </>,
  );
}

export function StockArt() {
  return (
    <svg className="art" aria-hidden="true" viewBox="0 0 270 110">
      <ellipse cx="138" cy="95" rx="88" ry="8" fill="#6b5adc" opacity=".13" />
      <path d="M10 74Q60 13 97 44T256 29" stroke="#998afa" strokeDasharray="4 6" strokeWidth="2" fill="none" />
      <g transform="translate(51 13) rotate(-8 53 42)">
        <path d="M14 22L69 5l50 14-54 21z" fill="#ad9dff" />
        <path d="M14 22v45l51 22V40" fill="#7863ff" />
        <path d="M65 40v49l54-22V19" fill="#5140ce" />
        <path d="M40 14l51 17v19l11-5V25L52 10" fill="#e3dfff" />
        <path d="M26 52l21 8m-21 0 14 6" stroke="white" strokeLinecap="round" strokeWidth="4" />
      </g>
      <g transform="translate(150 18)rotate(8 26 37)">
        <rect x="10" y="0" width="21" height="10" rx="3" fill="#045e68" />
        <path d="M10 11h23q21 0 21 24v35q0 8-8 8H8q-8 0-8-8V31q0-12 10-20" fill="#17b69c" />
        <rect x="36" y="21" width="11" height="21" rx="5" fill="#dbfff8" />
        <path d="M21 29Q-1 58 21 59T21 29" fill="white" />
      </g>
      <g stroke="#7668f8" strokeWidth="3" strokeLinecap="round">
        <path d="M36 28h13M42 22v12M223 62h10M228 57v10" />
      </g>
      <circle cx="215" cy="13" r="4" fill="#f4af51" />
    </svg>
  );
}

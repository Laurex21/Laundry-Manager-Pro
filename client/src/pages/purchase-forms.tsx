import { useState, type FormEvent, type ReactNode } from "react";
import { Check, Plus, Camera, ArrowLeft } from "lucide-react";
import { units, quantityStep, type Unit } from "@shared/inventory-units";
import {
  purchaseTotal,
  reference,
  type Purchase,
  type PurchaseAction,
  type Supplier,
} from "@shared/inventory-purchases";
import { type Item, type Text, useInventoryLabels } from "./inventory-model";
import { orderWhatsAppPhone } from "@shared/order-whatsapp";

export function Pane({ title, extra, children }: { title: ReactNode; extra?: ReactNode; children: ReactNode }) {
  return (
    <section className="pane">
      <div className="cap">
        <h2>{title}</h2>
        {extra}
      </div>
      {children}
    </section>
  );
}
export function Back({ onClick }: { onClick: () => void }) {
  const { l } = useInventoryLabels();
  return (
    <button type="button" className="link" onClick={onClick}>
      <ArrowLeft size={17} />
      {l("Retour", "Back", "Voltar")}
    </button>
  );
}
export function Amount({
  label,
  value,
  change,
  min = 0,
  step = 0.000001,
  max = 99999999,
  name,
}: {
  label: string;
  value: number | string;
  change?: (n: number) => void;
  min?: number;
  step?: number;
  max?: number;
  name?: string;
}) {
  return (
    <label>
      {label}
      <input
        name={name}
        required
        type="number"
        inputMode="decimal"
        min={min}
        max={max}
        step={step}
        {...(change
          ? {
              value: Number.isNaN(value) ? "" : value,
              onChange: (e: FormEvent<HTMLInputElement>) => change(e.currentTarget.valueAsNumber),
            }
          : { defaultValue: value })}
      />
    </label>
  );
}
type Save = (action: PurchaseAction, next: (id: number) => void) => void;
async function thumbnail(file: File) {
  const image = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas"),
      ratio = Math.min(1, 300 / Math.max(image.width, image.height));
    canvas.width = Math.max(1, Math.round(image.width * ratio));
    canvas.height = Math.max(1, Math.round(image.height * ratio));
    canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
    const jpg = canvas.toDataURL("image/jpeg", 0.65).split(",")[1];
    if (jpg.length > 64000) throw Error();
    return jpg;
  } finally {
    image.close();
  }
}
export function NewProduct({
  save,
  supplier,
  context,
  close,
  categories,
  items,
  receive,
  added,
}: {
  save: Save;
  supplier?: Supplier;
  context: string;
  close: () => void;
  categories: string[];
  items: Item[];
  receive: boolean;
  added: (id: number, n: number, c: number, u: Unit) => void;
}) {
  const { l, unit, money, currency, noGroup, category } = useInventoryLabels();
  const [u, setUnit] = useState<Unit>("piece"),
    [price, setPrice] = useState(NaN),
    [qty, setQty] = useState(1),
    [custom, setCustom] = useState(false),
    [photo, setPhoto] = useState<string>(),
    [reading, setReading] = useState(false),
    [error, setError] = useState("");
  const step = quantityStep(u, u);
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget),
      name = String(data.get("name")).trim().replace(/\s+/g, " ");
    if (items.some((p) => p.name.localeCompare(name, undefined, { sensitivity: "base" }) === 0))
      return setError(
        l(
          "Produit déjà enregistré. Sélectionnez-le dans le catalogue.",
          "Already registered. Choose it from the catalogue.",
          "Já registrado. Escolha no catálogo.",
        ),
      );
    const group = String(data.get("category") || "").trim();
    if (custom && !group)
      return setError(l("Indiquez un nom de catégorie.", "Enter a category name.", "Digite o nome da categoria."));
    save(
      {
        kind: "product",
        name,
        unit: u,
        category: categories.find((c) => c.toLowerCase() === group.toLowerCase()) || group,
        threshold: Number(data.get("threshold")),
        price,
        supplierId: supplier?.id,
        photo,
      },
      (id) => added(id, qty, price, u),
    );
  }
  return (
    <Pane title={l("Nouveau produit", "New product", "Novo produto")} extra={<Back onClick={close} />}>
      <form className="po-body" onSubmit={submit}>
        <div className="po-note">
          <b>{context}</b>
          <small>{supplier?.name}</small>
        </div>
        <div className="po-flex">
          <label className="po-grow">
            {l("Nom du produit", "Product name", "Nome do produto")}
            <input name="name" minLength={2} maxLength={255} required />
          </label>
          <label className="po-photo">
            {photo ? <img src={"data:image/jpeg;base64," + photo} alt="" /> : <Camera size={18} />}
            {l("Photo", "Photo", "Foto")}
            <input
              type="file"
              accept="image/jpeg,image/webp,image/png"
              disabled={reading}
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                setReading(true);
                setError("");
                try {
                  if (file.size > 8000000) throw Error();
                  setPhoto(await thumbnail(file));
                } catch {
                  setError(
                    l(
                      "Photo invalide ou trop grande.",
                      "Invalid or oversized photo.",
                      "Foto inválida ou muito grande.",
                    ),
                  );
                } finally {
                  setReading(false);
                }
              }}
            />
          </label>
        </div>
        <div className="po-flex">
          <label className="po-grow">
            {category} · {l("facultative", "optional", "opcional")}
            {custom ? (
              <input
                autoFocus
                name="category"
                maxLength={80}
                required
                placeholder={l("Nouvelle catégorie", "New category", "Nova categoria")}
              />
            ) : (
              <select name="category">
                <option value="">{noGroup}</option>
                {categories.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            )}
          </label>
          <button type="button" className="po-soft" onClick={() => setCustom(!custom)}>
            {custom ? (
              l("Liste", "List", "Lista")
            ) : (
              <>
                <Plus size={16} />
                {l("Créer", "Create", "Criar")}
              </>
            )}
          </button>
        </div>
        <div className="po-grid">
          <label>
            {l("Unité de stock", "Stock unit", "Unidade")}
            <select name="unit" value={u} onChange={(e) => setUnit(e.target.value as Unit)}>
              {units.map((v) => (
                <option value={v} key={v}>
                  {unit(v, 1)}
                </option>
              ))}
            </select>
          </label>
          <Amount
            label={l("Seuil d’alerte", "Reorder level", "Estoque mínimo")}
            value={0}
            name="threshold"
            step={step}
          />
          <Amount
            label={l("Prix unitaire", "Unit price", "Preço unitário") + " (" + currency.trim() + ")"}
            value={price}
            change={setPrice}
            min={0.000001}
          />
          <Amount
            label={
              receive
                ? l("Quantité reçue", "Received", "Recebido")
                : l("Quantité à commander", "Order quantity", "Quantidade a pedir")
            }
            value={qty}
            change={setQty}
            min={step}
            step={step}
          />
        </div>
        <div className="po-total">
          {l("Montant de la ligne", "Line total", "Total do item")}
          <strong>{price && qty ? money(price * qty) : "—"}</strong>
        </div>
        <small>
          {l(
            "Stock initial nul. L’entrée est enregistrée à la confirmation de la réception.",
            "Stock starts at zero. Confirm the receipt to add stock.",
            "Estoque inicial zero. Confirme o recebimento para atualizar.",
          )}
        </small>
        {error && <p role="alert">{error}</p>}
        <button disabled={reading} className="mainAction">
          <Check size={18} />
          {receive
            ? l("Créer et ajouter à la réception", "Create and receive", "Criar e adicionar ao recebimento")
            : l("Créer et ajouter au bon", "Create and add to order", "Criar e adicionar ao pedido")}
        </button>
      </form>
    </Pane>
  );
}
export function VendorForm({
  vendor,
  items,
  save,
  done,
  close,
}: {
  vendor?: Supplier;
  items: Item[];
  save: Save;
  done: (id: number) => void;
  close: () => void;
}) {
  const { l, unit, currency } = useInventoryLabels();
  return (
    <Pane
      title={
        vendor
          ? l("Modifier le fournisseur", "Edit supplier", "Editar fornecedor")
          : l("Nouveau fournisseur", "New supplier", "Novo fornecedor")
      }
      extra={<Back onClick={close} />}
    >
      <form
        className="po-body"
        onSubmit={(e) => {
          e.preventDefault();
          const d = new FormData(e.currentTarget);
          save(
            {
              kind: "supplier",
              id: vendor?.id,
              revision: vendor?.revision,
              name: String(d.get("name")),
              phone: String(d.get("phone")),
              address: String(d.get("address")),
              rates: items
                .filter((p) => d.get("p" + p.id))
                .map((p) => ({ productId: p.id, price: Number(d.get("p" + p.id)) })),
            },
            done,
          );
        }}
      >
        <label>
          {l("Nom du fournisseur", "Supplier name", "Nome do fornecedor")}
          <input name="name" required minLength={2} maxLength={120} defaultValue={vendor?.name} />
        </label>
        <div className="po-grid">
          <label>
            WhatsApp
            <input name="phone" type="tel" maxLength={32} defaultValue={vendor?.phone} />
          </label>
          <label>
            {l("Adresse", "Address", "Endereço")}
            <input name="address" maxLength={160} defaultValue={vendor?.address} />
          </label>
        </div>
        <h3>
          {l("Tarifs proposés", "Quoted rates", "Preços informados")} · {currency}
        </h3>
        <small>
          {l(
            "Laissez les tarifs inconnus vides.",
            "Leave unknown prices blank.",
            "Deixe os preços desconhecidos em branco.",
          )}
        </small>
        <div className="po-grid">
          {items.map((p) => (
            <label key={p.id}>
              {p.name} / {unit(p.unit, 1)}
              <input
                name={"p" + p.id}
                type="number"
                inputMode="decimal"
                min=".000001"
                step=".000001"
                max="99999999"
                defaultValue={vendor?.rates[p.id]}
              />
            </label>
          ))}
        </div>
        <button className="mainAction">
          <Check size={17} />
          {l("Enregistrer", "Save", "Salvar")}
        </button>
      </form>
    </Pane>
  );
}
export function Message({ o, vendor, close }: { o: Purchase; vendor?: Supplier; close: () => void }) {
  const { l, qty, number } = useInventoryLabels(),
    phone = orderWhatsAppPhone(vendor?.phone);
  const [body, setBody] = useState(
    [
      l("Bonjour", "Hello", "Olá") + " " + o.supplierName + ",",
      l("Bon de commande", "Purchase order", "Pedido") + " " + reference(o.id),
      ...o.lines.map((r) => r.name + " · " + qty(r.unit, r.quantity) + " × " + number(r.price) + " " + o.currency),
      "Total · " + number(purchaseTotal(o.lines), 2) + " " + o.currency,
      l("Livraison prévue", "Expected delivery", "Entrega prevista") + " · " + o.dueOn,
    ].join("\n"),
  );
  return (
    <Pane title="WhatsApp" extra={<Back onClick={close} />}>
      <div className="po-body">
        <label>
          {vendor?.phone}
          <textarea rows={9} value={body} onChange={(e) => setBody(e.target.value)} />
        </label>
        {phone && body.trim() ? (
          <a
            className="mainAction"
            href={"https://wa.me/" + phone.replace(/^\+/, "") + "?text=" + encodeURIComponent(body)}
            target="_blank"
            rel="noopener noreferrer"
          >
            {l("Continuer dans WhatsApp", "Continue in WhatsApp", "Continuar no WhatsApp")}
          </a>
        ) : (
          <small>
            {l(
              "Vérifiez le numéro et le message.",
              "Check the number and message.",
              "Verifique o número e a mensagem.",
            )}
          </small>
        )}
      </div>
    </Pane>
  );
}
export async function exportOrder(o: Purchase, agency: string, t: Text) {
  const { jsPDF } = await import("jspdf");
  const pdf = new jsPDF(),
    ref = reference(o.id),
    { l, qty, number } = t;
  let y = 22;
  const line = (s: string, size = 11, x = 16, width = 174) => {
    pdf.setFontSize(size);
    for (const str of pdf.splitTextToSize(s.replace(/[\u202f\u00a0]/g, " "), width)) {
      if (y > 275) {
        pdf.addPage();
        y = 20;
      }
      pdf.text(str, x, y);
      y += size * 0.56;
    }
  };
  line(agency, 16);
  line(l("Bon de commande ", "Purchase order ", "Pedido ") + ref, 19);
  line(o.supplierName, 14);
  line(l("Livraison prévue", "Due", "Entrega") + " · " + o.dueOn);
  y += 6;

  for (const r of o.lines) {
    if (y > 252) {
      pdf.addPage();
      y = 20;
    }
    line(r.name, 12);
    const amount = purchaseTotal([r]);
    line(qty(r.unit, r.quantity) + " x " + number(r.price) + " = " + number(amount, 2) + " " + o.currency, 11, 21);
    y += 4;
  }
  line("Total · " + number(purchaseTotal(o.lines), 2) + " " + o.currency, 15);
  line(l("Délai de paiement (jours)", "Payment terms (days)", "Prazo de pagamento (dias)") + " · " + o.creditDays);
  const approved = o.events.find((e) => e.kind === "approve");
  if (approved)
    line(l("Validé par ", "Approved by ", "Aprovado por ") + approved.actor + " · " + t.date(approved.createdAt));
  pdf.save(ref + ".pdf");
}

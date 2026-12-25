import { useState } from "react";
import { compatibleUnits, unitCorrection, type Unit } from "@shared/inventory-units";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import type { Change, Movement, Product, Text } from "./inventory-model";

type Details = { event: Movement; text: Text };

function originalEntry(m: Movement, text: Text, quantity: string) {
  return text.l("Écriture initiale", "Original entry", "Registro original") + " · " +
    text.number(+quantity) + " (" + text.l("sans unité", "no unit", "sem unidade") + ") · " +
    text.value(+quantity, m.unitCost);
}

export function UnitAudit({ event: m, text }: Details) {
  const a = m.correction;
  if (!a) return null;
  const { l, qty, date } = text;
  return (
    <section className="notice stock-preview">
      <strong>{text.corrected}</strong>
      <small>{originalEntry(m, text, a.originalQuantity)}</small>
      <b>{l("Stock à la validation", "Stock at approval", "Estoque na validação")}</b>
      <div>{qty(m.unit, +a.stockBefore)} → {qty(m.unit, +a.stockAfter)}</div>
      {!a.applyDelta && <small>{l("Stock déjà ajusté", "Stock already adjusted", "Estoque já ajustado")}</small>}
      <small>{l("Validé par", "Approved by", "Aprovado por")} {a.approverName} · {date(a.approvedAt)}</small>
      <p>{a.reason}</p>
    </section>
  );
}

type ApprovalProps = Details & {
  product: Product;
  pending: boolean;
  save: (change: Change) => void;
  close: () => void;
  error: string;
};

export function UnitApproval({ event: m, product, pending, save, close, text, error }: ApprovalProps) {
  const { l, t, unit, qty, value, price, number } = text;
  const [choice, setChoice] = useState<Unit | "">("");
  const [mode, setMode] = useState("");
  const [reason, setReason] = useState("");
  const [review, setReview] = useState(false);
  const base = product.unit;
  const change = choice ? unitCorrection(m.quantity, choice, base, product.current_quantity) : null;
  const adjust = change?.delta === 0 || mode === "apply";
  const valid = change && (adjust ? change.validBalance : mode === "keep") && reason.trim().length >= 8;
  const adjustLabel = l("Appliquer l’écart au stock", "Apply difference to stock", "Aplicar diferença ao estoque");
  const keepLabel = l("Stock déjà ajusté, conserver le solde", "Already adjusted, keep balance", "Já ajustado, manter saldo");
  const reasonLabel = l("Motif de la régularisation", "Reason for correction", "Motivo da correção");
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !pending) close(); }}>
      <DialogContent className="stock-modal" aria-describedby={undefined}>
        <DialogTitle>
          {review ? l("Validation du propriétaire", "Owner approval", "Validação do proprietário")
            : l("Régulariser l’unité", "Confirm unit", "Regularizar unidade")}
        </DialogTitle>
        <form onSubmit={(e) => {
          e.preventDefault();
          if (!valid || pending || error) return;
          if (!review) return setReview(true);
          save({
            path: "/movements/" + m.id + "/unit-correction",
            data: {
              unit: choice, applyDelta: adjust, reason: reason.trim(), confirm: true,
              expectedStock: product.current_quantity, expectedUnit: base,
              expectedCost: m.unitCost, expectedQuantity: m.quantity,
            },
            success: text.corrected,
          });
        }}>
          <div>
            <b>{product.name} · {text.kinds[m.movementType]} № {m.id}</b>
            <small>{text.date(m.createdAt)} · {text.cycleName(m.productionCycleId)} · {m.authorName || "—"}</small>
          </div>
          <div className="notice stock-preview">
            <b>{originalEntry(m, text, m.quantity)}</b>
            {m.notes && <small>{t("notes")} · {m.notes}</small>}
          </div>
          {!review && (
            <label>
              {l("Unité réelle pour", "Actual unit for", "Unidade real para")} {number(Math.abs(+m.quantity))}
              <select required value={choice} onChange={(e) => {
                setChoice(e.target.value as Unit);
                setMode("");
              }}>
                <option value="" disabled>{l("Choisir l’unité", "Select unit", "Escolher unidade")}</option>
                {compatibleUnits(base).map((u) => <option key={u} value={u}>{unit(u, +m.quantity)}</option>)}
              </select>
            </label>
          )}
          {choice && !change && <p role="alert" className="negative">
            {l("Quantité incompatible avec cette unité.", "Quantity incompatible with this unit.", "Quantidade incompatível com esta unidade.")}
          </p>}
          {choice && change && (
            <>
              <div className="notice stock-preview" aria-live="polite">
                <strong>{qty(choice, +m.quantity)}{choice !== base && " = " + qty(base, change.quantity)}</strong>
                <small>{l("Tarif historique retenu", "Historical rate used", "Preço histórico utilizado")} · {price(+m.unitCost, base)}</small>
                <b>{l("Valeur corrigée", "Corrected value", "Valor corrigido")} · {value(change.quantity, m.unitCost)}</b>
              </div>
              {change.delta !== 0 && !review && (
                <label>
                  {l("Effet sur le stock actuel", "Impact on current stock", "Efeito no estoque atual")}
                  <select required value={mode} onChange={(e) => setMode(e.target.value)}>
                    <option value="" disabled>{l("Choisir le traitement", "Select action", "Escolher ação")}</option>
                    <option value="apply">{adjustLabel} ({change.delta > 0 ? "+" : ""}{qty(base, change.delta)})</option>
                    <option value="keep">{keepLabel}</option>
                  </select>
                </label>
              )}
              {review && change.delta !== 0 && <small>{adjust ? adjustLabel : keepLabel}</small>}
              <div className="pair" aria-live="polite">
                <span>{l("Stock", "Stock", "Estoque")}</span>
                <b>{qty(base, +product.current_quantity)}{(mode || adjust) &&
                  " → " + qty(base, adjust ? change.after : +product.current_quantity)}</b>
              </div>
              {adjust && !change.validBalance && <p role="alert" className="negative">
                {l("Solde impossible. Vérifiez le stock physique avant de poursuivre.",
                  "Invalid balance. Check physical stock before continuing.",
                  "Saldo inválido. Confira o estoque físico antes de continuar.")}
              </p>}
            </>
          )}
          {review ? (
            <>
              <p><b>{reasonLabel}</b> · {reason}</p>
              <small className="amber">{l(
                "Cette validation est définitive. L’écriture initiale sera conservée et les indicateurs seront recalculés à la date du mouvement.",
                "Approval is final. The original entry is preserved and reports use the movement date.",
                "A aprovação é definitiva. O registro original será mantido e os indicadores usarão a data do movimento.",
              )}</small>
            </>
          ) : (
            <label>
              {reasonLabel}
              <textarea required rows={2} minLength={8} maxLength={1000} value={reason}
                placeholder={l("8 caractères minimum", "At least 8 characters", "Mínimo de 8 caracteres")}
                onChange={(e) => setReason(e.target.value)} />
            </label>
          )}
          {error && <p className="negative" role="alert">{error}</p>}
          <div className="actions">
            <button type="button" disabled={pending} onClick={() => review && !error ? setReview(false) : close()}>
              {review && !error ? l("Modifier", "Edit", "Editar") : t("cancel")}
            </button>
            <button type="submit" className="mainAction" disabled={!valid || pending || !!error}>
              {pending ? t("loading") : review
                ? l("Valider la régularisation", "Approve correction", "Aprovar correção")
                : l("Vérifier la correction", "Review correction", "Revisar correção")}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

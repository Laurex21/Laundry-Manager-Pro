import { orderIdentity, type OrderIdentifierSource } from "@shared/order-identifiers";
import { useTranslation } from "react-i18next";

export function OrderIdentity({ order }: { order: OrderIdentifierSource }) {
  const { i18n } = useTranslation();
  const { primary, reference } = orderIdentity(order, i18n.language);
  return (
    <span className="inline-flex max-w-full min-w-0 flex-col items-start gap-0.5 align-middle leading-tight" data-testid="order-identity">
      <span className="max-w-full font-bold tabular-nums [overflow-wrap:anywhere]">{primary}</span>
      {reference && (
        <span className="max-w-full font-mono text-xs font-normal leading-tight tracking-normal text-muted-foreground [overflow-wrap:anywhere]">
          {reference}
        </span>
      )}
    </span>
  );
}

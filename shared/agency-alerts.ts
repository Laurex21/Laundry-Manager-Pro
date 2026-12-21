export const alertKinds = ["request", "quote", "pickup"] as const;
export type AlertKind = typeof alertKinds[number];
export interface AgencyAlert {
  kind: AlertKind;
  key: string;
  reference: string;
  legacyOrderNumber?: number;
  href: string;
}
export interface AgencyFeed {
  siteId: number;
  storefront: boolean;
  items: AgencyAlert[];
}

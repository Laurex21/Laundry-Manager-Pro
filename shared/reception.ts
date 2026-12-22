export type Pickup = {
  id: number;
  reference: string;
  legacyOrderNumber?: number;
  customer: string;
  pickupDay: string | null;
  pickupTime?: string | null;
  pieces: string;
  kg: string;
  balance: string | null;
};

export type ReceptionOverview = {
  siteId: number;
  today: string;
  dayStart: number;
  timeZone: string;
  late: number;
  ready: number;
  queue: Pickup[];
  deposits: number;
  withdrawals: number;
  receipts: string | null;
};

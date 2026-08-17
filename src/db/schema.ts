// Kysely table types (matches migration 0007_gift_cards.sql)

export interface GiftCardsTable {
  id: string;
  code: string; // unique
  balance: number; // dollars, numeric(10,2)
  status: "active" | "disabled";
  expires_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

export interface RedemptionsTable {
  id: string;
  gift_card_id: string;
  order_id: string;
  customer_id: string;
  amount: number; // dollars, numeric(10,2)
  status: "applied" | "refunded";
  created_at: Date;
}

export interface Database {
  gift_cards: GiftCardsTable;
  redemptions: RedemptionsTable;
}

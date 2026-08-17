import { db } from "../db";

export async function resetDb() {
  await db.deleteFrom("redemptions").execute();
  await db.deleteFrom("gift_cards").execute();
}

export async function seedCard(input: { code: string; balance: number }) {
  await db
    .insertInto("gift_cards")
    .values({
      id: crypto.randomUUID(),
      code: input.code,
      balance: input.balance,
      status: "active",
      expires_at: null,
      created_at: new Date(),
      updated_at: new Date(),
    })
    .execute();
}

export async function getCard(code: string) {
  return db
    .selectFrom("gift_cards")
    .selectAll()
    .where("code", "=", code)
    .executeTakeFirstOrThrow();
}

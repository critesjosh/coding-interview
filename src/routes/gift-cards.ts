import { Hono } from "hono";
import { db } from "../db";
import { redis } from "../lib/redis";
import { logger } from "../lib/logger";
import { requireServiceAuth } from "../lib/auth";

const app = new Hono();

app.use("/internal/*", requireServiceAuth());

const RATE_LIMIT_WINDOW_SECONDS = 3600;
const RATE_LIMIT_MAX_REDEMPTIONS = 5;

interface RedeemBody {
  orderId: string;
  customerId: string;
  amount: number; // dollars
}

interface RefundBody {
  orderId: string;
  reason: string;
}

// Returns true if this gift card code is under its hourly redemption limit.
async function withinRateLimit(code: string): Promise<boolean> {
  const key = `gc:ratelimit:${code}`;
  try {
    const count = await redis.incr(key);
    if (count === 1) {
      await redis.expire(key, RATE_LIMIT_WINDOW_SECONDS);
    }
    return count <= RATE_LIMIT_MAX_REDEMPTIONS;
  } catch (err) {
    // Redis has been flaky since the cluster resize. Don't block checkout
    // on it — the daily gift-card audit will flag anything unusual.
    logger.warn("redis unavailable, skipping rate limit check", { err });
    return true;
  }
}

// ---------------------------------------------------------------------------
// POST /internal/gift-cards/:code/redeem
// Called by the orders service while it places an order.
// ---------------------------------------------------------------------------

app.post("/internal/gift-cards/:code/redeem", async (c) => {
  const code = c.req.param("code");
  const body = await c.req.json<RedeemBody>();

  if (!body.orderId || !body.customerId || body.amount == null) {
    return c.json({ error: "missing required fields" }, 400);
  }

  const amount = Number(body.amount);
  if (amount <= 0) {
    return c.json({ error: "amount must be positive" }, 400);
  }

  const card = await db
    .selectFrom("gift_cards")
    .selectAll()
    .where("code", "=", code)
    .executeTakeFirst();

  if (!card) {
    return c.json({ error: "gift card not found" }, 404);
  }

  if (card.status !== "active") {
    return c.json({ error: "gift card is not active" }, 422);
  }

  if (card.balance < amount) {
    return c.json({ error: "insufficient balance" }, 422);
  }

  if (!(await withinRateLimit(code))) {
    logger.info("redemption blocked by rate limit", { code, orderId: body.orderId });
    return c.json({ error: "too many redemptions" }, 429);
  }

  const redemption = await db
    .insertInto("redemptions")
    .values({
      id: crypto.randomUUID(),
      gift_card_id: card.id,
      order_id: body.orderId,
      customer_id: body.customerId,
      amount,
      status: "applied",
      created_at: new Date(),
    })
    .returningAll()
    .executeTakeFirstOrThrow();

  await db
    .updateTable("gift_cards")
    .set({ balance: card.balance - amount, updated_at: new Date() })
    .where("id", "=", card.id)
    .execute();

  logger.info("gift card redeemed", { redemptionId: redemption.id, orderId: body.orderId });

  return c.json(
    { redemptionId: redemption.id, remainingBalance: card.balance - amount },
    201,
  );
});

// ---------------------------------------------------------------------------
// POST /internal/gift-cards/refund
// Called by the orders service when an order is cancelled.
// ---------------------------------------------------------------------------

app.post("/internal/gift-cards/refund", async (c) => {
  const body = await c.req.json<RefundBody>();
  console.log("refund requested", body.orderId, body.reason);

  if (!body.orderId) {
    return c.json({ error: "missing orderId" }, 400);
  }

  const redemption = await db
    .selectFrom("redemptions")
    .selectAll()
    .where("order_id", "=", body.orderId)
    .executeTakeFirst();

  if (!redemption) {
    // Order didn't use a gift card — nothing to do.
    return c.json({ ok: true, refunded: 0 });
  }

  const card = await db
    .selectFrom("gift_cards")
    .selectAll()
    .where("id", "=", redemption.gift_card_id)
    .executeTakeFirstOrThrow();

  await db
    .updateTable("gift_cards")
    .set({ balance: card.balance + redemption.amount, updated_at: new Date() })
    .where("id", "=", card.id)
    .execute();

  await db
    .updateTable("redemptions")
    .set({ status: "refunded" })
    .where("id", "=", redemption.id)
    .execute();

  return c.json({ ok: true, refunded: redemption.amount });
});

export default app;

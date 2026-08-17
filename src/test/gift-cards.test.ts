import { describe, it, expect, vi, beforeEach } from "vitest";
import app from "../routes/gift-cards";
import { redis } from "../lib/redis";
import { seedCard, getCard, resetDb } from "./helpers";

vi.mock("../lib/redis", () => ({
  redis: { incr: vi.fn(), expire: vi.fn() },
}));

vi.mock("../lib/auth", () => ({
  requireServiceAuth: () => async (_c: unknown, next: () => Promise<void>) => next(),
}));

const redeem = (code: string, body: object) =>
  app.request(`/internal/gift-cards/${code}/redeem`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

const refund = (body: object) =>
  app.request("/internal/gift-cards/refund", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

beforeEach(async () => {
  await resetDb();
  vi.mocked(redis.incr).mockResolvedValue(1);
  vi.mocked(redis.expire).mockResolvedValue(1);
});

describe("POST /internal/gift-cards/:code/redeem", () => {
  it("redeems and decrements balance", async () => {
    await seedCard({ code: "ABC", balance: 50 });
    const res = await redeem("ABC", { orderId: "ord_1", customerId: "cust_1", amount: 20 });
    expect(res.status).toBe(201);
    expect((await getCard("ABC")).balance).toBe(30);
  });

  it("rejects when balance is insufficient", async () => {
    await seedCard({ code: "ABC", balance: 10 });
    const res = await redeem("ABC", { orderId: "ord_1", customerId: "cust_1", amount: 20 });
    expect(res.status).toBe(422);
  });

  it("blocks when the code is over its hourly rate limit", async () => {
    vi.mocked(redis.incr).mockResolvedValue(6);
    await seedCard({ code: "ABC", balance: 50 });
    const res = await redeem("ABC", { orderId: "ord_1", customerId: "cust_1", amount: 20 });
    expect(res.status).toBe(429);
  });

  it("still redeems when redis is unavailable", async () => {
    vi.mocked(redis.incr).mockRejectedValue(new Error("ECONNREFUSED"));
    await seedCard({ code: "ABC", balance: 50 });
    const res = await redeem("ABC", { orderId: "ord_1", customerId: "cust_1", amount: 20 });
    expect(res.status).toBe(201);
  });
});

describe("POST /internal/gift-cards/refund", () => {
  it("refunds the card when the order is cancelled", async () => {
    await seedCard({ code: "ABC", balance: 50 });
    await redeem("ABC", { orderId: "ord_1", customerId: "cust_1", amount: 20 });
    const res = await refund({ orderId: "ord_1", reason: "charge_failed" });
    expect(res.status).toBe(200);
    expect((await getCard("ABC")).balance).toBe(50);
  });
});

// Rate limits are counted in Postgres (shared by every app server), sign-in
// slows guessing without telling which emails exist, and public forms and
// store orders are capped per visitor and per company.
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { Pool } from "pg";
import { describe, expect, it } from "vitest";
import { enforce, hit, LIMITS, peek, pruneRateLimits, type Limit } from "@/server/kernel/rate-limit";
import { fromPgError, logError, redact } from "@/server/kernel/errors";
import { POST as login } from "@/app/api/auth/login/route";
import { POST as signup } from "@/app/api/auth/signup/route";
import { POST as storeOrder } from "@/app/api/stores/[slug]/orders/route";
import { createItem, listWarehouses, stockIn } from "@/modules/inventory/service";
import { saveProduct, saveStore } from "@/modules/store/service";
import { APP_URL, as, newOrg, newUser, ownerPool } from "./helpers";

const ip = () => `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
const testLimit = (max: number): Limit => ({ bucket: `test.${randomUUID().slice(0, 8)}`, max, windowSec: 600 });

function jsonReq(url: string, body: unknown, headers: Record<string, string> = {}) {
  return new NextRequest(url, {
    method: "POST",
    headers: { "content-type": "application/json", host: "app.lafta.test", ...headers },
    body: JSON.stringify(body),
  });
}

describe("rate limit counters", () => {
  it("count in the database, so a second app server continues the same count", async () => {
    const limit = testLimit(3);
    expect((await hit(limit, "a")).hits).toBe(1);
    // "Another server": a separate connection pool adds a hit straight in the shared table.
    const other = new Pool({ connectionString: APP_URL, max: 1 });
    try {
      await other.query("UPDATE rate_limit_counters SET hits = hits + 1 WHERE bucket = $1", [limit.bucket]);
    } finally {
      await other.end();
    }
    expect((await peek(limit, "a")).hits).toBe(2);
    expect((await hit(limit, "a")).allowed).toBe(true); // 3rd
    const fourth = await hit(limit, "a");
    expect(fourth.allowed).toBe(false);
    expect(fourth.retryAfterSec).toBeGreaterThan(0);
    expect((await hit(limit, "b")).allowed).toBe(true); // another key has its own count
  });

  it("stores only a hash of the key", async () => {
    const limit = testLimit(5);
    const email = `secret-${randomUUID().slice(0, 6)}@example.com`;
    await hit(limit, email);
    const rows = await ownerPool.query("SELECT key_hash FROM rate_limit_counters WHERE bucket = $1", [limit.bucket]);
    expect(rows.rowCount).toBe(1);
    expect(rows.rows[0].key_hash).not.toContain("secret");
    expect(rows.rows[0].key_hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("counts every one of many requests at the same moment, and lets exactly the limit through", async () => {
    const limit = testLimit(7);
    const results = await Promise.all(Array.from({ length: 20 }, () => hit(limit, "burst")));
    expect(results.filter((r) => r.allowed)).toHaveLength(7);
    expect(Math.max(...results.map((r) => r.hits))).toBe(20);
  });

  it("starts a new window after the old one ends, and the scheduled job removes old windows", async () => {
    const limit: Limit = { bucket: `test.${randomUUID().slice(0, 8)}`, max: 1, windowSec: 60 };
    const longAgo = Date.now() - 3 * 3600 * 1000;
    await hit(limit, "k", longAgo);
    expect((await hit(limit, "k", longAgo)).allowed).toBe(false);
    expect((await hit(limit, "k")).allowed).toBe(true);
    expect(await pruneRateLimits()).toBeGreaterThanOrEqual(1);
    const left = await ownerPool.query("SELECT count(*)::int AS n FROM rate_limit_counters WHERE bucket = $1", [limit.bucket]);
    expect(left.rows[0].n).toBe(1);
  });

  it("enforce throws 429 rate_limited, and skips a limit with no key", async () => {
    const limit = testLimit(1);
    await enforce([{ limit, key: "x" }, { limit, key: null }]);
    await expect(enforce([{ limit, key: "x" }])).rejects.toMatchObject({ status: 429, code: "rate_limited" });
  });
});

describe("sign in", () => {
  it("answers the same for an unknown email and a wrong password, then stops guessing on that email", async () => {
    const user = await newUser();
    const from = ip();
    const unknown = await login(jsonReq("http://app.lafta.test/api/auth/login", { email: `nobody-${randomUUID()}@example.com`, password: "x" }, { "x-forwarded-for": from }));
    const wrong = await login(jsonReq("http://app.lafta.test/api/auth/login", { email: user.email, password: "wrong-password" }, { "x-forwarded-for": from }));
    expect(unknown.status).toBe(401);
    expect(wrong.status).toBe(401);
    expect(await unknown.json()).toEqual(await wrong.json());

    // 10 failures in all for this email (from different addresses), then even the right password waits.
    for (let i = 1; i < LIMITS.loginEmail.max; i++) {
      const r = await login(jsonReq("http://app.lafta.test/api/auth/login", { email: user.email, password: `wrong-${i}` }, { "x-forwarded-for": ip() }));
      expect(r.status).toBe(401);
    }
    const blocked = await login(jsonReq("http://app.lafta.test/api/auth/login", { email: user.email, password: "correct-horse-1" }, { "x-forwarded-for": ip() }));
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("retry-after")).toMatch(/^\d+$/);
    expect(blocked.headers.get("set-cookie")).toBeNull();

    // Another account is not affected.
    const other = await newUser();
    const ok = await login(jsonReq("http://app.lafta.test/api/auth/login", { email: other.email, password: "correct-horse-1" }, { "x-forwarded-for": ip() }));
    expect(ok.status).toBe(200);
    expect(ok.headers.get("set-cookie")).toContain("lafta_session=");
  });

  it("a correct sign-in does not count as a failure", async () => {
    const user = await newUser();
    for (let i = 0; i < LIMITS.loginEmail.max + 2; i++) {
      const r = await login(jsonReq("http://app.lafta.test/api/auth/login", { email: user.email, password: "correct-horse-1" }, { "x-forwarded-for": ip() }));
      expect(r.status).toBe(200);
    }
  });

  it("caps attempts from one address across many accounts", async () => {
    const from = ip();
    let last = 0;
    for (let i = 0; i <= LIMITS.loginIp.max; i++) {
      last = (await login(jsonReq("http://app.lafta.test/api/auth/login", { email: `spray-${i}-${randomUUID()}@example.com`, password: "x" }, { "x-forwarded-for": from }))).status;
    }
    expect(last).toBe(429);
  });

  it("refuses a sign-in posted from another site", async () => {
    const user = await newUser();
    const r = await login(jsonReq("http://app.lafta.test/api/auth/login", { email: user.email, password: "correct-horse-1" }, { origin: "https://evil.test" }));
    expect(r.status).toBe(403);
  });
});

describe("sign up", () => {
  it("allows a few accounts from one address, then answers 429", async () => {
    const from = ip();
    const statuses: number[] = [];
    for (let i = 0; i <= LIMITS.signupIp.max; i++) {
      const r = await signup(jsonReq("http://app.lafta.test/api/auth/signup", {
        name: "Visitor", email: `signup-${randomUUID().slice(0, 8)}@example.com`, password: "long-enough-1",
        organization: { name: "شركة تجربة", businessType: "other" },
      }, { "x-forwarded-for": from }));
      statuses.push(r.status);
    }
    expect(statuses.slice(0, LIMITS.signupIp.max).every((s) => s === 201)).toBe(true);
    expect(statuses.at(-1)).toBe(429);
  });
});

async function publishedStore() {
  const org = await newOrg("متجر حدود");
  return as(org.owner, org.orgId, async (tx, ctx) => {
    const wh = (await listWarehouses(tx, ctx))[0]!.id;
    const slug = `limit-${randomUUID().slice(0, 8)}`;
    await saveStore(tx, ctx, { name: "متجر", slug, warehouseId: wh, deliveryFee: 0, freeDeliveryOver: null, isPublished: true });
    const item = await createItem(tx, ctx, { name: "لمبة", salePrice: 1000 });
    await stockIn(tx, ctx, item, wh, 500, 500 * 500, { kind: "adjustment", refType: "test" });
    await saveProduct(tx, ctx, { itemId: item, description: "" });
    return { slug, item };
  });
}

describe("online store orders", () => {
  it("cap one visitor per store and per phone, without blocking another store", async () => {
    const a = await publishedStore();
    const b = await publishedStore();
    const from = ip();
    const place = (s: { slug: string; item: string }, phone: string, addr = from) =>
      storeOrder(jsonReq(`http://app.lafta.test/api/stores/${s.slug}/orders`, {
        name: "زائر", phone, address: "شارع 9", paymentMethod: "cod", lines: [{ itemId: s.item, qty: 1 }],
      }, { "x-forwarded-for": addr }), { params: Promise.resolve({ slug: s.slug }) });

    // Same phone from many addresses: stopped after 5 in this store.
    const phoneRuns: number[] = [];
    for (let i = 0; i <= LIMITS.storeOrderPhone.max; i++) phoneRuns.push((await place(a, "01011112222", ip())).status);
    expect(phoneRuns.slice(0, LIMITS.storeOrderPhone.max).every((s) => s === 200)).toBe(true);
    expect(phoneRuns.at(-1)).toBe(429);

    // One address with different phones: stopped after 10 in this store.
    const ipRuns: number[] = [];
    for (let i = 0; i <= LIMITS.storeOrderIp.max; i++) ipRuns.push((await place(a, `0102000${String(i).padStart(4, "0")}`)).status);
    expect(ipRuns.at(-1)).toBe(429);
    expect(ipRuns.filter((s) => s === 200)).toHaveLength(LIMITS.storeOrderIp.max);

    // The other store still takes this visitor's order.
    expect((await place(b, "01033334444")).status).toBe(200);
  });
});

describe("errors and logs", () => {
  it("answers a duplicate without the database's table or constraint names", () => {
    const e = fromPgError({ code: "23505", constraint: "users_email_key", message: 'duplicate key value violates unique constraint "users_email_key"' });
    expect(e?.code).toBe("duplicate");
    expect(e?.message).not.toContain("users_email_key");
  });

  it("keeps emails, tokens and the database's row details out of the logs", () => {
    const lines: string[] = [];
    const orig = console.error;
    console.error = (...a: unknown[]) => { lines.push(a.map(String).join(" ")); };
    try {
      const token = "Zx9".repeat(15);
      logError("test", Object.assign(new Error(`failed for owner@shop.example.com with ${token}`), {
        code: "23505", detail: "Key (email)=(owner@shop.example.com) already exists.",
      }));
    } finally {
      console.error = orig;
    }
    const out = lines.join("\n");
    expect(out).toContain("23505");
    expect(out).not.toContain("owner@shop.example.com");
    expect(out).not.toContain("Zx9Zx9Zx9");
    expect(out).not.toContain("Key (email)");
    expect(redact("reset link /reset/abcdefghijklmnopqrstuvwxyz0123456789ABCD")).not.toContain("abcdefghijklmnop");
  });
});

describe("every API write is guarded", () => {
  // A write route must go through a wrapper that checks JSON + same site (or the scheduled job's secret).
  it("has no POST/PUT/PATCH/DELETE route outside the guarded wrappers", () => {
    const root = path.join(__dirname, "..", "src", "app", "api");
    const files: string[] = [];
    const walk = (d: string) => {
      for (const f of readdirSync(d)) {
        const p = path.join(d, f);
        if (statSync(p).isDirectory()) walk(p);
        else if (f === "route.ts") files.push(p);
      }
    };
    walk(root);
    const unguarded = files.filter((f) => {
      const src = readFileSync(f, "utf8");
      if (!/export (const|async function) (POST|PUT|PATCH|DELETE)\b/.test(src)) return false;
      return !/(orgRoute|userRoute|publicRoute|storeRoute|orgAiRoute|assertJsonWrite)(<[^>]*>)?\(|timingSafeEqual/.test(src);
    });
    expect(unguarded.map((f) => path.relative(root, f))).toEqual([]);
    expect(files.length).toBeGreaterThan(90);
  });
});

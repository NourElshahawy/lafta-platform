// Decision D-COST-001: with the default settings no paid outside service can
// be called, whatever keys or connected accounts exist. Every outside call in
// these tests would go through the global fetch, which is replaced by one
// that records the attempt and fails.
import { randomBytes } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { withUser } from "@/server/kernel/db";
import { paidServiceApproved, type PaidService } from "@/server/kernel/cost-policy";
import { createSession } from "@/modules/identity/service";
import { claudeProvider, paidAiApproved } from "@/modules/ai/claude";
import { documentReader, paidNoteWriter, readerKind } from "@/modules/ai/providers";
import { mailLeavesServer } from "@/modules/mail/outbox";
import { listIntegrations, savePaymob, saveWhatsApp, verifyIntegration } from "@/modules/integrations/service";
import { runOrgJobs } from "@/modules/notifications/outbox";
import { createBooking, setBookingStatus } from "@/modules/booking/service";
import { writeNote } from "@/modules/analytics/service";
import { LOCAL_SUMMARY } from "@/modules/analytics/summary";
import * as verifyRoute from "@/app/api/orgs/[orgId]/integrations/[provider]/verify/route";
import * as notesRoute from "@/app/api/orgs/[orgId]/analytics/notes/route";
import { as, newOrg, seedCatalog } from "./helpers";

const ROOT = path.join(__dirname, "..");
const SERVICES: PaidService[] = ["ai", "whatsapp", "email", "payments"];

const saved = { paid: process.env.LAFTA_PAID_SERVICES, key: process.env.ANTHROPIC_API_KEY, secret: process.env.LAFTA_SECRET_KEY, fetch: globalThis.fetch };
const outsideCalls: string[] = [];

beforeAll(() => {
  // The default: nothing approved. Keys are present on purpose: a key alone must do nothing.
  delete process.env.LAFTA_PAID_SERVICES;
  process.env.ANTHROPIC_API_KEY = "sk-ant-test-key-that-must-never-be-used";
  process.env.LAFTA_SECRET_KEY = randomBytes(32).toString("base64");
  globalThis.fetch = (async (url: string | URL | Request) => {
    outsideCalls.push(String(url instanceof Request ? url.url : url));
    throw new TypeError("outside calls are not allowed in this test");
  }) as typeof fetch;
});

afterAll(() => {
  globalThis.fetch = saved.fetch;
  for (const [k, v] of [["LAFTA_PAID_SERVICES", saved.paid], ["ANTHROPIC_API_KEY", saved.key], ["LAFTA_SECRET_KEY", saved.secret]] as const) {
    if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
});

function files(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) files(p, out);
    else if (/\.(ts|tsx|css)$/.test(name)) out.push(p);
  }
  return out;
}
const rel = (p: string) => path.relative(ROOT, p).replace(/\\/g, "/");

describe("paid services are off by default (D-COST-001)", () => {
  it("no paid service is approved without LAFTA_PAID_SERVICES, and a key alone changes nothing", async () => {
    for (const s of SERVICES) expect(paidServiceApproved(s), s).toBe(false);
    // Approving one service never approves another.
    expect(paidServiceApproved("payments", { LAFTA_PAID_SERVICES: "ai,whatsapp,email" } as never)).toBe(false);
    expect(paidServiceApproved("ai", { LAFTA_PAID_SERVICES: "payments" } as never)).toBe(false);

    expect(paidAiApproved()).toBe(false);
    expect(claudeProvider()).toBeNull();
    expect(paidNoteWriter()).toBeNull();
    expect(await readerKind()).not.toBe("paid");
    const reader = await documentReader();
    if (reader) expect(reader.model.startsWith("claude")).toBe(false);

    // Mail never leaves the server: not in development, not in production, not even with the smtp driver chosen.
    expect(mailLeavesServer({ NODE_ENV: "development" } as never)).toBe(false);
    expect(mailLeavesServer({ NODE_ENV: "production" } as never)).toBe(false);
    expect(mailLeavesServer({ NODE_ENV: "production", LAFTA_MAIL_DRIVER: "smtp" } as never)).toBe(false);
  });

  it("saved WhatsApp and Paymob accounts are never contacted: checking, reminders and the API all refuse", async () => {
    const org = await newOrg("شركة بدون تكلفة");
    const cat = await seedCatalog(org);
    await as(org.owner, org.orgId, async (tx, ctx) => {
      await saveWhatsApp(tx, ctx, { phoneNumberId: "109876543210", token: "EAAG-test-token-1234567890", reminderTemplate: "booking_reminder", language: "ar", bookingReminders: true });
      await savePaymob(tx, ctx, { apiKey: "ZXlKaGJHY2lPaUpJVXpVeE1pSXNJbl", hmacSecret: "hmac-secret-1", integrationId: "4412345" });
      // Even an account that was marked connected earlier (when sending had been approved) stays silent.
      await tx.query("UPDATE integrations SET status = 'connected', verified_at = now() WHERE provider = 'whatsapp'");
    });

    // Checking the saved keys would call the provider: refused before any call.
    await expect(verifyIntegration(org.owner.id, org.orgId, "paymob")).rejects.toMatchObject({ status: 403, code: "paid_service_off" });
    await expect(verifyIntegration(org.owner.id, org.orgId, "whatsapp")).rejects.toMatchObject({ status: 403, code: "paid_service_off" });

    // The same through the API route with a real session.
    const cookie = `lafta_session=${await withUser(null, (tx) => createSession(tx, org.owner.id))}`;
    for (const provider of ["paymob", "whatsapp"]) {
      const res = await verifyRoute.POST(
        new NextRequest(`http://app.lafta.test/api/orgs/${org.orgId}/integrations/${provider}/verify`, {
          method: "POST", headers: { host: "app.lafta.test", cookie, "content-type": "application/json" }, body: "{}",
        }),
        { params: Promise.resolve({ orgId: org.orgId, provider }) },
      );
      expect(res.status, provider).toBe(403);
      expect((await res.json()).error.code).toBe("paid_service_off");
    }
    const list = await as(org.owner, org.orgId, (tx, ctx) => listIntegrations(tx, ctx));
    expect(list.find((i) => i.provider === "paymob")!.status).toBe("unverified");

    // A confirmed booking tomorrow would get a WhatsApp reminder if sending were approved: nothing is queued or sent.
    const startsAt = new Date(Math.ceil((Date.now() + 20 * 3_600_000) / 60_000) * 60_000).toISOString();
    const bookingId = await as(org.owner, org.orgId, (tx, ctx) => createBooking(tx, ctx, { branchId: org.branchId, ...cat, startsAt }));
    await as(org.owner, org.orgId, (tx, ctx) => setBookingStatus(tx, ctx, bookingId, "confirmed")).catch(() => undefined);
    expect(await runOrgJobs(org.orgId)).toMatchObject({ queued: 0, sent: 0, failed: 0 });
    const outbox = await as(org.owner, org.orgId, (tx) => tx.query<{ status: string }>("SELECT status FROM message_outbox"));
    expect(outbox.rows.every((m) => m.status === "skipped")).toBe(true);

    // The analytics summary is written by the fixed local rules, through the service and through the API.
    await writeNote(org.owner.id, org.orgId, paidNoteWriter());
    const res = await notesRoute.POST(
      new NextRequest(`http://app.lafta.test/api/orgs/${org.orgId}/analytics/notes`, {
        method: "POST", headers: { host: "app.lafta.test", cookie, "content-type": "application/json" }, body: "{}",
      }),
      { params: Promise.resolve({ orgId: org.orgId }) },
    );
    expect([200, 201]).toContain(res.status);
    const writers = await as(org.owner, org.orgId, (tx) => tx.query<{ model: string }>("SELECT model FROM analytics_notes"));
    expect(writers.rows.map((n) => n.model)).toEqual([LOCAL_SUMMARY, LOCAL_SUMMARY]);

    expect(outsideCalls).toEqual([]);
  });
});

describe("no new outside service can slip into the code unnoticed (D-COST-001)", () => {
  const sources = [...files(path.join(ROOT, "src")), ...files(path.join(ROOT, "scripts"))];
  const text = (p: string) => readFileSync(p, "utf8");

  it("the only outside hosts named in the code are the reviewed ones", () => {
    // wa.me: a link the visitor clicks (free). fonts.*: free web fonts loaded by the browser.
    // graph.facebook.com, accept.paymob.com: called only behind LAFTA_PAID_SERVICES (whatsapp, payments).
    const reviewed = new Set(["localhost", "wa.me", "fonts.googleapis.com", "fonts.gstatic.com", "graph.facebook.com", "accept.paymob.com"]);
    const found = new Map<string, string>();
    for (const p of sources) {
      for (const m of text(p).matchAll(/https?:\/\/([a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*)/g)) {
        const host = m[1]!.toLowerCase();
        // Example addresses in comments and placeholders are not calls.
        if (host.endsWith(".example.com") || host === "example.com" || host.endsWith(".test")) continue;
        if (!reviewed.has(host)) found.set(host, rel(p));
      }
    }
    expect([...found.entries()]).toEqual([]);
  });

  it("server code reaches the network only through the gated provider module", () => {
    // Files that call fetch directly. The two screens call this app's own /api paths from the browser.
    const direct = sources.filter((p) => /(^|[^.\w])fetch\(/.test(text(p))).map(rel).sort();
    // The third is the acceptance walkthrough, which refuses any address that is not this machine.
    expect(direct).toEqual(["scripts/acceptance-check.ts", "src/app/app/logout-button.tsx", "src/app/auth-form.tsx"]);
    expect(text(path.join(ROOT, "scripts/acceptance-check.ts"))).toContain('throw new Error("the acceptance check only talks to a local app")');
    expect(text(path.join(ROOT, "src/app/app/logout-button.tsx"))).toMatch(/fetch\("\/api\//);
    // The sign-in form posts to the address its page gives it: always one of this app's own /api/auth paths.
    const endpoints = sources.flatMap((p) => [...text(p).matchAll(/endpoint="([^"]*)"/g)].map((m) => m[1]!));
    expect(endpoints.length).toBeGreaterThan(0);
    for (const e of endpoints) expect(e).toMatch(/^\/api\/auth\//);
    // Files that hand the real fetch to the provider module: both check LAFTA_PAID_SERVICES before using it.
    const handsOver = sources.filter((p) => /=\s*fetch\b/.test(text(p))).map(rel).sort();
    expect(handsOver).toEqual(["src/modules/integrations/service.ts", "src/modules/notifications/outbox.ts"]);
    for (const p of handsOver) expect(text(path.join(ROOT, p)), p).toContain("paidServiceApproved(");
    // The provider addresses live in one file, and other raw network modules are not used anywhere.
    const raw = sources.filter((p) => /from "node:(https?|net|tls|dgram)"|require\("(https?|net|tls)"\)|new WebSocket\(/.test(text(p))).map(rel);
    expect(raw).toEqual([]);
  });

  it("the paid AI SDK is imported in one gated file, and no payment, mail or SMS package is installed", () => {
    const importers = sources.filter((p) => text(p).includes("@anthropic-ai/sdk")).map(rel);
    expect(importers).toEqual(["src/modules/ai/claude.ts"]);
    expect(text(path.join(ROOT, "src/modules/ai/claude.ts"))).toMatch(/if \(!paidAiApproved\(\)\) return null;/);

    const pkg = JSON.parse(readFileSync(path.join(ROOT, "package.json"), "utf8")) as { dependencies: Record<string, string>; devDependencies: Record<string, string> };
    // A new runtime dependency must be reviewed for cost and license before it is added to this list.
    expect(Object.keys(pkg.dependencies).sort()).toEqual(["@anthropic-ai/sdk", "next", "pg", "react", "react-dom", "zod"]);
    const all = [...Object.keys(pkg.dependencies), ...Object.keys(pkg.devDependencies)].join(" ");
    expect(all).not.toMatch(/stripe|paymob|paypal|twilio|sendgrid|mailgun|resend|nodemailer|postmark|openai|aws-sdk|@aws-sdk|firebase|supabase|vonage/i);
  });

  it("the example settings ship with nothing approved and no key", () => {
    const env = readFileSync(path.join(ROOT, ".env.example"), "utf8");
    expect(env).toMatch(/^LAFTA_PAID_SERVICES=\s*$/m);
    expect(env).not.toMatch(/^\s*(ANTHROPIC_API_KEY|OPENAI_API_KEY|STRIPE_[A-Z_]+|PAYMOB_[A-Z_]+)=\S/m);
  });
});

import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addTeamMember, as, newOrg, ownerPool, seedCatalog, type TestOrg } from "./helpers";
import { withVisitor } from "@/server/kernel/db";
import { AppError } from "@/server/kernel/errors";
import { decryptSecret, encryptSecret } from "@/server/kernel/secrets";
import { createBooking } from "@/modules/booking/service";
import { createBranch } from "@/modules/orgs/service";
import { reportIncident } from "@/modules/operations/service";
import { listNotifications, markRead, unreadCount } from "@/modules/notifications/service";
import { listOutbox, runOrgJobs, runScheduler, toWhatsAppNumber } from "@/modules/notifications/outbox";
import { listIntegrations, saveWhatsApp, savePaymob, verifyIntegration } from "@/modules/integrations/service";
import { getSubscription, planOverview } from "@/modules/plans/service";
import { attentionItems } from "@/modules/dashboard/overview";
import { saveListing, sendInquiry } from "@/modules/marketplace/service";

process.env.LAFTA_SECRET_KEY = randomBytes(32).toString("base64");

const TOKEN = "EAAG-test-token-1234567890-abcd";

// A stand-in for WhatsApp and Paymob. Answers by URL and records what was sent.
function fakeHttp(opts: { send?: "ok" | "reject" | "down"; check?: "ok" | "bad" } = {}) {
  const calls: { url: string; body: unknown; auth: string | null }[] = [];
  const http = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    const headers = new Headers(init?.headers);
    calls.push({ url: u, body: init?.body ? JSON.parse(String(init.body)) : null, auth: headers.get("authorization") });
    const json = (status: number, b: unknown) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });
    if (u.includes("/messages")) {
      if (opts.send === "down") throw new TypeError("fetch failed");
      if (opts.send === "reject") return json(400, { error: { code: 132001, message: "template does not exist" } });
      return json(200, { messages: [{ id: `wamid.${calls.length}` }] });
    }
    if (u.includes("graph.facebook.com")) return opts.check === "bad" ? json(401, { error: { code: 190 } }) : json(200, { display_phone_number: "+20 10 0000 1111" });
    if (u.includes("paymob")) return opts.check === "bad" ? json(403, {}) : json(201, { token: "pm-token" });
    return json(404, {});
  }) as typeof fetch;
  return { http, calls };
}

async function connectWhatsApp(org: TestOrg, http: typeof fetch) {
  await as(org.owner, org.orgId, (tx, ctx) => saveWhatsApp(tx, ctx, {
    phoneNumberId: "109876543210", token: TOKEN, reminderTemplate: "booking_reminder", language: "ar", bookingReminders: true,
  }));
  expect(await verifyIntegration(org.owner.id, org.orgId, "whatsapp", http)).toBe("connected");
}

/** A booking that starts in `hours` from now, at a whole minute. */
async function bookIn(org: TestOrg, cat: Awaited<ReturnType<typeof seedCatalog>>, hours: number) {
  const t = new Date(Math.ceil((Date.now() + hours * 3_600_000) / 60_000) * 60_000).toISOString();
  return as(org.owner, org.orgId, (tx, ctx) => createBooking(tx, ctx, { branchId: org.branchId, ...cat, startsAt: t }));
}

describe("notifications", () => {
  it("a serious incident notifies the managers of that branch only, and each member reads only their own", async () => {
    const org = await newOrg("مطعم الحسين");
    const other = await as(org.owner, org.orgId, (tx, ctx) => createBranch(tx, ctx, { name: "فرع المعادي" }));
    const managerHere = await addTeamMember(org, "branch_manager", org.branchId);
    const managerThere = await addTeamMember(org, "branch_manager", other);

    await as(managerHere, org.orgId, (tx, ctx) => reportIncident(tx, ctx, { branchId: org.branchId, title: "تسريب غاز في المطبخ", category: "safety", severity: "low" }));
    expect(await as(managerHere, org.orgId, (tx, ctx) => unreadCount(tx, ctx))).toBe(0);

    await as(managerHere, org.orgId, (tx, ctx) => reportIncident(tx, ctx, { branchId: org.branchId, title: "تسريب غاز في المطبخ", category: "safety", severity: "critical" }));
    const mine = await as(managerHere, org.orgId, (tx, ctx) => listNotifications(tx, ctx));
    expect(mine.map((n) => n.title)).toEqual(["حادثة حرجة: تسريب غاز في المطبخ"]);
    expect(mine[0]!.href).toBe("/app/ops/incidents");
    expect(await as(org.owner, org.orgId, (tx, ctx) => unreadCount(tx, ctx))).toBe(1);
    expect(await as(managerThere, org.orgId, (tx, ctx) => unreadCount(tx, ctx))).toBe(0);

    // Marking read is per person.
    await as(managerHere, org.orgId, (tx, ctx) => markRead(tx, ctx));
    expect(await as(managerHere, org.orgId, (tx, ctx) => unreadCount(tx, ctx))).toBe(0);
    expect(await as(org.owner, org.orgId, (tx, ctx) => unreadCount(tx, ctx))).toBe(1);
    // Nobody can read someone else's notifications by id.
    const seen = await as(managerThere, org.orgId, (tx, ctx) => markRead(tx, ctx, mine[0]!.id));
    expect(seen).toBe(0);
  });

  it("a visitor's question from the marketplace notifies the people who handle leads", async () => {
    const org = await newOrg("صالون ليالي");
    const accountant = await addTeamMember(org, "accountant");
    const slug = `layaly-${Date.now().toString(36)}`;
    await as(org.owner, org.orgId, (tx, ctx) => saveListing(tx, ctx, {
      name: "صالون ليالي", slug, category: "beauty", city: "الجيزة", area: "الدقي", tagline: "شعر ومكياج", phone: "0233334444", isListed: true,
    }));
    await withVisitor((tx, enter) => sendInquiry(tx, enter, slug, { name: "منى", phone: "01122223333", message: "عايزة ميعاد يوم الخميس" }));
    const n = await as(org.owner, org.orgId, (tx, ctx) => listNotifications(tx, ctx));
    expect(n[0]).toMatchObject({ kind: "lead_marketplace", title: "عميل محتمل من دليل لفتة: منى", href: "/app/crm" });
    expect(await as(accountant, org.orgId, (tx, ctx) => unreadCount(tx, ctx))).toBe(0);
  });
});

describe("integrations", () => {
  // Even checking a saved key calls the outside service, so it needs approval (D-COST-001); these tests approve it.
  const before = process.env.LAFTA_PAID_SERVICES;
  beforeAll(() => { process.env.LAFTA_PAID_SERVICES = "whatsapp,payments"; });
  afterAll(() => { process.env.LAFTA_PAID_SERVICES = before; });

  it("secrets are encrypted, never returned, and bound to their company", async () => {
    const org = await newOrg("عيادة الشفاء");
    const { http } = fakeHttp();
    await connectWhatsApp(org, http);
    const row = (await as(org.owner, org.orgId, (tx) =>
      tx.query<{ secret_enc: string; config: Record<string, unknown> }>("SELECT secret_enc, config FROM integrations"))).rows[0]!;
    expect(row.secret_enc).not.toContain(TOKEN);
    expect(JSON.stringify(row.config)).not.toContain(TOKEN);
    expect(decryptSecret(row.secret_enc, `${org.orgId}:whatsapp`)).toBe(TOKEN);
    expect(() => decryptSecret(row.secret_enc, `${randomBytes(16).toString("hex")}:whatsapp`)).toThrow();

    const view = await as(org.owner, org.orgId, (tx, ctx) => listIntegrations(tx, ctx));
    expect(JSON.stringify(view)).not.toContain(TOKEN);
    expect(view[0]).toMatchObject({ provider: "whatsapp", status: "connected", secretHint: "…abcd" });
    expect(view[0]!.config.displayNumber).toBe("+20 10 0000 1111");

    // Saving again without a token keeps the saved one.
    await as(org.owner, org.orgId, (tx, ctx) => saveWhatsApp(tx, ctx, { phoneNumberId: "109876543210", token: "", bookingReminders: false }));
    const again = await as(org.owner, org.orgId, (tx) => tx.query<{ secret_enc: string }>("SELECT secret_enc FROM integrations"));
    expect(decryptSecret(again.rows[0]!.secret_enc, `${org.orgId}:whatsapp`)).toBe(TOKEN);
    expect(encryptSecret("x", "a")).not.toBe(encryptSecret("x", "a"));
  });

  it("wrong credentials are recorded as failed and shown on the dashboard; only owners and admins can manage them", async () => {
    const org = await newOrg("متجر البركة");
    await as(org.owner, org.orgId, (tx, ctx) => savePaymob(tx, ctx, { apiKey: "ZXlKaGJHY2lPaUpJVXpVeE1pSXNJbl", hmacSecret: "hmac-secret-1", integrationId: "4412345" }));
    expect(await verifyIntegration(org.owner.id, org.orgId, "paymob", fakeHttp({ check: "bad" }).http)).toBe("failed");
    const v = await as(org.owner, org.orgId, (tx, ctx) => listIntegrations(tx, ctx));
    expect(v[0]).toMatchObject({ provider: "paymob", status: "failed", lastError: "bad_credentials" });
    const alerts = await as(org.owner, org.orgId, (tx, ctx) => attentionItems(tx, ctx));
    expect(alerts.map((a) => a.key)).toContain("integration_failed");

    const manager = await addTeamMember(org, "branch_manager", org.branchId);
    await expect(as(manager, org.orgId, (tx, ctx) => listIntegrations(tx, ctx))).rejects.toMatchObject({ code: "forbidden" });
    await expect(as(org.owner, org.orgId, (tx, ctx) => saveWhatsApp(tx, ctx, { phoneNumberId: "123456", token: "" })))
      .rejects.toMatchObject({ code: "secret_required" });
  });
});

describe("booking reminders over WhatsApp", () => {
  // Sending costs money, so it is off by default (decision D-COST-001); these tests approve it.
  const before = process.env.LAFTA_PAID_SERVICES;
  beforeAll(() => { process.env.LAFTA_PAID_SERVICES = "whatsapp"; });
  afterAll(() => { process.env.LAFTA_PAID_SERVICES = before; });

  it("sends nothing while WhatsApp sending is not approved, even with a connected account", async () => {
    const org = await newOrg("مركز نور");
    const cat = await seedCatalog(org);
    const fake = fakeHttp();
    await connectWhatsApp(org, fake.http);
    await bookIn(org, cat, 20);
    process.env.LAFTA_PAID_SERVICES = "";
    try {
      const sentBefore = fake.calls.filter((c) => c.url.endsWith("/messages")).length;
      expect(await runOrgJobs(org.orgId, fake.http)).toMatchObject({ queued: 0, sent: 0 });
      expect(fake.calls.filter((c) => c.url.endsWith("/messages")).length).toBe(sentBefore);
    } finally {
      process.env.LAFTA_PAID_SERVICES = "whatsapp";
    }
    expect(await runOrgJobs(org.orgId, fake.http)).toMatchObject({ queued: 1, sent: 1 });
  });

  it("queues one reminder per booking, sends it once with the template, and never twice", async () => {
    const org = await newOrg("عيادة د. هالة");
    const cat = await seedCatalog(org);
    const fake = fakeHttp();
    await connectWhatsApp(org, fake.http);
    const tomorrow = await bookIn(org, cat, 20);
    await bookIn(org, cat, 60); // too far ahead for now

    const first = await runOrgJobs(org.orgId, fake.http);
    expect(first).toMatchObject({ queued: 1, sent: 1, failed: 0 });
    const sent = fake.calls.filter((c) => c.url.endsWith("/messages"));
    expect(sent).toHaveLength(1);
    expect(sent[0]!.auth).toBe(`Bearer ${TOKEN}`);
    expect(sent[0]!.body).toMatchObject({ to: "201000000000", type: "template", template: { name: "booking_reminder", language: { code: "ar" } } });
    const params = (sent[0]!.body as { template: { components: { parameters: { text: string }[] }[] } }).template.components[0]!.parameters.map((p) => p.text);
    expect(params[0]).toBe("أحمد");
    expect(params[1]).toBe("كشف");
    expect(params[3]).toBe("عيادة د. هالة");

    const again = await runOrgJobs(org.orgId, fake.http);
    expect(again).toMatchObject({ queued: 0, sent: 0 });
    expect(fake.calls.filter((c) => c.url.endsWith("/messages"))).toHaveLength(1);
    const box = await as(org.owner, org.orgId, (tx) => listOutbox(tx));
    expect(box).toHaveLength(1);
    expect(box[0]).toMatchObject({ status: "sent", to: "+201000000000", attempts: 1 });
    const ref = await as(org.owner, org.orgId, (tx) => tx.query("SELECT ref_id FROM message_outbox"));
    expect(ref.rows[0].ref_id).toBe(tomorrow);
  });

  it("a network error is retried, a rejected template fails and shows on the dashboard", async () => {
    const org = await newOrg("عيادة الأمل");
    const cat = await seedCatalog(org);
    await connectWhatsApp(org, fakeHttp().http);
    await bookIn(org, cat, 10);

    expect(await runOrgJobs(org.orgId, fakeHttp({ send: "down" }).http)).toMatchObject({ queued: 1, failed: 1 });
    let box = await as(org.owner, org.orgId, (tx) => listOutbox(tx));
    expect(box[0]).toMatchObject({ status: "pending", lastError: "unreachable", attempts: 1 });

    // Make it due again now and send with a template that WhatsApp rejects.
    await as(org.owner, org.orgId, (tx) => tx.query("UPDATE message_outbox SET send_after = now()"));
    expect(await runOrgJobs(org.orgId, fakeHttp({ send: "reject" }).http)).toMatchObject({ failed: 1 });
    box = await as(org.owner, org.orgId, (tx) => listOutbox(tx));
    expect(box[0]).toMatchObject({ status: "failed", lastError: "rejected_132001", attempts: 2 });
    const alerts = await as(org.owner, org.orgId, (tx, ctx) => attentionItems(tx, ctx));
    expect(alerts.find((a) => a.key === "messages_failed")?.count).toBe(1);
  });

  it("without WhatsApp nothing is queued; the scheduler only runs companies that are due", async () => {
    const org = await newOrg("سبا الياسمين", "salon");
    const cat = await seedCatalog(org);
    await bookIn(org, cat, 5);
    const fake = fakeHttp();
    expect(await runOrgJobs(org.orgId, fake.http)).toMatchObject({ queued: 0, sent: 0 });
    // Just ran, so it is not due again for a while.
    expect(await runOrgJobs(org.orgId, fake.http, { onlyIfDue: true })).toMatchObject({ queued: 0, sent: 0, failed: 0, skipped: 0 });
    await runScheduler(fake.http, 500);
    const due = await withVisitor((tx) => tx.query<{ later: boolean }>("SELECT due_at > now() AS later FROM scheduler_directory WHERE org_id = $1", [org.orgId]));
    expect(due.rows[0]!.later).toBe(true);
    expect(await as(org.owner, org.orgId, (tx) => listOutbox(tx))).toHaveLength(0);
    expect(fake.calls).toHaveLength(0);
  });

  it("turns Egyptian mobile numbers into WhatsApp numbers and leaves out landlines", () => {
    expect(toWhatsAppNumber("010 1234 5678")).toBe("+201012345678");
    expect(toWhatsAppNumber("+201112345678")).toBe("+201112345678");
    expect(toWhatsAppNumber("00201212345678")).toBeNull();
    expect(toWhatsAppNumber("0223456789")).toBeNull();
    expect(toWhatsAppNumber(null)).toBeNull();
  });
});

describe("LAFTA plans", () => {
  it("a new company starts a 14-day trial and cannot change its own plan", async () => {
    const org = await newOrg("مخبز الفلاحين");
    const s = await as(org.owner, org.orgId, (tx) => getSubscription(tx));
    expect(s).toMatchObject({ status: "trialing", expired: false });
    expect(s.plan.key).toBe("trial");
    expect(s.daysLeft).toBe(14);
    await expect(as(org.owner, org.orgId, (tx) => tx.query("UPDATE subscriptions SET plan = 'pro', status = 'active'")))
      .rejects.toThrow(/permission denied/);
    const o = await as(org.owner, org.orgId, (tx, ctx) => planOverview(tx, ctx));
    expect(o.usage).toMatchObject({ branches: 1, members: 1, aiDocsThisMonth: 0 });
  });

  it("refuses a branch over the plan's limit, and everything new once the trial has ended", async () => {
    const org = await newOrg("سلسلة صيدليات الشفا");
    // The trial allows 3 branches.
    for (const name of ["فرع مصر الجديدة", "فرع الزمالك"]) await as(org.owner, org.orgId, (tx, ctx) => createBranch(tx, ctx, { name }));
    await expect(as(org.owner, org.orgId, (tx, ctx) => createBranch(tx, ctx, { name: "فرع رابع" }))).rejects.toMatchObject({ code: "plan_limit", status: 402 });

    // LAFTA moves the company to the pro plan (as scripts/set-plan.ts does).
    await setPlanAsOwner(org.orgId, "UPDATE subscriptions SET plan = 'pro', status = 'active', current_period_end = now() + interval '1 month' WHERE org_id = $1");
    await as(org.owner, org.orgId, (tx, ctx) => createBranch(tx, ctx, { name: "فرع رابع" }));

    // A trial that has ended refuses new members.
    const late = await newOrg("مطعم أبو شقرة");
    await setPlanAsOwner(late.orgId, "UPDATE subscriptions SET trial_ends_at = now() - interval '1 day' WHERE org_id = $1");
    expect((await as(late.owner, late.orgId, (tx) => getSubscription(tx))).expired).toBe(true);
    await expect(addTeamMember(late, "receptionist")).rejects.toBeInstanceOf(AppError);
    const alerts = await as(late.owner, late.orgId, (tx, ctx) => attentionItems(tx, ctx));
    expect(alerts.map((a) => a.key)).toContain("plan_expired");
  });
});

async function setPlanAsOwner(orgId: string, sql: string) {
  const c = await ownerPool.connect();
  try {
    await c.query("BEGIN");
    await c.query("SELECT set_config('app.org_id', $1, true)", [orgId]);
    const r = await c.query(sql, [orgId]);
    expect(r.rowCount).toBe(1);
    await c.query("COMMIT");
  } finally {
    c.release();
  }
}

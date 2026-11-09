// Decision D-COST-003: the OCR allowance renews on the 1st of each calendar
// month and unused units do not carry over. Which time zone draws the month
// line is still open: by default the company's own (Africa/Cairo here), or
// LAFTA_OCR_PERIOD_TIMEZONE for every company.
import { describe, expect, it } from "vitest";
import { as, newOrg, type TestOrg } from "./helpers";
import type { AiProvider, DocumentReading } from "@/modules/ai/claude";
import { readDocument, uploadDocument } from "@/modules/ai/documents";
import { assertWithinPlan, ocrPeriodTimeZone, planOverview, usage } from "@/modules/plans/service";

const env = (e: Record<string, string>) => e as unknown as NodeJS.ProcessEnv;
const CAIRO = env({});
const UTC = env({ LAFTA_OCR_PERIOD_TIMEZONE: "UTC" });
// Cairo is UTC+2 in November and December 2026.
const at = (cairoLocal: string) => new Date(`${cairoLocal}+02:00`);

let seq = 0;
const jpeg = () => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from(`renewal-${Date.now()}-${++seq}-${"z".repeat(32)}`)]);

async function doc(org: TestOrg): Promise<string> {
  return (await as(org.owner, org.orgId, (tx, ctx) => uploadDocument(tx, ctx, { branchId: org.branchId, fileName: "f.jpg", content: jpeg() }))).id;
}

/** Records completed, charged readings at the given moments (as the reading path would). */
async function readingsAt(org: TestOrg, when: Date[], outcome: "read" | "running" = "read"): Promise<void> {
  const id = await doc(org);
  await as(org.owner, org.orgId, async (tx) => {
    for (const w of when) {
      await tx.query("INSERT INTO ocr_usage (org_id, document_id, engine, outcome, created_at) VALUES ($1, $2, 'local:test', $3, $4)", [org.orgId, id, outcome, w]);
    }
  });
}
const used = (org: TestOrg, when: Date, e = CAIRO) => as(org.owner, org.orgId, async (tx) => (await usage(tx, when, e)).aiDocsThisMonth);

describe("the allowance renews on the 1st of each calendar month", () => {
  it("usage on November 30 does not reduce December's allowance; the line is midnight on the 1st", async () => {
    const org = await newOrg();
    await readingsAt(org, [at("2026-11-30T09:00:00"), at("2026-11-30T23:30:00"), at("2026-11-30T23:59:59")]);
    await readingsAt(org, [at("2026-12-01T00:00:00"), at("2026-12-01T00:30:00")]);
    expect(await used(org, at("2026-11-30T23:59:59"))).toBe(3);
    expect(await used(org, at("2026-12-01T00:00:00"))).toBe(2);
    expect(await used(org, at("2026-12-31T23:59:00"))).toBe(2);
    expect(await used(org, at("2027-01-01T00:00:00"))).toBe(0);
  });

  it("the period shown is the 1st 00:00 to the next 1st 00:00 in the company's time zone", async () => {
    const org = await newOrg();
    const p = await as(org.owner, org.orgId, async (tx) => (await usage(tx, at("2026-12-15T12:00:00"), CAIRO)).ocrPeriod);
    expect(p).toEqual({ start: "2026-11-30T22:00:00.000Z", end: "2026-12-31T22:00:00.000Z", timeZone: "Africa/Cairo" });
    // The settings screen gets the same period, for the current month.
    const o = await as(org.owner, org.orgId, (tx, ctx) => planOverview(tx, ctx));
    expect(o.usage.ocrPeriod.timeZone).toBe("Africa/Cairo");
    expect(new Date(o.usage.ocrPeriod.start).getTime()).toBeLessThanOrEqual(Date.now());
    expect(new Date(o.usage.ocrPeriod.end).getTime()).toBeGreaterThan(Date.now());
  });
});

describe("unused units do not carry over", () => {
  it("an unused November does not raise December's limit, and a full December does not touch January", async () => {
    const org = await newOrg();
    // The trial's code default is 30 units (provisional, Q-COST-01). November: nothing used.
    await readingsAt(org, Array.from({ length: 30 }, (_, i) => at(`2026-12-02T10:${String(i).padStart(2, "0")}:00`)));
    const check = (when: Date) => as(org.owner, org.orgId, (tx) => assertWithinPlan(tx, "aiDocs", when));
    await check(at("2026-11-20T10:00:00"));
    await expect(check(at("2026-12-20T10:00:00"))).rejects.toMatchObject({ code: "plan_limit" });
    await check(at("2027-01-01T00:00:00"));
  });
});

describe("open points stay configurable and D-COST-002 still holds at the line", () => {
  it("one setting moves the month line for every company; companies never see each other's units", async () => {
    const a = await newOrg("شركة أ");
    const b = await newOrg("شركة ب");
    // 01:00 on December 1 in Cairo is 23:00 on November 30 in UTC.
    await readingsAt(a, [at("2026-12-01T01:00:00")]);
    expect(await used(a, at("2026-12-10T12:00:00"), CAIRO)).toBe(1);
    expect(await used(a, at("2026-12-10T12:00:00"), UTC)).toBe(0);
    expect(await used(a, at("2026-11-30T23:30:00"), UTC)).toBe(1);
    expect(await used(b, at("2026-12-10T12:00:00"), CAIRO)).toBe(0);
    expect(await used(b, at("2026-11-30T23:30:00"), UTC)).toBe(0);
    expect(ocrPeriodTimeZone(UTC)).toBe("UTC");
    expect(() => ocrPeriodTimeZone(env({ LAFTA_OCR_PERIOD_TIMEZONE: "Mars/Olympus" }))).toThrow();
  });

  it("a reading started before midnight on the 30th counts once, in November only", async () => {
    const org = await newOrg();
    // Reserved at 23:55 on November 30; it finished after midnight.
    await readingsAt(org, [at("2026-11-30T23:55:00")]);
    expect(await used(org, at("2026-11-30T23:58:00"))).toBe(1);
    expect(await used(org, at("2026-12-01T00:05:00"))).toBe(0);
    // A reservation still running at the line holds November's place only.
    const org2 = await newOrg();
    await readingsAt(org2, [at("2026-11-30T23:58:00")], "running");
    expect(await used(org2, at("2026-11-30T23:59:00"))).toBe(1);
    expect(await used(org2, at("2026-12-01T00:01:00"))).toBe(0);
  });

  it("failures and duplicates stay free in the new month (D-COST-002)", async () => {
    const org = await newOrg();
    const reading: DocumentReading = {
      isInvoice: true, supplierName: "مورد", supplierTaxId: "", invoiceNumber: "1", date: "2026-10-03", currency: "EGP",
      lines: [], subtotal: 1000, vat: 140, total: 1140, kind: "general", notes: "",
    };
    const ok: AiProvider = { model: "local:test:parser-v1", readDocument: async () => reading };
    const broken: AiProvider = { model: "local:test:parser-v1", readDocument: async () => { throw new Error("crash"); } };
    const content = jpeg();
    const d = (await as(org.owner, org.orgId, (tx, ctx) => uploadDocument(tx, ctx, { branchId: org.branchId, fileName: "a.jpg", content }))).id;
    await expect(readDocument(org.owner.id, org.orgId, d, broken)).rejects.toThrow("crash");
    expect(await as(org.owner, org.orgId, async (tx) => (await usage(tx)).aiDocsThisMonth)).toBe(0);
    await readDocument(org.owner.id, org.orgId, d, ok);
    const again = await as(org.owner, org.orgId, (tx, ctx) => uploadDocument(tx, ctx, { branchId: org.branchId, fileName: "b.jpg", content }));
    expect(again.duplicate).toBe(true);
    expect(await as(org.owner, org.orgId, async (tx) => (await usage(tx)).aiDocsThisMonth)).toBe(1);
  });
});

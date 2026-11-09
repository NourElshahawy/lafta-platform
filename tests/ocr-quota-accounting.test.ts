// Decision D-COST-002: how the monthly OCR quota is counted.
// 1. The same file again in the same company uses no new unit.
// 2. A completed reading uses exactly one unit, even with missing fields.
// 3. An engine that fails, times out or never runs uses nothing.
// 4. Typing the fields by hand uses nothing.
// 5. Concurrent requests and retries never charge twice.
import { describe, expect, it } from "vitest";
import { addTeamMember, as, newOrg, type TestOrg } from "./helpers";
import { AppError } from "@/server/kernel/errors";
import { orgToday } from "@/server/kernel/numbers";
import { createBranch } from "@/modules/orgs/service";
import type { AiProvider, DocumentReading } from "@/modules/ai/claude";
import { getDocument, postDocument, readDocument, uploadDocument } from "@/modules/ai/documents";
import { parseInvoiceText } from "@/modules/ai/invoice-parser";
import { usage } from "@/modules/plans/service";
import type { User } from "@/modules/identity/service";

const FULL: DocumentReading = {
  isInvoice: true, supplierName: "مورد", supplierTaxId: "", invoiceNumber: "1", date: "2026-10-03", currency: "EGP",
  lines: [], subtotal: 1000, vat: 140, total: 1140, kind: "general", notes: "",
};

function engine(opts: { delayMs?: number; fail?: unknown; reading?: DocumentReading; model?: string } = {}): AiProvider & { calls: number } {
  const p = {
    model: opts.model ?? "local:test:parser-v1", calls: 0,
    async readDocument() {
      p.calls++;
      if (opts.delayMs) await new Promise((r) => setTimeout(r, opts.delayMs));
      if (opts.fail) throw opts.fail;
      return opts.reading ?? FULL;
    },
  };
  return p;
}

let seq = 0;
const jpeg = (seed = `${Date.now()}-${++seq}`) =>
  Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from(`ocr-quota-${seed}-${"y".repeat(32)}`)]);
const units = async (org: TestOrg) => (await as(org.owner, org.orgId, (tx) => usage(tx))).aiDocsThisMonth;
const upload = (org: TestOrg, who: User, branchId: string, content: Buffer) =>
  as(who, org.orgId, (tx, ctx) => uploadDocument(tx, ctx, { branchId, fileName: "f.jpg", content }));

describe("rule 1: the same file again uses no new unit", () => {
  it("50 uploads one after the other and 10 at once: one document, one job, one unit", async () => {
    const org = await newOrg();
    const ai = engine();
    const file = jpeg();
    for (let i = 0; i < 50; i++) {
      const u = await upload(org, org.owner, org.branchId, file);
      await readDocument(org.owner.id, org.orgId, u.id, ai);
    }
    const burst = await Promise.all(Array.from({ length: 10 }, () => upload(org, org.owner, org.branchId, file)));
    await Promise.all(burst.map((u) => readDocument(org.owner.id, org.orgId, u.id, ai)));
    expect(new Set(burst.map((u) => u.id)).size).toBe(1);
    expect(ai.calls).toBe(1);
    expect(await units(org)).toBe(1);
  });

  it("the same bytes in two branches, read at the same moment by people who each see one branch: charged once, nothing shared", async () => {
    const org = await newOrg();
    const b2 = await as(org.owner, org.orgId, (tx, ctx) => createBranch(tx, ctx, { name: "فرع ٢" }));
    const one = await addTeamMember(org, "accountant", org.branchId);
    const two = await addTeamMember(org, "accountant", b2);
    const file = jpeg();
    const d1 = await upload(org, one, org.branchId, file);
    const d2 = await upload(org, two, b2, file);
    expect(d1.id).not.toBe(d2.id);
    const ai = engine({ delayMs: 200 });
    await Promise.all([readDocument(one.id, org.orgId, d1.id, ai), readDocument(two.id, org.orgId, d2.id, ai)]);
    expect(await units(org)).toBe(1);
    // Each still sees only their own branch.
    await expect(as(one, org.orgId, (tx, ctx) => getDocument(tx, ctx, d2.id))).rejects.toMatchObject({ status: 403 });
    await expect(as(two, org.orgId, (tx, ctx) => getDocument(tx, ctx, d1.id))).rejects.toMatchObject({ status: 403 });
  });

  it("a newer reader version reads again without a new unit", async () => {
    const org = await newOrg();
    const d = await upload(org, org.owner, org.branchId, jpeg());
    await readDocument(org.owner.id, org.orgId, d.id, engine());
    await as(org.owner, org.orgId, (tx) => tx.query("UPDATE ai_documents SET status = 'uploaded' WHERE id = $1", [d.id]));
    const v2 = engine({ model: "local:test:parser-v2" });
    expect(await readDocument(org.owner.id, org.orgId, d.id, v2)).toBe("read");
    expect(v2.calls).toBe(1);
    expect(await units(org)).toBe(1);
  });

  it("each company pays for its own reading; nothing crosses companies", async () => {
    const a = await newOrg("شركة أ");
    const b = await newOrg("شركة ب");
    const file = jpeg();
    const ai = engine();
    await readDocument(a.owner.id, a.orgId, (await upload(a, a.owner, a.branchId, file)).id, ai);
    await readDocument(b.owner.id, b.orgId, (await upload(b, b.owner, b.branchId, file)).id, ai);
    expect(ai.calls).toBe(2);
    expect(await units(a)).toBe(1);
    expect(await units(b)).toBe(1);
  });
});

describe("rule 2: a completed reading uses exactly one unit", () => {
  it("even when fields are missing, or the file turns out not to be an invoice", async () => {
    const org = await newOrg();
    const partial = parseInvoiceText("مورد بدون إجمالي\nبعض الكلام");
    expect(partial.warnings.length).toBeGreaterThan(0);
    const p = await upload(org, org.owner, org.branchId, jpeg());
    expect(await readDocument(org.owner.id, org.orgId, p.id, engine({ reading: partial.reading }))).toBe("read");
    expect(await units(org)).toBe(1);
    const n = await upload(org, org.owner, org.branchId, jpeg());
    await readDocument(org.owner.id, org.orgId, n.id, engine({ reading: { ...FULL, isInvoice: false } }));
    expect(await as(org.owner, org.orgId, (tx, ctx) => getDocument(tx, ctx, n.id))).toMatchObject({ error: "not_invoice" });
    expect(await units(org)).toBe(2);
    // Reading the same document again with the same reader: no new job, no new unit.
    expect(await readDocument(org.owner.id, org.orgId, p.id, engine({ reading: partial.reading }))).toBe("read");
    expect(await units(org)).toBe(2);
  });
});

describe("rule 3: an engine that fails uses nothing", () => {
  it("timeout, unreadable output, a crash and a missing engine are not charged; a retry that completes is charged once", async () => {
    const org = await newOrg();
    const d = await upload(org, org.owner, org.branchId, jpeg());
    expect(await readDocument(org.owner.id, org.orgId, d.id, engine({ fail: new AppError(422, "ocr_timeout", "slow") }))).toBe("failed");
    expect(await readDocument(org.owner.id, org.orgId, d.id, engine({ fail: new AppError(422, "ocr_unreadable", "bad") }))).toBe("failed");
    await expect(readDocument(org.owner.id, org.orgId, d.id, engine({ fail: new Error("segfault") }))).rejects.toThrow("segfault");
    expect(await readDocument(org.owner.id, org.orgId, d.id, engine({ fail: new AppError(503, "ocr_unavailable", "none") }))).toBe("failed");
    expect(await units(org)).toBe(0);
    // Retry after the timeout: it completes and is charged once.
    const ok = engine();
    expect(await readDocument(org.owner.id, org.orgId, d.id, ok)).toBe("read");
    expect(await readDocument(org.owner.id, org.orgId, d.id, ok)).toBe("read");
    expect(ok.calls).toBe(1);
    expect(await units(org)).toBe(1);
    // A failed reading of another copy is never handed out as a result.
    const e = await upload(org, org.owner, org.branchId, jpeg());
    await readDocument(org.owner.id, org.orgId, e.id, engine({ fail: new AppError(422, "ocr_timeout", "slow") }));
    expect(await units(org)).toBe(1);
  });

  it("failures never eat the monthly quota, and a reservation left by a crash is given back by itself", async () => {
    const org = await newOrg();
    // A reservation from a job that died eleven minutes ago.
    const stuck = await upload(org, org.owner, org.branchId, jpeg());
    await as(org.owner, org.orgId, (tx) => tx.query(
      "INSERT INTO ocr_usage (org_id, document_id, engine, created_at) VALUES ($1, $2, 'local:test', now() - interval '11 minutes')", [org.orgId, stuck.id]));
    expect(await units(org)).toBe(0);
    // The trial's code default is 30 (provisional, Q-COST-01). 40 failures, then 30 completed readings fit.
    for (let i = 0; i < 40; i++) {
      const d = await upload(org, org.owner, org.branchId, jpeg());
      await readDocument(org.owner.id, org.orgId, d.id, engine({ fail: new AppError(422, "ocr_timeout", "slow") }));
    }
    expect(await units(org)).toBe(0);
    for (let i = 0; i < 30; i++) {
      const d = await upload(org, org.owner, org.branchId, jpeg());
      await readDocument(org.owner.id, org.orgId, d.id, engine());
    }
    expect(await units(org)).toBe(30);
    const over = await upload(org, org.owner, org.branchId, jpeg());
    await expect(readDocument(org.owner.id, org.orgId, over.id, engine())).rejects.toMatchObject({ code: "plan_limit" });
  });
});

describe("rule 4: typing by hand uses nothing", () => {
  it("a document typed and posted without reading uses no unit, and posts once", async () => {
    const org = await newOrg();
    const d = await upload(org, org.owner, org.branchId, jpeg());
    const today = await as(org.owner, org.orgId, (tx) => orgToday(tx));
    const post = () => as(org.owner, org.orgId, (tx, ctx) => postDocument(tx, ctx, d.id, {
      date: today, supplierName: "مورد", accountCode: "5101", subtotal: 5000, paidFrom: "cash",
    }));
    await post();
    await expect(post()).rejects.toMatchObject({ code: "bad_transition" });
    expect(await units(org)).toBe(0);
    const ex = await as(org.owner, org.orgId, (tx) => tx.query("SELECT count(*)::int AS n FROM expenses"));
    expect(ex.rows[0]!.n).toBe(1);
  });
});

describe("rule 5: concurrent requests never charge twice", () => {
  it("five reads of one document at once run one job and use one unit; no expense is posted by reading", async () => {
    const org = await newOrg();
    const d = await upload(org, org.owner, org.branchId, jpeg());
    const ai = engine({ delayMs: 200 });
    const out = await Promise.all(Array.from({ length: 5 }, () => readDocument(org.owner.id, org.orgId, d.id, ai)));
    expect(out.filter((s) => s === "read")).toHaveLength(1);
    expect(ai.calls).toBe(1);
    expect(await units(org)).toBe(1);
    const ex = await as(org.owner, org.orgId, (tx) => tx.query("SELECT count(*)::int AS n FROM expenses"));
    expect(ex.rows[0]!.n).toBe(0);
  });
});

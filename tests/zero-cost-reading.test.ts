// Decision D-COST-001: reading invoices without paid services. These tests
// follow the acceptance list in the founder's zero-cost change request.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { addTeamMember, as, newOrg, type TestOrg } from "./helpers";
import { AppError } from "@/server/kernel/errors";
import { orgToday } from "@/server/kernel/numbers";
import { paidServiceApproved } from "@/server/kernel/cost-policy";
import { createBranch } from "@/modules/orgs/service";
import { claudeProvider, paidAiApproved, type AiProvider, type DocumentReading } from "@/modules/ai/claude";
import { getDocument, postDocument, readDocument, uploadDocument } from "@/modules/ai/documents";
import { engineName, localProvider, localTools } from "@/modules/ai/local";
import { normalizeText, parseInvoiceText } from "@/modules/ai/invoice-parser";
import { analyticsReport, latestNote, writeNote } from "@/modules/analytics/service";
import { trialBalance } from "@/modules/ledger/service";
import { usage } from "@/modules/plans/service";

const env = (e: Record<string, string>) => e as unknown as NodeJS.ProcessEnv;

const READING: DocumentReading = {
  isInvoice: true, supplierName: "شركة الكهرباء", supplierTaxId: "", invoiceNumber: "E-1", date: "2026-10-03", currency: "EGP",
  lines: [], subtotal: 100000, vat: 14000, total: 114000, kind: "utilities", notes: "",
};

/** A reader that counts its jobs; optionally slow or failing. */
function counting(opts: { delayMs?: number; fail?: unknown; model?: string } = {}): AiProvider & { calls: number } {
  const p = {
    model: opts.model ?? "local:test:parser-v1", calls: 0,
    async readDocument() {
      p.calls++;
      if (opts.delayMs) await new Promise((r) => setTimeout(r, opts.delayMs));
      if (opts.fail) throw opts.fail;
      return READING;
    },
  };
  return p;
}

let n = 0;
/** A different small JPEG each call (same bytes when given the same seed). */
const jpeg = (seed = ++n) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from(`lafta-test-${seed}-${"x".repeat(40)}`)]);

/** Runs SQL inside the company, as the app does (row-level security applies). */
const sql = (org: TestOrg, text: string, params: unknown[] = []) => as(org.owner, org.orgId, (tx) => tx.query(text, params));
const ocrRows = async (org: TestOrg) => (await sql(org, "SELECT count(*)::int AS n FROM ocr_usage")).rows[0]!.n as number;
/** Quota units used this month (D-COST-002). */
const units = async (org: TestOrg) => (await as(org.owner, org.orgId, (tx) => usage(tx))).aiDocsThisMonth;

describe("paid services are off by default", () => {
  it("an API key alone does not turn on the paid AI, and there is no hidden fallback", () => {
    expect(paidAiApproved(env({ ANTHROPIC_API_KEY: "sk-test" }))).toBe(false);
    expect(paidAiApproved(env({ LAFTA_PAID_SERVICES: "ai" }))).toBe(false);
    expect(paidAiApproved(env({ LAFTA_PAID_SERVICES: "whatsapp, ai", ANTHROPIC_API_KEY: "sk-test" }))).toBe(true);
    expect(paidServiceApproved("whatsapp", {} as NodeJS.ProcessEnv)).toBe(false);
    // The test run has no approval, whatever keys the machine has.
    expect(claudeProvider()).toBeNull();
  });

  it("the analytics summary is written locally from the report, with no AI and no network", async () => {
    const org = await newOrg("مركز الأمل");
    const note = await writeNote(org.owner.id, org.orgId);
    expect(note.body.startsWith("• ")).toBe(true);
    const stored = await sql(org, "SELECT model FROM analytics_notes WHERE id = $1", [note.id]);
    expect(stored.rows[0]!.model).toBe("local-summary-v1");
    expect(await as(org.owner, org.orgId, (tx, ctx) => latestNote(tx, ctx))).toMatchObject({ body: note.body });
    const a = await as(org.owner, org.orgId, (tx, ctx) => analyticsReport(tx, ctx));
    // Every number in the summary comes from the report; with no activity it says so instead of inventing any.
    if (a.thisMonth.revenue === 0 && a.lastMonth.revenue === 0) expect(note.body).toContain("لسه مفيش أرقام كفاية");
  });
});

describe("the same file is read once", () => {
  it("50 uploads of the same bytes make one document and at most one reading job", async () => {
    const org = await newOrg();
    const ai = counting();
    const file = jpeg();
    const ids = new Set<string>();
    let duplicates = 0;
    for (let i = 0; i < 50; i++) {
      const u = await as(org.owner, org.orgId, (tx, ctx) => uploadDocument(tx, ctx, { branchId: org.branchId, fileName: `scan-${i}.jpg`, content: file }));
      ids.add(u.id);
      if (u.duplicate) duplicates++;
      else await readDocument(org.owner.id, org.orgId, u.id, ai);
    }
    expect(ids.size).toBe(1);
    expect(duplicates).toBe(49);
    // Asking to read it again with the same reader does nothing either.
    expect(await readDocument(org.owner.id, org.orgId, [...ids][0]!, ai)).toBe("read");
    expect(ai.calls).toBe(1);
    expect(await ocrRows(org)).toBe(1);
    expect((await as(org.owner, org.orgId, (tx) => usage(tx))).aiDocsThisMonth).toBe(1);
  });

  it("two uploads of the same file at the same moment make one document, and two reads at once run one job", async () => {
    const org = await newOrg();
    const file = jpeg();
    const up = () => as(org.owner, org.orgId, (tx, ctx) => uploadDocument(tx, ctx, { branchId: org.branchId, fileName: "a.jpg", content: file }));
    const [a, b] = await Promise.all([up(), up()]);
    expect(a.id).toBe(b.id);
    expect([a.duplicate, b.duplicate].sort()).toEqual([false, true]);

    const slow = counting({ delayMs: 300 });
    const [r1, r2] = await Promise.all([readDocument(org.owner.id, org.orgId, a.id, slow), readDocument(org.owner.id, org.orgId, a.id, slow)]);
    expect([r1, r2].sort()).toEqual(["processing", "read"]);
    expect(slow.calls).toBe(1);
    expect(await ocrRows(org)).toBe(1);
  });

  it("a discarded file uploaded again reuses the earlier reading without a new job", async () => {
    const org = await newOrg();
    const ai = counting();
    const file = jpeg();
    const first = await as(org.owner, org.orgId, (tx, ctx) => uploadDocument(tx, ctx, { branchId: org.branchId, fileName: "a.jpg", content: file }));
    await readDocument(org.owner.id, org.orgId, first.id, ai);
    await sql(org, "UPDATE ai_documents SET status = 'discarded' WHERE id = $1", [first.id]);
    const again = await as(org.owner, org.orgId, (tx, ctx) => uploadDocument(tx, ctx, { branchId: org.branchId, fileName: "a.jpg", content: file }));
    expect(again).toMatchObject({ duplicate: false });
    expect(await readDocument(org.owner.id, org.orgId, again.id, ai)).toBe("read");
    expect(ai.calls).toBe(1);
    expect(await as(org.owner, org.orgId, (tx, ctx) => getDocument(tx, ctx, again.id))).toMatchObject({ reading: { total: 114000 } });
    // A new reader version reads again instead of trusting old results.
    const v2 = counting({ model: "local:test:parser-v2" });
    await sql(org, "UPDATE ai_documents SET status = 'uploaded' WHERE id = $1", [again.id]);
    expect(await readDocument(org.owner.id, org.orgId, again.id, v2)).toBe("read");
    expect(v2.calls).toBe(1);
  });
});

describe("fingerprints never cross a boundary", () => {
  it("two companies with the same image see nothing of each other", async () => {
    const a = await newOrg("شركة أ");
    const b = await newOrg("شركة ب");
    const ai = counting();
    const file = jpeg();
    const da = await as(a.owner, a.orgId, (tx, ctx) => uploadDocument(tx, ctx, { branchId: a.branchId, fileName: "a.jpg", content: file }));
    await readDocument(a.owner.id, a.orgId, da.id, ai);
    const db = await as(b.owner, b.orgId, (tx, ctx) => uploadDocument(tx, ctx, { branchId: b.branchId, fileName: "b.jpg", content: file }));
    // A new document of its own, read by its own job: no sign that the other company has the same file.
    expect(db).toMatchObject({ duplicate: false });
    expect(db.id).not.toBe(da.id);
    await readDocument(b.owner.id, b.orgId, db.id, ai);
    expect(ai.calls).toBe(2);
    await expect(as(b.owner, b.orgId, (tx, ctx) => getDocument(tx, ctx, da.id))).rejects.toMatchObject({ status: 404 });
    await expect(readDocument(b.owner.id, b.orgId, da.id, ai)).rejects.toMatchObject({ status: 404 });
    const seen = await as(b.owner, b.orgId, (tx) => tx.query("SELECT 1 FROM ai_documents WHERE id = $1", [da.id]));
    expect(seen.rowCount).toBe(0);
  });

  it("in one company, a person limited to one branch does not reach a file in another branch through its fingerprint", async () => {
    const org = await newOrg();
    const branch2 = await as(org.owner, org.orgId, (tx, ctx) => createBranch(tx, ctx, { name: "فرع ٢" }));
    const accountant = await addTeamMember(org, "accountant", org.branchId);
    const ai = counting();
    const file = jpeg();
    const owners = await as(org.owner, org.orgId, (tx, ctx) => uploadDocument(tx, ctx, { branchId: branch2, fileName: "b2.jpg", content: file }));
    await readDocument(org.owner.id, org.orgId, owners.id, ai);
    const mine = await as(accountant, org.orgId, (tx, ctx) => uploadDocument(tx, ctx, { branchId: org.branchId, fileName: "b1.jpg", content: file }));
    expect(mine).toMatchObject({ duplicate: false });
    expect(mine.id).not.toBe(owners.id);
    // Not reused from the branch they cannot open: their own job reads it,
    // but the company already used a unit for these bytes (D-COST-002).
    await readDocument(accountant.id, org.orgId, mine.id, ai);
    expect(ai.calls).toBe(2);
    expect(await units(org)).toBe(1);
    await expect(as(accountant, org.orgId, (tx, ctx) => getDocument(tx, ctx, owners.id))).rejects.toMatchObject({ status: 403 });
    await expect(as(accountant, org.orgId, (tx, ctx) => uploadDocument(tx, ctx, { branchId: branch2, fileName: "x.jpg", content: file })))
      .rejects.toMatchObject({ status: 403 });
    // The owner, who sees both branches, gets the existing document back.
    expect(await as(org.owner, org.orgId, (tx, ctx) => uploadDocument(tx, ctx, { branchId: org.branchId, fileName: "c.jpg", content: file })))
      .toMatchObject({ duplicate: true });
  });
});

describe("the monthly reading limit", () => {
  it("counts reading jobs, takes the last place once under a race, and never blocks typing the fields by hand", async () => {
    const org = await newOrg();
    const ai = counting();
    // The trial's code default is 30 jobs (an OPEN QUESTION, not an approved number). Use 29 of them.
    for (let i = 0; i < 29; i++) {
      const u = await as(org.owner, org.orgId, (tx, ctx) => uploadDocument(tx, ctx, { branchId: org.branchId, fileName: `${i}.jpg`, content: jpeg() }));
      await readDocument(org.owner.id, org.orgId, u.id, ai);
    }
    const x = await as(org.owner, org.orgId, (tx, ctx) => uploadDocument(tx, ctx, { branchId: org.branchId, fileName: "x.jpg", content: jpeg() }));
    const y = await as(org.owner, org.orgId, (tx, ctx) => uploadDocument(tx, ctx, { branchId: org.branchId, fileName: "y.jpg", content: jpeg() }));
    const results = await Promise.allSettled([readDocument(org.owner.id, org.orgId, x.id, ai), readDocument(org.owner.id, org.orgId, y.id, ai)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(rejected.reason).toMatchObject({ code: "plan_limit" });
    expect(await ocrRows(org)).toBe(30);

    // Uploading still works, and the refused document can be typed by hand and posted once.
    const refused = results[0]!.status === "rejected" ? x.id : y.id;
    expect(await as(org.owner, org.orgId, (tx, ctx) => getDocument(tx, ctx, refused))).toMatchObject({ status: "uploaded" });
    const today = await as(org.owner, org.orgId, (tx) => orgToday(tx));
    await as(org.owner, org.orgId, (tx, ctx) => postDocument(tx, ctx, refused, {
      date: today, supplierName: "مورد", accountCode: "5101", subtotal: 5000, paidFrom: "cash",
    }));
    await expect(as(org.owner, org.orgId, (tx, ctx) => postDocument(tx, ctx, refused, {
      date: today, supplierName: "مورد", accountCode: "5101", subtotal: 5000, paidFrom: "cash",
    }))).rejects.toMatchObject({ code: "bad_transition" });
    const tb = await as(org.owner, org.orgId, (tx, ctx) => trialBalance(tx, ctx));
    expect(tb.reduce((s, r) => s + r.debit, 0)).toBe(tb.reduce((s, r) => s + r.credit, 0));
  });
});

describe("when the reader is missing or fails", () => {
  it("no reader installed: nothing is counted and the person types the fields", async () => {
    const org = await newOrg();
    const u = await as(org.owner, org.orgId, (tx, ctx) => uploadDocument(tx, ctx, { branchId: org.branchId, fileName: "a.jpg", content: jpeg() }));
    expect(await readDocument(org.owner.id, org.orgId, u.id, counting({ fail: new AppError(503, "ocr_unavailable", "none") }))).toBe("failed");
    expect(await as(org.owner, org.orgId, (tx, ctx) => getDocument(tx, ctx, u.id))).toMatchObject({ status: "failed", error: "ocr_unavailable", reading: null });
    expect(await ocrRows(org)).toBe(0);
  });

  it("a timeout is saved as failed; a crash never leaves the document stuck, and no expense is posted by the reader", async () => {
    const org = await newOrg();
    const t = await as(org.owner, org.orgId, (tx, ctx) => uploadDocument(tx, ctx, { branchId: org.branchId, fileName: "t.jpg", content: jpeg() }));
    expect(await readDocument(org.owner.id, org.orgId, t.id, counting({ fail: new AppError(422, "ocr_timeout", "slow") }))).toBe("failed");
    const c = await as(org.owner, org.orgId, (tx, ctx) => uploadDocument(tx, ctx, { branchId: org.branchId, fileName: "c.jpg", content: jpeg() }));
    await expect(readDocument(org.owner.id, org.orgId, c.id, counting({ fail: new Error("segfault") }))).rejects.toThrow("segfault");
    expect(await as(org.owner, org.orgId, (tx, ctx) => getDocument(tx, ctx, c.id))).toMatchObject({ status: "failed", error: "reader_crashed" });
    const expenses = await sql(org, "SELECT count(*)::int AS n FROM expenses");
    expect(expenses.rows[0]!.n).toBe(0);
  });

  it("a job left 'processing' by a crashed server is taken over after ten minutes without counting twice", async () => {
    const org = await newOrg();
    const ai = counting();
    const u = await as(org.owner, org.orgId, (tx, ctx) => uploadDocument(tx, ctx, { branchId: org.branchId, fileName: "a.jpg", content: jpeg() }));
    await sql(org, "INSERT INTO ocr_usage (org_id, document_id, engine) VALUES ($1, $2, $3)", [org.orgId, u.id, ai.model]);
    await sql(org, "UPDATE ai_documents SET status = 'processing', processing_started_at = now() WHERE id = $1", [u.id]);
    expect(await readDocument(org.owner.id, org.orgId, u.id, ai)).toBe("processing");
    expect(ai.calls).toBe(0);
    await sql(org, "UPDATE ai_documents SET processing_started_at = now() - interval '11 minutes' WHERE id = $1", [u.id]);
    expect(await readDocument(org.owner.id, org.orgId, u.id, ai)).toBe("read");
    expect(ai.calls).toBe(1);
    // The abandoned reservation was given back; only the completed reading counts.
    expect(await units(org)).toBe(1);
  });
});

describe("reading the text of an invoice", () => {
  it("reads an Arabic invoice with Arabic digits, VAT and the total", () => {
    const { reading, warnings } = parseInvoiceText(`
      مطبعة الأمل للطباعة
      رقم التسجيل الضريبي: ٢٠٤-٥٥٦-٧٨٩
      فاتورة رقم: INV-١٢٠٣
      التاريخ: ١٥/١٠/٢٠٢٦
      كروت شخصية   ٢   ٢٥٠٫٠٠   ٥٠٠٫٠٠
      بروشور   ١   ٥٠٠   ٥٠٠
      الإجمالي قبل الضريبة   ١٬٠٠٠٫٠٠
      ضريبة القيمة المضافة ١٤٪   ١٤٠٫٠٠
      الإجمالي   ١٬١٤٠٫٠٠ جنيه`);
    expect(reading).toMatchObject({
      isInvoice: true, supplierName: "مطبعة الأمل للطباعة", supplierTaxId: "204-556-789", invoiceNumber: "INV-1203",
      date: "2026-10-15", currency: "EGP", subtotal: 100000, vat: 14000, total: 114000, kind: "supplies",
    });
    expect(reading.lines).toHaveLength(2);
    expect(reading.lines[0]).toMatchObject({ qty: 2, unitPrice: 25000, total: 50000 });
    expect(warnings).toEqual([]);
  });

  it("reads an English receipt and a utility bill, and warns instead of guessing", () => {
    const en = parseInvoiceText("Cairo Office Supplies\nReceipt No: R-5531\nDate: 2026-09-30\nSubtotal 250.00\nVAT 14% 35.00\nTotal 285.00");
    expect(en.reading).toMatchObject({ supplierName: "Cairo Office Supplies", invoiceNumber: "R-5531", date: "2026-09-30", subtotal: 25000, vat: 3500, total: 28500 });

    const bill = parseInvoiceText("شركة جنوب القاهرة لتوزيع الكهرباء\nقيمة الاستهلاك\nالمطلوب سداده 1,250.50");
    expect(bill.reading).toMatchObject({ kind: "utilities", total: 125050, subtotal: 125050, vat: 0, date: null });
    expect(bill.warnings).toContain("no_date");

    const wrong = parseInvoiceText("محل\nالإجمالي قبل الضريبة 100\nضريبة 14\nالإجمالي 200\n2026-01-02");
    expect(wrong.warnings).toContain("totals_mismatch");
    expect(wrong.reading).toMatchObject({ subtotal: 10000, vat: 1400, total: 20000 });

    const empty = parseInvoiceText("   ");
    expect(empty.reading).toMatchObject({ isInvoice: false, total: 0 });
    expect(empty.warnings).toEqual(expect.arrayContaining(["little_text", "no_total", "no_date"]));
    // Impossible dates and phone numbers are not taken as dates or amounts.
    expect(parseInvoiceText("فاتورة\nتليفون 01001234567\nالإجمالي 50\n31/02/2026").reading).toMatchObject({ total: 5000, date: null });
    expect(normalizeText("١٢٣٫٥")).toBe("123.5");
  });
});

// The real local tools, when this machine has them (CI installs them).
const tools = await localTools();
const PDF_TEXT = `Al Amal Printing\nInvoice No: 7781\nDate: 2026-10-15\nSubtotal 1000.00\nVAT 14% 140.00\nTotal 1140.00`;

/** A one-page PDF with plain text, written by hand so the test needs no PDF library. */
function textPdf(text: string): Buffer {
  const lines = text.split("\n").map((l, i) => `BT /F1 14 Tf 60 ${760 - i * 24} Td (${l.replace(/[()\\]/g, "")}) Tj ET`).join("\n");
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${lines.length} >>\nstream\n${lines}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objs.forEach((o, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}

describe("the local reader on this machine", () => {
  it.skipIf(!tools.pdftotext)("reads a PDF's own text with no OCR and no network", async () => {
    const reader = (await localProvider())!;
    expect(reader.model).toBe(engineName(tools));
    const r = await reader.readDocument(textPdf(PDF_TEXT), "application/pdf");
    expect(r).toMatchObject({ supplierName: "Al Amal Printing", invoiceNumber: "7781", date: "2026-10-15", subtotal: 100000, vat: 14000, total: 114000 });
  });

  it.skipIf(!tools.tesseract || !tools.pdftoppm)("reads a photo of an invoice with Tesseract", async () => {
    const dir = mkdtempSync(join(tmpdir(), "lafta-test-"));
    try {
      writeFileSync(join(dir, "in.pdf"), textPdf(PDF_TEXT));
      execFileSync(tools.pdftoppm!, ["-r", "150", "-png", "-singlefile", join(dir, "in.pdf"), join(dir, "photo")]);
      const png = readFileSync(join(dir, "photo.png"));
      const r = await (await localProvider())!.readDocument(png, "image/png");
      expect(r.total).toBe(114000);
      expect(r.vat).toBe(14000);
      expect(r.date).toBe("2026-10-15");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("with the tools switched off there is no reader, and the screens fall back to typing", async () => {
    expect(await localProvider(env({ LAFTA_LOCAL_OCR: "off" }))).toBeNull();
  });
});

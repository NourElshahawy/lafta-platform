import { describe, expect, it } from "vitest";
import { addTeamMember, as, newOrg, openingBalance, seedCatalog, type TestOrg } from "./helpers";
import { withVisitor } from "@/server/kernel/db";
import { AppError } from "@/server/kernel/errors";
import { orgToday } from "@/server/kernel/numbers";
import { listLeads } from "@/modules/crm/service";
import { trialBalance } from "@/modules/ledger/service";
import { listWarehouses } from "@/modules/inventory/service";
import { listPages, publishPage, saveSite } from "@/modules/website/service";
import { saveStore } from "@/modules/store/service";
import { getListing, marketSummary, publicListing, saveListing, searchListings, sendInquiry } from "@/modules/marketplace/service";
import { toReading, type AiProvider, type DocumentReading } from "@/modules/ai/claude";
import { discardDocument, documentSummary, getDocument, postDocument, readDocument, uploadDocument } from "@/modules/ai/documents";
import { expenseAccounts, listExpenses, recordExpense } from "@/modules/expenses/service";
import { analyticsReport, factsFor, latestNote, writeNote } from "@/modules/analytics/service";

let n = 0;
const slug = (p = "biz") => `${p}-${Date.now().toString(36)}-${n++}`;

const bal = (tb: { code: string; debit: number; credit: number }[], code: string) => {
  const r = tb.find((x) => x.code === code);
  return r ? r.debit - r.credit : 0;
};

async function listing(org: TestOrg, extra: Record<string, unknown> = {}) {
  const s = slug();
  await as(org.owner, org.orgId, (tx, ctx) => saveListing(tx, ctx, {
    name: "عيادة النور لطب الأسنان", slug: s, category: "dental", city: "الإسكندرية", area: "سموحة",
    tagline: "تبييض وتقويم وزراعة", phone: "03 4251234", whatsapp: "+201001112233", isListed: true, ...extra,
  }));
  return s;
}

// A stand-in for the real AI: returns a fixed reading, or fails like the real one does.
function fakeAi(reading: Partial<DocumentReading> | AppError): AiProvider & { calls: number; facts: unknown[] } {
  const p = {
    model: "test-model", calls: 0, facts: [] as unknown[],
    async readDocument() {
      p.calls++;
      if (reading instanceof AppError) throw reading;
      return {
        isInvoice: true, supplierName: "شركة الكهرباء", supplierTaxId: "", invoiceNumber: "E-7781", date: "2026-10-03", currency: "EGP",
        lines: [], subtotal: 100000, vat: 14000, total: 114000, kind: "utilities", notes: "", ...reading,
      } satisfies DocumentReading;
    },
    async summarize(facts: unknown) { p.facts.push(facts); return "• الإيراد ثابت.\n• المصاريف زادت."; },
  };
  return p;
}

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 1)]);
const PDF = Buffer.from("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n");

describe("marketplace", () => {
  it("a listed business shows up in search with links to its site and store; a draft does not", async () => {
    const org = await newOrg("عيادة النور");
    const draft = await newOrg("مكان لسه مش جاهز");
    const s = await listing(org);
    const d = await listing(draft, { name: "مكان لسه مش جاهز", isListed: false });

    // Publish a website and a store so the listing links to them.
    const site = slug("site");
    const shop = slug("shop");
    await as(org.owner, org.orgId, async (tx, ctx) => {
      await saveSite(tx, ctx, { name: "عيادة النور", slug: site });
      await publishPage(tx, ctx, (await listPages(tx, ctx))[0]!.id);
      await saveSite(tx, ctx, { name: "عيادة النور", slug: site, isPublished: true });
      await saveStore(tx, ctx, { name: "منتجات النور", slug: shop, warehouseId: (await listWarehouses(tx, ctx))[0]!.id, isPublished: true });
    });

    const found = await withVisitor((tx) => searchListings(tx, { category: "dental", city: "الإسكندرية", q: "تقويم" }));
    expect(found.map((x) => x.slug)).toContain(s);
    expect(found.find((x) => x.slug === s)).toMatchObject({ siteSlug: site, storeSlug: shop, categoryAr: "أسنان", phone: "034251234" });
    expect(await withVisitor((tx) => publicListing(tx, d))).toBeNull();
    // The draft is invisible to every other company too, even reading the table directly.
    const seen = await as(org.owner, org.orgId, (tx) => tx.query("SELECT 1 FROM marketplace_listings WHERE slug = $1", [d]));
    expect(seen.rowCount).toBe(0);
    expect(await as(draft.owner, draft.orgId, (tx, ctx) => getListing(tx, ctx))).toMatchObject({ slug: d, isListed: false });

    // A wildcard in the search box is text, not a pattern.
    expect(await withVisitor((tx) => searchListings(tx, { q: "%" }))).toEqual([]);
  });

  it("addresses are unique, and listing needs a way to reach the business", async () => {
    const a = await newOrg();
    const b = await newOrg();
    const s = await listing(a);
    await expect(listing(b, { slug: s })).rejects.toMatchObject({ code: "slug_taken" });
    await expect(listing(b, { phone: "", whatsapp: "" })).rejects.toMatchObject({ code: "no_contact" });
    await expect(listing(b, { category: "casino" })).rejects.toThrow();
    const r = await addTeamMember(a, "receptionist", a.branchId);
    await expect(as(r, a.orgId, (tx, ctx) => getListing(tx, ctx))).rejects.toMatchObject({ status: 403 });
  });

  it("an inquiry becomes a CRM lead of that business only, once per phone", async () => {
    const org = await newOrg();
    const other = await newOrg();
    const s = await listing(org);
    const msg = { name: "هبة سمير", phone: "0122 333 4455", message: "عايزة أعرف سعر التقويم" };
    expect(await withVisitor((tx, enter) => sendInquiry(tx, enter, s, msg))).toEqual({ sent: true, duplicate: false });
    expect(await withVisitor((tx, enter) => sendInquiry(tx, enter, s, msg))).toEqual({ sent: true, duplicate: true });
    expect(await withVisitor((tx, enter) => sendInquiry(tx, enter, "no-such-place", msg))).toEqual({ sent: false, duplicate: false });
    await expect(withVisitor((tx, enter) => sendInquiry(tx, enter, s, { ...msg, phone: "12" }))).rejects.toThrow();

    expect(await as(org.owner, org.orgId, (tx, ctx) => listLeads(tx, ctx))).toEqual([
      expect.objectContaining({ name: "هبة سمير", source: "marketplace", phone: "01223334455" }),
    ]);
    expect(await as(other.owner, other.orgId, (tx, ctx) => listLeads(tx, ctx))).toEqual([]);
    expect(await as(org.owner, org.orgId, (tx, ctx) => marketSummary(tx, ctx))).toMatchObject({ listed: true, leads30d: 1, openLeads: 1 });
  });
});

describe("expenses read from documents", () => {
  it("AI reads a receipt, a person checks it, and the expense posts with its VAT", async () => {
    const org = await newOrg();
    const ai = fakeAi({});
    const { id } = await as(org.owner, org.orgId, (tx, ctx) => uploadDocument(tx, ctx, { branchId: org.branchId, fileName: "electricity.jpg", content: JPEG }));
    expect(await readDocument(org.owner.id, org.orgId, id, ai)).toBe("read");
    const doc = await as(org.owner, org.orgId, (tx, ctx) => getDocument(tx, ctx, id));
    expect(doc).toMatchObject({ status: "read", mediaType: "image/jpeg", model: "test-model", reading: { supplierName: "شركة الكهرباء", total: 114000 } });
    expect(await as(org.owner, org.orgId, (tx, ctx) => documentSummary(tx, ctx))).toMatchObject({ toReview: 1 });

    const today = await as(org.owner, org.orgId, (tx) => orgToday(tx));
    // The person corrects the date before posting.
    const posted = await as(org.owner, org.orgId, (tx, ctx) => postDocument(tx, ctx, id, {
      date: today, supplierName: "شركة الكهرباء", supplierRef: "E-7781", accountCode: "5109", subtotal: 100000, tax: 14000, paidFrom: "cash",
    }));
    expect(posted.total).toBe(114000);
    const tb = await as(org.owner, org.orgId, (tx, ctx) => trialBalance(tx, ctx));
    expect(bal(tb, "5109")).toBe(100000);
    expect(bal(tb, "1401")).toBe(14000);
    expect(bal(tb, "1101")).toBe(-114000);

    const list = await as(org.owner, org.orgId, (tx, ctx) => listExpenses(tx, ctx));
    expect(list[0]).toMatchObject({ supplierRef: "E-7781", accountName: "الكهرباء والمياه والإنترنت", fromDocument: true });
    expect(await as(org.owner, org.orgId, (tx, ctx) => documentSummary(tx, ctx))).toMatchObject({ toReview: 0, monthExpenses: 114000 });

    // Done is done: no second posting, and the same receipt cannot be entered twice by hand.
    await expect(as(org.owner, org.orgId, (tx, ctx) => postDocument(tx, ctx, id, {
      date: today, supplierName: "x", accountCode: "5101", subtotal: 1, paidFrom: "cash",
    }))).rejects.toMatchObject({ code: "bad_transition" });
    await expect(as(org.owner, org.orgId, (tx, ctx) => recordExpense(tx, ctx, {
      branchId: org.branchId, date: today, supplierName: " شركة الكهرباء", supplierRef: "E-7781", accountCode: "5109", subtotal: 100000, paidFrom: "cash",
    }))).rejects.toMatchObject({ code: "duplicate_bill" });
    // The uploaded file cannot be swapped afterwards.
    await expect(as(org.owner, org.orgId, (tx) => tx.query("UPDATE ai_documents SET content = '\\x00' WHERE id = $1", [id]))).rejects.toThrow();
  });

  it("when the AI fails, the document waits for the fields to be typed by hand; it can also be discarded", async () => {
    const org = await newOrg();
    const down = fakeAi(new AppError(503, "ai_unavailable", "down"));
    const { id } = await as(org.owner, org.orgId, (tx, ctx) => uploadDocument(tx, ctx, { branchId: org.branchId, fileName: "bill.pdf", content: PDF }));
    expect(await readDocument(org.owner.id, org.orgId, id, down)).toBe("failed");
    expect(await as(org.owner, org.orgId, (tx, ctx) => getDocument(tx, ctx, id))).toMatchObject({ status: "failed", error: "ai_unavailable", reading: null });
    expect(await as(org.owner, org.orgId, (tx, ctx) => documentSummary(tx, ctx))).toMatchObject({ failed: 1 });

    const today = await as(org.owner, org.orgId, (tx) => orgToday(tx));
    await as(org.owner, org.orgId, (tx, ctx) => postDocument(tx, ctx, id, {
      date: today, supplierName: "مكتب صيانة التكييف", accountCode: "5107", subtotal: 45000, paidFrom: "bank",
    }));
    const tb = await as(org.owner, org.orgId, (tx, ctx) => trialBalance(tx, ctx));
    expect(bal(tb, "5107")).toBe(45000);
    expect(bal(tb, "1102")).toBe(-45000);

    const { id: other } = await as(org.owner, org.orgId, (tx, ctx) => uploadDocument(tx, ctx, { branchId: org.branchId, fileName: "dup.jpg", content: JPEG }));
    await as(org.owner, org.orgId, (tx, ctx) => discardDocument(tx, ctx, other));
    // A discarded document is not sent to the AI again.
    await expect(readDocument(org.owner.id, org.orgId, other, fakeAi({}))).rejects.toMatchObject({ code: "bad_transition" });
  });

  it("only real photos and PDFs are accepted, and expenses follow the accounting rules", async () => {
    const org = await newOrg();
    const up = (content: Buffer) => as(org.owner, org.orgId, (tx, ctx) => uploadDocument(tx, ctx, { branchId: org.branchId, fileName: "x.jpg", content }));
    await expect(up(Buffer.from("<html><script>alert(1)</script>"))).rejects.toMatchObject({ code: "bad_file" });
    await expect(up(Buffer.concat([JPEG, Buffer.alloc(5 * 1024 * 1024)]))).rejects.toMatchObject({ code: "too_large" });

    const today = await as(org.owner, org.orgId, (tx) => orgToday(tx));
    const base = { branchId: org.branchId, date: today, supplierName: "مورد", accountCode: "5101", subtotal: 10000, paidFrom: "cash" as const };
    // Accounts the system posts to by itself are not offered.
    const codes = (await as(org.owner, org.orgId, (tx, ctx) => expenseAccounts(tx, ctx))).map((x) => x.code);
    expect(codes).toEqual(expect.arrayContaining(["5101", "5107", "5108", "5109"]));
    expect(codes).not.toContain("5102");
    await expect(as(org.owner, org.orgId, (tx, ctx) => recordExpense(tx, ctx, { ...base, accountCode: "5102" }))).rejects.toMatchObject({ code: "invalid" });
    await expect(as(org.owner, org.orgId, (tx, ctx) => recordExpense(tx, ctx, { ...base, tax: 20000 }))).rejects.toMatchObject({ code: "invalid" });
    await expect(as(org.owner, org.orgId, (tx, ctx) => recordExpense(tx, ctx, { ...base, date: "2099-01-01" }))).rejects.toMatchObject({ code: "invalid" });

    const r = await addTeamMember(org, "receptionist", org.branchId);
    await expect(as(r, org.orgId, (tx, ctx) => recordExpense(tx, ctx, base))).rejects.toMatchObject({ status: 403 });
    await expect(as(r, org.orgId, (tx, ctx) => uploadDocument(tx, ctx, { branchId: org.branchId, fileName: "x.jpg", content: JPEG }))).rejects.toMatchObject({ status: 403 });
    const acc = await addTeamMember(org, "accountant", org.branchId);
    // An accountant pays an expense only from money the drawer has in the books.
    await expect(as(acc, org.orgId, (tx, ctx) => recordExpense(tx, ctx, base))).rejects.toMatchObject({ code: "insufficient_funds" });
    await openingBalance(org, { cash: 10000 });
    await as(acc, org.orgId, (tx, ctx) => recordExpense(tx, ctx, base));
  });

  it("the AI's answer is cleaned before anyone sees it", () => {
    const r = toReading({
      is_invoice_or_receipt: true, supplier_name: "  مطبعة الأمل ", supplier_tax_id: "", invoice_number: "1203", invoice_date: "2026-13-45",
      currency: "egp", lines: [{ description: "كروت", quantity: 0, unit_price: 2.5, line_total: -3 }], subtotal: 1000.555, vat: 140.08, total: 1140.63,
      kind: "supplies", notes: "",
    });
    expect(r).toMatchObject({ supplierName: "مطبعة الأمل", date: null, currency: "EGP", subtotal: 100056, vat: 14008, total: 114063 });
    expect(r.lines[0]).toMatchObject({ qty: 1, unitPrice: 250, total: 0 });
  });
});

describe("analytics", () => {
  it("reads the month from the ledger and the other systems, and the AI note sees numbers only", async () => {
    const org = await newOrg("مركز الشفاء");
    await seedCatalog(org);
    const today = await as(org.owner, org.orgId, (tx) => orgToday(tx));
    await as(org.owner, org.orgId, (tx, ctx) => recordExpense(tx, ctx, {
      branchId: org.branchId, date: today, supplierName: "المالك", accountCode: "5108", subtotal: 800000, paidFrom: "bank",
    }));
    const s = await listing(org);
    await withVisitor((tx, enter) => sendInquiry(tx, enter, s, { name: "يوسف", phone: "01011112222", message: "مواعيدكم إيه؟" }));

    const a = await as(org.owner, org.orgId, (tx, ctx) => analyticsReport(tx, ctx));
    expect(a.months).toHaveLength(6);
    expect(a.thisMonth).toMatchObject({ month: today.slice(0, 7), expenses: 800000, net: -800000, newCustomers: 1 });
    expect(a.expenseBreakdown).toEqual([{ name: "الإيجار", amount: 800000 }]);
    expect(a.leadSources).toEqual([{ source: "marketplace", leads: 1, converted: 0 }]);

    const ai = fakeAi({});
    const note = await writeNote(org.owner.id, org.orgId, ai);
    expect(note.body).toContain("الإيراد");
    const facts = JSON.stringify(ai.facts[0]);
    expect(facts).toContain("8000");          // rent in pounds
    expect(facts).not.toContain("أحمد");      // the customer's name never leaves
    expect(facts).not.toContain("يوسف");
    expect(await as(org.owner, org.orgId, (tx, ctx) => latestNote(tx, ctx))).toMatchObject({ body: note.body });
    expect(JSON.stringify(factsFor(a, "x"))).not.toContain("01011112222");

    const r = await addTeamMember(org, "receptionist", org.branchId);
    await expect(as(r, org.orgId, (tx, ctx) => analyticsReport(tx, ctx))).rejects.toMatchObject({ status: 403 });
  });
});

// A demo company with realistic Egyptian data: "ليالي للتجميل والسبا", a
// beauty salon and spa with two branches in Cairo and Giza, and six months of
// history behind it.
//
//   npm run db:seed-demo                    (demo@lafta.app / LaftaDemo2026)
//   npm run db:seed-demo -- you@example.com YourPassword123 [days=180]
//
// Everything goes through the same services the app uses, so the books,
// stock, permissions and numbering follow the same rules as real use. Two
// things need help to look like the past:
//   - The services date invoices and payments by the server clock, so the
//     script moves the clock of this process (only) to each past day.
//   - Columns the database fills with now() (when a customer, booking, lead or
//     payment was created) are moved back afterwards as the database owner.
//     Journal entries are never touched: their dates come from the services.
//
// Needs DATABASE_URL (the app role) and OWNER_DATABASE_URL.
import { setVatStatus } from "@/modules/tax/status";
import { Pool } from "pg";
import { withNewOrg, withOrg, withUser, withVisitor, type Ctx, type Tx } from "@/server/kernel/db";
import { createUser, findUserByEmail, type User } from "@/modules/identity/service";
import { addMember, createBranch, createOrganization, newOrgId } from "@/modules/orgs/service";
import { activateBranch, assignBranch } from "@/modules/products/branches";
import { createCustomer, createProvider, createService } from "@/modules/catalog/service";
import { createBooking, setBookingStatus } from "@/modules/booking/service";
import { issueInvoiceForBooking, recordPayment } from "@/modules/billing/service";
import { recordExpense } from "@/modules/expenses/service";
import { approveManualEntry, createManualEntry } from "@/modules/ledger/service";
import { createItem, createWarehouse, listWarehouses } from "@/modules/inventory/service";
import {
  approvePurchaseOrder, createPurchaseOrder, createSupplier, createVendorBill, paySupplier, receivePurchaseOrder,
} from "@/modules/purchasing/service";
import { closeSession, createRegister, openSession, sell } from "@/modules/pos/service";
import { confirmOrder, listOrders, markDelivered, openPublicStore, placeOrder, saveProduct, saveStore, shipOrder } from "@/modules/store/service";
import { editDraft, getPage, listPages, publishPage, saveSite, submitContact, openPublicSite, type Section } from "@/modules/website/service";
import { saveListing, sendInquiry } from "@/modules/marketplace/service";
import {
  addActivity, convertLead, createLead, createOpportunity, loseLead, moveOpportunity, openTicket, qualifyLead, setTicketStatus,
} from "@/modules/crm/service";
import {
  answerInspection, completeInspection, createRecurringRule, createTask, createTemplate, createWorkOrder, generateRecurringTasks,
  listTemplates, registerAsset, reportIncident, setTaskStatus, startInspection,
} from "@/modules/operations/service";
import { createEmployee, createPayrollRun, getPayrollRun, updatePayrollLine } from "@/modules/payroll/service";
import { setupTransaction } from "@/server/kernel/lock-order";

// ------------------------------------------------------------------ clock --
// Moves "now" for this process only, so services that read the clock date
// their invoices and payments on the day being replayed.
const RealDate = Date;
let shift = 0;
class ShiftedDate extends RealDate {
  constructor(...args: unknown[]) {
    if (args.length === 0) super(RealDate.now() + shift);
    else super(...(args as [string]));
  }
  static override now() { return RealDate.now() + shift; }
}
const setClock = (at: Date | null) => { shift = at ? at.getTime() - RealDate.now() : 0; };

// ---------------------------------------------------------------- helpers --
/** Repeatable random numbers, so every run makes the same company. */
function rng(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (lo: number, hi: number) => lo + Math.floor(next() * (hi - lo + 1)),
    pick: <T>(xs: readonly T[]): T => xs[Math.floor(next() * xs.length)]!,
    chance: (p: number) => next() < p,
  };
}

const TZ = "Africa/Cairo";
const DAY = 86_400_000;

/** A wall-clock time in Cairo on a given Cairo date, as a Date. */
function cairo(date: string, hour: number, minute = 0): Date {
  const guess = new RealDate(`${date}T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:00Z`);
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: TZ, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
    .formatToParts(guess);
  const get = (t: string) => Number(parts.find((p) => p.type === t)!.value);
  const shown = RealDate.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"));
  return new RealDate(guess.getTime() - (shown - guess.getTime()));
}

const cairoDate = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(d);
const addDays = (date: string, n: number) => new RealDate(RealDate.parse(`${date}T12:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const weekday = (date: string) => new RealDate(`${date}T12:00:00Z`).getUTCDay(); // 5 = Friday
const egp = (pounds: number) => Math.round(pounds * 100);

// ------------------------------------------------------------------- data --
const COMPANY = "ليالي للتجميل والسبا";

const SERVICES = [
  { name: "قص وسشوار", min: 60, price: 350, area: "hair", weight: 10 },
  { name: "صبغة شعر كاملة", min: 120, price: 950, area: "hair", weight: 5 },
  { name: "كيراتين", min: 180, price: 2600, area: "hair", weight: 2 },
  { name: "بروتين للشعر", min: 180, price: 3200, area: "hair", weight: 1 },
  { name: "مانيكير وباديكير", min: 60, price: 450, area: "nails", weight: 8 },
  { name: "تركيب أظافر جل", min: 90, price: 650, area: "nails", weight: 3 },
  { name: "تنظيف بشرة عميق", min: 75, price: 750, area: "skin", weight: 5 },
  { name: "حمام مغربي", min: 90, price: 850, area: "spa", weight: 4 },
  { name: "مساج استرخاء", min: 60, price: 900, area: "spa", weight: 3 },
  { name: "ميكب سهرة", min: 60, price: 1500, area: "makeup", weight: 3 },
  { name: "ميكب عروسة", min: 150, price: 6500, area: "makeup", weight: 1 },
] as const;
type Area = (typeof SERVICES)[number]["area"];

const PROVIDERS: { branch: 0 | 1; name: string; areas: Area[] }[] = [
  { branch: 0, name: "مدام سحر (شعر)", areas: ["hair"] },
  { branch: 0, name: "أسماء (شعر)", areas: ["hair"] },
  { branch: 0, name: "ياسمين (بشرة وسبا)", areas: ["skin", "spa"] },
  { branch: 0, name: "منة (ميكب)", areas: ["makeup"] },
  { branch: 0, name: "إيمان (أظافر)", areas: ["nails"] },
  { branch: 1, name: "شيماء (شعر)", areas: ["hair"] },
  { branch: 1, name: "آية (بشرة ومساج)", areas: ["skin", "spa"] },
  { branch: 1, name: "سلمى (ميكب وأظافر)", areas: ["makeup", "nails"] },
];

const FIRST = ["منى", "سارة", "نهى", "ريم", "هالة", "دينا", "نرمين", "شيرين", "رحاب", "غادة", "مروة", "إسراء", "آلاء", "هبة", "رانيا", "ولاء", "نسمة", "مي", "ياسمين", "فاطمة", "مريم", "نادين", "سلمى", "جميلة", "عبير", "لبنى", "داليا", "إنجي", "بسنت", "حبيبة", "ملك", "جنى", "روان", "نور", "أميرة", "سمر", "وفاء", "نيرة", "هدى", "كريمة"];
const LAST = ["محمد", "أحمد", "حسن", "إبراهيم", "عبد الرحمن", "مصطفى", "السيد", "علي", "عبد الله", "فتحي", "شوقي", "الشريف", "منصور", "سليمان", "زكي", "عادل", "حمدي", "رمضان", "صلاح", "عثمان", "النجار", "جمال", "فؤاد", "سامي"];
const PREFIX = ["010", "011", "012", "015"];

const ITEMS = [
  { name: "شامبو أرجان 400 مل", sku: "SH-ARG-400", price: 450, cost: 260, reorder: 8 },
  { name: "بلسم كيراتين 400 مل", sku: "CN-KER-400", price: 420, cost: 240, reorder: 8 },
  { name: "زيت أرجان مغربي 100 مل", sku: "OIL-ARG-100", price: 380, cost: 190, reorder: 6 },
  { name: "سيروم فيتامين سي 30 مل", sku: "SR-VTC-30", price: 650, cost: 360, reorder: 5 },
  { name: "واقي شمس SPF 50", sku: "SUN-50", price: 520, cost: 290, reorder: 6 },
  { name: "ماسك شعر بالكيراتين", sku: "MSK-KER", price: 700, cost: 400, reorder: 4 },
  { name: "مزيل مكياج ميسيلار 250 مل", sku: "MIC-250", price: 300, cost: 160, reorder: 6 },
  { name: "طلاء أظافر", sku: "NAIL-POL", price: 120, cost: 55, reorder: 20 },
] as const;

export interface SeedResult { orgId: string; email: string; password: string; members: { name: string; role: string; email: string }[]; counts: Record<string, number> }

export async function seedDemo(opts: { email: string; password: string; days?: number; ownerUrl: string; log?: (s: string) => void }): Promise<SeedResult> {
  const log = opts.log ?? console.log;
  const days = opts.days ?? 180;
  const r = rng(2026);
  const owner = new Pool({ connectionString: opts.ownerUrl, max: 2 });
  const realDateCtor = globalThis.Date;
  globalThis.Date = ShiftedDate as DateConstructor;
  const counts: Record<string, number> = {};
  const bump = (k: string, n = 1) => { counts[k] = (counts[k] ?? 0) + n; };
  const backdate: Record<"customers" | "bookings" | "payments" | "crm_leads", { id: string; at: Date }[]> = { customers: [], bookings: [], payments: [], crm_leads: [] };

  try {
    const exists = await withUser(null, (tx) => findUserByEmail(tx, opts.email));
    if (exists) throw new Error(`${opts.email} already has an account; use another email or a fresh database`);

    const today = cairoDate(new RealDate());
    const start = addDays(today, -days);
    log(`company: ${COMPANY}, history from ${start} to ${today}`);

    // ----------------------------------------------------- company and team
    const boss = await withUser(null, (tx) => createUser(tx, { email: opts.email, name: "ليلى عبد العزيز", password: opts.password, phone: "01001234567" }));
    const orgId = newOrgId();
    const created = await withNewOrg(boss.id, orgId, (tx) =>
      createOrganization(tx, boss.id, orgId, { name: COMPANY, businessType: "salon", secondaryActivities: ["spa", "retail"], branchName: "فرع مدينة نصر" }));
    const nasrCity = created.branchId!;
    // The demo company charges VAT on its sales (its data was built with the items' own rates): say so explicitly.
    await withOrg(boss.id, orgId, (tx, ctx) => setVatStatus(tx, ctx, "registered"));
    await asOwner(owner, orgId, async (c) => {
      await c.query("UPDATE subscriptions SET plan = 'growth', status = 'active', current_period_end = now() + interval '23 days', updated_at = now() WHERE org_id = $1", [orgId]);
      await c.query("UPDATE branches SET address = '22 شارع عباس العقاد، مدينة نصر، القاهرة' WHERE id = $1", [nasrCity]);
    });
    // Setup transactions: a fresh demo company built by this one process, several steps at a time; nothing
    // runs beside it, so its lock order is not checked (src/server/kernel/lock-order.ts).
    const as = <T>(u: User, fn: (tx: Tx, ctx: Ctx) => Promise<T>) => withOrg(u.id, orgId, (tx, ctx) => { setupTransaction(tx); return fn(tx, ctx); });
    const run = <T>(fn: (tx: Tx, ctx: Ctx) => Promise<T>) => as(boss, fn);

    const zayed = await run((tx, ctx) => createBranch(tx, ctx, { name: "فرع الشيخ زايد", address: "مول أركان، الشيخ زايد، الجيزة" }));
    const branches = [nasrCity, zayed] as const;
    // The Sheikh Zayed branch opened about four months ago.
    const zayedOpened = addDays(today, -Math.min(days, 120));

    // Team addresses follow the owner's, so the script can run more than once in one database.
    const tag = opts.email.split("@")[0]!.toLowerCase().replace(/[^a-z0-9]/g, "") || "demo";
    const domain = "layaly.example.com";
    const at = (name: string) => `${name}.${tag}@${domain}`;
    const team = [
      { name: "مريم فؤاد", role: "admin", branch: null, email: at("mariam") },
      { name: "هبة السيد", role: "branch_manager", branch: nasrCity, email: at("heba") },
      { name: "رانيا عبد الحميد", role: "branch_manager", branch: zayed, email: at("rania") },
      { name: "أحمد سمير", role: "accountant", branch: null, email: at("ahmed") },
      { name: "نورهان علي", role: "receptionist", branch: nasrCity, email: at("nourhan") },
      { name: "دينا مصطفى", role: "receptionist", branch: zayed, email: at("dina") },
    ];
    const users: Record<string, User> = {};
    for (const m of team) {
      const u = await withUser(null, (tx) => createUser(tx, { email: m.email, name: m.name, password: opts.password }));
      await run((tx, ctx) => addMember(tx, ctx, { email: m.email, name: m.name, roleKey: m.role, branchId: m.branch }));
      users[m.email] = u;
    }
    const membership = async (email: string) => (await run((tx) =>
      tx.query<{ id: string }>("SELECT m.id FROM memberships m JOIN users u ON u.id = m.user_id WHERE u.email = $1", [email]))).rows[0]!.id;
    const receptionists = [await membership(at("nourhan")), await membership(at("dina"))];
    const managers = [users[at("heba")]!, users[at("rania")]!];
    bump("team members", team.length + 1);

    // Starting money in the books (payments out of cash and bank are checked
    // against it): the accountant drafts it, the owner approves it.
    const opening = await as(users[at("ahmed")]!, (tx, ctx) => createManualEntry(tx, ctx, {
      date: start, memo: "رأس المال الافتتاحي (بيانات تجريبية)",
      lines: [{ accountCode: "1102", debit: egp(400000) }, { accountCode: "1101", debit: egp(20000) }, { accountCode: "3101", credit: egp(420000) }],
    }));
    await run((tx, ctx) => approveManualEntry(tx, ctx, opening));

    // -------------------------------------------------- services and staff
    const services = await run(async (tx, ctx) => {
      const out: { id: string; min: number; price: number; area: Area; weight: number }[] = [];
      for (const s of SERVICES) out.push({ id: await createService(tx, ctx, { name: s.name, durationMin: s.min, price: egp(s.price), taxBp: 1400 }), min: s.min, price: s.price, area: s.area, weight: s.weight });
      return out;
    });
    const providers = await run(async (tx, ctx) => {
      const out: { id: string; branch: 0 | 1; areas: Area[] }[] = [];
      for (const p of PROVIDERS) out.push({ id: await createProvider(tx, ctx, { name: p.name, branchId: branches[p.branch] }), branch: p.branch, areas: p.areas });
      return out;
    });
    bump("services", services.length);
    bump("providers", providers.length);

    // ------------------------------------------------------------ customers
    const usedPhones = new Set<string>();
    const phone = () => {
      for (;;) {
        const p = `${r.pick(PREFIX)}${String(r.int(0, 99_999_999)).padStart(8, "0")}`;
        if (!usedPhones.has(p)) { usedPhones.add(p); return p; }
      }
    };
    const customers: { id: string; name: string; phone: string; visits: number }[] = [];
    const newCustomer = async (at: Date) => {
      const name = `${r.pick(FIRST)} ${r.pick(LAST)}`;
      const ph = phone();
      const id = await run((tx, ctx) => createCustomer(tx, ctx, { name, phone: ph }));
      backdate.customers.push({ id, at });
      customers.push({ id, name, phone: ph, visits: 0 });
      return customers[customers.length - 1]!;
    };
    for (let i = 0; i < 30; i++) await newCustomer(new RealDate(cairo(start, 10).getTime() - r.int(5, 60) * DAY));

    const weighted = <T extends { weight: number }>(xs: T[]) => {
      const total = xs.reduce((a, x) => a + x.weight, 0);
      let t = r.next() * total;
      for (const x of xs) { t -= x.weight; if (t <= 0) return x; }
      return xs[xs.length - 1]!;
    };
    const pickCustomer = async (at: Date, newShare: number) => {
      if (r.chance(newShare)) return newCustomer(new RealDate(at.getTime() - r.int(0, 3) * DAY));
      // Regulars come back more often.
      const pool = customers.slice(-200);
      const c = weighted(pool.map((x) => ({ ...x, weight: 1 + Math.min(x.visits, 6) })));
      return customers.find((x) => x.id === c.id)!;
    };

    // ------------------------------------------------------ booking history
    log("replaying bookings, invoices and payments day by day…");
    const bookDay = async (date: string, b: 0 | 1, mode: "past" | "today" | "future") => {
      if (b === 1 && date < zayedOpened) return;
      const progress = (RealDate.parse(`${date}T00:00:00Z`) - RealDate.parse(`${start}T00:00:00Z`)) / (days * DAY);
      const busy = weekday(date) === 4 || weekday(date) === 5 ? 1.5 : 1; // Thursday and Friday
      const base = b === 0 ? 4 + 3 * progress : 2.5 + 3 * progress;
      let n = Math.round(base * busy + r.next() * 2 - 0.5);
      if (mode === "future") n = Math.max(1, Math.round(n * (date === addDays(today, 1) ? 0.8 : 0.5)));
      const staff = providers.filter((p) => p.branch === b);
      const freeAt = new Map(staff.map((p) => [p.id, 11 * 60]));
      const nowMin = (() => { const p = new Intl.DateTimeFormat("en-US", { timeZone: TZ, hourCycle: "h23", hour: "2-digit", minute: "2-digit" }).formatToParts(new RealDate()); return Number(p[0]!.value) * 60 + Number(p[2]!.value); })();
      for (let i = 0; i < n; i++) {
        const svc = weighted(services);
        const able = staff.filter((p) => p.areas.includes(svc.area));
        if (!able.length) continue;
        const prov = r.pick(able);
        const startMin = Math.ceil((freeAt.get(prov.id)! + r.int(0, 4) * 15) / 15) * 15;
        if (startMin + svc.min > 22 * 60) continue;
        freeAt.set(prov.id, startMin + svc.min);
        const startsAt = cairo(date, Math.floor(startMin / 60), startMin % 60);
        const doneBy = new RealDate(startsAt.getTime() + svc.min * 60_000);
        const happened = mode === "past" || (mode === "today" && doneBy.getTime() < RealDate.now());
        const customer = await pickCustomer(startsAt, mode === "future" ? 0.15 : progress < 0.3 ? 0.35 : 0.22);
        const bookedAt = new RealDate(Math.min(startsAt.getTime() - r.int(1, 72) * 3_600_000, RealDate.now()));

        if (!happened) {
          if (mode === "today" && startMin < nowMin) continue; // started already but not finished: leave it out
          setClock(null);
          const id = await as(r.chance(0.5) ? boss : users[b === 0 ? at("nourhan") : at("dina")]!, (tx, ctx) =>
            createBooking(tx, ctx, { branchId: branches[b], customerId: customer.id, serviceId: svc.id, providerId: prov.id, startsAt: startsAt.toISOString() }));
          backdate.bookings.push({ id, at: bookedAt });
          bump("upcoming bookings");
          continue;
        }

        const outcome = r.next();
        const status = outcome < 0.06 ? "no_show" : outcome < 0.11 ? "cancelled" : "completed";
        const recent = RealDate.now() - startsAt.getTime() < 4 * DAY;
        const pays = status === "completed" && !(recent && r.chance(0.2));
        setClock(doneBy);
        const id = await run(async (tx, ctx) => {
          const bookingId = await createBooking(tx, ctx, { branchId: branches[b], customerId: customer.id, serviceId: svc.id, providerId: prov.id, startsAt: startsAt.toISOString() });
          await setBookingStatus(tx, ctx, bookingId, status);
          if (status === "completed") {
            const inv = await issueInvoiceForBooking(tx, ctx, bookingId);
            if (pays) {
              const method = r.next() < 0.62 ? "cash" : r.next() < 0.9 ? "card" : "transfer";
              const p = await recordPayment(tx, ctx, { invoiceId: inv.id, amount: inv.total, method });
              backdate.payments.push({ id: p.paymentId, at: new RealDate(doneBy.getTime() + 5 * 60_000) });
            }
          }
          return bookingId;
        });
        setClock(null);
        backdate.bookings.push({ id, at: bookedAt });
        if (status === "completed") customer.visits++;
        bump(status === "completed" ? "completed bookings" : status === "no_show" ? "no-shows" : "cancelled bookings");
      }
    };
    for (let d = start; d < today; d = addDays(d, 1)) {
      await bookDay(d, 0, "past");
      await bookDay(d, 1, "past");
    }
    await bookDay(today, 0, "today");
    await bookDay(today, 1, "today");
    for (let i = 1; i <= 7; i++) {
      await bookDay(addDays(today, i), 0, "future");
      await bookDay(addDays(today, i), 1, "future");
    }
    bump("customers", customers.length);

    // ----------------------------------------------------- monthly expenses
    log("rent and utilities…");
    for (let d = start; d < today; d = addDays(d, 1)) {
      const dom = Number(d.slice(8, 10));
      for (const b of [0, 1] as const) {
        if (b === 1 && d < zayedOpened) continue;
        const branchId = branches[b];
        if (dom === 1) {
          await run((tx, ctx) => recordExpense(tx, ctx, {
            branchId, date: d, supplierName: b === 0 ? "الحاج سمير عبد الفتاح (المالك)" : "شركة أركان للتطوير العقاري", supplierRef: `RENT-${d.slice(0, 7)}-${b}`,
            accountCode: "5108", description: `إيجار ${d.slice(0, 7)}`, subtotal: egp(b === 0 ? 38_000 : 45_000), paidFrom: "bank",
          }));
          bump("expenses");
        }
        if (dom === 8) {
          await run((tx, ctx) => recordExpense(tx, ctx, {
            branchId, date: d, supplierName: b === 0 ? "شركة شمال القاهرة لتوزيع الكهرباء" : "شركة جنوب الجيزة لتوزيع الكهرباء", supplierRef: `EL-${d.slice(0, 7)}-${b}`,
            accountCode: "5109", description: "فاتورة الكهرباء", subtotal: egp(r.int(4200, 7800)), paidFrom: "cash",
          }));
          await run((tx, ctx) => recordExpense(tx, ctx, {
            branchId, date: d, supplierName: "WE المصرية للاتصالات", supplierRef: `WE-${d.slice(0, 7)}-${b}`,
            accountCode: "5109", description: "إنترنت وتليفون أرضي", subtotal: egp(850), tax: egp(119), paidFrom: "bank",
          }));
          bump("expenses", 2);
        }
        if (dom === 15) {
          await run((tx, ctx) => recordExpense(tx, ctx, {
            branchId, date: d, supplierName: "مكتب النظافة المتحد", supplierRef: `CLN-${d.slice(0, 7)}-${b}`,
            accountCode: "5101", description: "أدوات نظافة ومناشف", subtotal: egp(r.int(1800, 3200)), paidFrom: "cash",
          }));
          bump("expenses");
        }
      }
    }

    // ----------------------------------------------------- stock and buying
    log("products, suppliers and stock…");
    const warehouses = await run(async (tx, ctx) => {
      await createWarehouse(tx, ctx, { name: "مخزن الشيخ زايد", branchId: zayed });
      const all = await listWarehouses(tx, ctx);
      return [all.find((w) => w.branchId === nasrCity)!.id, all.find((w) => w.branchId === zayed)!.id] as const;
    });
    const items = await run(async (tx, ctx) => {
      const out: { id: string; price: number; cost: number }[] = [];
      for (const it of ITEMS) out.push({ id: await createItem(tx, ctx, { name: it.name, sku: it.sku, salePrice: egp(it.price), taxBp: 1400, reorderLevel: it.reorder }), price: it.price, cost: it.cost });
      return out;
    });
    bump("products", items.length);
    const suppliers = await run(async (tx, ctx) => [
      await createSupplier(tx, ctx, { name: "شركة النيل لمستحضرات التجميل", phone: "0225901234", taxId: "312-456-789" }),
      await createSupplier(tx, ctx, { name: "الدلتا للتوزيع والتجارة", phone: "0402345678", taxId: "205-118-940" }),
    ]);
    const buy = async (supplier: string, wh: string, lines: { item: number; qty: number }[], bill: string | null, pay: boolean, receive = true) => {
      await run(async (tx, ctx) => {
        const po = await createPurchaseOrder(tx, ctx, {
          supplierId: supplier, warehouseId: wh, lines: lines.map((l) => ({ itemId: items[l.item]!.id, qty: l.qty, unitCost: egp(items[l.item]!.cost) })),
        });
        await approvePurchaseOrder(tx, ctx, po.id);
        if (!receive) return;
        const pl = await tx.query<{ id: string; item_id: string }>("SELECT id, item_id FROM purchase_order_lines WHERE po_id = $1", [po.id]);
        const qtyOf = new Map(lines.map((l) => [items[l.item]!.id, l.qty]));
        await receivePurchaseOrder(tx, ctx, po.id, { lines: pl.rows.map((x) => ({ lineId: x.id, qty: qtyOf.get(x.item_id)! })) });
        if (!bill) return;
        const vb = await createVendorBill(tx, ctx, po.id, { supplierRef: bill });
        if (pay) await paySupplier(tx, ctx, { billId: vb.id, amount: vb.total, method: "transfer" });
      });
      bump("purchase orders");
    };
    await buy(suppliers[0]!, warehouses[0], [{ item: 0, qty: 30 }, { item: 1, qty: 24 }, { item: 2, qty: 20 }, { item: 5, qty: 12 }], "NL-2026-4471", true);
    await buy(suppliers[1]!, warehouses[0], [{ item: 3, qty: 18 }, { item: 4, qty: 20 }, { item: 6, qty: 15 }, { item: 7, qty: 60 }], "DT-88213", false);
    await buy(suppliers[0]!, warehouses[1], [{ item: 0, qty: 12 }, { item: 2, qty: 10 }, { item: 3, qty: 6 }, { item: 7, qty: 30 }], null, false);
    // Ordered and approved, not delivered yet.
    await buy(suppliers[1]!, warehouses[1], [{ item: 4, qty: 10 }, { item: 6, qty: 10 }], null, false, false);

    // ---------------------------------------------------------- cash desk
    log("cash desk sales today…");
    for (const b of [0, 1] as const) {
      const cashier = users[b === 0 ? at("nourhan") : at("dina")]!;
      const reg = await run((tx, ctx) => createRegister(tx, ctx, { name: b === 0 ? "كاشير الاستقبال - مدينة نصر" : "كاشير الاستقبال - زايد", warehouseId: warehouses[b] }));
      const session = await as(cashier, (tx, ctx) => openSession(tx, ctx, reg, egp(1000)));
      let cash = 0;
      for (let i = 0; i < (b === 0 ? 6 : 3); i++) {
        const lines = [{ itemId: items[r.int(0, b === 0 ? 7 : 3)]!.id, qty: r.int(1, 2) }];
        const method = r.chance(0.6) ? "cash" : "card";
        const c = r.chance(0.5) ? r.pick(customers).id : null;
        const sale = await as(cashier, (tx, ctx) => sell(tx, ctx, { sessionId: session, method, customerId: c, lines })).catch(() => null);
        if (sale && method === "cash") cash += sale.total;
        if (sale) bump("cash desk sales");
      }
      // The Nasr City desk closed yesterday's style shift with a small shortage; Zayed stays open.
      if (b === 0) await as(cashier, (tx, ctx) => closeSession(tx, ctx, session, egp(1000) + cash - egp(20)));
    }

    // --------------------------------------------------------- online store
    // Both branches take bookings, sell online and appear on the site and in the directory:
    // each is linked and shown to customers on purpose (decisions D-ORG-007/008).
    await run(async (tx, ctx) => {
      for (const b of branches) {
        for (const p of ["booking", "store", "website", "marketplace"] as const) {
          await assignBranch(tx, ctx, p, b);
          await activateBranch(tx, ctx, p, b);
        }
      }
    });
    log("online store, website and marketplace…");
    const suffix = tag === "demo" ? "" : `-${tag}`.slice(0, 12);
    const shopSlug = `layaly-shop${suffix}`;
    await run(async (tx, ctx) => {
      await saveStore(tx, ctx, {
        name: "ليالي شوب", slug: shopSlug, tagline: "منتجات العناية اللي بنستخدمها في الصالون، توصيل لكل القاهرة والجيزة",
        warehouseId: warehouses[0], deliveryFee: egp(60), freeDeliveryOver: egp(1500), codEnabled: true, transferEnabled: true,
        transferInstructions: "حوّل على إنستاباي layaly@instapay وابعت صورة التحويل على واتساب 01001234567", isPublished: true,
      });
      for (const [i, it] of items.entries()) await saveProduct(tx, ctx, { itemId: it.id, position: i, description: ITEMS[i]!.name.includes("أرجان") ? "زيت أرجان طبيعي 100% للشعر الجاف والمصبوغ" : "" });
    });
    const shop = <T>(fn: (tx: Tx) => Promise<T>) => withVisitor(async (tx, enter) => {
      if (!(await openPublicStore(tx, enter, shopSlug))) throw new Error("store not open");
      return fn(tx);
    });
    const orders = [
      { name: "منة الله حسام", phone: "01112345670", address: "15 شارع مكرم عبيد، مدينة نصر", city: "القاهرة", lines: [{ i: 0, q: 1 }, { i: 1, q: 1 }], fate: "delivered" },
      { name: "سارة الشناوي", phone: "01223344556", address: "عمارة 7، الحي المتميز، 6 أكتوبر", city: "الجيزة", lines: [{ i: 3, q: 1 }, { i: 4, q: 1 }], fate: "confirmed" },
      { name: "ريهام عز الدين", phone: "01009988776", address: "42 شارع الثورة، مصر الجديدة", city: "القاهرة", lines: [{ i: 5, q: 1 }], fate: "placed" },
    ] as const;
    for (const o of orders) {
      await shop((tx) => placeOrder(tx, {
        name: o.name, phone: o.phone, address: o.address, city: o.city, paymentMethod: "cod",
        lines: o.lines.map((l) => ({ itemId: items[l.i]!.id, qty: l.q })), idempotencyKey: `demo-${o.phone}`,
      }));
      bump("online orders");
    }
    await run(async (tx, ctx) => {
      const list = await listOrders(tx, ctx);
      for (const o of orders) {
        const row = list.find((x) => x.phone.replace(/\D/g, "") === o.phone)!;
        if (o.fate === "placed") continue;
        await confirmOrder(tx, ctx, row.id);
        if (o.fate === "delivered") { await shipOrder(tx, ctx, row.id); await markDelivered(tx, ctx, row.id); }
      }
    });

    // -------------------------------------------------------------- website
    const siteSlug = `layaly-beauty${suffix}`;
    await run(async (tx, ctx) => {
      await saveSite(tx, ctx, { name: COMPANY, slug: siteSlug, accent: "rose", phone: "0222758899", whatsapp: "+201001234567", address: "22 شارع عباس العقاد، مدينة نصر" });
      const home = (await listPages(tx, ctx))[0]!;
      const page = await getPage(tx, ctx, home.id);
      for (const s of page.draft as Section[]) {
        if (s.type === "hero") {
          await editDraft(tx, ctx, home.id, { op: "update", section: { ...s, title: "إطلالتك علينا", subtitle: "شعر وبشرة وميكب وسبا في مدينة نصر والشيخ زايد. احجزي ميعادك في دقيقة.", buttonText: "احجزي على واتساب", buttonLink: "https://wa.me/201001234567" } });
        }
      }
      await editDraft(tx, ctx, home.id, { op: "add", type: "products" });
      await editDraft(tx, ctx, home.id, { op: "add", type: "faq" });
      const after = (await getPage(tx, ctx, home.id)).draft as Section[];
      const faq = after.find((s) => s.type === "faq")!;
      await editDraft(tx, ctx, home.id, { op: "update", section: { ...faq, heading: "أسئلة بتتكرر", items: [
        { q: "مواعيد العمل إيه؟", a: "كل يوم من 11 الصبح لـ 10 بالليل، والجمعة من 2 الضهر." },
        { q: "ينفع أحجز ميكب عروسة في البيت؟", a: "أيوه، الحجز قبلها بأسبوعين على الأقل ومعاه بروفة مجانية." },
        { q: "المنتجات أصلية؟", a: "كل منتجاتنا من موزعين معتمدين وبفاتورة ضريبية." },
      ] } });
      const products = after.find((s) => s.type === "products")!;
      await editDraft(tx, ctx, home.id, { op: "update", section: { ...products, heading: "منتجات بنحبها" } });
      await publishPage(tx, ctx, home.id);
      await saveSite(tx, ctx, { name: COMPANY, slug: siteSlug, accent: "rose", phone: "0222758899", whatsapp: "+201001234567", address: "22 شارع عباس العقاد، مدينة نصر", isPublished: true });
    });
    await withVisitor(async (tx, enter) => {
      if (!(await openPublicSite(tx, enter, siteSlug))) throw new Error("site not open");
      await submitContact(tx, { name: "نادين رأفت", phone: "01556677889", message: "عايزة أعرف سعر باقة العروسة كاملة يوم 20 ديسمبر" });
    });

    // ---------------------------------------------------------- marketplace
    await run((tx, ctx) => saveListing(tx, ctx, {
      name: COMPANY, slug: siteSlug, category: "beauty", city: "القاهرة", area: "مدينة نصر",
      tagline: "شعر وبشرة وميكب وسبا للسيدات", description: "صالون وسبا للسيدات بفرعين في مدينة نصر والشيخ زايد. فريق متخصص في الكيراتين والبروتين وميكب العرايس، ومنتجات أصلية.",
      phone: "0222758899", whatsapp: "+201001234567", isListed: true,
    }));
    await withVisitor((tx, enter) => sendInquiry(tx, enter, siteSlug, { name: "جيهان مدحت", phone: "01287766554", message: "فيه حمام مغربي في فرع زايد يوم السبت؟" }));

    // ------------------------------------------------------------------ CRM
    log("leads, deals and support tickets…");
    const sources = ["walk_in", "phone", "whatsapp", "social", "referral", "website"] as const;
    const interests = ["باقة عروسة", "كيراتين", "بروتين", "تنظيف بشرة", "اشتراك شهري مانيكير", "حفلة خطوبة", "سبا قبل الفرح"];
    for (let i = 0; i < 36; i++) {
      const at = new RealDate(cairo(addDays(today, -r.int(1, days)), r.int(11, 21)).getTime());
      const name = `${r.pick(FIRST)} ${r.pick(LAST)}`;
      const interest = r.pick(interests);
      const lead = await run((tx, ctx) => createLead(tx, ctx, { name, phone: phone(), source: r.pick(sources), interest }));
      backdate.crm_leads.push({ id: lead.id, at });
      const fate = r.next();
      if (fate < 0.35) {
        await run(async (tx, ctx) => {
          await qualifyLead(tx, ctx, lead.id);
          const bridal = interest.includes("عروسة") || interest.includes("فرح") || interest.includes("خطوبة");
          const res = await convertLead(tx, ctx, lead.id, { title: bridal ? `${interest} - ${name.split(" ")[0]}` : `${interest} (باقة 4 جلسات)`, value: egp(bridal ? r.int(9, 22) * 1000 : r.int(25, 60) * 100) });
          if (res.opportunityId) {
            const stage = r.next();
            if (stage < 0.35) { await moveOpportunity(tx, ctx, res.opportunityId, "quoted"); await moveOpportunity(tx, ctx, res.opportunityId, "won", "دفعت العربون"); }
            else if (stage < 0.55) await moveOpportunity(tx, ctx, res.opportunityId, "quoted");
            else if (stage < 0.7) await moveOpportunity(tx, ctx, res.opportunityId, "lost", "اختارت صالون أقرب لبيتها");
          }
        });
        bump("leads converted");
      } else if (fate < 0.55) {
        await run((tx, ctx) => loseLead(tx, ctx, lead.id, r.pick(["السعر أعلى من ميزانيتها", "مش بترد على التليفون", "حجزت في مكان تاني"])));
      } else if (fate < 0.7) {
        await run((tx, ctx) => qualifyLead(tx, ctx, lead.id));
      }
      bump("leads");
    }
    await run(async (tx, ctx) => {
      const regulars = [...customers].sort((a, b) => b.visits - a.visits).slice(0, 4);
      const o1 = await createOpportunity(tx, ctx, { customerId: regulars[0]!.id, title: "ميكب عروسة + سبا قبل الفرح", value: egp(18_500), expectedClose: addDays(today, 20) });
      await moveOpportunity(tx, ctx, o1, "qualified");
      await addActivity(tx, ctx, { customerId: regulars[0]!.id, opportunityId: o1, kind: "call", subject: "مكالمة لتأكيد ميعاد البروفة", dueAt: cairo(addDays(today, 1), 13).toISOString() });
      await addActivity(tx, ctx, { customerId: regulars[1]!.id, kind: "follow_up", subject: "متابعة بعد جلسة الكيراتين بأسبوعين", dueAt: cairo(addDays(today, 2), 15).toISOString() });
      await addActivity(tx, ctx, { customerId: regulars[2]!.id, kind: "note", subject: "حساسية من صبغات الأمونيا، استخدموا صبغة من غير أمونيا" });
      const t1 = await openTicket(tx, ctx, { customerId: regulars[1]!.id, subject: "الكيراتين ماثبتش بعد 3 أسابيع", body: "الشعر رجع يتنفش بسرعة، عايزة جلسة تصليح", channel: "whatsapp", priority: "high" });
      await setTicketStatus(tx, ctx, t1, "in_progress");
      const t2 = await openTicket(tx, ctx, { customerId: regulars[3]!.id, subject: "اتحاسبت مرتين على الكارت", channel: "phone", priority: "urgent" });
      await setTicketStatus(tx, ctx, t2, "resolved", "اتراجعت الحركة مع البنك ورجع المبلغ");
      await openTicket(tx, ctx, { customerId: regulars[2]!.id, subject: "عايزة أغيّر ميعاد الحجز بتاع الخميس", channel: "phone", priority: "normal" });
      bump("support tickets", 3);
    });

    // ----------------------------------------------------------- operations
    log("daily operations…");
    await run(async (tx, ctx) => {
      for (const [b, branchId] of branches.entries()) {
        await createRecurringRule(tx, ctx, { branchId, title: "فتح الفرع وتعقيم الأدوات", frequency: "daily", startsOn: addDays(today, -6), assigneeMembershipId: receptionists[b]!, priority: "high" });
        await createRecurringRule(tx, ctx, { branchId, title: "جرد المنتجات على الرف", frequency: "weekly", weekday: 6, startsOn: addDays(today, -13) });
      }
      await generateRecurringTasks(tx, ctx, today);
      const open = await tx.query<{ id: string; due_on: string }>("SELECT id, to_char(due_on, 'YYYY-MM-DD') AS due_on FROM ops_tasks WHERE due_on < $1 ORDER BY due_on", [today]);
      // Most past days were done; a couple were missed.
      for (const [i, t] of open.rows.entries()) if (i % 5 !== 3) await setTaskStatus(tx, ctx, t.id, "done", "تمام");
      await createTask(tx, ctx, { branchId: nasrCity, title: "تغيير فلتر التكييف في أوضة المساج", priority: "normal", dueOn: addDays(today, 2) });
      await createTask(tx, ctx, { branchId: zayed, title: "تجهيز ركن العرايس لحجز يوم الخميس", priority: "high", dueOn: addDays(today, 3), assigneeMembershipId: receptionists[1]! });
      const steamer = await registerAsset(tx, ctx, { branchId: nasrCity, name: "جهاز بخار الوش", location: "أوضة البشرة", serial: "FS-2209", serviceEveryDays: 90 });
      await registerAsset(tx, ctx, { branchId: zayed, name: "كرسي غسيل الشعر 2", location: "صالة الشعر" });
      const inc = await reportIncident(tx, ctx, { branchId: nasrCity, title: "جهاز البخار بيفصل لوحده", description: "بيفصل بعد 5 دقايق تشغيل", category: "operational", severity: "medium", assetId: steamer });
      await createWorkOrder(tx, ctx, { assetId: steamer, problem: "الجهاز بيفصل بعد دقايق، محتاج فحص الترموستات", incidentId: inc });
      const tpl = await createTemplate(tx, ctx, { name: "نظافة وتعقيم الفرع", items: [
        { question: "أدوات القص والأظافر متعقمة في جهاز التعقيم؟", kind: "pass_fail" },
        { question: "المناشف المستعملة اتشالت للغسيل؟", kind: "pass_fail" },
        { question: "درجة حرارة الحمام المغربي (مئوية)", kind: "number", min: 38, max: 45 },
      ] });
      const insp = await startInspection(tx, ctx, { templateId: tpl.id, branchId: zayed });
      const items3 = (await listTemplates(tx, ctx, { templateId: tpl.id }))[0]!.items;
      await answerInspection(tx, ctx, insp, [{ itemId: items3[0]!.id, passed: true }, { itemId: items3[1]!.id, passed: true }, { itemId: items3[2]!.id, value: 42 }]);
      await completeInspection(tx, ctx, insp);
    });
    await as(managers[1]!, (tx, ctx) => reportIncident(tx, ctx, { branchId: zayed, title: "تسريب مية من سخان الحمام المغربي", description: "الأرضية مبلولة وفيه خطر انزلاق", category: "safety", severity: "high" }));

    // -------------------------------------------------------------- payroll
    log("staff, salaries and this month's payroll…");
    const staff = [
      ["مدام سحر", 0, "كوافيرة أولى", 14_000], ["أسماء رجب", 0, "كوافيرة", 9_500], ["ياسمين خالد", 0, "أخصائية بشرة", 10_500], ["منة طارق", 0, "ميكب أرتيست", 12_000],
      ["إيمان سعيد", 0, "أخصائية أظافر", 7_500], ["نورهان علي", 0, "استقبال", 6_500], ["شيماء حسني", 1, "كوافيرة أولى", 13_000], ["آية ممدوح", 1, "أخصائية بشرة ومساج", 10_000],
      ["سلمى وجدي", 1, "ميكب وأظافر", 9_000], ["دينا مصطفى", 1, "استقبال", 6_500], ["أم محمد", 0, "عاملة نظافة", 4_500], ["أم كريم", 1, "عاملة نظافة", 4_500],
    ] as const;
    await run(async (tx, ctx) => {
      for (const [name, b, job, salary] of staff) await createEmployee(tx, ctx, { name, branchId: branches[b], jobTitle: job, baseSalary: egp(salary), hiredOn: addDays(start, -r.int(30, 700)) });
    });
    // This month's payroll is prepared in LAFTA and waits for the owner's approval at month end.
    await run(async (tx, ctx) => {
      const runId = await createPayrollRun(tx, ctx, today.slice(0, 7));
      const pr = await getPayrollRun(tx, ctx, runId);
      for (const l of pr.lines) {
        const absent = r.chance(0.2) ? r.int(1, 2) : 0;
        await updatePayrollLine(tx, ctx, l.id, { daysWorked: 30 - absent, allowances: l.employeeName.includes("سحر") || l.employeeName.includes("شيماء") ? egp(1500) : 0, deductions: 0 });
      }
    });
    bump("employees", staff.length);

    // Months before payroll moved into LAFTA: the accountant entered each
    // month's salaries as a journal entry and the owner approved it.
    const accountant = users[at("ahmed")]!;
    for (let m = start.slice(0, 7); m < today.slice(0, 7); m = addDays(`${m}-28`, 7).slice(0, 7)) {
      const endOfMonth = addDays(`${addDays(`${m}-28`, 7).slice(0, 7)}-01`, -1);
      if (endOfMonth >= today) break;
      const total = staff.reduce((sum, [, b, , salary]) => sum + (b === 1 && endOfMonth < zayedOpened ? 0 : egp(salary)), 0);
      const entryId = await as(accountant, (tx, ctx) => createManualEntry(tx, ctx, {
        date: endOfMonth, memo: `رواتب شهر ${m} (قبل تشغيل الرواتب على لفتة)`,
        lines: [{ accountCode: "5201", debit: total }, { accountCode: "1102", credit: total }],
      }));
      await run((tx, ctx) => approveManualEntry(tx, ctx, entryId));
      bump("salary entries");
    }

    // ------------------------------------------------------ dates of the past
    log("moving creation times back to when they happened…");
    await asOwner(owner, orgId, async (c) => {
      for (const [table, col] of [["customers", "created_at"], ["bookings", "created_at"], ["payments", "received_at"], ["crm_leads", "created_at"]] as const) {
        const rows = backdate[table];
        if (!rows.length) continue;
        await c.query(
          `UPDATE ${table} t SET ${col} = v.at FROM unnest($1::uuid[], $2::timestamptz[]) AS v(id, at) WHERE t.id = v.id`,
          [rows.map((x) => x.id), rows.map((x) => x.at.toISOString())],
        );
      }
    });

    return {
      orgId, email: opts.email, password: opts.password, counts,
      members: team.map((m) => ({ name: m.name, role: m.role, email: m.email })),
    };
  } finally {
    setClock(null);
    globalThis.Date = realDateCtor;
    await owner.end();
  }
}

/** Runs fn as the database owner inside the organization (row level security applies to the owner too). */
async function asOwner(pool: Pool, orgId: string, fn: (c: import("pg").PoolClient) => Promise<void>) {
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    await c.query("SELECT set_config('app.org_id', $1, true)", [orgId]);
    await fn(c);
    await c.query("COMMIT");
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
}

if (process.argv[1]?.endsWith("seed-demo.ts")) {
  const [email = "demo@lafta.app", password = "LaftaDemo2026", daysArg] = process.argv.slice(2);
  const ownerUrl = process.env.OWNER_DATABASE_URL ?? "postgres://lafta_owner:lafta_owner@localhost:5432/lafta";
  const t0 = RealDate.now();
  seedDemo({ email, password, ownerUrl, days: daysArg ? Number(daysArg) : 180 })
    .then((res) => {
      console.log(`\nDone in ${Math.round((RealDate.now() - t0) / 1000)}s.`);
      console.log(`Sign in: ${res.email} / ${res.password} (owner)`);
      for (const m of res.members) console.log(`         ${m.email} / ${res.password} (${m.role}, ${m.name})`);
      console.log(Object.entries(res.counts).map(([k, v]) => `${k}: ${v}`).join("\n"));
      process.exit(0);
    })
    .catch((e) => { console.error(e); process.exit(1); });
}


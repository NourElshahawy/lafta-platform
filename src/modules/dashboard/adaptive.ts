// What the company dashboard puts first for one person (decision D-UX-ADAPT-001).
//
// Two kinds of input, kept apart on purpose:
//   - Hard gates: the person's permissions (with their branches) and the
//     products the company switched on. They come from loadAccess, so a product
//     that is off has already lost its permissions here. They decide what MAY
//     be shown.
//   - Soft order: the company's primary and secondary activities. They only
//     decide what comes FIRST and which setup hint is worth showing. They never
//     add access, never switch a product on or off, and never hide something
//     the person may open.
//
// planDashboard() is a pure function of what the page already loaded under
// row-level security, so it cannot widen what any query returns. The order
// below is a code default, not an approved design (open questions Q-UX-03,
// Q-UX-05, Q-UX-07).
import type { Permission } from "@/server/kernel/permissions";
import type { Activity } from "@/modules/orgs/activities";

/** Which products fit which activity: a starting map (open question Q-UX-07). */
export const ACTIVITY_PRODUCTS: Record<Activity, readonly string[]> = {
  retail: ["erp", "store", "crm"],
  restaurant: ["erp", "operations"],
  clinic: ["booking", "crm"],
  salon: ["booking", "crm"],
  spa: ["booking", "crm"],
  gym: ["booking", "crm"],
  education: ["booking", "crm", "website"],
  services: ["booking", "crm", "operations"],
  other: [],
};

export type SystemStatus = "ready" | "needs_setup" | "off";

export interface PlanSystem {
  key: string;
  /** "open" the person can work in it; "off" the company switched it off; "no_access" none of its pages is theirs. */
  state: "open" | "off" | "no_access" | "deferred";
}

export interface PlanAction { labelAr: string; href: string; permission: Permission; system: string | null }

export interface PlanInput {
  activities: { primary: string; secondary: string[] };
  systems: PlanSystem[];
  grants: { has(p: Permission): boolean };
  /** Whether each product's first step is done, only for products the person can open (missing = unknown, treated as ready). */
  setup: Partial<Record<string, boolean>>;
  /** Quick actions the person may do (already filtered by permission). */
  actions: PlanAction[];
  /** Whether the person may see the company's own figures (dashboard.view in some branch). */
  figures: boolean;
  /** Whether the person owns the company (sees products that are off, to switch them on). */
  owner: boolean;
  /** Bookings recorded today in the person's scope, when known. */
  bookingsToday: number | null;
}

/** The kind of first screen: the company's numbers, a cashier's till, or a short list of their own work. */
export type Focus = "company" | "till" | "work";

export interface NextStep { system: string; textAr: string; buttonAr: string; href: string }

export interface DashboardPlan {
  focus: Focus;
  /** Products in the order to show them, with how far the company got. Products the person cannot open are left out, except "off" ones for the owner. */
  systems: { key: string; status: SystemStatus; fits: boolean }[];
  /** Up to three actions to put in front, then the rest. */
  primaryActions: PlanAction[];
  moreActions: PlanAction[];
  /** At most one setup hint: the main product of the primary activity (or any, when no product fits), on, first step missing, and the person's to set up. */
  nextStep: NextStep | null;
  /** Which figures to show besides revenue and collected. */
  showBookings: boolean;
  showLowStock: boolean;
}

/** 2 for a product that fits the primary activity, 1 for a secondary one, 0 otherwise. */
export function fitOf(activities: PlanInput["activities"], system: string): number {
  const fits = (a: string) => (ACTIVITY_PRODUCTS[a as Activity] ?? []).includes(system);
  if (fits(activities.primary)) return 2;
  return activities.secondary.some(fits) ? 1 : 0;
}

// The first step of each product, and who may do it.
const SETUP: Record<string, { textAr: string; buttonAr: string; href: string; permission: Permission }> = {
  booking: { textAr: "الحجوزات لسه ناقصها خطوة. ضيف خدمة بسعرها ومقدّم خدمة، وبعدها تقدر تحجز.", buttonAr: "ضيف الخدمات", href: "/app/setup", permission: "catalog.manage" },
  erp: { textAr: "المخزن لسه فاضي. ضيف أول صنف عشان تبيع وتشتري وتتابع المخزون.", buttonAr: "ضيف صنف", href: "/app/erp/items", permission: "inventory.manage" },
  store: { textAr: "المتجر الإلكتروني لسه ماتعملش. اعمله وحط فيه منتجاتك.", buttonAr: "اعمل المتجر", href: "/app/store/settings", permission: "store.manage" },
  website: { textAr: "موقع الشركة لسه ماتعملش.", buttonAr: "اعمل الموقع", href: "/app/website", permission: "site.manage" },
};

// Actions that come first for someone whose job they are, whatever the activity.
function roleWeight(a: PlanAction, g: PlanInput["grants"], figures: boolean): number {
  if (a.permission === "pos.sell" && !figures) return 100; // a cashier's first action is selling
  if (g.has("journal.approve") && !g.has("org.manage")) {
    if (a.permission === "journal.create") return 60;
    if (a.permission === "expense.record") return 50;
  }
  return 0;
}

export function planDashboard(input: PlanInput): DashboardPlan {
  const { activities, grants: g } = input;
  const order = new Map(input.systems.map((s, i) => [s.key, i]));

  // Among products that fit equally, the activity's own list order decides (retail: ERP, then store, then CRM).
  const listPos = (k: string) => {
    for (const a of [activities.primary, ...activities.secondary]) {
      const i = (ACTIVITY_PRODUCTS[a as Activity] ?? []).indexOf(k);
      if (i >= 0) return i;
    }
    return 99;
  };
  const shown = input.systems.filter((s) => s.state === "open" || (s.state === "off" && input.owner));
  const systems = shown
    .map((s) => {
      const status: SystemStatus = s.state === "off" ? "off" : input.setup[s.key] === false ? "needs_setup" : "ready";
      return { key: s.key, status, fits: fitOf(activities, s.key) > 0, fit: fitOf(activities, s.key) };
    })
    // Open products first, by fit, then the usual order; off ones last.
    .sort((a, b) => Number(a.status === "off") - Number(b.status === "off") || b.fit - a.fit || listPos(a.key) - listPos(b.key) || order.get(a.key)! - order.get(b.key)!)
    .map(({ key, status, fits }) => ({ key, status, fits }));

  const actionScore = (a: PlanAction) => roleWeight(a, g, input.figures) + (a.system ? fitOf(activities, a.system) * 10 : 0);
  const actions = input.actions
    .map((a, i) => ({ a, i, s: actionScore(a) }))
    .sort((x, y) => y.s - x.s || listPos(x.a.system ?? "") - listPos(y.a.system ?? "") || x.i - y.i)
    .map((x) => x.a);

  // A setup hint only where it helps: product on, first step missing, the
  // person is the one who can do it.
  const anyFit = input.systems.some((s) => fitOf(activities, s.key) > 0);
  // "Fits" here means the product the primary activity is mostly about (retail: ERP, salon: booking),
  // so a shop is not pushed to open an online store it may not want; the tile still says "needs setup".
  const core = (ACTIVITY_PRODUCTS[activities.primary as Activity] ?? [])[0];
  const candidate = systems.find((s) => s.status === "needs_setup" && SETUP[s.key] && (s.key === core || !anyFit) && g.has(SETUP[s.key]!.permission));
  const nextStep = candidate ? { system: candidate.key, ...SETUP[candidate.key]! } : null;

  const open = (k: string) => input.systems.some((s) => s.key === k && s.state === "open");
  const tillOnly = !input.figures && g.has("pos.sell");
  return {
    focus: input.figures ? "company" : tillOnly ? "till" : "work",
    systems,
    primaryActions: actions.slice(0, 3),
    moreActions: actions.slice(3),
    nextStep,
    showBookings: input.figures && open("booking") && (fitOf(activities, "booking") > 0 || (input.bookingsToday ?? 0) > 0),
    showLowStock: input.figures && open("erp") && g.has("inventory.view") && fitOf(activities, "erp") > 0,
  };
}

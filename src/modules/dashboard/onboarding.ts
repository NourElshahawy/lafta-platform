// The first-run guide on the company dashboard: at most three short steps for
// the person who set the company up, each one a link to a screen that already
// exists. It is optional and can be closed for good.
//
// Like planDashboard(), this is a pure function of what the page already loaded
// under row-level security:
//   - It never adds access: a step whose permission the person lacks is left out.
//   - It never switches a product on or off, and never hides one. The company's
//     activity only picks which first action is named (a shop: the first item;
//     a salon: the first service).
//   - It is shown to the company's owner only (org.manage); an invited member
//     keeps the dashboard their role already gives them.
//
// The wording and the choice of steps are a PROPOSED prototype, not an approved
// design (open question Q-ONB-01).
import type { Permission } from "@/server/kernel/permissions";
import type { Activity } from "@/modules/orgs/activities";
import { ACTIVITY_PRODUCTS, type PlanSystem } from "./adaptive";

export interface OnboardingStep {
  key: "systems" | "first_record" | "team";
  titleAr: string;
  textAr: string;
  buttonAr: string;
  href: string;
  /** True when the company's own data shows the step was done; null when there is nothing to detect. */
  done: boolean | null;
}

export interface OnboardingInput {
  activities: { primary: string; secondary: string[] };
  systems: PlanSystem[];
  grants: { has(p: Permission): boolean };
  /** Whether the person owns the company (org.manage). */
  owner: boolean;
  /** The person closed the guide for this company. */
  dismissed: boolean;
  /** Facts read under row-level security; a missing fact means "unknown" and the step is left out. */
  facts: { hasItems?: boolean; bookingReady?: boolean; members?: number; branches?: number; systemsChosen?: boolean };
}

export interface OnboardingPlan { steps: OnboardingStep[]; doneCount: number }

// The first record of the product an activity is mostly about.
const FIRST_RECORD: Record<string, { fact: "hasItems" | "bookingReady"; permission: Permission; titleAr: string; textAr: string; buttonAr: string; href: string }> = {
  erp: {
    fact: "hasItems", permission: "inventory.manage", titleAr: "ضيف أول صنف",
    textAr: "اسم الصنف وسعره كفاية للبداية. بعدها تقدر تبيعه من الكاشير وتتابع الموجود منه.",
    buttonAr: "ضيف صنف", href: "/app/erp/items",
  },
  booking: {
    fact: "bookingReady", permission: "catalog.manage", titleAr: "ضيف أول خدمة",
    textAr: "خدمة بسعرها ومدتها، ومين بيقدّمها. بعدها تقدر تسجّل أول حجز.",
    buttonAr: "ضيف خدمة", href: "/app/setup",
  },
};

/** The guide to show, or null when there is nothing to show (not the owner, closed, or everything detectable is done). */
export function planOnboarding(input: OnboardingInput): OnboardingPlan | null {
  if (!input.owner || input.dismissed) return null;
  const g = input.grants;
  const open = (k: string) => input.systems.some((s) => s.key === k && s.state === "open");
  const steps: OnboardingStep[] = [];

  if (g.has("org.manage") && input.facts.systemsChosen !== true) {
    steps.push({
      key: "systems", titleAr: "اختار الأنظمة اللي هتشتغل بيها",
      textAr: "شوف كل أنظمة لفتة وحالة كل واحد، واختار اللي هتشتغل بيه دلوقتي. اللي تقفله بياناته بتفضل محفوظة، وترجّعه وقت ما تحب.",
      buttonAr: "راجع الأنظمة", href: "/app/settings/systems", done: input.facts.systemsChosen ?? null,
    });
  }

  // The activity's main product, if it is on and the person may set it up; otherwise the first one that is.
  const wanted = [input.activities.primary, ...input.activities.secondary]
    .map((a) => (ACTIVITY_PRODUCTS[a as Activity] ?? [])[0])
    .filter((k): k is string => !!k);
  const key = [...wanted, "erp", "booking"].find((k) => FIRST_RECORD[k] && open(k) && g.has(FIRST_RECORD[k]!.permission) && input.facts[FIRST_RECORD[k]!.fact] !== undefined);
  if (key) {
    const { fact, permission: _p, ...rest } = FIRST_RECORD[key]!;
    steps.push({ key: "first_record", ...rest, done: input.facts[fact] === true });
  }

  if (g.has("members.manage") && input.facts.members !== undefined) {
    const noBranch = input.facts.branches === 0;
    steps.push({
      key: "team", titleAr: noBranch ? "ضيف موظف أو فرع" : "ضيف أول موظف",
      textAr: "ابعت دعوة لكل موظف بالدور اللي يناسبه (كاشير، محاسب، مدير فرع). كل واحد بيشوف شغله بس." + (noBranch ? " ولو عندك مكان بتشتغل منه، ضيفه كفرع." : ""),
      buttonAr: "افتح الفريق", href: "/app/settings/team", done: input.facts.members > 1,
    });
  }

  if (steps.length === 0) return null;
  // Nothing left that the data can show as missing: the company is past its first day.
  // Choosing systems does not keep the guide open: a company that existed before the catalog
  // has no recorded choice, and must not start seeing the guide because of it.
  const detectable = steps.filter((s) => s.done !== null && s.key !== "systems");
  if (detectable.length > 0 && detectable.every((s) => s.done)) return null;
  return { steps, doneCount: steps.filter((s) => s.done).length };
}

/** The cookie that remembers the guide was closed for one company (no personal data; this browser only). */
export const onboardingCookie = (orgId: string) => `lafta_guide_${orgId.replace(/[^a-zA-Z0-9]/g, "")}`;

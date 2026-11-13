// A page whose data the member may not read explains it in place. Found by
// walking the acceptance demo as each role: these four screens ended in the
// error screen (HTTP 500 in production) for people without the permission.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { User } from "@/modules/identity/service";
import { createBranch } from "@/modules/orgs/service";
import { createEmployee } from "@/modules/payroll/service";
import PlanPage from "@/app/app/settings/plan/page";
import IntegrationsPage from "@/app/app/settings/integrations/page";
import TreasuryPage from "@/app/app/erp/treasury/page";
import PayrollPage from "@/app/app/erp/payroll/page";
import { addTeamMember, as, newOrg } from "./helpers";

const session = vi.hoisted(() => ({ current: null as null | { user: unknown; org: unknown; orgs: unknown[] } }));
vi.mock("@/app/app/lib", async (original) => ({
  ...(await original<typeof import("@/app/app/lib")>()),
  requireSession: async () => session.current,
}));
// The navigation bars read the current path, which only exists inside a running app.
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  usePathname: () => "/app",
}));

const none = { searchParams: Promise.resolve({}) };
async function html(user: User, orgId: string, page: (p: typeof none) => Promise<React.ReactElement>): Promise<string> {
  session.current = { user, org: { id: orgId }, orgs: [] };
  return renderToStaticMarkup(await page(none));
}

describe("pages explain a refusal instead of failing", () => {
  it("plan, integrations, treasury and payroll for people without the company-wide permission", async () => {
    const org = await newOrg("شركة الصفحات");
    const B = await as(org.owner, org.orgId, async (tx, ctx) => {
      const b = await createBranch(tx, ctx, { name: "فرع ب" });
      await createEmployee(tx, ctx, { name: "موظف الرئيسي", branchId: org.branchId, baseSalary: 500000 });
      await createEmployee(tx, ctx, { name: "موظف ب", branchId: b, baseSalary: 300000 });
      return b;
    });
    const cashier = await addTeamMember(org, "receptionist", org.branchId);
    const accountantB = await addTeamMember(org, "accountant", B);

    expect(await html(cashier, org.orgId, PlanPage as never)).toContain('data-denied="plan"');
    expect(await html(cashier, org.orgId, IntegrationsPage as never)).toContain('data-denied="integrations"');
    expect(await html(accountantB, org.orgId, TreasuryPage as never)).toContain('data-denied="treasury"');
    const payroll = await html(accountantB, org.orgId, PayrollPage as never);
    expect(payroll).toContain('data-denied="payroll-runs"');
    expect(payroll).toContain("موظف ب");
    expect(payroll).not.toContain("موظف الرئيسي");

    // The owner still gets the real screens.
    const owner = await html(org.owner, org.orgId, PlanPage as never);
    expect(owner).not.toContain("data-denied");
    expect(owner).toContain("باقة لفتة");
    expect(await html(org.owner, org.orgId, TreasuryPage as never)).toContain("رصيد الخزنة في الدفاتر");
    expect(await html(org.owner, org.orgId, PayrollPage as never)).not.toContain("data-denied");
  });
});

// Company structure: optional branches (D-ORG-005), primary and secondary
// activities (D-ORG-002), and several companies per person.
import { describe, expect, it } from "vitest";
import { addTeamMember, as, newOrg, newUser } from "./helpers";
import { withNewOrg, withUser } from "@/server/kernel/db";
import { createBranch, createOrganization, getActivities, listBranches, listMyOrganizations, newOrgId, setActivities } from "@/modules/orgs/service";
import { listWarehouses } from "@/modules/inventory/service";
import { attentionItems, branchComparison } from "@/modules/dashboard/overview";
import { analyticsReport } from "@/modules/analytics/service";
import { trialBalance } from "@/modules/ledger/service";

async function companyWithoutBranches(name = "متجر أونلاين") {
  const owner = await newUser("Owner");
  const orgId = newOrgId();
  const created = await withNewOrg(owner.id, orgId, (tx) =>
    createOrganization(tx, owner.id, orgId, { name, businessType: "retail", secondaryActivities: ["services", "retail", "education"] }));
  return { owner, orgId, created };
}

describe("branches are optional", () => {
  it("a company can start with zero branches and its dashboard, books and reports still work", async () => {
    const { owner, orgId, created } = await companyWithoutBranches();
    expect(created.branchId).toBeNull();
    expect(await as(owner, orgId, (tx) => listBranches(tx))).toEqual([]);
    expect(await as(owner, orgId, (tx, ctx) => listWarehouses(tx, ctx))).toEqual([]);
    expect(await as(owner, orgId, (tx, ctx) => attentionItems(tx, ctx))).toBeInstanceOf(Array);
    expect(await as(owner, orgId, (tx, ctx) => branchComparison(tx, ctx))).toEqual([]);
    expect((await as(owner, orgId, (tx, ctx) => analyticsReport(tx, ctx))).months).toHaveLength(6);
    expect((await as(owner, orgId, (tx, ctx) => trialBalance(tx, ctx))).length).toBeGreaterThanOrEqual(0);

    // The first branch, when added later, gets the first stock place with it.
    const b = await as(owner, orgId, (tx, ctx) => createBranch(tx, ctx, { name: "أول فرع" }));
    const wh = await as(owner, orgId, (tx, ctx) => listWarehouses(tx, ctx));
    expect(wh).toHaveLength(1);
    expect(wh[0]).toMatchObject({ branchId: b });
    // A second branch does not make another stock place by itself.
    await as(owner, orgId, (tx, ctx) => createBranch(tx, ctx, { name: "تاني فرع" }));
    expect(await as(owner, orgId, (tx, ctx) => listWarehouses(tx, ctx))).toHaveLength(1);
  });

  it("a company created with a branch name still gets that branch and its stock place", async () => {
    const org = await newOrg();
    expect(await as(org.owner, org.orgId, (tx) => listBranches(tx))).toHaveLength(1);
    expect(await as(org.owner, org.orgId, (tx, ctx) => listWarehouses(tx, ctx))).toHaveLength(1);
  });
});

describe("primary and secondary activities", () => {
  it("keeps one primary and several secondary activities, never the primary twice", async () => {
    const { owner, orgId } = await companyWithoutBranches();
    expect(await as(owner, orgId, (tx) => getActivities(tx))).toEqual({ primary: "retail", secondary: ["education", "services"] });
    const after = await as(owner, orgId, (tx, ctx) => setActivities(tx, ctx, { primary: "salon", secondary: ["spa", "salon", "retail"] }));
    expect(after).toEqual({ primary: "salon", secondary: ["retail", "spa"] });
    await expect(as(owner, orgId, (tx, ctx) => setActivities(tx, ctx, { primary: "casino" as never, secondary: [] }))).rejects.toThrow();
  });

  it("only someone allowed to manage the company changes them, and companies never see each other's", async () => {
    const org = await newOrg();
    const manager = await addTeamMember(org, "branch_manager", org.branchId);
    await expect(as(manager, org.orgId, (tx, ctx) => setActivities(tx, ctx, { primary: "spa", secondary: [] }))).rejects.toMatchObject({ status: 403 });
    const other = await companyWithoutBranches("شركة تانية");
    await as(org.owner, org.orgId, (tx, ctx) => setActivities(tx, ctx, { primary: "clinic", secondary: ["gym"] }));
    const rows = await as(other.owner, other.orgId, (tx) => tx.query("SELECT org_id FROM org_activities"));
    expect(rows.rows.every((r) => r.org_id === other.orgId)).toBe(true);
    expect(await as(other.owner, other.orgId, (tx) => getActivities(tx))).toEqual({ primary: "retail", secondary: ["education", "services"] });
  });
});

describe("several companies per person", () => {
  it("lists every active company of the person, and work stays inside the one opened", async () => {
    const a = await companyWithoutBranches("الشركة الأولى");
    const secondId = newOrgId();
    await withNewOrg(a.owner.id, secondId, (tx) => createOrganization(tx, a.owner.id, secondId, { name: "الشركة التانية", businessType: "clinic", branchName: "فرع" }));
    const mine = await withUser(a.owner.id, (tx) => listMyOrganizations(tx, a.owner.id));
    expect(mine.map((o) => o.name)).toEqual(["الشركة الأولى", "الشركة التانية"]);
    expect(await as(a.owner, a.orgId, (tx) => listBranches(tx))).toEqual([]);
    expect(await as(a.owner, secondId, (tx) => listBranches(tx))).toHaveLength(1);
    // Someone else cannot open either.
    const stranger = await newUser("Stranger");
    await expect(as(stranger, secondId, (tx) => listBranches(tx))).rejects.toMatchObject({ status: 403 });
  });
});

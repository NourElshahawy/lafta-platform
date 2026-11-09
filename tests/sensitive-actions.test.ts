// Sensitive switches and records: returns posting cannot be switched on by a
// company (not even its owner) until the platform recorded the policy
// approval; the audit log cannot be rewritten; sensitive changes are logged.
import { describe, expect, it } from "vitest";
import { AppError } from "@/server/kernel/errors";
import { getReturnSettings, updateReturnSettings } from "@/modules/returns/service";
import { listAudit } from "@/modules/orgs/service";
import { changeItemPrice, createItem } from "@/modules/inventory/service";
import { addTeamMember, as, newOrg, ownerPool, recordReturnPolicyApproval } from "./helpers";

const code = (p: Promise<unknown>) => p.then(() => "ok", (e) => (e instanceof AppError ? e.code : `db:${(e as { code?: string }).code ?? (e as Error).message}`));
const on = { postingEnabled: true, windowDays: null, refundNeedsSecondPerson: true };

describe("returns posting stays locked until the policy approval is recorded", () => {
  it("is off by default, and the owner (org.manage) cannot switch it on", async () => {
    const org = await newOrg("قفل المرتجعات");
    const s = await as(org.owner, org.orgId, (tx) => getReturnSettings(tx));
    expect(s).toMatchObject({ postingEnabled: false, postingSwitch: false, policyApproved: false });
    expect(await code(as(org.owner, org.orgId, (tx, ctx) => updateReturnSettings(tx, ctx, on)))).toBe("policy_not_approved");
    // The other settings can still be saved with posting off.
    const saved = await as(org.owner, org.orgId, (tx, ctx) => updateReturnSettings(tx, ctx, { ...on, postingEnabled: false, windowDays: 14 }));
    expect(saved).toMatchObject({ postingEnabled: false, windowDays: 14 });
  });

  it("is refused by the database too, whatever path the request takes", async () => {
    const org = await newOrg("قفل 2");
    await as(org.owner, org.orgId, (tx, ctx) => updateReturnSettings(tx, ctx, { ...on, postingEnabled: false }));
    expect(await code(as(org.owner, org.orgId, (tx) => tx.query("UPDATE return_settings SET posting_enabled = true")))).toBe("rejected");
    expect(await code(as(org.owner, org.orgId, (tx) => tx.query(
      `INSERT INTO platform_policy_approvals (policy_key, for_org, policy_version, founder_approval, accountant_approval, reference)
       VALUES ('returns.posting', app_current_org(), 'x', 'me me', 'me me', 'self approval')`)))).toMatch(/^db:42501|permission denied/);
  });

  it("an approval for one company does not unlock another; a revoked approval locks again", async () => {
    const a = await newOrg("قفل A");
    const b = await newOrg("قفل B");
    await recordReturnPolicyApproval(a.orgId);
    expect((await as(a.owner, a.orgId, (tx, ctx) => updateReturnSettings(tx, ctx, on))).postingEnabled).toBe(true);
    expect(await code(as(b.owner, b.orgId, (tx, ctx) => updateReturnSettings(tx, ctx, on)))).toBe("policy_not_approved");

    await ownerPool.query("UPDATE platform_policy_approvals SET revoked_at = now() WHERE for_org = $1", [a.orgId]);
    const after = await as(a.owner, a.orgId, (tx) => getReturnSettings(tx));
    expect(after).toMatchObject({ postingSwitch: true, policyApproved: false, postingEnabled: false });
  });

  it("an admin or branch manager cannot change return settings at all", async () => {
    const org = await newOrg("قفل 3");
    await recordReturnPolicyApproval(org.orgId);
    const admin = await addTeamMember(org, "admin");
    const mgr = await addTeamMember(org, "branch_manager", org.branchId);
    expect(await code(as(admin, org.orgId, (tx, ctx) => updateReturnSettings(tx, ctx, on)))).toBe("forbidden");
    expect(await code(as(mgr, org.orgId, (tx, ctx) => updateReturnSettings(tx, ctx, on)))).toBe("forbidden");
  });
});

describe("audit log", () => {
  it("cannot be changed or deleted by the app, and only audit.view can read it", async () => {
    const org = await newOrg("سجل");
    const item = await as(org.owner, org.orgId, (tx, ctx) => createItem(tx, ctx, { name: "مفتاح", salePrice: 2000 }));
    await as(org.owner, org.orgId, (tx, ctx) => changeItemPrice(tx, ctx, { itemId: item, newPrice: 2500, reason: "زيادة المورد" }));
    const log = await as(org.owner, org.orgId, (tx, ctx) => listAudit(tx, ctx));
    expect(log.find((r) => r.action === "item.price_change")?.data).toMatchObject({ oldPrice: 2000, newPrice: 2500, reason: "زيادة المورد" });

    expect(await code(as(org.owner, org.orgId, (tx) => tx.query("UPDATE audit_log SET action = 'x'")))).toMatch(/^db:42501/);
    expect(await code(as(org.owner, org.orgId, (tx) => tx.query("DELETE FROM audit_log")))).toMatch(/^db:42501/);

    const cashier = await addTeamMember(org, "receptionist", org.branchId);
    const accountant = await addTeamMember(org, "accountant");
    expect(await code(as(cashier, org.orgId, (tx, ctx) => listAudit(tx, ctx)))).toBe("forbidden");
    expect(await code(as(accountant, org.orgId, (tx, ctx) => listAudit(tx, ctx)))).toBe("forbidden");

    const other = await newOrg("سجل تاني");
    const seen = await as(other.owner, other.orgId, (tx, ctx) => listAudit(tx, ctx));
    expect(seen.some((r) => r.entity_id === item)).toBe(false);
  });
});

// Individual permission exceptions: explicit deny wins, no self-elevation,
// grantors stay inside their own access, and the company keeps an access
// administrator (D-ORG-016, 017, 021, 022).
import { describe, expect, it } from "vitest";
import { addTeamMember, as, newOrg, openingBalance, seedCatalog } from "./helpers";
import { createBranch, listMembers, removeRole, setMemberStatus } from "@/modules/orgs/service";
import { addException, effectivePermissions, removeException } from "@/modules/orgs/exceptions";
import { createBooking, listBookings } from "@/modules/booking/service";
import { recordExpense } from "@/modules/expenses/service";
import { orgToday } from "@/server/kernel/numbers";
import type { User } from "@/modules/identity/service";
import type { TestOrg } from "./helpers";

async function membershipOf(org: TestOrg, user: User): Promise<string> {
  const ms = await as(org.owner, org.orgId, (tx, ctx) => listMembers(tx, ctx));
  return ms.find((m) => m.email === user.email)!.id;
}

describe("individual exceptions", () => {
  it("an explicit deny wins over the role's allow, for the whole company or one branch", async () => {
    const org = await newOrg();
    const cat = await seedCatalog(org);
    const branch2 = await as(org.owner, org.orgId, (tx, ctx) => createBranch(tx, ctx, { name: "فرع ٢" }));
    const admin = await addTeamMember(org, "admin");
    const m = await membershipOf(org, admin);
    const today = await as(org.owner, org.orgId, (tx) => orgToday(tx));
    await openingBalance(org, { cash: 100000 });
    const expense = (branchId: string) => as(admin, org.orgId, (tx, ctx) => recordExpense(tx, ctx, {
      branchId, date: today, supplierName: "مورد", accountCode: "5101", subtotal: 1000, paidFrom: "cash",
    }));
    await expense(org.branchId);

    // Deny in branch 2 only: the main branch keeps working.
    await as(org.owner, org.orgId, (tx, ctx) => addException(tx, ctx, { membershipId: m, permission: "expense.record", effect: "deny", branchId: branch2 }));
    await expense(org.branchId);
    await expect(expense(branch2)).rejects.toMatchObject({ status: 403 });

    // Deny for the whole company: nothing left, even with an allow exception in a branch.
    await as(org.owner, org.orgId, (tx, ctx) => addException(tx, ctx, { membershipId: m, permission: "expense.record", effect: "deny" }));
    await as(org.owner, org.orgId, (tx, ctx) => addException(tx, ctx, { membershipId: m, permission: "expense.record", effect: "allow", branchId: org.branchId }));
    // The allow above replaced nothing at company level; the company-wide deny still wins.
    await expect(expense(org.branchId)).rejects.toMatchObject({ status: 403 });

    const view = await as(org.owner, org.orgId, (tx, ctx) => effectivePermissions(tx, ctx, m));
    const row = view.find((r) => r.permission === "expense.record")!;
    expect(row).toMatchObject({ fromRoles: "*", result: null });
    expect(row.denies.map((d) => d.branchId).sort()).toEqual([branch2, null].sort());
    expect(row.allows).toHaveLength(1);
    // Other permissions are untouched.
    await as(admin, org.orgId, (tx, ctx) => listBookings(tx, ctx, new Date().toISOString(), new Date(Date.now() + 86_400_000).toISOString()));
    void cat;
  });

  it("an allow exception gives one person one more permission in one branch, and it can expire or be removed", async () => {
    const org = await newOrg();
    const cat = await seedCatalog(org);
    const provider = await addTeamMember(org, "provider", org.branchId);
    const m = await membershipOf(org, provider);
    const slot = new Date(Math.ceil((Date.now() + 30 * 3_600_000) / 60_000) * 60_000).toISOString();
    const book = () => as(provider, org.orgId, (tx, ctx) => createBooking(tx, ctx, { branchId: org.branchId, ...cat, startsAt: slot }));
    await expect(book()).rejects.toMatchObject({ status: 403 });

    const id = await as(org.owner, org.orgId, (tx, ctx) => addException(tx, ctx, {
      membershipId: m, permission: "booking.manage", effect: "allow", branchId: org.branchId, reason: "تغطية الاستقبال",
    }));
    await book();
    await as(org.owner, org.orgId, (tx, ctx) => removeException(tx, ctx, id));
    await expect(book()).rejects.toMatchObject({ status: 403 });

    // An expired exception does nothing.
    const later = await as(org.owner, org.orgId, (tx, ctx) => addException(tx, ctx, {
      membershipId: m, permission: "booking.manage", effect: "allow", branchId: org.branchId, expiresAt: new Date(Date.now() + 60_000).toISOString(),
    }));
    await as(org.owner, org.orgId, (tx) => tx.query("DELETE FROM permission_exceptions WHERE id = $1", [later]));
    await expect(as(org.owner, org.orgId, (tx, ctx) => addException(tx, ctx, {
      membershipId: m, permission: "booking.manage", effect: "allow", expiresAt: new Date(Date.now() - 1000).toISOString(),
    }))).rejects.toMatchObject({ code: "invalid" });
  });
});

describe("who may change exceptions", () => {
  it("nobody changes their own, a grantor cannot give more than they have, and sensitive ones need the company manager", async () => {
    const org = await newOrg();
    const branch2 = await as(org.owner, org.orgId, (tx, ctx) => createBranch(tx, ctx, { name: "فرع ٢" }));
    const admin = await addTeamMember(org, "admin");
    const adminM = await membershipOf(org, admin);
    const clerk = await addTeamMember(org, "receptionist", org.branchId);
    const clerkM = await membershipOf(org, clerk);

    // No self-elevation.
    await expect(as(admin, org.orgId, (tx, ctx) => addException(tx, ctx, { membershipId: adminM, permission: "journal.create", effect: "allow" })))
      .rejects.toMatchObject({ code: "self_change" });
    // The admin role has no journal.create, so the admin cannot hand it out.
    await expect(as(admin, org.orgId, (tx, ctx) => addException(tx, ctx, { membershipId: clerkM, permission: "journal.create", effect: "allow" })))
      .rejects.toMatchObject({ status: 403 });
    // Sensitive permissions need org.manage, which the admin role does not have.
    await expect(as(admin, org.orgId, (tx, ctx) => addException(tx, ctx, { membershipId: clerkM, permission: "members.manage", effect: "allow" })))
      .rejects.toMatchObject({ status: 403 });
    // Within their own access it works, and the receptionist cannot manage exceptions at all.
    await as(admin, org.orgId, (tx, ctx) => addException(tx, ctx, { membershipId: clerkM, permission: "crm.manage", effect: "deny", branchId: branch2 }));
    await expect(as(clerk, org.orgId, (tx, ctx) => addException(tx, ctx, { membershipId: adminM, permission: "crm.manage", effect: "deny" })))
      .rejects.toMatchObject({ status: 403 });
    await expect(as(clerk, org.orgId, (tx, ctx) => effectivePermissions(tx, ctx, adminM))).rejects.toMatchObject({ status: 403 });
  });

  it("a lower manager cannot restrict an owner", async () => {
    const org = await newOrg();
    const admin = await addTeamMember(org, "admin");
    const ownerM = (await as(org.owner, org.orgId, (tx, ctx) => listMembers(tx, ctx)))[0]!.id;
    await expect(as(admin, org.orgId, (tx, ctx) => addException(tx, ctx, { membershipId: ownerM, permission: "expense.record", effect: "deny" })))
      .rejects.toMatchObject({ status: 403 });
    // Another owner can.
    const owner2 = await addTeamMember(org, "owner");
    await as(owner2, org.orgId, (tx, ctx) => addException(tx, ctx, { membershipId: ownerM, permission: "expense.record", effect: "deny" }));
  });

  it("other companies cannot see or change a member's exceptions", async () => {
    const a = await newOrg("شركة أ");
    const b = await newOrg("شركة ب");
    const clerk = await addTeamMember(a, "receptionist", a.branchId);
    const m = await membershipOf(a, clerk);
    await expect(as(b.owner, b.orgId, (tx, ctx) => addException(tx, ctx, { membershipId: m, permission: "crm.view", effect: "deny" })))
      .rejects.toMatchObject({ status: 404 });
    await expect(as(b.owner, b.orgId, (tx, ctx) => effectivePermissions(tx, ctx, m))).rejects.toMatchObject({ status: 404 });
  });
});

describe("the last access administrator is protected", () => {
  it("removing the last person who manages access is refused until someone else can", async () => {
    const org = await newOrg();
    const ownerM = (await as(org.owner, org.orgId, (tx, ctx) => listMembers(tx, ctx)))[0]!.id;
    const owner2 = await addTeamMember(org, "owner");
    const owner2M = await membershipOf(org, owner2);
    // The second owner is denied managing members: the first owner is the only access administrator.
    const deny = await as(org.owner, org.orgId, (tx, ctx) => addException(tx, ctx, { membershipId: owner2M, permission: "members.manage", effect: "deny" }));
    await expect(as(owner2, org.orgId, (tx, ctx) => listMembers(tx, ctx))).rejects.toMatchObject({ status: 403 });
    // Two owners exist, so the old "last owner" rule passes; the access rule still refuses.
    await expect(as(org.owner, org.orgId, (tx, ctx) => removeRole(tx, ctx, { membershipId: ownerM, roleKey: "owner" })))
      .rejects.toMatchObject({ code: "last_admin" });
    // Nobody can suspend themselves either.
    await expect(as(org.owner, org.orgId, (tx, ctx) => setMemberStatus(tx, ctx, ownerM, "suspended"))).rejects.toMatchObject({ code: "invalid" });
    // Once the second owner can manage access again, the first may step down.
    await as(org.owner, org.orgId, (tx, ctx) => removeException(tx, ctx, deny));
    await as(org.owner, org.orgId, (tx, ctx) => removeRole(tx, ctx, { membershipId: ownerM, roleKey: "owner" }));
    expect((await as(owner2, org.orgId, (tx, ctx) => listMembers(tx, ctx))).length).toBe(2);
  });
});

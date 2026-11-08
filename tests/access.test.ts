import { describe, expect, it } from "vitest";
import { addTeamMember, as, futureSlot, newOrg, seedCatalog } from "./helpers";
import { createBooking, listBookings } from "@/modules/booking/service";
import { listEntries } from "@/modules/ledger/service";
import { createBranch, removeRole, setMemberStatus, addMember } from "@/modules/orgs/service";
import { createProvider } from "@/modules/catalog/service";
import { withOrg } from "@/server/kernel/db";

describe("roles and permissions", () => {
  it("a receptionist works in their own branch only", async () => {
    const org = await newOrg();
    const cat = await seedCatalog(org);
    const branch2 = await as(org.owner, org.orgId, (tx, ctx) => createBranch(tx, ctx, { name: "فرع الشيخ زايد" }));
    const provider2 = await as(org.owner, org.orgId, (tx, ctx) =>
      createProvider(tx, ctx, { name: "د. منى", branchId: branch2 }),
    );
    const receptionist = await addTeamMember(org, "receptionist", org.branchId);

    // own branch: allowed
    await as(receptionist, org.orgId, (tx, ctx) =>
      createBooking(tx, ctx, { branchId: org.branchId, ...cat, startsAt: futureSlot(2, 9) }),
    );
    // other branch: refused
    await expect(
      as(receptionist, org.orgId, (tx, ctx) =>
        createBooking(tx, ctx, { branchId: branch2, ...cat, providerId: provider2, startsAt: futureSlot(2, 9) }),
      ),
    ).rejects.toMatchObject({ status: 403 });

    // the owner books in branch 2; the receptionist's list does not show it
    await as(org.owner, org.orgId, (tx, ctx) =>
      createBooking(tx, ctx, { branchId: branch2, ...cat, providerId: provider2, startsAt: futureSlot(2, 11) }),
    );
    const seen = await as(receptionist, org.orgId, (tx, ctx) =>
      listBookings(tx, ctx, futureSlot(2, 0), futureSlot(3, 0)),
    );
    expect(seen.map((b) => b.branchId)).toEqual([org.branchId]);
    const all = await as(org.owner, org.orgId, (tx, ctx) => listBookings(tx, ctx, futureSlot(2, 0), futureSlot(3, 0)));
    expect(all).toHaveLength(2);
  });

  it("a receptionist cannot see the journal", async () => {
    const org = await newOrg();
    const receptionist = await addTeamMember(org, "receptionist", org.branchId);
    await expect(as(receptionist, org.orgId, (tx, ctx) => listEntries(tx, ctx))).rejects.toMatchObject({
      status: 403,
      code: "forbidden",
    });
  });

  it("the last owner cannot lose the owner role", async () => {
    const org = await newOrg();
    const ownerMembership = await as(org.owner, org.orgId, async (_tx, ctx) => ctx.access.membershipId);
    await expect(
      as(org.owner, org.orgId, (tx, ctx) => removeRole(tx, ctx, { membershipId: ownerMembership, roleKey: "owner" })),
    ).rejects.toMatchObject({ code: "last_owner" });

    // with a second owner, the first can step down
    const second = await addTeamMember(org, "owner");
    await as(org.owner, org.orgId, (tx, ctx) => removeRole(tx, ctx, { membershipId: ownerMembership, roleKey: "owner" }));
    const secondMembership = await as(second, org.orgId, async (_tx, ctx) => ctx.access.membershipId);
    await expect(
      as(second, org.orgId, (tx, ctx) => removeRole(tx, ctx, { membershipId: secondMembership, roleKey: "owner" })),
    ).rejects.toMatchObject({ code: "last_owner" });
  });

  it("an admin cannot make someone an owner", async () => {
    const org = await newOrg();
    const admin = await addTeamMember(org, "admin");
    await expect(
      as(admin, org.orgId, (tx, ctx) => addMember(tx, ctx, { email: "x@example.com", name: "X", roleKey: "owner" })),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("a suspended member is locked out", async () => {
    const org = await newOrg();
    const staff = await addTeamMember(org, "receptionist", org.branchId);
    const membershipId = await as(staff, org.orgId, async (_tx, ctx) => ctx.access.membershipId);
    await as(org.owner, org.orgId, (tx, ctx) => setMemberStatus(tx, ctx, membershipId, "suspended"));
    await expect(withOrg(staff.id, org.orgId, async () => "in")).rejects.toMatchObject({ code: "not_member" });
  });
});

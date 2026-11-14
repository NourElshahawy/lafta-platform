import { NextResponse } from "next/server";
import { z } from "zod";
import { withNewOrg } from "@/server/kernel/db";
import { publicRoute, readJson, setSessionCookie } from "@/server/kernel/http";
import { clientIp, enforce, LIMITS } from "@/server/kernel/rate-limit";
import { createSession, createUser } from "@/modules/identity/service";
import { createOrganization, newOrgId, newOrgSchema } from "@/modules/orgs/service";
import { DEFAULT_BRANCH_NAME, initialProducts, recordInitialChoice } from "@/modules/onboarding/first-run";

const schema = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.string(),
  password: z.string(),
  organization: newOrgSchema,
  /** The systems the owner chose on the sign-up form. Left out (older clients): nothing is recorded and every offered system stays on. */
  products: z.array(z.string().max(40)).max(12).optional(),
});

/** Creates the account, its first organization (with the person as owner), and signs in. */
export const POST = publicRoute(async ({ req }) => {
  const input = schema.parse(await readJson(req));
  const chosen = input.products ? initialProducts(input.products) : null;
  // The ERP sells from a stock place: a company that chose it and named no branch gets a first one.
  const organization = chosen?.includes("erp") && !input.organization.branchName ? { ...input.organization, branchName: DEFAULT_BRANCH_NAME } : input.organization;
  await enforce([{ limit: LIMITS.signupIp, key: clientIp(req.headers) }]);
  // One transaction: if anything fails, no half-made account is left behind.
  const orgId = newOrgId();
  const { user, token, org } = await withNewOrg("", orgId, async (tx) => {
    const user = await createUser(tx, { email: input.email, name: input.name, password: input.password });
    const org = await createOrganization(tx, user.id, orgId, organization);
    if (chosen) await recordInitialChoice(tx, { orgId, userId: user.id }, chosen);
    return { user, org, token: await createSession(tx, user.id) };
  });
  const res = NextResponse.json({ user, organization: org }, { status: 201 });
  setSessionCookie(res, token);
  return res;
});

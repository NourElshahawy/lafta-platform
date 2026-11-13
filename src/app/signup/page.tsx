// Sign up: the account and its first company in one step. A link from the
// LAFTA site may name the visitor's activity (?activity=retail); it only
// preselects the list, the person still chooses.
import { ACTIVITIES, type Activity } from "@/modules/orgs/activities";
import { SignupForm } from "./signup-form";
import { siteUrl } from "../site-url";
import { offeredKeys } from "@/modules/products/activation";

export const metadata = { title: "حساب جديد · لفتة" };

export default async function SignupPage({ searchParams }: { searchParams: Promise<{ activity?: string | string[] }> }) {
  const asked = (await searchParams).activity;
  const activity = typeof asked === "string" && Object.hasOwn(ACTIVITIES, asked) ? (asked as Activity) : null;
  return <SignupForm activity={activity} siteUrl={siteUrl()} offered={[...offeredKeys()]} />;
}

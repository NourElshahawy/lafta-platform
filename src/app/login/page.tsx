import { LoginForm } from "./login-form";
import { siteUrl } from "../site-url";

export const metadata = { title: "تسجيل الدخول · لفتة" };
export const dynamic = "force-dynamic";

export default function LoginPage() {
  return <LoginForm siteUrl={siteUrl()} />;
}

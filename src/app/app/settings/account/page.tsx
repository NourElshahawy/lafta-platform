import { requireSession } from "../../lib";
import { SettingsNav } from "../settings-nav";
import { PasswordForm } from "./password-form";

export default async function AccountPage() {
  const { user } = await requireSession();
  return (
    <>
      <SettingsNav />
      <h2>حسابي</h2>
      <p className="muted">داخل بـ <bdi dir="ltr">{user.email}</bdi>. الحساب ده بتاعك إنت، مش بتاع الشركة: لو شغال في أكتر من شركة، نفس كلمة السر لكلهم.</p>
      <h3>تغيير كلمة السر</h3>
      <p className="muted small">بعد التغيير، كل الأجهزة التانية اللي فاتحة حسابك هيتعملها خروج، والجهاز ده يفضل داخل.</p>
      <PasswordForm />
    </>
  );
}

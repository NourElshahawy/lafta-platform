import { requireSession } from "../../lib";
import { Icon } from "../../shell/icons";
import { SettingsNav } from "../settings-nav";
import { PasswordForm } from "./password-form";

export default async function AccountPage() {
  const { user } = await requireSession();
  return (
    <>
      <SettingsNav title="حسابي" lead="الحساب ده بتاعك إنت، مش بتاع الشركة: لو شغال في أكتر من شركة، نفس كلمة السر لكلهم." />
      <div className="settings-grid">
        <section className="card settings-card">
          <div className="settings-card-head">
            <span className="tile-icon small"><Icon name="user" size={18} /></span>
            <h2>بيانات الدخول</h2>
          </div>
          <dl className="facts">
            <div><dt>الاسم</dt><dd>{user.name}</dd></div>
            <div><dt>الإيميل</dt><dd><bdi dir="ltr">{user.email}</bdi></dd></div>
          </dl>
        </section>
        <section className="card settings-card">
          <div className="settings-card-head">
            <span className="tile-icon small"><Icon name="settings" size={18} /></span>
            <h2>تغيير كلمة السر</h2>
          </div>
          <p className="muted small">بعد التغيير، كل الأجهزة التانية اللي فاتحة حسابك هيتعملها خروج، والجهاز ده يفضل داخل.</p>
          <PasswordForm />
        </section>
      </div>
    </>
  );
}

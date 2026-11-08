"use client";

import Link from "next/link";
import { AuthForm } from "../auth-form";

export default function SignupPage() {
  return (
    <main>
      <h1>حساب جديد</h1>
      <p className="muted">هنعمل حسابك ومنظمتك وأول فرع في خطوة واحدة.</p>
      <AuthForm
        endpoint="/api/auth/signup"
        submitLabel="ابدأ"
        toBody={(f) => ({
          name: f.get("name"),
          email: f.get("email"),
          password: f.get("password"),
          organization: { name: f.get("orgName"), businessType: f.get("businessType") },
        })}
      >
        <label>اسمك<input name="name" required autoComplete="name" /></label>
        <label>الإيميل<input name="email" type="email" required autoComplete="email" dir="ltr" /></label>
        <label>كلمة السر (8 حروف على الأقل)<input name="password" type="password" minLength={8} required autoComplete="new-password" dir="ltr" /></label>
        <label>اسم النشاط<input name="orgName" required minLength={2} /></label>
        <label>
          نوع النشاط
          <select name="businessType" defaultValue="clinic">
            <option value="clinic">عيادة</option>
            <option value="salon">صالون</option>
            <option value="other">نشاط تاني</option>
          </select>
        </label>
      </AuthForm>
      <p>عندك حساب؟ <Link href="/login">سجّل دخول</Link></p>
    </main>
  );
}

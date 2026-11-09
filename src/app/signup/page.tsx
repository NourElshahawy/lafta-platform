"use client";

import Link from "next/link";
import { AuthForm } from "../auth-form";
import { ACTIVITIES } from "@/modules/orgs/activities";

export default function SignupPage() {
  return (
    <main>
      <h1>حساب جديد</h1>
      <p className="muted">هنعمل حسابك وشركتك في خطوة واحدة. الفروع اختيارية: لو شغلك أونلاين بس سيب اسم الفرع فاضي، وتقدر تضيف فروع بعدين.</p>
      <AuthForm
        endpoint="/api/auth/signup"
        submitLabel="ابدأ"
        toBody={(f) => ({
          name: f.get("name"),
          email: f.get("email"),
          password: f.get("password"),
          organization: {
            name: f.get("orgName"), businessType: f.get("businessType"),
            secondaryActivities: f.getAll("secondary"), branchName: f.get("branchName") || null,
          },
        })}
      >
        <label>اسمك<input name="name" required autoComplete="name" /></label>
        <label>الإيميل<input name="email" type="email" required autoComplete="email" dir="ltr" /></label>
        <label>كلمة السر (8 حروف على الأقل)<input name="password" type="password" minLength={8} required autoComplete="new-password" dir="ltr" /></label>
        <label>اسم النشاط<input name="orgName" required minLength={2} /></label>
        <label>
          نوع النشاط
          <select name="businessType" defaultValue="clinic">
            {Object.entries(ACTIVITIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <fieldset>
          <legend>أنشطة تانية بتعملها (اختياري)</legend>
          {Object.entries(ACTIVITIES).filter(([k]) => k !== "other").map(([k, v]) => (
            <label key={k} className="check"><input type="checkbox" name="secondary" value={k} /> {v}</label>
          ))}
        </fieldset>
        <label>اسم أول فرع (اختياري)<input name="branchName" maxLength={120} placeholder="مثال: فرع مدينة نصر" /></label>
      </AuthForm>
      <p>عندك حساب؟ <Link href="/login">سجّل دخول</Link></p>
    </main>
  );
}

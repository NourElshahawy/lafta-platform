"use client";

import Link from "next/link";
import { useState } from "react";
import { AuthForm } from "../auth-form";
import { ACTIVITIES, type Activity } from "@/modules/orgs/activities";
import { ACTIVITY_PRODUCTS } from "@/modules/dashboard/adaptive";
import { SYSTEM_NAMES_AR } from "@/modules/products/names";
import { AuthBrand } from "@/app/auth-brand";

export function SignupForm({ activity, siteUrl, offered }: { activity: Activity | null; siteUrl: string | null; offered: string[] }) {
  const [primary, setPrimary] = useState<Activity | "">(activity ?? "");
  // Only systems the platform offers now (products/activation.ts); a deferred one is never suggested.
  const fits = primary ? ACTIVITY_PRODUCTS[primary].filter((k) => offered.includes(k)).map((k) => SYSTEM_NAMES_AR[k]).filter(Boolean) : [];
  return (
    <main className="auth">
      <AuthBrand />
      <h1>حساب جديد</h1>
      <p className="muted">هنعمل حسابك وشركتك في خطوة واحدة، من غير دفع ولا بيانات كارت. الفروع اختيارية: لو شغلك أونلاين بس سيب اسم الفرع فاضي، وتقدر تضيف فروع بعدين.</p>
      <AuthForm
        endpoint="/api/auth/signup"
        submitLabel="اعمل الحساب واختار أنظمتك"
        successHref="/app/settings/systems?welcome=1"
        toBody={(f) => ({
          name: f.get("name"),
          email: f.get("email"),
          password: f.get("password"),
          organization: {
            name: f.get("orgName"), businessType: f.get("businessType"),
            secondaryActivities: f.getAll("secondary").filter((k) => k !== f.get("businessType")), branchName: f.get("branchName") || null,
          },
        })}
      >
        <label>اسمك<input name="name" required autoComplete="name" /></label>
        <label>الإيميل<input name="email" type="email" required autoComplete="email" dir="ltr" /></label>
        <label>كلمة السر (8 حروف على الأقل)<input name="password" type="password" minLength={8} required autoComplete="new-password" dir="ltr" /></label>
        <label>اسم الشركة أو النشاط<input name="orgName" required minLength={2} /></label>
        <label>
          نشاطك الأساسي
          <select name="businessType" required value={primary} onChange={(e) => setPrimary(e.target.value as Activity | "")}>
            <option value="" disabled>اختار النشاط</option>
            {Object.entries(ACTIVITIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        {primary && (
          <p className="fit-hint" role="status">
            {fits.length > 0
              ? <>هيظهرلك الأول في لوحة الشركة: <strong>{fits.join("، ")}</strong>. وانت اللي بتختار تفتح أو تقفل أي نظام متاح من الإعدادات.</>
              : <>كل أنظمة لفتة هتبقى متاحة في لوحة الشركة، وانت اللي بتختار تفتح أو تقفل أي نظام من الإعدادات.</>}
          </p>
        )}
        <fieldset className="choices">
          <legend>أنشطة تانية بتعملها (اختياري)</legend>
          {Object.entries(ACTIVITIES).filter(([k]) => k !== "other" && k !== primary).map(([k, v]) => (
            <label key={k} className="check"><input type="checkbox" name="secondary" value={k} /> {v}</label>
          ))}
        </fieldset>
        <label>اسم أول فرع (اختياري)<input name="branchName" maxLength={120} placeholder="مثال: فرع مدينة نصر" /></label>
      </AuthForm>
      <div className="auth-notes">
        <p>عندك حساب؟ <Link href="/login">سجّل دخول</Link></p>
        <p className="muted small">موظف واتبعتلك دعوة؟ افتح رابط الدعوة اللي وصلك من صاحب الشركة، مش محتاج تعمل حساب من هنا.</p>
        {siteUrl && <p className="small"><a href={siteUrl}>رجوع لموقع لفتة</a></p>}
      </div>
    </main>
  );
}

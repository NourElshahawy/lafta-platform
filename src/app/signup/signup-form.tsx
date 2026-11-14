"use client";

import Link from "next/link";
import { useState } from "react";
import { AuthForm } from "../auth-form";
import { ACTIVITIES, type Activity } from "@/modules/orgs/activities";
import { ACTIVITY_PRODUCTS } from "@/modules/dashboard/adaptive";
import { AuthBrand } from "@/app/auth-brand";

// What each offered system is for, in a shop owner's words. Only what the platform offers now is listed.
const CHOICES: Record<string, { title: string; text: string }> = {
  erp: { title: "البيع والمخزون والحسابات", text: "كاشير وفواتير، أصناف ومخزون، مشتريات، وفلوسك فين." },
  booking: { title: "الحجوزات", text: "مواعيد العملاء مع مقدّمي الخدمة، وفاتورة لكل حجز." },
};

export function SignupForm({ activity, siteUrl, offered }: { activity: Activity | null; siteUrl: string | null; offered: string[] }) {
  const choices = offered.filter((k) => CHOICES[k]);
  const fitting = (a: Activity | "") => (a ? ACTIVITY_PRODUCTS[a].filter((k) => choices.includes(k)) : []);
  const [primary, setPrimary] = useState<Activity | "">(activity ?? "");
  // The activity only suggests (ticks) what fits; the owner's ticks are what is saved, once.
  const [chosen, setChosen] = useState<string[]>(fitting(activity ?? ""));
  const [touched, setTouched] = useState(false);
  const pick = (a: Activity | "") => { setPrimary(a); if (!touched) setChosen(fitting(a)); };
  const toggle = (k: string) => { setTouched(true); setChosen((c) => (c.includes(k) ? c.filter((x) => x !== k) : [...c, k])); };
  return (
    <main className="auth">
      <AuthBrand />
      <h1>حساب جديد</h1>
      <p className="muted">حسابك وشركتك في خطوة واحدة، من غير دفع ولا بيانات كارت.</p>
      <AuthForm
        endpoint="/api/auth/signup"
        submitLabel="اعمل الحساب وابدأ"
        successHref="/app"
        toBody={(f) => ({
          name: f.get("name"),
          email: f.get("email"),
          password: f.get("password"),
          products: f.getAll("product"),
          organization: {
            name: f.get("orgName"), businessType: f.get("businessType"),
            secondaryActivities: f.getAll("secondary").filter((k) => k !== f.get("businessType")), branchName: f.get("branchName") || null,
          },
        })}
      >
        <label>اسمك<input name="name" required autoComplete="name" /></label>
        <label>الإيميل<input name="email" type="email" required autoComplete="email" dir="ltr" /></label>
        <label>كلمة السر (8 حروف على الأقل)<input name="password" type="password" minLength={8} required autoComplete="new-password" dir="ltr" /></label>
        <label>اسم الشركة أو المحل<input name="orgName" required minLength={2} /></label>
        <label>
          نشاطك الأساسي
          <select name="businessType" required value={primary} onChange={(e) => pick(e.target.value as Activity | "")}>
            <option value="" disabled>اختار النشاط</option>
            {Object.entries(ACTIVITIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <fieldset className="choices product-choices">
          <legend>هتشتغل على إيه؟</legend>
          {choices.map((k, i) => (
            <label key={k} className={`check product-choice${chosen.includes(k) ? " on" : ""}`}>
              {/* "required" on the first box only while nothing is ticked: the browser then asks for a choice. */}
              <input type="checkbox" name="product" value={k} checked={chosen.includes(k)} onChange={() => toggle(k)} required={i === 0 && chosen.length === 0} />
              <span><strong>{CHOICES[k]!.title}</strong><small>{CHOICES[k]!.text}</small></span>
            </label>
          ))}
          <p className="muted small full">هتدخل على اللي اخترته على طول. تقدر تضيف التاني بعدين من الإعدادات.</p>
        </fieldset>
        <details className="more-fields">
          <summary>تفاصيل اختيارية (فرع، أنشطة تانية)</summary>
          <label>اسم أول فرع<input name="branchName" maxLength={120} placeholder="مثال: فرع مدينة نصر" /></label>
          <fieldset className="choices">
            <legend>أنشطة تانية بتعملها</legend>
            {Object.entries(ACTIVITIES).filter(([k]) => k !== "other" && k !== primary).map(([k, v]) => (
              <label key={k} className="check"><input type="checkbox" name="secondary" value={k} /> {v}</label>
            ))}
          </fieldset>
        </details>
      </AuthForm>
      <div className="auth-notes">
        <div className="auth-links"><Link href="/login" className="button secondary">عندي حساب: سجّل دخول</Link></div>
        <p className="muted small">موظف واتبعتلك دعوة؟ افتح رابط الدعوة اللي وصلك من صاحب الشركة، مش محتاج تعمل حساب من هنا.</p>
        {siteUrl && <p className="small"><a href={siteUrl}>رجوع لموقع لفتة</a></p>}
      </div>
    </main>
  );
}

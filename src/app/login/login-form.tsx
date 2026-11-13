"use client";

import Link from "next/link";
import { AuthForm } from "../auth-form";
import { AuthBrand } from "@/app/auth-brand";

export function LoginForm({ siteUrl }: { siteUrl: string | null }) {
  return (
    <main className="auth">
      <AuthBrand />
      <h1>تسجيل الدخول</h1>
      <p className="muted">أهلًا بيك تاني في لفتة. الدخول ده لأصحاب الشركات وموظفيها.</p>
      <AuthForm
        endpoint="/api/auth/login"
        submitLabel="دخول"
        toBody={(f) => ({ email: f.get("email"), password: f.get("password") })}
      >
        <label>الإيميل<input name="email" type="email" autoComplete="email" required dir="ltr" /></label>
        <label>كلمة السر<input name="password" type="password" autoComplete="current-password" required dir="ltr" /></label>
      </AuthForm>
      <div className="auth-notes">
        <p><Link href="/forgot">نسيت كلمة السر؟</Link></p>
        <p>معندكش حساب؟ <Link href="/signup">اعمل حساب جديد</Link></p>
        <p className="muted small">موظف جديد؟ أول دخول ليك بيبقى من رابط الدعوة اللي بعتهولك صاحب الشركة، وهناك بتختار كلمة السر.</p>
        {siteUrl && <p className="small"><a href={siteUrl}>رجوع لموقع لفتة</a></p>}
      </div>
    </main>
  );
}

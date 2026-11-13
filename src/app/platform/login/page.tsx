"use client";

import { AuthBrand } from "../../auth-brand";
import { AuthForm } from "../../auth-form";

/** Sign-in for the LAFTA platform operator. The same accounts and limits as everyone; what opens after it is decided on the server. */
export default function PlatformLoginPage() {
  return (
    <main className="auth">
      <AuthBrand />
      <h1>لوحة مالك منصة لفتة</h1>
      <p className="muted">الدخول هنا لمن يدير منصة لفتة نفسها، مش لأصحاب الشركات. صاحب شركة؟ ادخل من <a href="/login">صفحة الدخول العادية</a>.</p>
      <AuthForm
        endpoint="/api/auth/login"
        submitLabel="دخول"
        successHref="/platform"
        toBody={(f) => ({ email: f.get("email"), password: f.get("password") })}
      >
        <label>الإيميل<input name="email" type="email" autoComplete="email" required dir="ltr" /></label>
        <label>كلمة السر<input name="password" type="password" autoComplete="current-password" required dir="ltr" /></label>
      </AuthForm>
    </main>
  );
}

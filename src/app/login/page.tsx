"use client";

import Link from "next/link";
import { AuthForm } from "../auth-form";

export default function LoginPage() {
  return (
    <main>
      <h1>تسجيل الدخول</h1>
      <p className="muted">أهلًا بيك تاني في لفتة.</p>
      <AuthForm
        endpoint="/api/auth/login"
        submitLabel="دخول"
        toBody={(f) => ({ email: f.get("email"), password: f.get("password") })}
      >
        <label>الإيميل<input name="email" type="email" autoComplete="email" required dir="ltr" /></label>
        <label>كلمة السر<input name="password" type="password" autoComplete="current-password" required dir="ltr" /></label>
      </AuthForm>
      <p><Link href="/forgot">نسيت كلمة السر؟</Link></p>
      <p>معندكش حساب؟ <Link href="/signup">اعمل حساب جديد</Link></p>
    </main>
  );
}

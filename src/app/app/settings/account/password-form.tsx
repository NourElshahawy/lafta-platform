"use client";

import { AuthForm } from "../../../auth-form";

export function PasswordForm() {
  return (
    <AuthForm
      endpoint="/api/auth/password"
      submitLabel="غيّر كلمة السر"
      successHref={null}
      successText="كلمة السر اتغيرت، والأجهزة التانية اتعملها خروج."
      toBody={(f) => ({ current: f.get("current"), next: f.get("next") })}
    >
      <label>كلمة السر الحالية<input name="current" type="password" required autoComplete="current-password" dir="ltr" /></label>
      <label>كلمة السر الجديدة (8 حروف على الأقل)<input name="next" type="password" minLength={8} required autoComplete="new-password" dir="ltr" /></label>
    </AuthForm>
  );
}

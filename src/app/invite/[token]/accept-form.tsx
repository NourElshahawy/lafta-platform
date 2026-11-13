"use client";

import { AuthForm } from "../../auth-form";

export function AcceptForm({ token, name }: { token: string; name: string }) {
  return (
    <AuthForm
      endpoint="/api/auth/invitations/accept"
      submitLabel="اقبل الدعوة وادخل"
      toBody={(f) => ({ token, password: f.get("password"), name: f.get("name") })}
    >
      <label>اسمك<input name="name" defaultValue={name} maxLength={120} required /></label>
      <label>اختار كلمة سر (8 حروف على الأقل)<input name="password" type="password" minLength={8} required autoComplete="new-password" dir="ltr" /></label>
    </AuthForm>
  );
}

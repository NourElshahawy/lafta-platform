"use client";

import Link from "next/link";
import { AuthForm } from "../../auth-form";

export function ResetForm({ token }: { token: string }) {
  return (
    <AuthForm
      endpoint="/api/auth/reset"
      submitLabel="غيّر كلمة السر"
      successHref={null}
      successText={<>كلمة السر اتغيرت. <Link href="/login">ادخل بيها دلوقتي</Link>.</>}
      toBody={(f) => ({ token, password: f.get("password") })}
    >
      <label>كلمة السر الجديدة (8 حروف على الأقل)<input name="password" type="password" minLength={8} required autoComplete="new-password" dir="ltr" /></label>
    </AuthForm>
  );
}

"use client";

import Link from "next/link";
import { AuthForm } from "../auth-form";
import { AuthBrand } from "@/app/auth-brand";

export default function ForgotPage() {
  return (
    <main className="auth">
      <AuthBrand />
      <h1>نسيت كلمة السر</h1>
      <p className="muted">اكتب إيميلك، ولو عليه حساب هيوصلك رابط تغيّر بيه كلمة السر. الرابط شغال 30 دقيقة ومرة واحدة بس.</p>
      <AuthForm
        endpoint="/api/auth/forgot"
        submitLabel="ابعت الرابط"
        successHref={null}
        successText={<>لو الإيميل ده عليه حساب في لفتة، الرابط اتبعتله. بص على البريد (وعلى الـSpam كمان). <Link href="/login">رجوع للدخول</Link></>}
        toBody={(f) => ({ email: f.get("email") })}
      >
        <label>الإيميل<input name="email" type="email" autoComplete="email" required dir="ltr" /></label>
      </AuthForm>
      <p className="muted small">في نسخة التجربة الحالية مفيش خدمة بريد حقيقية متفعّلة (قرار صفر تكلفة)، فالرسالة بتتكتب في صندوق بريد محلي على السيرفر.</p>
      <p><Link href="/login">رجوع للدخول</Link></p>
    </main>
  );
}

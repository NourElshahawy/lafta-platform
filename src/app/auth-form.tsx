"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";

/** Posts the form as JSON to an auth endpoint, then goes to the dashboard. */
export function AuthForm({
  endpoint,
  toBody,
  submitLabel,
  children,
}: {
  endpoint: string;
  toBody: (f: FormData) => unknown;
  submitLabel: string;
  children: ReactNode;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(toBody(new FormData(e.currentTarget))),
    });
    if (res.ok) {
      router.push("/app");
      router.refresh();
      return;
    }
    const data = await res.json().catch(() => null);
    setError(messageFor(data?.error?.code));
    setBusy(false);
  }

  return (
    <form className="card" onSubmit={onSubmit}>
      {children}
      {error && <p className="error" role="alert">{error}</p>}
      <button type="submit" disabled={busy}>{busy ? "لحظة..." : submitLabel}</button>
    </form>
  );
}

function messageFor(code: string | undefined): string {
  switch (code) {
    case "bad_credentials": return "الإيميل أو كلمة السر مش صح.";
    case "email_taken": return "فيه حساب بالإيميل ده. جرّب تسجّل دخول.";
    case "rate_limited": return "محاولات كتير في وقت قصير. استنى ربع ساعة وجرّب تاني، أو استخدم «نسيت كلمة السر».";
    case "invalid": return "راجع البيانات: كلمة السر 8 حروف على الأقل، واسم النشاط حرفين على الأقل.";
    default: return "حصلت مشكلة، جرّب تاني.";
  }
}

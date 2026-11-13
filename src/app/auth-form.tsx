"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";

/** Posts the form as JSON to an auth endpoint, then goes to the dashboard. */
export function AuthForm({
  endpoint,
  toBody,
  submitLabel,
  children,
  successHref = "/app",
  successText,
}: {
  endpoint: string;
  toBody: (f: FormData) => unknown;
  submitLabel: string;
  children: ReactNode;
  /** Where to go after success; null stays on the page and shows successText. */
  successHref?: string | null;
  successText?: ReactNode;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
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
      if (successHref === null) {
        setDone(true);
        setBusy(false);
        return;
      }
      router.push(successHref);
      router.refresh();
      return;
    }
    const data = await res.json().catch(() => null);
    setError(messageFor(data?.error?.code));
    setBusy(false);
  }

  if (done) return <div className="card flash ok" role="status">{successText}</div>;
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
    case "invalid_link": return "الرابط ده مش شغال: يا إما اتستخدم قبل كده، يا إما مدته خلصت، يا إما اتلغى. اطلب رابط جديد.";
    case "wrong_password": return "كلمة السر الحالية مش صح.";
    case "same_password": return "اختار كلمة سر جديدة مختلفة عن القديمة.";
    case "invalid": return "راجع البيانات: كلمة السر 8 حروف على الأقل، واسم النشاط حرفين على الأقل.";
    default: return "حصلت مشكلة، جرّب تاني.";
  }
}

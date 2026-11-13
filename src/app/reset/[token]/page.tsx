import Link from "next/link";
import { resetLinkUsable } from "@/modules/identity/accounts";
import { ResetForm } from "./reset-form";
import { AuthBrand } from "@/app/auth-brand";

export const dynamic = "force-dynamic";

export default async function ResetPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const usable = await resetLinkUsable(token);
  return (
    <main className="auth">
      <AuthBrand />
      <h1>كلمة سر جديدة</h1>
      {usable ? (
        <>
          <p className="muted">بعد ما تغيّرها، كل الأجهزة اللي فاتحة حسابك هيتعملها خروج.</p>
          <ResetForm token={token} />
        </>
      ) : (
        <p className="card">الرابط ده مش شغال: يا إما اتستخدم قبل كده، يا إما مدته خلصت. <Link href="/forgot">اطلب رابط جديد</Link>.</p>
      )}
    </main>
  );
}

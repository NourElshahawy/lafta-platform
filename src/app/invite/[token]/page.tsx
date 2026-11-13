import Link from "next/link";
import { openInvitation } from "@/modules/identity/accounts";
import { AcceptForm } from "./accept-form";
import { AuthBrand } from "@/app/auth-brand";

export const dynamic = "force-dynamic";

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const inv = await openInvitation(token);
  return (
    <main className="auth">
      <AuthBrand />
      <h1>دعوة للانضمام</h1>
      {inv ? (
        <>
          <p>اتدعيت تنضم لفريق <strong>{inv.orgName}</strong> على لفتة بالإيميل <bdi dir="ltr">{inv.email}</bdi>.</p>
          <AcceptForm token={token} name={inv.name} />
        </>
      ) : (
        <p className="card">الدعوة دي مش شغالة: يا إما اتقبلت قبل كده، يا إما مدتها خلصت أو اتلغت. اطلب من اللي دعاك يبعتلك رابط جديد. <Link href="/login">دخول</Link></p>
      )}
    </main>
  );
}

import Link from "next/link";
import { withOrg } from "@/server/kernel/db";
import { listBranches, listMembers } from "@/modules/orgs/service";
import { Flash } from "../../flash";
import { requireSession } from "../../lib";
import { SettingsNav } from "../settings-nav";
import { addMemberAction } from "../actions";
import { ROLE_AR } from "./labels";

const STATUS_AR: Record<string, string> = { active: "شغال", invited: "متدعي", suspended: "موقوف" };

export default async function TeamPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { user, org } = await requireSession();
  const flash = await searchParams;
  const d = await withOrg(user.id, org.id, async (tx, ctx) => ctx.access.grants.has("members.manage")
    ? { members: await listMembers(tx, ctx), branches: (await listBranches(tx)).filter((b) => b.isActive) } : null);
  if (!d) return (<><SettingsNav /><p className="muted">مالكش صلاحية تدير الفريق.</p></>);
  const branchName = (id: string | null) => (id === null ? "كل الشركة" : d.branches.find((b) => b.id === id)?.name ?? "فرع");
  return (
    <>
      <SettingsNav />
      <Flash {...flash} />
      <h2>الفريق والصلاحيات</h2>
      <p className="muted">كل واحد ليه دور (قالب صلاحيات) للشركة كلها أو لفرع. تقدر تدي حد صلاحية زيادة أو تمنعه من حاجة معيّنة من صفحته؛ المنع الصريح دايمًا أقوى من السماح.</p>
      <table className="table">
        <thead><tr><th>الاسم</th><th>الأدوار</th><th>الحالة</th></tr></thead>
        <tbody>
          {d.members.map((m) => (
            <tr key={m.id}>
              <td><Link href={`/app/settings/team/${m.id}`}>{m.name}</Link><div className="muted small" dir="ltr">{m.email}</div></td>
              <td>{m.roles.map((r, i) => <div key={i}>{ROLE_AR[r.key] ?? r.key} · {branchName(r.branchId)}</div>)}</td>
              <td>{STATUS_AR[m.status] ?? m.status}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2>ضيف حد للفريق</h2>
      <form action={addMemberAction} className="card" style={{ maxWidth: 560 }}>
        <label>الاسم<input name="name" required maxLength={120} /></label>
        <label>الإيميل<input name="email" type="email" required dir="ltr" /></label>
        <label>الدور<select name="roleKey" defaultValue="receptionist">{Object.entries(ROLE_AR).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label>المكان
          <select name="branchId" defaultValue=""><option value="">كل الشركة</option>{d.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
        </label>
        <button type="submit">ضيف</button>
      </form>
    </>
  );
}

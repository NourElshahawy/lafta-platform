import Link from "next/link";
import { notFound } from "next/navigation";
import { isUuid, withOrg } from "@/server/kernel/db";
import { listBranches, listMembers } from "@/modules/orgs/service";
import { effectivePermissions, sellingRights } from "@/modules/orgs/exceptions";
import { SellingRights } from "./selling-rights";
import { PERMISSIONS } from "@/server/kernel/permissions";
import { Flash } from "../../../flash";
import { requireSession } from "../../../lib";
import { SettingsNav } from "../../settings-nav";
import { addExceptionAction, removeExceptionAction, setMemberStatusAction } from "../../actions";
import { PERMISSION_AR, ROLE_AR } from "../labels";

type P = { params: Promise<{ memberId: string }>; searchParams: Promise<{ ok?: string; error?: string }> };

export default async function MemberPage({ params, searchParams }: P) {
  const { memberId } = await params;
  if (!isUuid(memberId)) notFound();
  const flash = await searchParams;
  const { user, org } = await requireSession();
  const d = await withOrg(user.id, org.id, async (tx, ctx) => {
    if (!ctx.access.grants.has("members.manage")) return null;
    const member = (await listMembers(tx, ctx)).find((m) => m.id === memberId);
    if (!member) return null;
    return { member, me: ctx.access.membershipId === memberId, rows: await effectivePermissions(tx, ctx, memberId), branches: await listBranches(tx), selling: await sellingRights(tx, ctx, memberId) };
  });
  if (!d) notFound();
  const place = (id: string | null) => (id === null ? "كل الشركة" : d.branches.find((b) => b.id === id)?.name ?? "فرع");
  const scope = (s: "*" | string[] | null) => (s === null ? "—" : s === "*" ? "كل الشركة" : s.map(place).join("، "));
  const interesting = d.rows.filter((r) => r.fromRoles || r.allows.length || r.denies.length);
  return (
    <>
      <SettingsNav title={d.member.name} lead={d.member.roles.map((r) => `${ROLE_AR[r.key] ?? r.key} (${place(r.branchId)})`).join("، ") || "من غير دور"}>
        <Link href="/app/settings/team" className="button secondary">الفريق</Link>
      </SettingsNav>
      <Flash {...flash} />
      {d.me && <p className="flash error">دي صفحتك. محدش يقدر يغيّر صلاحياته بنفسه.</p>}

      <h2>الصلاحيات الفعلية</h2>
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>الصلاحية</th><th>من الدور</th><th>استثناء سماح</th><th>منع صريح</th><th>النتيجة</th></tr></thead>
          <tbody>
            {interesting.map((r) => (
              <tr key={r.permission}>
                <td>{PERMISSION_AR[r.permission]}</td>
                <td>{scope(r.fromRoles)}</td>
                <td>{r.allows.map((a) => <ExceptionChip key={a.id} id={a.id} memberId={memberId} text={place(a.branchId)} until={a.expiresAt} canEdit={!d.me} />)}</td>
                <td>{r.denies.map((a) => <ExceptionChip key={a.id} id={a.id} memberId={memberId} text={place(a.branchId)} until={a.expiresAt} canEdit={!d.me} />)}</td>
                <td><strong>{r.result === null ? "ممنوع" : scope(r.result)}</strong></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {!d.me && (
        <>
          <h2 id="selling">البيع بالآجل والتحصيل</h2>
          <SellingRights membershipId={memberId} credit={d.selling.credit} collect={d.selling.collect} where={d.selling.places.map(place).join("، ")} />
          <h2>استثناء لـ {d.member.name}</h2>
          <form action={addExceptionAction} className="card" style={{ maxWidth: 560 }}>
            <input type="hidden" name="membershipId" value={memberId} />
            <label>الصلاحية<select name="permission">{PERMISSIONS.map((p) => <option key={p} value={p}>{PERMISSION_AR[p]}</option>)}</select></label>
            <label>النوع<select name="effect" defaultValue="deny"><option value="deny">منع صريح</option><option value="allow">سماح زيادة</option></select></label>
            <label>المكان
              <select name="branchId" defaultValue=""><option value="">كل الشركة</option>{d.branches.filter((b) => b.isActive).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
            </label>
            <label>لحد إمتى (اختياري)<input type="date" name="until" /></label>
            <label>السبب (اختياري)<input name="reason" maxLength={300} /></label>
            <button type="submit">احفظ الاستثناء</button>
          </form>
          <form action={setMemberStatusAction} style={{ marginTop: 12 }}>
            <input type="hidden" name="membershipId" value={memberId} />
            <input type="hidden" name="status" value={d.member.status === "suspended" ? "active" : "suspended"} />
            <button type="submit" className="secondary">{d.member.status === "suspended" ? "رجّعه للشغل" : "أوقفه عن الشغل"}</button>
          </form>
        </>
      )}
    </>
  );
}

function ExceptionChip({ id, memberId, text, until, canEdit }: { id: string; memberId: string; text: string; until: string | null; canEdit: boolean }) {
  return (
    <form action={removeExceptionAction} className="row small">
      <input type="hidden" name="id" value={id} /><input type="hidden" name="membershipId" value={memberId} />
      <span>{text}{until ? ` (لحد ${new Date(until).toLocaleDateString("ar-EG")})` : ""}</span>
      {canEdit && <button type="submit" className="secondary" aria-label={`شيل الاستثناء: ${text}`}>×</button>}
    </form>
  );
}

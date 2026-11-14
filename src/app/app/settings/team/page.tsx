import Link from "next/link";
import { cookies } from "next/headers";
import { invitationStates } from "@/modules/identity/accounts";
import { mailLeavesServer } from "@/modules/mail/outbox";
import { withOrg } from "@/server/kernel/db";
import { listBranches, listMembers } from "@/modules/orgs/service";
import { Flash } from "../../flash";
import { INVITE_LINK_COOKIE, requireSession } from "../../lib";
import { SettingsNav } from "../settings-nav";
import { addMemberAction, invitationAction } from "../actions";
import { ROLE_AR } from "./labels";

const STATUS_AR: Record<string, string> = { active: "شغال", invited: "متدعي", suspended: "موقوف" };
const INVITE_AR: Record<string, string> = { pending: "الدعوة مستنية القبول", expired: "الدعوة مدتها خلصت", revoked: "الدعوة اتلغت", accepted: "قبل الدعوة" };

// «استقبال» and «مقدّم خدمة» belong to the booking desk: not offered where the company has no bookings.
const BOOKING_DESK_ROLES = ["receptionist", "provider"];

export default async function TeamPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { user, org } = await requireSession();
  const flash = await searchParams;
  const d = await withOrg(user.id, org.id, async (tx, ctx) => ctx.access.grants.has("members.manage")
    ? { members: await listMembers(tx, ctx), branches: (await listBranches(tx)).filter((b) => b.isActive), invites: await invitationStates(tx, ctx), booking: ctx.access.grants.has("booking.view") } : null);
  const freshLink = (await cookies()).get(INVITE_LINK_COOKIE)?.value ?? null;
  if (!d) return (<><SettingsNav title="الفريق والصلاحيات" /><p className="empty">مالكش صلاحية تدير الفريق.</p></>);
  const branchName = (id: string | null) => (id === null ? "كل الشركة" : d.branches.find((b) => b.id === id)?.name ?? "فرع");
  return (
    <>
      <SettingsNav title="الفريق والصلاحيات" lead="كل واحد ليه دور (قالب صلاحيات) للشركة كلها أو لفرع. تقدر تدي حد صلاحية زيادة أو تمنعه من حاجة معيّنة من صفحته؛ المنع الصريح دايمًا أقوى من السماح." />
      <Flash {...flash} />
      {freshLink && (
        <div className="card next-step" role="status">
          <p><strong>رابط الدعوة</strong> (شغال 7 أيام ومرة واحدة بس). مفيش خدمة بريد حقيقية متفعّلة لسه، فابعته للشخص بنفسك (واتساب مثلًا). الرابط ده مش هيظهر تاني بعد دقيقتين.</p>
          <input readOnly value={freshLink} dir="ltr" aria-label="رابط الدعوة" style={{ width: "100%" }} />
        </div>
      )}
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>الاسم</th><th>الأدوار</th><th>الحالة</th></tr></thead>
          <tbody>
            {d.members.map((m) => (
              <tr key={m.id}>
                <td><Link href={`/app/settings/team/${m.id}`}>{m.name}</Link><div className="muted small" dir="ltr">{m.email}</div></td>
                <td>{m.roles.map((r, i) => <div key={i}>{ROLE_AR[r.key] ?? r.key} · {branchName(r.branchId)}</div>)}</td>
                <td>
                  {STATUS_AR[m.status] ?? m.status}
                  {m.status === "invited" && (
                    <>
                      <div className="muted small">{INVITE_AR[d.invites.get(m.id)?.state ?? ""] ?? "مفيش رابط دعوة لسه"}</div>
                      <form action={invitationAction} className="row small">
                        <input type="hidden" name="membershipId" value={m.id} />
                        <button type="submit" name="action" value="resend" className="secondary">رابط جديد</button>
                        {d.invites.get(m.id)?.state === "pending" && <button type="submit" name="action" value="revoke" className="secondary">الغي الدعوة</button>}
                      </form>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2>ضيف حد للفريق</h2>
      <form action={addMemberAction} className="card settings-form">
        <label>الاسم<input name="name" required maxLength={120} /></label>
        <label>الإيميل<input name="email" type="email" required dir="ltr" /></label>
        <label>الدور<select name="roleKey" defaultValue={d.booking ? "receptionist" : "branch_manager"}>{Object.entries(ROLE_AR).filter(([k]) => d.booking || !BOOKING_DESK_ROLES.includes(k)).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label>المكان
          <select name="branchId" defaultValue=""><option value="">كل الشركة</option>{d.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
        </label>
        <p className="muted small">لو الشخص ماعندوش حساب في لفتة، بيتعمله رابط دعوة يختار بيه كلمة السر.{mailLeavesServer() ? " الرابط بيتبعت على إيميله." : " لحد ما خدمة بريد تتعتمد، الرابط بيظهرلك هنا تبعته بنفسك."}</p>
        <button type="submit">ضيف</button>
      </form>
    </>
  );
}

import { withOrg } from "@/server/kernel/db";
import { requireInAnyBranch } from "@/server/kernel/access";
import { hasSecretKey } from "@/server/kernel/secrets";
import { listIntegrations, PROVIDER_SERVICE, type IntegrationView } from "@/modules/integrations/service";
import { listOutbox } from "@/modules/notifications/outbox";
import { Flash } from "../../flash";
import { ifAllowed, requireSession } from "../../lib";
import { SettingsNav } from "../settings-nav";
import { INTEGRATION_STATUS, OUTBOX_KIND, OUTBOX_STATUS, providerError } from "../labels";
import { removeIntegrationAction, savePaymobAction, saveWhatsAppAction, verifyIntegrationAction } from "../actions";
import { paidServiceApproved } from "@/server/kernel/cost-policy";

function Status({ i }: { i: IntegrationView | undefined }) {
  if (!i) return <p className="muted small">مش مربوط.</p>;
  return (
    <div className="small">
      <p>
        الحالة: <span className="badge">{INTEGRATION_STATUS[i.status]}</span>
        {i.secretHint && <span className="muted"> · المفتاح المحفوظ بينتهي بـ <bdi dir="ltr">{i.secretHint}</bdi></span>}
      </p>
      {i.status === "failed" && <p className="flash error">{providerError(i.lastError)}</p>}
      <div className="row">
        {paidServiceApproved(PROVIDER_SERVICE[i.provider])
          ? <form action={verifyIntegrationAction}><input type="hidden" name="provider" value={i.provider} /><button className="secondary">جرّب الربط</button></form>
          : <span className="muted" data-paid-off={i.provider}>تجربة الربط مقفولة لحد ما لفتة توافق على الخدمة دي.</span>}
        <form action={removeIntegrationAction}><input type="hidden" name="provider" value={i.provider} /><button className="secondary">شيل الربط</button></form>
      </div>
    </div>
  );
}

export default async function IntegrationsPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { user, org } = await requireSession();
  const flash = await searchParams;
  const d = await ifAllowed(withOrg(user.id, org.id, async (tx, ctx) => {
    requireInAnyBranch(ctx.access, "integrations.manage");
    return { list: await listIntegrations(tx, ctx), outbox: await listOutbox(tx, 20), booking: ctx.access.grants.has("booking.view") };
  }));
  if (!d) return (<><SettingsNav title="الربط مع خدمات تانية" /><p className="empty" data-denied="integrations">مالكش صلاحية تدير الربط مع الخدمات التانية.</p></>);
  const wa = d.list.find((x) => x.provider === "whatsapp");
  const pm = d.list.find((x) => x.provider === "paymob");
  const wc = (wa?.config ?? {}) as { phoneNumberId?: string; reminderTemplate?: string; language?: string; bookingReminders?: boolean; displayNumber?: string };
  const pc = (pm?.config ?? {}) as { integrationId?: string; iframeId?: string };
  const keyReady = hasSecretKey();
  return (
    <>
      <SettingsNav title="الربط مع خدمات تانية" lead="اربط حساباتك عشان لفتة تبعت لعملائك وتستقبل دفع. المفاتيح السرية بتتخزن متشفّرة ومش بتظهر تاني بعد ما تحفظها." />
      <Flash {...flash} />
      {!keyReady && <p className="flash error">تخزين المفاتيح السرية مش متفعّل على السيرفر لسه. اللي بيدير السيرفر لازم يحط LAFTA_SECRET_KEY.</p>}

      {d.booking && (<>
      <h2>واتساب بيزنس (تذكير العملاء بالحجز)</h2>
      {!paidServiceApproved("whatsapp") && (
        <p className="flash error" role="status">إرسال رسايل واتساب متوقف دلوقتي لأنه بيتحاسب عليه فلوس، لحد ما لفتة توافق عليه. تقدر تحفظ بيانات الربط، بس السيرفر مش هيتصل بواتساب ومفيش رسايل هتتبعت.</p>
      )}
      <div className="card" style={{ maxWidth: 620 }}>
        <Status i={wa} />
        {wc.displayNumber && <p className="small">الرقم اللي بيبعت: <bdi dir="ltr">{wc.displayNumber}</bdi></p>}
        <form action={saveWhatsAppAction}>
          <label>Phone number ID (من WhatsApp Manager)<input name="phoneNumberId" required inputMode="numeric" pattern="\d{5,25}" defaultValue={wc.phoneNumberId ?? ""} dir="ltr" /></label>
          <label>Access token {wa ? "(سيبه فاضي عشان تفضل على المحفوظ)" : ""}<input name="token" type="password" autoComplete="off" required={!wa} dir="ltr" /></label>
          <label>اسم قالب رسالة التذكير المعتمد<input name="reminderTemplate" pattern="[a-z0-9_]{1,512}" defaultValue={wc.reminderTemplate ?? ""} placeholder="booking_reminder" dir="ltr" /></label>
          <label>لغة القالب<input name="language" pattern="[a-z]{2}(_[A-Z]{2})?" defaultValue={wc.language ?? "ar"} dir="ltr" /></label>
          <p className="muted small">القالب بياخد 4 حاجات بالترتيب: اسم العميل، الخدمة، ميعاد الحجز، اسم شركتك.</p>
          <label className="row"><input type="checkbox" name="bookingReminders" defaultChecked={wc.bookingReminders ?? false} /> ابعت تذكير للعميل قبل حجزه بيوم</label>
          <button type="submit" disabled={!keyReady}>احفظ</button>
        </form>
      </div>
      </>)}

      <h2>Paymob (الدفع بالكارت)</h2>
      <p className="muted small">الدفع بالكارت لسه مش شغال جوه لفتة. الربط هنا بيحفظ المفاتيح متشفّرة بس، ومفيش أي عملية دفع أو تحصيل بتتعمل.{!paidServiceApproved("payments") ? " السيرفر مش بيتصل بـPaymob خالص لحد ما لفتة توافق." : ""}</p>
      <div className="card" style={{ maxWidth: 620 }}>
        <Status i={pm} />
        <form action={savePaymobAction}>
          <label>API key {pm ? "(سيبه فاضي عشان تفضل على المحفوظ)" : ""}<input name="apiKey" type="password" autoComplete="off" required={!pm} dir="ltr" /></label>
          <label>HMAC secret {pm ? "(سيبه فاضي عشان تفضل على المحفوظ)" : ""}<input name="hmacSecret" type="password" autoComplete="off" required={!pm} dir="ltr" /></label>
          <label>Integration ID (طريقة الدفع بالكارت)<input name="integrationId" required inputMode="numeric" pattern="\d{1,12}" defaultValue={pc.integrationId ?? ""} dir="ltr" /></label>
          <label>Iframe ID (اختياري)<input name="iframeId" inputMode="numeric" pattern="\d{1,12}" defaultValue={pc.iframeId ?? ""} dir="ltr" /></label>
          <button type="submit" disabled={!keyReady}>احفظ</button>
        </form>
        <p className="muted small">دلوقتي بنحفظ بياناتك بس. الدفع بالكارت في المتجر مش مبني ومحتاج قرار وموافقة على التكلفة.</p>
      </div>

      <h2>آخر الرسايل للعملاء</h2>
      {d.outbox.length === 0 ? <p className="muted">لسه مفيش رسايل اتبعتت.</p> : (
        <div style={{ overflowX: "auto" }}>
          <div className="table-wrap"><table className="table">
            <thead><tr><th>النوع</th><th>الرقم</th><th>الحالة</th><th>محاولات</th><th>التاريخ</th></tr></thead>
            <tbody>
              {d.outbox.map((m) => (
                <tr key={m.id}>
                  <td>{OUTBOX_KIND[m.kind] ?? m.kind}</td>
                  <td><bdi dir="ltr">{m.to}</bdi></td>
                  <td>{OUTBOX_STATUS[m.status]}{m.lastError && m.status !== "sent" && <div className="muted small">{providerError(m.lastError)}</div>}</td>
                  <td>{m.attempts}</td>
                  <td className="small">{new Date(m.createdAt).toLocaleString("ar-EG", { timeZone: "Africa/Cairo", dateStyle: "medium", timeStyle: "short" })}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        </div>
      )}
    </>
  );
}

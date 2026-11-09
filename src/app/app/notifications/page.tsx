import { withOrg } from "@/server/kernel/db";
import { listNotifications } from "@/modules/notifications/service";
import { requireSession } from "../lib";
import { SettingsNav } from "../settings/settings-nav";
import { markAllReadAction, openNotificationAction } from "./actions";

export default async function NotificationsPage() {
  const { user, org } = await requireSession();
  const list = await withOrg(user.id, org.id, (tx, ctx) => listNotifications(tx, ctx, 100));
  const unread = list.filter((n) => !n.read).length;
  return (
    <>
      <SettingsNav />
      <div className="row" style={{ justifyContent: "space-between" }}>
        <h2>الإشعارات</h2>
        {unread > 0 && <form action={markAllReadAction}><button className="secondary">علّم الكل اتقرا</button></form>}
      </div>
      <p className="muted small">بيوصلك إشعار لما يجي طلب أونلاين، أو رسالة من موقعك أو من دليل لفتة، أو طلب من بوابة العملاء، أو حادثة خطيرة في فرعك، حسب صلاحياتك.</p>
      {list.length === 0 ? <p className="muted">مفيش إشعارات لسه.</p> : (
        <ul className="notes">
          {list.map((n) => (
            <li key={n.id} className={`card${n.read ? "" : " unread"}`}>
              <form action={openNotificationAction}>
                <input type="hidden" name="id" value={n.id} />
                <div className="note-title">{n.title}</div>
                {n.body && <div className="muted small">{n.body}</div>}
                <div className="row small" style={{ justifyContent: "space-between", marginTop: 6 }}>
                  <span className="muted">{new Date(n.createdAt).toLocaleString("ar-EG", { timeZone: "Africa/Cairo", dateStyle: "medium", timeStyle: "short" })}</span>
                  <button className="secondary">{n.href ? "افتح" : "تمام"}</button>
                </div>
              </form>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

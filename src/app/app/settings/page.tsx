import Link from "next/link";
import { withOrg } from "@/server/kernel/db";
import { getSubscription } from "@/modules/plans/service";
import { SettingsNav } from "./settings-nav";
import { requireSession } from "../lib";

export default async function SettingsPage() {
  const { user, org } = await requireSession();
  const d = await withOrg(user.id, org.id, async (tx, ctx) => ({
    integrations: ctx.access.grants.has("integrations.manage"),
    manageOrg: ctx.access.grants.has("org.manage"),
    booking: ctx.access.grants.has("booking.view"),
    branches: ctx.access.grants.get("branches.manage") === "*",
    plan: ctx.access.grants.has("members.manage") ? await getSubscription(tx) : null,
  }));
  return (
    <>
      <SettingsNav title="الإعدادات" lead="كل حاجة تخص الشركة والفريق وحسابك في مكان واحد." />
      <div className="systems">
        <Link href="/app/settings/company" className="card system">
          <strong>بيانات الشركة</strong>
          <span className="muted small">النشاط الأساسي والأنشطة التانية، والفروع، وشركاتك التانية.</span>
        </Link>
        <Link href="/app/settings/team" className="card system">
          <strong>الفريق والصلاحيات</strong>
          <span className="muted small">الناس اللي شغالين معاك وأدوارهم، والسماح أو المنع لحد معيّن.</span>
        </Link>
        {d.manageOrg && (
          <Link href="/app/settings/systems" className="card system">
            <strong>أنظمة الشركة</strong>
            <span className="muted small">الأنظمة اللي شركتك شغّالة بيها، وإضافة نظام جديد.</span>
          </Link>
        )}
        {d.branches && (
          <Link href="/app/settings/products" className="card system">
            <strong>الفروع في المنتجات</strong>
            <span className="muted small">أنهي فرع شغال في أنهي منتج، وإمتى يظهر للعملاء.</span>
          </Link>
        )}
        <Link href="/app/settings/account" className="card system">
          <strong>حسابي وكلمة السر</strong>
          <span className="muted small">اسمك، وتغيير كلمة السر.</span>
        </Link>
        {d.booking && (
          <Link href="/app/setup" className="card system">
            <strong>الخدمات والعملاء</strong>
            <span className="muted small">الخدمات ومقدّمو الخدمة والعملاء.</span>
          </Link>
        )}
        {d.integrations && (
          <Link href="/app/settings/integrations" className="card system">
            <strong>الربط مع خدمات تانية</strong>
            <span className="muted small">{d.booking ? "واتساب بيزنس لتذكير العملاء بحجوزاتهم، وPaymob للدفع بالكارت." : "ربط الدفع بالكارت (Paymob). متوقف لحد اعتماد الخدمات المدفوعة."}</span>
          </Link>
        )}
        {d.plan && (
          <Link href="/app/settings/plan" className="card system">
            <strong>باقة لفتة</strong>
            <span className="muted small">
              {d.plan.plan.nameAr}
              {d.plan.status === "trialing" && d.plan.daysLeft !== null ? ` · فاضل ${Math.max(0, d.plan.daysLeft)} يوم` : ""}
            </span>
          </Link>
        )}
        <Link href="/app/notifications" className="card system">
          <strong>الإشعارات</strong>
          <span className="muted small">الطلبات والرسايل والحوادث المهمة اللي محتاجة حد يشوفها.</span>
        </Link>
      </div>
    </>
  );
}

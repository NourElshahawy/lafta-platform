// A short summary of the company's numbers in Egyptian Arabic, written by
// fixed rules from the report (no AI and no network, decision D-COST-001).
// Every number comes straight from the report, which reads the ledger and the
// other systems; nothing here is estimated.
import type { Analytics } from "./service";

export const LOCAL_SUMMARY = "local-summary-v1";

const SOURCE_AR: Record<string, string> = {
  walk_in: "زيارة", phone: "تليفون", whatsapp: "واتساب", website: "الموقع", marketplace: "دليل لفتة", social: "سوشيال", referral: "ترشيح", other: "تاني",
};

const egp = (piasters: number) => `${Math.round(piasters / 100).toLocaleString("ar-EG")} جنيه`;
const n = (x: number) => x.toLocaleString("ar-EG");
const pct = (x: number) => `${Math.round(x).toLocaleString("ar-EG")}٪`;

export function localSummary(a: Analytics): string {
  const lines: string[] = [];
  const last = a.lastMonth;
  const now = a.thisMonth;

  // 1. The most important change: this month so far against all of last month.
  if (last.revenue > 0 && now.revenue > 0) {
    const ratio = (now.revenue / last.revenue) * 100;
    lines.push(`الإيراد الشهر ده لحد النهارده ${egp(now.revenue)}، يعني ${pct(ratio)} من إيراد الشهر اللي فات كله (${egp(last.revenue)}). الشهر لسه ماخلصش.`);
  } else if (now.revenue > 0) {
    lines.push(`الإيراد الشهر ده لحد النهارده ${egp(now.revenue)}.`);
  } else if (last.revenue > 0) {
    lines.push(`مفيش إيراد متسجّل الشهر ده لسه، والشهر اللي فات كان ${egp(last.revenue)}.`);
  }

  // 2. Profit of the last full month.
  if (last.revenue > 0 || last.expenses > 0) {
    lines.push(last.net >= 0
      ? `الشهر اللي فات كسب ${egp(last.net)} بعد المصروفات (${egp(last.expenses)}).`
      : `الشهر اللي فات المصروفات (${egp(last.expenses)}) كانت أكتر من الإيراد بـ ${egp(-last.net)}.`);
  }

  // 3. What is going well.
  const top = a.topServices[0];
  if (top && top.bookings > 0) lines.push(`أكتر خدمة اتحجزت آخر 90 يوم: ${top.name} (${n(top.bookings)} حجز).`);
  else if (a.topItems[0] && a.topItems[0].amount > 0) lines.push(`أكتر منتج بيتباع آخر 90 يوم: ${a.topItems[0].name} بـ ${egp(a.topItems[0].amount)}.`);
  if (a.customers.active90d > 0 && a.customers.returning90d > 0) {
    lines.push(`${n(a.customers.returning90d)} من ${n(a.customers.active90d)} عميل رجعوا تاني آخر 90 يوم.`);
  }

  // 4. What needs attention, and one concrete suggestion tied to it.
  const noShowRate = last.bookings > 0 ? (last.noShows / last.bookings) * 100 : 0;
  const bigSpend = a.expenseBreakdown[0];
  if (noShowRate >= 10) {
    lines.push(`${n(last.noShows)} حجز ماجوش الشهر اللي فات (${pct(noShowRate)}). اقتراح: كلّم العملاء أو ابعتلهم تذكير يوم قبل الميعاد.`);
  } else if (last.net < 0 && bigSpend && bigSpend.amount > 0) {
    lines.push(`أكبر مصروف آخر 90 يوم: ${bigSpend.name} بـ ${egp(bigSpend.amount)}. اقتراح: راجعه الأول لو عايز تقلل المصروفات.`);
  } else if (bigSpend && bigSpend.amount > 0) {
    lines.push(`أكبر مصروف آخر 90 يوم: ${bigSpend.name} بـ ${egp(bigSpend.amount)}.`);
  }
  const lead = [...(a.leadSources ?? [])].sort((x, y) => y.leads - x.leads)[0];
  if (lead && lead.leads > 0 && lines.length < 6) {
    lines.push(`أغلب العملاء المحتملين جايين من «${SOURCE_AR[lead.source] ?? lead.source}» (${n(lead.leads)}، اتحوّل منهم ${n(lead.converted)}).`);
  }

  // A summary of a branch-limited report says so first (D-REPORT-SCOPE-001).
  const scopeLine = a.scope.kind === "branches"
    ? `• الملخص ده عن ${a.scope.branchIds.length === 1 ? "فرع واحد" : `${n(a.scope.branchIds.length)} فروع`} ليك صلاحية تقارير عليها بس، مش إجمالي الشركة.\n`
    : "";
  if (lines.length === 0) return `${scopeLine}• لسه مفيش أرقام كفاية لملخص. سجّل حجوزات ومبيعات ومصروفات وارجع تاني.`;
  return scopeLine + lines.slice(0, 6).map((l) => `• ${l}`).join("\n");
}

// Search results for the top bar. The service decides what this member may
// read; this page only lists it, grouped by kind.
import Link from "next/link";
import { withOrg } from "@/server/kernel/db";
import { search, type SearchHit, type SearchKind } from "@/modules/search/service";
import { requireSession } from "../lib";
import { chosenBranch, visibleBranches } from "../shell/context";

const KIND_AR: Record<SearchKind, string> = {
  customer: "العملاء", lead: "العملاء المحتملين", item: "الأصناف", invoice: "الفواتير", sales_order: "أوامر البيع",
  purchase_order: "أوامر الشراء", supplier: "الموردين", task: "المهام", store_order: "طلبات المتجر",
};
const STATUS_AR: Record<string, string> = {
  issued: "مستحقة", paid: "مدفوعة", new: "جديد", qualified: "مهتم", converted: "بقى عميل", lost: "ضاع",
  quote: "عرض سعر", confirmed: "مؤكد", delivered: "اتسلّم", invoiced: "اتعمله فاتورة", cancelled: "ملغي",
  draft: "مسودة", approved: "معتمد", partially_received: "استلام جزئي", received: "اتستلم",
  todo: "لسه", in_progress: "شغالين فيها", done: "خلصت", placed: "جديد", shipped: "اتشحن",
};
const label = (detail: string) => detail.split(" · ").map((p) => STATUS_AR[p] ?? p).join(" · ");

export default async function SearchPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const q = ((await searchParams).q ?? "").trim().slice(0, 80);
  const { user, org } = await requireSession();
  const d = await withOrg(user.id, org.id, async (tx, ctx) => {
    const branch = await chosenBranch((await visibleBranches(tx, ctx.access)).branches);
    return { branch, hits: q.length >= 2 ? await search(tx, ctx, { q, branchId: branch?.id ?? null }) : null };
  });
  const groups = new Map<SearchKind, SearchHit[]>();
  for (const h of d.hits ?? []) groups.set(h.kind, [...(groups.get(h.kind) ?? []), h]);
  return (
    <>
      <h1>بحث</h1>
      <form action="/app/search" method="get" className="row" role="search">
        <label htmlFor="q2" className="sr-only">دوّر في الشركة</label>
        <input id="q2" name="q" type="search" defaultValue={q} minLength={2} maxLength={80} autoFocus />
        <button type="submit">دوّر</button>
      </form>
      <p className="muted small">
        بندوّر بس في اللي مسموحلك تشوفه{d.branch ? <>، في <strong>{d.branch.name}</strong></> : null}: الاسم، التليفون، رقم الفاتورة أو الطلب، كود الصنف.
      </p>
      {d.hits === null ? (
        <p className="empty">اكتب حرفين على الأقل.</p>
      ) : d.hits.length === 0 ? (
        <p className="empty">مفيش نتايج لـ «{q}».</p>
      ) : (
        [...groups.entries()].map(([kind, hits]) => (
          <section key={kind} aria-labelledby={`k-${kind}`} className="results">
            <h2 id={`k-${kind}`}>{KIND_AR[kind]} <span className="count">{hits.length}</span></h2>
            <ul className="result-list">
              {hits.map((h) => (
                <li key={h.id}><Link href={h.href}><strong>{h.title}</strong>{h.detail ? <span className="muted"> · {label(h.detail)}</span> : null}</Link></li>
              ))}
            </ul>
          </section>
        ))
      )}
    </>
  );
}

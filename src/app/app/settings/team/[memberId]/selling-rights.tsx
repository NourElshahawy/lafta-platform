"use client";

// The two selling rights of a team member, each with its own box (ERP phase 2, P2-PERM-01/02).
// «فعّل الاتنين» only ticks both boxes: what is saved is still two separate rights, each shown,
// each audited, each taken back on its own.
import { useState } from "react";
import { sellingRightsAction } from "../../actions";

export function SellingRights({ membershipId, credit, collect, where }: { membershipId: string; credit: boolean; collect: boolean; where: string }) {
  const [c, setC] = useState(credit);
  const [p, setP] = useState(collect);
  const changed = c !== credit || p !== collect;
  return (
    <form action={sellingRightsAction} className="card selling-rights" style={{ maxWidth: 560 }}>
      <input type="hidden" name="membershipId" value={membershipId} />
      <p className="muted small">صلاحيتين منفصلتين ({where}). واحدة مابتدّيش التانية: اللي يبيع آجل مايقدرش يستلم فلوس، ولا حتى الدفعة الأولى، غير لو معاه التحصيل.</p>
      <label className="row"><input type="checkbox" name="credit" checked={c} onChange={(e) => setC(e.target.checked)} /> البيع بالآجل (يسجّل دين على عميل)</label>
      <label className="row"><input type="checkbox" name="collect" checked={p} onChange={(e) => setP(e.target.checked)} /> تحصيل الفلوس من العملاء (ومعاها استخدام رصيد مشتريات العميل)</label>
      <div className="row">
        <button type="button" className="secondary" onClick={() => { setC(true); setP(true); }} disabled={c && p}>فعّل الاتنين</button>
        <button type="submit" disabled={!changed}>احفظ الصلاحيتين</button>
      </div>
      <p className="muted small">من غير الصلاحية، الكاشير يقدر يجهّز العملية ويطلب موافقة مدير عليها لمرة واحدة.</p>
    </form>
  );
}

"use client";

// The lines of a cashier sale: one line to start, «إضافة صنف آخر» for more, each extra line can be
// removed, and the total is shown as the seller types (founder review of 2026-11-14). The fields keep
// the names the sale action reads (item_0, qty_0, disc_0, …), numbered in the order shown.
// Display only: prices, discounts, stock and tax are decided again on the server when the sale is made.
import { useState } from "react";

import { toLatin } from "../../shell/digits";

export interface SaleItem { id: string; name: string; price: number; /** What the till's stock place has; undefined for a service. */ available?: number }
export interface SaleLine { item: string; qty: string; disc: string }

const pounds = (piasters: number) => `${new Intl.NumberFormat("ar-EG", { maximumFractionDigits: 2 }).format(piasters / 100)} جنيه`;
const num = (v: string) => { const n = Number(toLatin(String(v)).replace(",", ".")); return Number.isFinite(n) && n > 0 ? n : 0; };
let seq = 0;
const row = (l: SaleLine) => ({ ...l, key: ++seq });

export function SaleLines({ items, initial, canDiscount, max, taxNote }: {
  items: SaleItem[]; initial: SaleLine[]; canDiscount: boolean; max: number; /** Shown under the total for a VAT-registered company. */ taxNote: string | null;
}) {
  const start = initial.filter((l) => l.item);
  const [rows, setRows] = useState(() => (start.length ? start : [{ item: "", qty: "1", disc: "" }]).map(row));
  const set = (key: number, patch: Partial<SaleLine>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const byId = new Map(items.map((i) => [i.id, i]));
  const lineTotal = (r: SaleLine) => { const it = byId.get(r.item); return it ? Math.max(0, Math.round(it.price * num(r.qty)) - Math.round(num(r.disc) * 100)) : 0; };
  const total = rows.reduce((a, r) => a + lineTotal(r), 0);
  return (
    <div className="sale-lines">
      {rows.map((r, i) => {
        const it = byId.get(r.item);
        const short = it && it.available !== undefined && num(r.qty) > it.available;
        return (
          <div className="sale-line" key={r.key}>
            <label className="sale-item">{i === 0 ? "الصنف" : `الصنف ${i + 1}`}
              <select name={`item_${i}`} required={i === 0} value={r.item} onChange={(e) => set(r.key, { item: e.target.value })}>
                <option value="">اختار صنف</option>
                {items.map((x) => <option key={x.id} value={x.id}>{x.name} · {pounds(x.price)}{x.available === undefined ? "" : x.available > 0 ? ` · متاح ${new Intl.NumberFormat("ar-EG").format(x.available)}` : " · مفيش في المخزن"}</option>)}
              </select>
            </label>
            <label className="sale-qty">الكمية
              <input name={`qty_${i}`} type="text" data-number="" inputMode="decimal" min={0.001} step="any" value={r.qty} onChange={(e) => set(r.key, { qty: e.target.value })} />
            </label>
            {canDiscount && (
              <label className="sale-disc">خصم (جنيه)
                <input name={`disc_${i}`} type="text" data-number="" inputMode="decimal" min={0} step="0.01" placeholder="0" value={r.disc} onChange={(e) => set(r.key, { disc: e.target.value })} />
              </label>
            )}
            <span className="sale-line-total" aria-label="إجمالي الصنف">{it ? pounds(lineTotal(r)) : "—"}</span>
            {rows.length > 1 && <button type="button" className="ghost sale-remove" onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))} aria-label={`احذف الصنف ${i + 1}`}>حذف</button>}
            {short && <p className="error small full">الكمية أكبر من المتاح ({new Intl.NumberFormat("ar-EG").format(it!.available!)}).</p>}
          </div>
        );
      })}
      {rows.length < max && <button type="button" className="secondary sale-add" onClick={() => setRows((rs) => [...rs, row({ item: "", qty: "1", disc: "" })])}>+ إضافة صنف آخر</button>}
      <p className="sale-total" role="status"><span>الإجمالي</span><strong>{pounds(total)}</strong></p>
      {taxNote && <p className="muted small">{taxNote}</p>}
    </div>
  );
}

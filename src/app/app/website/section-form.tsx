import type { Section } from "@/modules/website/service";
import { draftAction } from "./actions";

export const SECTION_NAMES: Record<string, string> = {
  hero: "عنوان رئيسي", text: "نص", services: "الخدمات والأسعار", products: "منتجات المتجر", contact: "التواصل", faq: "أسئلة بتتكرر",
};

export function SectionForm({ pageId, s, first, last, disabled }: { pageId: string; s: Section; first: boolean; last: boolean; disabled: boolean }) {
  const hidden = <><input type="hidden" name="pageId" value={pageId} /><input type="hidden" name="sectionId" value={s.id} /><input type="hidden" name="type" value={s.type} /></>;
  return (
    <div className="card" style={{ marginBottom: 12 }}>
      <div className="inline-form" style={{ marginTop: 0, justifyContent: "space-between" }}>
        <strong>{SECTION_NAMES[s.type]}</strong>
        <form action={draftAction} className="inline-form" style={{ marginTop: 0 }}>
          {hidden}
          <button name="op" value="up" className="secondary" disabled={first || disabled} aria-label="لفوق">↑</button>
          <button name="op" value="down" className="secondary" disabled={last || disabled} aria-label="لتحت">↓</button>
          <button name="op" value="remove" className="secondary" disabled={disabled}>امسح</button>
        </form>
      </div>
      <form action={draftAction} className="inline-form">
        {hidden}
        <input type="hidden" name="op" value="update" />
        {s.type === "hero" && <>
          <label>العنوان<input name="title" required defaultValue={s.title} /></label>
          <label className="full">الجملة اللي تحته<input name="subtitle" defaultValue={s.subtitle} /></label>
          <label>كلمة الزرار<input name="buttonText" defaultValue={s.buttonText} placeholder="مثال: احجز دلوقتي" /></label>
          <label>الزرار يودّي على<input name="buttonLink" defaultValue={s.buttonLink} dir="ltr" placeholder="#contact أو https://wa.me/20... أو /about" /></label>
        </>}
        {s.type === "text" && <>
          <label className="full">العنوان<input name="heading" defaultValue={s.heading} /></label>
          <label className="full">النص (سطر فاضي بين كل فقرة)<textarea name="body" rows={5} defaultValue={s.body} /></label>
        </>}
        {(s.type === "services" || s.type === "products" || s.type === "contact" || s.type === "faq") && (
          <label className="full">العنوان<input name="heading" defaultValue={s.heading} /></label>
        )}
        {s.type === "services" && <p className="muted small full">الخدمات والأسعار بتيجي لوحدها من صفحة الخدمات، شاملة الضريبة.</p>}
        {s.type === "products" && <label>عدد المنتجات<input name="limit" type="text" data-number="" inputMode="decimal" min={1} max={24} defaultValue={s.limit} /></label>}
        {s.type === "contact" && <label className="row"><input type="checkbox" name="showForm" defaultChecked={s.showForm} /> فورم رسائل (كل رسالة بتبقى عميل محتمل في CRM)</label>}
        {s.type === "faq" && (
          <label className="full">الأسئلة: كل سطر «السؤال | الإجابة»
            <textarea name="items" rows={5} defaultValue={s.items.map((q) => `${q.q} | ${q.a}`).join("\n")} />
          </label>
        )}
        <button type="submit" className="secondary" disabled={disabled}>احفظ الجزء ده</button>
      </form>
    </div>
  );
}

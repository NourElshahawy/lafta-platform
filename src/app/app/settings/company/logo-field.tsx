"use client";

// The shop's logo for its printed documents (ERP phase 2, slice F). The picture is read in the
// browser and sent with the form as a data URL; the server checks its real kind and size again.
// Nothing is uploaded anywhere else.
import { useState } from "react";
import { companyLogoAction } from "../actions";

const MAX = 200 * 1024;

export function LogoField({ logo, canEdit }: { logo: string | null; canEdit: boolean }) {
  const [next, setNext] = useState<string | null>(null);
  const [problem, setProblem] = useState("");
  const pick = (file: File | undefined) => {
    setProblem(""); setNext(null);
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) { setProblem("اللوجو لازم يكون صورة PNG أو JPG أو WebP."); return; }
    if (file.size > MAX) { setProblem("الصورة أكبر من 200 كيلوبايت. صغّرها وجرّب تاني."); return; }
    const reader = new FileReader();
    reader.onload = () => setNext(typeof reader.result === "string" ? reader.result : null);
    reader.onerror = () => setProblem("ماقدرناش نقرا الصورة. جرّب صورة تانية.");
    reader.readAsDataURL(file);
  };
  const shown = next ?? logo;
  return (
    <form action={companyLogoAction} className="card settings-card logo-form">
      <h2>لوجو المحل على الفواتير والإيصالات</h2>
      <p className="muted small">اختياري. بيظهر فوق في المستند المطبوع وملف الـPDF جنب اسم المحل. من غيره الاسم بيظهر لوحده.</p>
      {shown ? <img src={shown} alt="لوجو المحل" className="logo-preview" /> : <p className="muted small">مفيش لوجو لسه.</p>}
      {canEdit ? (
        <>
          <input type="hidden" name="logo" value={next ?? ""} />
          <label>اختار صورة (PNG أو JPG أو WebP، لحد 200 كيلوبايت)<input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => pick(e.target.files?.[0])} /></label>
          {problem && <p className="flash error" role="alert">{problem}</p>}
          <div className="row">
            <button type="submit" disabled={!next}>احفظ اللوجو</button>
            {logo && <button type="submit" name="remove" value="1" className="secondary">شيل اللوجو</button>}
          </div>
        </>
      ) : <p className="muted small">تغيير اللوجو لصاحب الشركة.</p>}
    </form>
  );
}

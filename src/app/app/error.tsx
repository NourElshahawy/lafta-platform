"use client";

// Shown instead of a bare server error when a screen cannot be shown, most
// often because the person does not have the permission it needs. The data
// itself is already protected on the server; this only explains it.
import Link from "next/link";

export default function AppError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="card stack" role="alert">
      <h2>مش قادرين نعرض الصفحة دي</h2>
      <p>غالبًا الصفحة دي محتاجة صلاحية مش عندك. لو محتاجها في شغلك، كلّم مدير الشركة يديهالك من «الإعدادات ← الفريق».</p>
      <p className="row">
        <Link href="/app">ارجع للوحة الشركة</Link>
        <button type="button" className="secondary" onClick={() => reset()}>جرّب تاني</button>
      </p>
    </div>
  );
}

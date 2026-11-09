"use client";

/** Opens the browser's print window; "Save as PDF" there downloads the document. No outside service is used. */
export function PrintButton({ label = "اطبع أو احفظ PDF" }: { label?: string }) {
  return <button type="button" className="no-print" onClick={() => window.print()}>{label}</button>;
}

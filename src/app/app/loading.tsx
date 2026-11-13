// What shows while a company page loads (design system of 2026-11-13): the shapes of the page,
// and the words for screen readers. No data.
export default function Loading() {
  return (
    <div className="loading-page" role="status" aria-live="polite">
      <span className="sr-only">بيحمّل…</span>
      <div className="skeleton title-sk" />
      <div className="loading-row">
        <div className="skeleton card-sk" />
        <div className="skeleton card-sk" />
        <div className="skeleton card-sk" />
        <div className="skeleton card-sk" />
      </div>
      <div className="skeleton block-sk" />
    </div>
  );
}

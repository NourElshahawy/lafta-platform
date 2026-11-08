/** The message an action sends back in the URL (?ok= or ?error=). */
export function Flash({ ok, error }: { ok?: string; error?: string }) {
  if (error) return <p className="flash error" role="alert">{error}</p>;
  if (ok) return <p className="flash ok" role="status">{ok}</p>;
  return null;
}

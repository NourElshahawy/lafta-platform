import { Icon } from "./shell/icons";

/** The message an action sends back in the URL (?ok= or ?error=). */
export function Flash({ ok, error }: { ok?: string; error?: string }) {
  if (error) return <p className="flash error" role="alert"><Icon name="alert" />{error}</p>;
  if (ok) return <p className="flash ok" role="status"><Icon name="check" />{ok}</p>;
  return null;
}

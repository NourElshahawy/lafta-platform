// LAFTA's logo in the app: one place, so the approved files replace it everywhere at once.
// The approved logo pack (founder, 2026-11-13) has not reached this machine yet, so the drawn mark
// below stays meanwhile (Q-DESIGN-04): a full version for the open menu and the mark alone for the
// collapsed menu. It is never redrawn per page.
import { LogoMark } from "./icons";

export function Brand({ size = 34 }: { size?: number }) {
  return (
    <>
      <LogoMark size={size} />
      <span className="brand-name">لفتة<small>LAFTA</small></span>
    </>
  );
}

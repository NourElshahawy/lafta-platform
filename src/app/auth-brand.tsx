// The LAFTA mark above the signed-out pages (design system of 2026-11-13, D-REORG-003).
import { LogoMark } from "./app/shell/icons";

export function AuthBrand() {
  return (
    <div className="auth-brand">
      <span className="brand" aria-label="لفتة LAFTA">
        <LogoMark size={40} />
        <span className="brand-name">لفتة<small>LAFTA</small></span>
      </span>
    </div>
  );
}

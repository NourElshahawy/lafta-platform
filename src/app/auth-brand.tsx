// The LAFTA mark above the signed-out pages (design system of 2026-11-13, D-REORG-003), with the
// light/dark switch in the corner. The logo comes from the one shared place (app/shell/brand.tsx).
import { Brand } from "./app/shell/brand";
import { ThemeToggle } from "./app/shell/theme-toggle";

export function AuthBrand() {
  return (
    <>
      <div className="auth-tools"><ThemeToggle /></div>
      <div className="auth-brand">
        <span className="brand" aria-label="لفتة LAFTA">
          <Brand size={40} />
        </span>
      </div>
    </>
  );
}

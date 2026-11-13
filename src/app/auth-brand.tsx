// The LAFTA logo above the signed-out pages, with the light/dark switch in the corner. The logo comes
// from the one shared place (app/shell/brand.tsx): the founder's approved pack.
import { Brand } from "./app/shell/brand";
import { ThemeToggle } from "./app/shell/theme-toggle";

export function AuthBrand() {
  return (
    <>
      <div className="auth-tools"><ThemeToggle /></div>
      <div className="auth-brand">
        <span className="brand"><Brand height={44} /></span>
      </div>
    </>
  );
}

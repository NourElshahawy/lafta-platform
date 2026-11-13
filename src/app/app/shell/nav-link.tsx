"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/**
 * A link that marks itself as the current place: on its own path, anywhere under `match` when given
 * (a whole product or settings section), or on any of `paths` (one section of a workspace, such as
 * the ERP's «البيع والكاشير»: the cashier, sales and returns).
 */
export function NavLink({ href, children, match, except, paths, className = "", title }: { href: string; children: React.ReactNode; match?: string; /** Paths under `match` that have their own link. */ except?: string | string[]; paths?: string[]; className?: string; /** The tooltip, shown when the menu is collapsed to icons. */ title?: string }) {
  const path = usePathname();
  const under = (p: string) => path === p || path.startsWith(p + "/");
  const here = path === href
    || (!!match && under(match) && ![except ?? []].flat().some(under))
    || (!!paths && paths.some(under));
  return (
    <Link href={href} className={`${className}${here ? " here" : ""}`} aria-current={here ? "page" : undefined} title={title}>
      {children}
    </Link>
  );
}

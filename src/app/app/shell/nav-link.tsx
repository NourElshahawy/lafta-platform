"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/**
 * A link that marks itself as the current place: on its own path, or anywhere
 * under `match` when given (a whole product or settings section).
 */
export function NavLink({ href, children, match, className = "" }: { href: string; children: React.ReactNode; match?: string; className?: string }) {
  const path = usePathname();
  const here = path === href || (!!match && (path === match || path.startsWith(match + "/")));
  return (
    <Link href={href} className={`${className}${here ? " here" : ""}`} aria-current={here ? "page" : undefined}>
      {children}
    </Link>
  );
}

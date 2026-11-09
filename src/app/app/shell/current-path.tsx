"use client";

import { usePathname } from "next/navigation";

/** A hidden field with the page the person is on, kept current across in-app navigation. */
export function CurrentPath({ name }: { name: string }) {
  return <input type="hidden" name={name} value={usePathname()} />;
}

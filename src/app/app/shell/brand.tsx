// LAFTA's approved logo (founder's logo pack V2, 2026-11-13: «LAFTA | لفتة» with the two overlapping
// squares). One place for every use in the app: the side menu, the phone drawer and the signed-out pages.
// The files are the pack's transparent PNGs, cropped of empty margin and resized only (public/brand/);
// the pack's SVGs are auto-traced from a generated image and less exact, so they are not used.
//   horizontal-light: charcoal text, for light surfaces · horizontal-dark: light text, for dark surfaces
//   mark-light / mark-dark: the squares only, for the collapsed menu
// The right file for the appearance and the menu state is chosen in CSS (design-system.css, «Logo»),
// so the theme set before paint (src/app/theme.tsx) never shows the wrong one.
const FULL = { w: 693, h: 144 }; // public/brand/lafta-horizontal-*.png
const MARK = { w: 221, h: 192 }; // public/brand/lafta-mark-*.png

export function Brand({ height = 34, alt = "لفتة LAFTA" }: { height?: number; alt?: string }) {
  const fw = Math.round((height * FULL.w) / FULL.h);
  const mh = Math.round(height * 1.05);
  const mw = Math.round((mh * MARK.w) / MARK.h);
  return (
    <span className="brand-logo">
      {/* eslint-disable-next-line @next/next/no-img-element -- small static files; sizes are fixed so nothing shifts */}
      <img className="logo-full logo-on-light" src="/brand/lafta-horizontal-light.png" width={fw} height={height} alt={alt} decoding="async" />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="logo-full logo-on-dark" src="/brand/lafta-horizontal-dark.png" width={fw} height={height} alt={alt} decoding="async" />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="logo-mark logo-on-light" src="/brand/lafta-mark-light.png" width={mw} height={mh} alt={alt} decoding="async" />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="logo-mark logo-on-dark" src="/brand/lafta-mark-dark.png" width={mw} height={mh} alt={alt} decoding="async" />
    </span>
  );
}

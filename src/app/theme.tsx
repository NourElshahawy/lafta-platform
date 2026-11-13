// Light and dark appearance (D-REORG-003 follow-up, 2026-11-13). The choice is a display preference
// kept in this browser only (localStorage); nothing is sent to the server and no business data changes.
// The first visit follows the device (prefers-color-scheme). The script below runs in <head> before
// the page paints, so the wrong theme never flashes. Companies' own public pages (their store,
// website, portal and directory listing) always stay light: they carry the company's look, not LAFTA's.
export const THEME_KEY = "lafta-theme";
export const RAIL_KEY = "lafta-rail";

const SCRIPT = `(function(){var d=document.documentElement;try{var pub=/^\\/(s|w|portal|market)(\\/|$)/.test(location.pathname);var t=pub?'light':localStorage.getItem('${THEME_KEY}');var dark=t==='dark'||(t!=='light'&&window.matchMedia('(prefers-color-scheme: dark)').matches);d.setAttribute('data-theme',dark?'dark':'light');d.style.colorScheme=dark?'dark':'light';if(!pub&&localStorage.getItem('${RAIL_KEY}')==='collapsed')d.setAttribute('data-rail','collapsed');}catch(e){}})();`;

export function ThemeScript() {
  return <script dangerouslySetInnerHTML={{ __html: SCRIPT }} />;
}

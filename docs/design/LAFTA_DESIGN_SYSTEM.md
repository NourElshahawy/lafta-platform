# LAFTA design system (first version)

Status: built on 2026-11-13 from the two founder references (D-REORG-003, D-DESIGN-001):
- `references/reference-dashboard.png`
- `references/reference-website.png`

Every value below is **PROPOSED**: exact tokens, typefaces and geometry are open (Q-DESIGN-02). The numbers, names and currency in the pictures are illustrative and are never used as data.

The same tokens are used by the company app (`src/app/design-system.css`) and by the public site (`laftastudio/site`).

## Character

- Arabic first, right to left.
- Warm cream page, white rounded cards, charcoal text and controls.
- Lime green marks one thing at a time: the main action, where you are, or a highlighted word. Lime is always a **background behind dark text**, never text or a thin line on white, because it would be unreadable.

## Tokens

| Token | Value | Use |
|---|---|---|
| `--lime` | `#D4F04A` | Main action button, active menu item, highlighted word, step numbers |
| `--lime-hover` | `#C7E53A` | Hover and press of lime surfaces |
| `--lime-tint` | `#F1F8D3` | Icon tiles, active menu row, success notes |
| `--lime-ink` | `#4B6407` | Icons drawn on the lime tint (about 6:1 on the tint) |
| `--ink` | `#1C1C1A` | Text, dark buttons, the dark band |
| `--ink-2` | `#5C5B55` | Secondary text (about 6.8:1 on white, 6.2:1 on cream) |
| `--ink-3` | `#8A8880` | Placeholder, disabled, decorative labels only (not body text) |
| `--page` | `#F7F5EF` | Page background |
| `--surface` | `#FFFFFF` | Cards, inputs, menus |
| `--surface-2` | `#FBFAF6` | Side menu, table heads, quiet areas |
| `--line` | `#ECE8DF` | Borders and dividers |
| `--line-strong` | `#D9D4C7` | Input borders, focus-adjacent lines |
| `--danger` / `--danger-tint` | `#B42318` / `#FDECEA` | Errors, below reorder level, refused |
| `--warn` / `--warn-tint` | `#8A5A00` / `#FFF4D6` | Pending, waiting |
| `--info` / `--info-tint` | `#1F57B0` / `#E8F0FC` | Approved, first version |
| `--radius-card` | `18px` | Cards, tables, panels |
| `--radius-control` | `12px` | Buttons, inputs, menu rows, icon tiles |
| `--radius-pill` | `999px` | Badges, states, number chips |
| `--shadow-card` | `0 1px 2px rgba(28,28,26,.04), 0 6px 18px rgba(28,28,26,.05)` | Cards |
| `--shadow-pop` | `0 12px 32px rgba(28,28,26,.14)` | Menus that open |

**Type:** Readex Pro, weights 400, 500, 600 and 700 (free, SIL Open Font License, the font LAFTA already uses).

| Element | Size and weight |
|---|---|
| Page title | 26px / 700 |
| Section title | 18px / 700 |
| Body | 15px / 400, line height 1.65 |
| Small | 13px |
| Big figures | 28px / 700, tabular digits |

**Spacing:** 4, 8, 12, 16, 20, 24, 32, 48.

## Components (company app)

| Component | Class | Notes |
|---|---|---|
| Buttons | `button`, `a.button` | Dark (default). `.primary`: lime with dark text. `.secondary`: white with a border. `.ghost`. Height 44px; 52px for `.big` |
| Icon | `<Icon name>` (`src/app/app/shell/icons.tsx`) | Hand-drawn line icons, 1.8px stroke, `currentColor`, hidden from screen readers. No icon library |
| Icon tile | `.tile-icon` | 44px lime-tint square with a lime-ink icon |
| Card | `.card` | White, 18px radius, soft shadow, 20–24px padding |
| KPI | `.figure` | Card with an icon tile, label, big value, note |
| Quick actions | `.action-row` | Big buttons with icons; the first one is lime |
| Steps | `.guide-steps` | Numbered lime circles. Arrows between steps and an icon per step (as in the reference and on the site) are **not built yet** in the app |
| Table | `.table` inside `.table-wrap` | Rounded container, quiet head row, comfortable rows |
| States | `.state.*`, `.badge` | Pills. Posted and done: lime tint. Pending: warn. Approved: info. Disabled or below level: danger |
| Side menu | `.rail` | White, logo, company card, icon rows; the current row is a lime-tint pill. The ERP's sections are listed in the menu itself; the pages of one section are pills at the top of the page |
| Top bar | `.bar` | Search with an icon, the bell, the main action (dark button), the person's menu |
| Messages | `.flash.ok`, `.flash.error` | Lime tint or danger tint, with an icon |
| Empty | `.empty`, `.empty-state` | Dashed card with a short sentence and, when there is one, the next action |
| Loading | `app/app/loading.tsx` | Skeleton cards and «بيحمّل…» for screen readers |
| Error | `app/app/error.tsx` | Card with what happened and the way back |

## Layout and sizes

| Width | Layout |
|---|---|
| Desktop, from 1101px | Side menu 264px. Content up to 1280px |
| Tablet, 761–1100px | Side menu 220px. Cards in two columns. Dashboard columns stack |
| Phone, up to 760px | The side menu becomes a drawer opened from «القائمة». The search takes its own row. Cards in one column. Tables scroll inside themselves, never the whole page |

## Accessibility

- Text contrast is at least 4.5:1 (body) and 3:1 (large figures and controls).
- Focus is a 2px charcoal outline with a 2px gap on every control.
- Touch targets are at least 44px.
- Icons are decorative, so every action keeps its words.
- `prefers-reduced-motion` turns transitions off.
- The page language and direction stay `ar` / `rtl`.

## Not decided (Q-DESIGN-02)

- Exact colour values and the final typeface.
- An English (left-to-right) version of the company app.
- Illustrations and photos.
- Screen-by-screen approval.

## Dark appearance (2026-11-13 evening)

The dark appearance is its own set of values, not an inversion. It's chosen from the switch in the top bar (and on the signed-out pages). The first visit follows the device. «المظهر زي الجهاز» in the person's menu goes back to following it.

The choice is kept in this browser only (`localStorage['lafta-theme']`) and is never sent to the server.

A script in `<head>` (`src/app/theme.tsx`) applies the theme before the page paints, so the wrong theme never flashes.

**Pages that stay light:**
- Companies' own public pages (store, website, portal, directory listing): they carry the company's look.
- Printing.
- Receipts and invoices: they are documents.

| Token | Light | Dark |
|---|---|---|
| `--page` | `#F7F5EF` | `#121311` |
| `--surface` | `#FFFFFF` | `#1B1C19` |
| `--surface-2` | `#FBFAF6` | `#222420` |
| `--line` / `--line-strong` | `#ECE8DF` / `#D9D4C7` | `#2E302B` / `#3D403A` |
| `--ink` / `--ink-2` / `--ink-3` | `#1C1C1A` / `#5C5B55` / `#8A8880` | `#F1F0EA` / `#BAB8AF` / `#8F8D85` |
| `--lime` (behind `--on-lime` `#1C1C1A`) | `#D4F04A` | `#D4F04A` |
| `--lime-tint` / `--lime-ink` | `#F1F8D3` / `#4B6407` | `#283010` / `#D4F04A` |
| `--danger` on `--danger-tint` | `#B42318` on `#FDECEA` | `#FF9289` on `#3A1D1A` |
| `--warn` on `--warn-tint` | `#8A5A00` on `#FFF4D6` | `#F2C35B` on `#382D13` |
| `--info` on `--info-tint` | `#1F57B0` on `#E8F0FC` | `#93B9FF` on `#17253B` |
| `--on-ink` (text on the charcoal/light button) | `#FFFFFF` | `#141513` |
| `--rail-bg` | `#FFFFFF` | `#161715` |
| `--scroll-thumb` / hover | `#D9D4C7` / `#B9B3A3` | `#3C3F38` / `#565A50` |

**Contrast (dark):** text on surface about 15:1; secondary text about 8:1; tertiary about 5:1; lime icons on the lime tint about 11:1; state colours on their tints at least 7:1. The main button is lime with dark text in both appearances.

## Side menu (2026-11-13 evening)

**Three parts:**
1. The identity: the logo, the collapse button, the company card and the branch.
2. The list: the dashboard, then each system with its sections, then customers. It scrolls vertically inside the menu when it is longer than the window.
3. The foot: the systems catalog, settings, and the person's account. It always stays visible.

**Rules:**
- The menu never scrolls sideways; long names are cut with an ellipsis and keep a tooltip.
- **Collapse (wide screens):** icons only, the logo's mark only, and a tooltip on every item. The words stay for screen readers (visually hidden, not removed). The choice is kept in this browser (`localStorage['lafta-rail']`) and applied before paint.
- **Phones:** the menu is a drawer opened from «القائمة» and closed with ✕ or by tapping outside.
- **States:** the current item has a lime tint (dark: a deep lime tint with lime icons); hover is a quiet surface; focus is a 2px outline.
- **Scrollbar:** thin (8px, or `scrollbar-width: thin`), a neutral thumb that changes with the appearance, no track. The same on menus that open and on tables that scroll on their own.

## Logo

The founder chose an approved logo pack on 2026-11-13. It has **not reached this machine**, so the app still shows the drawn mark from one place (`src/app/app/shell/brand.tsx`). That one file switches to the approved files: the light version on light surfaces, the dark version on dark surfaces, and the mark when the menu is collapsed and for the icon (Q-DESIGN-04). No logo was redrawn.

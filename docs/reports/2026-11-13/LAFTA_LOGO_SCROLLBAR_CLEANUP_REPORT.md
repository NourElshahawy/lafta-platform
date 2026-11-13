# LAFTA — اللوجو المعتمد، وشريط التمرير العام، وتنظيف الـWorkspace

**التاريخ:** 13 نوفمبر 2026، آخر الليل. **فحص محلي.** **مش جاهزة للإنتاج.**

| | |
|---|---|
| الريبو | `lafta-platform` |
| الفرع | `design/logo-scrollbar-20261113` |
| Base | `design/sidebar-darkmode-20261113` (`851b308`) |
| ترتيب الـPRs | **(1)** التوحيد: `claude/project-thread-uoolzj` ← `main`. **(2)** الوضع الداكن والقائمة. **(3)** الفرع ده |
| CI وحماية الفروع | **UNKNOWN** من الجهاز ده |
| **مدى التغيير** | **الشكل والملفات بس.** مفيش صلاحية ولا قاعدة ولا حساب ولا API ولا migration اتغيّر |

**الجهاز عمل Restart في نص الشغل:**
- **ماضاعش حاجة:** الفروع والـcommits وملفات اللوجو المجهّزة كانت سليمة.
- **التغيير الوحيد اللي ماكانش محفوظ:** خيار شريط التمرير في `cdp.mjs`. **فضل في مكانه، واستكملته.**

## 1. اللوجو المعتمد (Pack V2)

**المصدر:**
- `D:\Projects\LAFTA_LOGO_PACK_V2`: **مطابق بالظبط** للباكدج اللي وصل، الـ17 ملف.
- **اتقرا:** `README_AR.md`.

**ليه PNG مش SVG:**
- الـSVG متتبّع آليًا من صورة مولّدة. اتقارن بالـPNG على مقاس كبير: **حوافه درجات، وأشكال بعض الحروف مختلفة شوية.**
- **الـPNG الشفاف هو الأدق.**
- **اللي اتعمل في الملفات:** قص الهامش الفاضي وتصغير بس. **مفيش إعادة رسم ولا تغيير ألوان ولا حروف ولا تأثيرات.**

| الملف | فين |
|---|---|
| `public/brand/lafta-horizontal-light.png` | القائمة المفتوحة (34px)، ودرج الموبايل، وصفحات الدخول والتسجيل والاسترجاع والدعوة (44px)، **في الوضع الفاتح** |
| `public/brand/lafta-horizontal-dark.png` | نفس الأماكن **في الوضع الداكن** |
| `public/brand/lafta-mark-light.png` و`-dark.png` | **القائمة المصغّرة** |
| `src/app/favicon.ico` و`icon.png` (64) و`apple-icon.png` (180) | **تاب المتصفح، والمفضلة، وأيقونة الشاشة الرئيسية.** قبل كده **ماكانش فيه أي favicon** |

**المكوّن الوحيد:** `src/app/app/shell/brand.tsx`.
- الـCSS بيختار الملف حسب الوضع وحالة القائمة.
- **مفيش وميض:** الوضع بيتحط قبل الرسم.

**اتشال:**
- العلامة المرسومة القديمة (`LogoMark`).
- خط Aref Ruqaa اللي كان للوجو القديم.

**الإثبات في المتصفح:**

| المكان | الوضع الفاتح | الوضع الداكن |
|---|---|---|
| صفحات الدخول | `lafta-horizontal-light.png` (212×44) | `lafta-horizontal-dark.png` |
| القائمة المفتوحة | `lafta-horizontal-light.png` (164×34) | `lafta-horizontal-dark.png` |
| القائمة المصغّرة | `lafta-mark-light.png` (41×36) | `lafta-mark-dark.png` |
| روابط الأيقونات في الصفحة | `favicon.ico` (48)، و`icon.png` (64)، و`apple-icon.png` (180) | |

## 2. شريط التمرير العام للصفحة

**اتعمل فعلًا**، ومنفصل عن شريط القائمة:

| النوع | المقاس | فاتح | داكن |
|---|---|---|---|
| **شريط الصفحة نفسها** | 12px | track `#EEEBE3`، thumb `#8A877F`، hover `#5C5B55`، أثناء السحب `#3F3E3A` | track `#171816`، thumb `#686C62`، hover `#8A8E83`، أثناء السحب `#A9ADA1` |
| الجداول والقوايم اللي بتعمل Scroll لوحدها | 10px | نفس الألوان | نفس الألوان |
| القائمة الجانبية | 8px، من غير track | أفتح وأرفع | أهدى |

**قبل:**
- شريط المتصفح الرفيع بلون باهت جدًا، **وفي الداكن كان شبه مش باين.**
- **السبب:** `scrollbar-color` في Chrome 121 وبعده **بيلغي** تنسيق `::-webkit-scrollbar` وبيلغي الـhover.

**دلوقتي:**
- **Chrome وEdge وSafari:** `::-webkit-scrollbar`، ومعاه hover.
- **Firefox:** `scrollbar-width: thin` و`scrollbar-color` بنفس الألوان (من غير hover، ده حدّ في Firefox نفسه).
- **مش متخفّي.** التمرير بالماوس والكيبورد واللمس، واتجاه RTL، **زي ما هم.**
- **الموبايل واللمس:** النظام بيعرض شريطه العائم وقت التمرير بس، **ودي طريقة الأجهزة اللمسية.**

**اتقاس في الصور:** ألوان الـtrack والـthumb على حافة الشاشة **هي القيم المكتوبة فوق بالظبط** في الوضعين.

**التصوير:**
- أداة التصوير كانت بتخفي الشرايط (`--hide-scrollbars`). **اتضاف ليها خيار يظهرها:** `launch({ scrollbars: true })`.
- **مشكلة اتلقت:** لقطة جزء من الصفحة (`captureBeyondViewport`) كانت بتخفي الشريط من نفس التاب في الصور اللي بعدها. **الحل:** صور الشاشة الكاملة بتتاخد في تاب تاني.

## 3. تنظيف الـWorkspace

### KEEP
- **المستودعين:** كل الملفات المتتبعة. **كود الحجوزات وERP والخدمات المشتركة والأنظمة المؤجلة، والاختبارات، والـmigrations، والتوثيق: ماحدش لمسهم.**
- **`.env*` و`.lafta-demo/` (الأسرار):** ماتلمستش.
- **`CLAUDE.md`:** تعليمات المشروع.
- **`AGENTS.md`** (مش متتبع في `D:\Projects\lafta-platform`):
  - ملف Next.js بيكتبه لوحده لما `next dev` يشتغل. فيه تحذير إن الإصدار مختلف عن المعروف.
  - **فضل.** **المقترح:** يتعمله commit زي ما الموقع عامل، **أو** يتضاف لـ`.gitignore`.
- **`D:\Projects\LAFTA_LOGO_PACK_V2`:** مصدر اللوجو.
- **الـworktrees الشغالة:** `revamp` و`site-truthful`.
- **`platform-verify`:** فيه **النسخة الوحيدة** من حسابات قاعدة `lafta_acceptance_solo`. **مستني قرارك.**

### ARCHIVE
نقل لـ`D:\Projects\_archive\lafta-2026-11-13\`، برّه كل المستودعات، ومعاه README بالأسباب.

| من | ليه |
|---|---|
| `laftastudio/mitti-report/` و`skeeda-report/` و`sub-tracker/` | مشاريع تانية، والموقع مابيستخدمهاش |
| `laftastudio/lafta-logo-final.zip` | لوجو قديم. **نسخة مختلفة** عن الفولدر (27 ملف من 36 مختلفين)، **فاتحفظ ومااتحذفش** |
| `laftastudio/LAFTA_CLAUDE_FULL_PROJECT_REVIEW_HANDOFF_2026-11-07.zip` | handoff قديم |
| `D:\Projects\LAFTA_STUDIO_HANDOFF` و`LAFTA_SOLO_OWNER_ERP_HANDOFF` | handoffs قديمة. **محتواها جوه الريبو** |
| `D:\Projects\LAFTA_ANALYSIS_2026-11-13` | مخرجات المراجعة. **منسوخة في الريبو** |
| `_lafta-worktrees/identity-before` و`identity-after` | الصور الكاملة لمراجعة الهوية. **فيه نسخ JPG في الريبو** |
| نسخة من فولدر `lafta-logo-final` اللي في git | **اللوجو الجديد بدّله**، وبيتشال من الريبو في فرع الموقع |

### DELETE
**اتأكدت إنها زيادة قبل الحذف:**

| الملف | ليه |
|---|---|
| `laftastudio/mitti-report.zip` و`skeeda-report.zip` | **نسخ مطابقة بالظبط** للفولدرات اللي اتأرشفت (نفس الأسامي والأحجام والـCRC) |
| `laftastudio/package-lock.json` (في الجذر) | ملف فاضي (`"packages": {}`)، ومفيش `package.json` في الجذر |
| 45 ملف log وسكربت فحص في `_lafta-worktrees` | **مولّدين** من الشغل (build/test/serve) |
| 10 فولدرات صور مولّدة في `_lafta-worktrees` | **مولّدين.** المهم منهم متنسخ في الريبو |
| worktrees `main-candidate` و`site-before` | قديمة ونضيفة: مفيش تغييرات ولا ملفات غير متتبعة. **نسخة الحسابات فيها مطابقة للأصل** |

### IGNORE
- **`lafta-platform/.gitignore`:** اتضاف `identity-out/` و`theme-out/` و`brand-shots-out/` (صور مولّدة).
- **الموقع:** `*.zip` في `.gitignore` الجذر، في فرع الموقع.
- **الموجود قبل كده متساب:** `.env*` و`.next/` و`node_modules/` و`.lafta-demo/`.

### اتجمّع
وصف الـPRs بقى في `_lafta-worktrees/pr-descriptions/`.

### نتيجة
- **`D:\Projects\laftastudio`:** مفيهوش غير الملفات المتتبعة (`README.md` و`docs` و`site`، والفولدر القديم اللي فرع الموقع بيشيله).
- **`D:\Projects\lafta-platform`:** زي ما هو. فيه `AGENTS.md` بس كملف مش متتبع.

**ماتلمسش:**
- `D:\download` (ملفاتك).
- مشاريعك التانية في `D:\Projects`.
- أي `.env`.

**اقتراحات** (مااتعملتش، لأنها بتغيّر النسخة اللي قدامك في VS Code):
- **`D:\Projects\lafta-platform`:** لسه على `docs/full-history-20261111`، وده فرع قديم. بعد دمج PR التوحيد: `git switch main` ثم `git pull`.
- **`D:\Projects\laftastudio`:** على `feat/real-screens-showcase-20261111`، وفيه commits محلية **ماترفعتش أبدًا**. الفرع ده اتغطّى بشغل الهوية الجديدة. **اتسيب من غير مسح لحد قرارك.**

## 4. القائمة الجانبية والوضع الداكن

**اتراجعوا تاني** على البيلد الجديد **(مش على `main`، لأنه لسه ماتدمجش):**
- المفتوحة والمصغّرة، ودرج الموبايل.
- الوضعين، واللوجو الصح لكل وضع.
- الصلاحيات.

| الفحص | النتيجة |
|---|---|
| `scripts/browser/theme-shots.mjs` | **36 صورة** في الوضعين: لوحة الشركة، والقائمة المفتوحة والمصغّرة والطويلة، ودرج الموبايل، والحجوزات، والكاشير، وحالة فاضية، وصلاحية ناقصة، والدخول. **و16 صفحة على 768 و320. مفيش سحب للجنب** |
| الصلاحيات في القائمة | `tests/menu-and-theme.test.tsx`: الكاشير مابيشوفش الخزنة ولا التقارير ولا الكتالوج. **كل رابط ليه كلام وtooltip** |

## 5. الاختبارات

| الفحص | النتيجة |
|---|---|
| `npm run typecheck` و`npm run build` | ناجحين |
| `npm test` | **47 ملف، 304 ناجح، 0 فاشل، 1 متخطّى**. اختبار القائمة بقى بيتأكد إن **ملفات اللوجو المعتمدة الأربعة** مستخدمة، ومفيش أي لوجو مرسوم |
| `npm run acceptance:check` بكل الأنظمة | **777 ناجح، 0 فاشل** |
| `scripts/browser/two-systems.mjs` (الوضع الافتراضي) | **42/42** |
| `scripts/browser/solo-owner.mjs` بكل الأنظمة | **42/42**: البيع، والإيصال، والسلة، والأقسام، والصلاحيات |
| `scripts/browser/brand-shots.mjs` (جديد) | اللوجو في كل مكان وفي الوضعين، وشريط الصفحة ظاهر، وروابط الأيقونات |

**ملحوظة:** تشغيل من التشغيلات وقع في النص لأني شغّلت ملف اختبار لوحده **وفي نفس الوقت** التشغيل الكامل شغّال، والاتنين بيعيدوا إنشاء قاعدة الاختبار. **ده كان خطأ في طريقة التشغيل، مش في الكود.** النتيجة اللي فوق من تشغيل كامل لوحده بعدها.

**GitHub CI:** UNKNOWN لحد ما الـPR يتفتح.

## 6. الصور (قبل وبعد)

في `logo-scrollbar/`:
- `before/`: الكود اللي قبله (`851b308`)، اتشغّل من worktree منفصل.
- `after/`: الفرع ده.
- `strip-before-after.png`: شريط الصفحة مكبّر 3 مرات. الترتيب: قبل فاتح، وقبل داكن، وبعد فاتح، وبعد داكن.

| | قبل | بعد |
|---|---|---|
| اللوجو في الدخول (فاتح) | ![](logo-scrollbar/before/light-login-logo.png) | ![](logo-scrollbar/after/light-login-logo.png) |
| اللوجو في الدخول (داكن) | ![](logo-scrollbar/before/dark-login-logo.png) | ![](logo-scrollbar/after/dark-login-logo.png) |
| القائمة المفتوحة (فاتح) | ![](logo-scrollbar/before/light-sidebar-top-expanded.png) | ![](logo-scrollbar/after/light-sidebar-top-expanded.png) |
| القائمة المفتوحة (داكن) | ![](logo-scrollbar/before/dark-sidebar-top-expanded.png) | ![](logo-scrollbar/after/dark-sidebar-top-expanded.png) |
| القائمة المصغّرة (فاتح) | ![](logo-scrollbar/before/light-sidebar-top-collapsed.png) | ![](logo-scrollbar/after/light-sidebar-top-collapsed.png) |
| القائمة المصغّرة (داكن) | ![](logo-scrollbar/before/dark-sidebar-top-collapsed.png) | ![](logo-scrollbar/after/dark-sidebar-top-collapsed.png) |
| درج الموبايل (فاتح) | ![](logo-scrollbar/before/light-phone-menu-logo.png) | ![](logo-scrollbar/after/light-phone-menu-logo.png) |
| درج الموبايل (داكن) | ![](logo-scrollbar/before/dark-phone-menu-logo.png) | ![](logo-scrollbar/after/dark-phone-menu-logo.png) |
| شريط الصفحة (فاتح) | ![](logo-scrollbar/before/light-page-scrollbar-desktop.jpg) | ![](logo-scrollbar/after/light-page-scrollbar-desktop.jpg) |
| شريط الصفحة (داكن) | ![](logo-scrollbar/before/dark-page-scrollbar-desktop.jpg) | ![](logo-scrollbar/after/dark-page-scrollbar-desktop.jpg) |
| شريط الصفحة مكبّر | ![](logo-scrollbar/strip-before-after.png) | |

**بعد، الشاشات كاملة باللوجو الجديد** (`logo-scrollbar/theme-after/`): لوحة الشركة، والقائمة المصغّرة، والقائمة الطويلة، ودرج الموبايل، والحجوزات، والكاشير (كمبيوتر وموبايل)، والدخول، وحالة فاضية، وصلاحية ناقصة، **في الوضعين.**

## 7. اللي لسه

- **`og.png`:** مفيش صورة مشاركة في المنصة أصلًا. الموقع بيعمل واحدة جديدة باللوجو المعتمد في فرعه.
- **Favicon الوضع الداكن:** العلامة الصغيرة (فحمي وLime) ممكن ماتبانش أوي على شريط تابات داكن. **ده الملف زي ما هو في الباكدج.**
- **ماتعملش:** موبايل حقيقي، وقارئ شاشة حقيقي.

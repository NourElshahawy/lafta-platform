# LAFTA — الوضع الداكن، والقائمة الجانبية، وإصلاح السحب للجنب (لوحة الشركة)

**التاريخ:** 13 نوفمبر 2026 بالليل. **فحص محلي.** **مش جاهزة للإنتاج.**

| | |
|---|---|
| الريبو | `lafta-platform` |
| الفرع | `design/sidebar-darkmode-20261113` |
| Base | `claude/project-thread-uoolzj` (`3a04728`). **الـPR يتفتح على `main` بعد PR التوحيد** |
| Head | آخر commit على الفرع (الرقم في رسالة التسليم) |
| CI وحماية الفروع | **UNKNOWN** من الجهاز ده |
| **مدى التغيير** | **الشكل بس.** مفيش صلاحية ولا قاعدة ولا حساب ولا API ولا migration اتغيّر، ومفيش Feature جديدة |

## 1. اللوجو

- **ماوصلش الجهاز:** الباكدج اللي اخترته (`LAFTA_LOGO_PACK_V2_FOR_CLAUDE.zip`) مش في الرسالة ولا على الجهاز. دوّرت في `C:\Users\EXPRESS` و`D:\` على الملفات اللي اتعدّلت آخر 3 أيام.
- **ماترسمش لوجو جديد:**
  - العلامة المرسومة فضلت مؤقتًا، **في مكان واحد بس** (`src/app/app/shell/brand.tsx`).
  - **أول ما الملفات توصل:**
    - النسخة الفاتحة تتحط في القائمة المفتوحة وشاشة الدخول.
    - الداكنة في الوضع الداكن.
    - العلامة لوحدها في القائمة المصغّرة والـFavicon.
  - **كله من الملف ده.**
- **السؤال:** Q-DESIGN-04.

## 2. القائمة الجانبية

**الترتيب:**
- **فوق:** اللوجو، وزرار التصغير، وكارت الشركة، والفرع.
- **في النص:** لوحة الشركة، ثم ERP وأقسامه، ثم الحجوزات، والعملاء. **الجزء ده بس هو اللي بيعمل Scroll رأسي لو طويل.**
- **تحت (ثابتة):** استكشف الأنظمة، والشركة والفريق، وحسابك.

**الشكل:**
- **المكان الحالي:** Lime فاتح، وفي الداكن Lime غامق والأيقونة Lime.
- **الإطار:** واضح لما تتنقل بالكيبورد.
- **الأسماء الطويلة:** بتتقص بـ«…»، وليها tooltip.

**التصغير على الكمبيوتر:**
- أيقونات بس، والعلامة لوحدها، وtooltip.
- **الكلام موجود لقارئ الشاشة** (مخفي بالنظر مش ممسوح).
- **الاختيار محفوظ في المتصفح، وبيتطبّق قبل ما الصفحة تترسم.**

**الموبايل:** درج بيتفتح من «القائمة»، وبيتقفل بـ✕ أو بالضغط برّه.

**شريط التمرير:**
- رفيع (8px)، ولون محايد بيتغيّر مع الوضع، ومن غير خلفية.
- نفس الشكل في القوايم اللي بتتفتح، والجداول اللي بتعمل Scroll لوحدها.

**الصلاحيات زي ما هي:** نفس `visibleLinks`، ونفس فحص السيرفر في الصفحة والـAPI. الاختبار: `tests/menu-and-theme.test.tsx`، والكاشير مابيشوفش الخزنة ولا التقارير ولا الكتالوج.

## 3. الوضع الداكن

**ألوان مخصوصة، مش عكس ألوان:**
- فحمي بـ3 درجات، وكلام فاتح دافي.
- **Lime لسه خلفية تحت كلام غامق.**
- ألوان الحالات أهدى، وعلى خلفيات بتاعتها.
- القيم في `docs/design/LAFTA_DESIGN_SYSTEM.md`.

**الاختيار:**
- **زرار:** في الشريط اللي فوق، وفي ركن صفحات الدخول.
- **أول زيارة:** بتتبع الجهاز.
- **«المظهر زي الجهاز»** في قايمة الشخص بيرجّعها تتبع الجهاز.
- **مكان الحفظ:** في المتصفح بس (`localStorage`)، **ومش بيتبعت للسيرفر**.

**مفيش وميض:** script صغير في `<head>` (`src/app/theme.tsx`) بيحط الوضع قبل ما الصفحة تترسم.

**بيفضل فاتح:**
- صفحات الشركات العامة: المتجر، والموقع، والبوابة، والدليل.
- الطباعة.
- **الإيصالات والفواتير:** مستندات.

**اتراجع في الوضعين:**
- الجداول، والفورمات، والقوايم اللي بتتفتح (قايمة الشخص والإجراءات السريعة).
- الحالات: فاضي، وخطأ، وصلاحية ناقصة، ونظام مؤجّل.
- الكاشير، والحجوزات، والتقارير.
- **التاريخ والوقت:** بيستخدموا `color-scheme: dark` علشان التقويم بتاع المتصفح يبقى داكن.

**محتاج مراجعة:** رسومات التحليلات (مؤجّلة) بألوانها القديمة.

## 4. السحب للجنب: اتصلّح السبب، مش اتخبّى

| الصفحة | المقاس | قبل | السبب | الإصلاح |
|---|---|---|---|---|
| المخزون | 768px | **+17px** | الـcheckbox المخفي اللي بيفتح قائمة الموبايل، كان مكانه في RTL برّه حافة الشاشة | اتثبّت جوه الشاشة من غير مساحة (`globals.css`) |
| المصروفات | 320px (زوم 400%) | **+43px** | خانة رفع الملف ليها عرض طبيعي 330px، ومكانتش بتصغر جوه الفورم | عناصر الفورم بقت تصغر، وخانة الملف عرضها 100% (`design-system.css`) |

**الفحص بعد الإصلاح:**
- 16 صفحة على 768 و320، و18 صورة على 1440 و390، **في الوضعين**.
- **النتيجة: مفيش أي سحب للجنب.**

## 5. الاختبارات

| الفحص | النتيجة |
|---|---|
| `npm run typecheck` و`npm run build` | ناجحين |
| `npm test` | **47 ملف، 304 ناجح، 0 فاشل، 1 متخطّى**. الجديد: `tests/menu-and-theme.test.tsx`: القائمة بالصلاحيات، وكل رابط ليه كلام وtooltip، والـscript بيحط الوضع قبل الرسم ومابيبعتش حاجة |
| `npm run acceptance:check` بكل الأنظمة | **777 ناجح، 0 فاشل** |
| `scripts/browser/two-systems.mjs` (الوضع الافتراضي) | **42/42** |
| `scripts/browser/solo-owner.mjs` بكل الأنظمة | **42/42**. بقى بيقرا القائمة كلها، علشان الإعدادات نزلت تحت |
| `scripts/browser/theme-shots.mjs` (جديد) | **36 صورة** (18 لكل وضع)، و16 صفحة على 768 و320 في الوضعين. **مفيش سحب للجنب** |

**GitHub CI:** UNKNOWN لحد ما الـPR يتفتح.

## 6. قبل وبعد

**قبل:** فرع التوحيد (`3a04728`)، فاتح بس، **لأن الداكن والتصغير ماكانوش موجودين**. **بعد:** الفرع ده، فاتح وداكن. الصور في `theme/before/` و`theme/after/`.

| الشاشة | قبل (فاتح) | بعد (فاتح) | بعد (داكن) |
|---|---|---|---|
| لوحة الشركة | ![](theme/before/light-dashboard-desktop.jpg) | ![](theme/after/light-dashboard-desktop.jpg) | ![](theme/after/dark-dashboard-desktop.jpg) |
| لوحة الشركة (موبايل) | ![](theme/before/light-dashboard-phone.jpg) | ![](theme/after/light-dashboard-phone.jpg) | ![](theme/after/dark-dashboard-phone.jpg) |
| قائمة الموبايل مفتوحة | ![](theme/before/light-dashboard-menu-open-phone.jpg) | ![](theme/after/light-dashboard-menu-open-phone.jpg) | ![](theme/after/dark-dashboard-menu-open-phone.jpg) |
| القائمة مصغّرة | (مكانتش موجودة) | ![](theme/after/light-dashboard-collapsed-desktop.jpg) | ![](theme/after/dark-dashboard-collapsed-desktop.jpg) |
| القائمة طويلة بتعمل Scroll (1280×560) | ![](theme/before/light-sidebar-long-short.jpg) | ![](theme/after/light-sidebar-long-short.jpg) | ![](theme/after/dark-sidebar-long-short.jpg) |
| الحجوزات | ![](theme/before/light-bookings-desktop.jpg) | ![](theme/after/light-bookings-desktop.jpg) | ![](theme/after/dark-bookings-desktop.jpg) |
| الحجوزات (موبايل) | ![](theme/before/light-bookings-phone.jpg) | ![](theme/after/light-bookings-phone.jpg) | ![](theme/after/dark-bookings-phone.jpg) |
| ERP، نظرة عامة | ![](theme/before/light-erp-overview-desktop.jpg) | ![](theme/after/light-erp-overview-desktop.jpg) | ![](theme/after/dark-erp-overview-desktop.jpg) |
| الكاشير | ![](theme/before/light-erp-pos-desktop.jpg) | ![](theme/after/light-erp-pos-desktop.jpg) | ![](theme/after/dark-erp-pos-desktop.jpg) |
| الكاشير (موبايل) | ![](theme/before/light-erp-pos-phone.jpg) | ![](theme/after/light-erp-pos-phone.jpg) | ![](theme/after/dark-erp-pos-phone.jpg) |
| الكاشير والقائمة مصغّرة | (مكانتش موجودة) | ![](theme/after/light-erp-pos-collapsed-desktop.jpg) | ![](theme/after/dark-erp-pos-collapsed-desktop.jpg) |
| التقارير | ![](theme/before/light-erp-reports-desktop.jpg) | ![](theme/after/light-erp-reports-desktop.jpg) | ![](theme/after/dark-erp-reports-desktop.jpg) |
| حالة فاضية (بحث عملاء من غير نتايج) | ![](theme/before/light-empty-customers-desktop.jpg) | ![](theme/after/light-empty-customers-desktop.jpg) | ![](theme/after/dark-empty-customers-desktop.jpg) |
| صلاحية ناقصة (كاشير يفتح الخزنة) | ![](theme/before/light-denied-treasury-desktop.jpg) | ![](theme/after/light-denied-treasury-desktop.jpg) | ![](theme/after/dark-denied-treasury-desktop.jpg) |
| نظام مؤجّل | ![](theme/before/light-deferred-crm-desktop.jpg) | ![](theme/after/light-deferred-crm-desktop.jpg) | ![](theme/after/dark-deferred-crm-desktop.jpg) |
| الدخول | ![](theme/before/light-login-desktop.jpg) | ![](theme/after/light-login-desktop.jpg) | ![](theme/after/dark-login-desktop.jpg) |
| الدخول (موبايل) | ![](theme/before/light-login-phone.jpg) | ![](theme/after/light-login-phone.jpg) | ![](theme/after/dark-login-phone.jpg) |

**ملاحظة عن الصور:** شريط التمرير الرفيع **مش ظاهر في الصور**، لأن متصفح التصوير بيستخدم شريط بيظهر وقت التمرير بس. القائمة في صورة «طويلة» **متمررة لآخرها**، والجزء الثابت تحت باين.

## 7. اللي لسه

- **ملفات اللوجو المعتمدة** (Q-DESIGN-04).
- **القيم بالظبط للوضعين** (Q-DESIGN-02).
- **مكان أقسام ERP** وترتيب القائمة (Q-DESIGN-03).
- **ماتعملش:** موبايل حقيقي، وقارئ شاشة حقيقي. **محتاجين مراجعة يدوية.**
- **الموقع:** الوضع الداكن بتاعه في فرع منفصل على `laftastudio`، وتقريره هناك.

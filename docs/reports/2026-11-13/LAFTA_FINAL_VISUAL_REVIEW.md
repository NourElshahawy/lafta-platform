# LAFTA — المراجعة البصرية النهائية: لوحة الشركة والموقع الرسمي

**التاريخ:** 13 نوفمبر 2026.

**المرجع:** صورتين المؤسس (D-REORG-003): `docs/design/references/reference-dashboard.png` و`reference-website.png`. **الأرقام والأسامي والعملة اللي فيهم توضيحية.**

**المقارنة:**

| | قبل | بعد |
|---|---|---|
| لوحة الشركة | فرع الكاشير (`1435986`) | فرع الهوية (`ab2d592`). **محتواه هو نفس محتوى** `claude/project-thread-uoolzj` (`c1df95c`، نفس الـtree) |
| الموقع | `laftastudio` `eb7521a` | `laftastudio` `main` (`4940a84`، بعد دمج PR #2) |

**ظروف التصوير:**
- كله اتصوّر على الجهاز ده، على قواعد `lafta_acceptance_*` بس.
- الإيميلات متغطّية.
- **مفيش ولا صفحة بتتسحب جنب** في أي صورة.

**الصور:**
- `review/app/` (لوحة الشركة) و`review/site/` (الموقع).
- الصور الـPNG الكاملة برّه المستودع: `D:\Projects\_archive\lafta-2026-11-13\screenshots\identity-before` و`D:\Projects\_archive\lafta-2026-11-13\screenshots\identity-after`.

## 1. لوحة الشركة: قبل وبعد

### لوحة الشركة (محل، المالك)

| قبل | بعد |
|---|---|
| ![](review/app/before/dashboard-desktop.jpg) | ![](review/app/after/dashboard-desktop.jpg) |
| ![](review/app/before/dashboard-phone.jpg) | ![](review/app/after/dashboard-phone.jpg) |

### الحجوزات (صالون، المالكة)

| قبل | بعد |
|---|---|
| ![](review/app/before/salon-dashboard-desktop.jpg) | ![](review/app/after/salon-dashboard-desktop.jpg) |
| ![](review/app/before/bookings-desktop.jpg) | ![](review/app/after/bookings-desktop.jpg) |
| ![](review/app/before/bookings-phone.jpg) | ![](review/app/after/bookings-phone.jpg) |
| ![](review/app/before/booking-setup-desktop.jpg) | ![](review/app/after/booking-setup-desktop.jpg) |
| ![](review/app/before/salon-dashboard-phone.jpg) | ![](review/app/after/salon-dashboard-phone.jpg) |

### ERP

| الصفحة | قبل | بعد |
|---|---|---|
| نظرة عامة | ![](review/app/before/erp-overview-desktop.jpg) | ![](review/app/after/erp-overview-desktop.jpg) |
| نظرة عامة (موبايل) | ![](review/app/before/erp-overview-phone.jpg) | ![](review/app/after/erp-overview-phone.jpg) |
| الكاشير | ![](review/app/before/erp-pos-desktop.jpg) | ![](review/app/after/erp-pos-desktop.jpg) |
| الكاشير (موبايل) | ![](review/app/before/erp-pos-phone.jpg) | ![](review/app/after/erp-pos-phone.jpg) |
| الأصناف | ![](review/app/before/erp-items-desktop.jpg) | ![](review/app/after/erp-items-desktop.jpg) |
| الأصناف (موبايل) | ![](review/app/before/erp-items-phone.jpg) | ![](review/app/after/erp-items-phone.jpg) |
| المخزون | ![](review/app/before/erp-stock-desktop.jpg) | ![](review/app/after/erp-stock-desktop.jpg) |
| المشتريات | ![](review/app/before/erp-purchases-desktop.jpg) | ![](review/app/after/erp-purchases-desktop.jpg) |
| الخزنة والبنك | ![](review/app/before/erp-treasury-desktop.jpg) | ![](review/app/after/erp-treasury-desktop.jpg) |
| التقارير | ![](review/app/before/erp-reports-desktop.jpg) | ![](review/app/after/erp-reports-desktop.jpg) |
| التقارير (موبايل) | ![](review/app/before/erp-reports-phone.jpg) | ![](review/app/after/erp-reports-phone.jpg) |

### صفحات مشتركة وحالات

| الصفحة | قبل | بعد |
|---|---|---|
| العملاء | ![](review/app/before/customers-desktop.jpg) | ![](review/app/after/customers-desktop.jpg) |
| العملاء (موبايل) | ![](review/app/before/customers-phone.jpg) | ![](review/app/after/customers-phone.jpg) |
| نظام مؤجّل (CRM، موبايل) | ![](review/app/before/deferred-crm-phone.jpg) | ![](review/app/after/deferred-crm-phone.jpg) |
| كاشير فرع (صلاحيات أقل، موبايل) | ![](review/app/before/cashier-dashboard-phone.jpg) | ![](review/app/after/cashier-dashboard-phone.jpg) |
| الدخول (موبايل) | ![](review/app/before/login-phone.jpg) | ![](review/app/after/login-phone.jpg) |

**كارت «أصناف قرّبت تخلص» مش ظاهر في الصور:**
- محل الديمو مفيهوش صنف وصل لحد التنبيه.
- **ظهوره متختبر:** `tests/design-system.test.tsx` بيتأكد إنه بيظهر للي يشوف المخزون بس.

## 2. الموقع الرسمي: قبل وبعد

| الصفحة | قبل (`eb7521a`) | بعد (`main`) |
|---|---|---|
| الرئيسية | ![](review/site/before/home-desktop.jpg) | ![](review/site/after/home-desktop.jpg) |
| الرئيسية (موبايل) | ![](review/site/before/home-phone.jpg) | ![](review/site/after/home-phone.jpg) |
| الحجوزات | ![](review/site/before/booking-desktop.jpg) | ![](review/site/after/booking-desktop.jpg) |
| الحجوزات (موبايل) | ![](review/site/before/booking-phone.jpg) | ![](review/site/after/booking-phone.jpg) |
| الكاشير | ![](review/site/before/pos-desktop.jpg) | ![](review/site/after/pos-desktop.jpg) |
| الكاشير (موبايل) | ![](review/site/before/pos-phone.jpg) | ![](review/site/after/pos-phone.jpg) |
| الحسابات والمخازن | ![](review/site/before/accounting-desktop.jpg) | ![](review/site/after/accounting-desktop.jpg) |
| الحسابات والمخازن (موبايل) | ![](review/site/before/accounting-phone.jpg) | ![](review/site/after/accounting-phone.jpg) |
| الإنجليزي | ![](review/site/before/en-home-desktop.jpg) | ![](review/site/after/en-home-desktop.jpg) |
| المتجر (مؤجّل) | ![](review/site/before/store-desktop.jpg) | ![](review/site/after/store-desktop.jpg) (404) |

## 3. الاختلافات عن الصورتين المرجعيتين

### لوحة الشركة (مقارنة بـ`reference-dashboard.png`)

| # | العنصر | في المرجع | المنفّذ | السبب / الحالة |
|---|---|---|---|---|
| 1 | اللوجو | علامة Lime فيها شكل غامق، و«LAFTA لفتة» | علامة مرسومة قريبة منها، و«لفتة LAFTA». **مختلفة شوية عن علامة الموقع** | مفيش ملف لوجو معتمد في المستودع. **محتاج اللوجو النهائي (Q-DESIGN-04)** |
| 2 | كارت الشركة | الاسم ونوع النشاط | الاسم ودور الشخص («مالك»). السهم بيظهر بس لو عندك أكتر من شركة | الدور بيوضّح الصلاحيات. **ممكن يبقى النشاط بداله** |
| 3 | القائمة | 6 أقسام للمحل، و«الإعدادات» | لوحة الشركة، ثم ERP وأقسامه الخمسة، ثم الحجوزات، والعملاء، و«استكشف الأنظمة»، و«الشركة والفريق». **فيه كمان اختيار الفرع «بتشوف»** | المنصة بنظامين، وفيه فروع وصلاحيات. أسامي الأقسام من الكود: «البيع والكاشير» بدل «المبيعات والكاشير» |
| 4 | البحث | «ابحث عن صنف، فاتورة، عميل...» | «دوّر: عميل، صنف، فاتورة، طلب…» | المنصة كلها مكتوبة بالمصري |
| 5 | الزرار الأسود فوق | «بيع جديد» ثابت | **أول إجراء مسموحلك:** «بيع على الكاشير» للمحل، و«حجز جديد» للصالون، ومعاه قايمة للباقي | بيتبع الصلاحيات والنشاط. كاشير من غير بيع مايشوفش زرار بيع |
| 6 | الشخص | «مالك المحل» | اسم الشخص، وفي القايمة: حسابك، والإشعارات، وخروج | — |
| 7 | الـHero بصورة لابتوب وماسح | موجود دايمًا | **كارت ترحيب بالكلام بس**، وبيظهر وقت خطوات البداية. غير كده بيظهر اسم الشركة. **من غير صور** | مفيش صور معتمدة (Q-DESIGN-03) |
| 8 | كروت الأرقام | مبيعات اليوم ومقارنتها بأمس (+18%)، والنقدية، والأصناف المنخفضة، والطلبات المعلّقة | الإيراد قبل الضريبة، والمحصّل، والحجوزات أو الأصناف اللي قرّبت تخلص، وإيراد الشهر | **مفيش مقارنة بأمس** ولا رقم «طلبات معلّقة» (مش مبنيين). **رصيد الخزنة** محتاج صلاحية على كل الشركة، فماتحطش. **ماتضافتش Features** |
| 9 | الأزرار الكبيرة | بيع جديد، وإضافة صنف، وإدخال رصيد، ومصروف جديد | من الصلاحيات والنشاط: للمحل «بيع على الكاشير» و«أمر شراء» و«عرض سعر لعميل» و«كمان» | نفس منطق الإجراءات السريعة (`planDashboard`) |
| 10 | الخطوات | «ابدأ تهيئة محلك في 3 خطوات»: أيقونة لكل خطوة، وأسهم بينهم، وخطوات الكاشير والصنف والرصيد | «أول 3 خطوات في لفتة» بدواير مرقّمة. **مفيش أسهم ولا أيقونات للخطوات لسه**. الخطوات: اختار الأنظمة، وضيف أول خدمة أو صنف، وضيف موظف | الخطوات من خطة البداية الموجودة (Q-ONB-01). **الأسهم ماتعملتش** (اتصلّح الكلام في `LAFTA_DESIGN_SYSTEM.md`) |
| 11 | جدول الأصناف المنخفضة | جدول بأرقام وردي | نفس الشكل | بيظهر بس لو فيه أصناف وصلت لحد التنبيه |
| 12 | «النشاطات الأخيرة» | قايمة | **مش موجودة** | الميزة مش مبنية، ومش هنضيفها من غير قرار |
| 13 | العملة | ر.س | جنيه | المنصة مصرية |
| 14 | الخط | عربي عريض | Readex Pro بوزن 700 (مجاني، OFL) | **الخط النهائي مفتوح** (Q-DESIGN-02) |

### الموقع (مقارنة بـ`reference-website.png`)

| # | العنصر | في المرجع | المنفّذ | السبب / الحالة |
|---|---|---|---|---|
| 1 | اللوجو | علامة Lime فيها شكل غامق | علامة Lime فيها مربع غامق مفرّغ. **مختلفة عن علامة لوحة الشركة** | **محتاجين لوجو واحد معتمد** (Q-DESIGN-04). `og.png` و`icon.svg` لسه بالشكل القديم |
| 2 | القائمة | فيها «المدونة»، والمكان الحالي تحته خط | **مفيش «المدونة»** (مش موجودة)، والمكان الحالي بخلفية Lime | ماينفعش نحط رابط لصفحة مش موجودة |
| 3 | اللغة | «AR ⌄» | «ع / EN» | — |
| 4 | زراير الهيدر | «اعمل حساب الآن +» Lime، و«دخول للمنصة» أسود | «سجّل اهتمامك +» بس | مفيش عنوان عام للمنصة (Q-SITE-04). **لما يتحدد** `NEXT_PUBLIC_PLATFORM_URL`، **الزرارين بيظهروا زي المرجع** |
| 5 | العنوان | «دير شركتك بسهولة وبمكان واحد لفتة» | «دير شركتك بسهولة / ومن مكان واحد مع لفتة» | صياغة؛ ممكن ترجع لكلام المرجع بالظبط |
| 6 | السطر تحت العنوان | «مبيعات، مخزون، مشتريات، حسابات، عملاء، حجوزات وأكثر...» | الأنظمة المبنية بس، من غير «وأكثر» | الصدق (D-SCOPE-005) |
| 7 | زرار الـHero | «اعمل حساب الآن مجانًا» | «سجّل اهتمامك» | **مفيش وعد «مجانًا»**، والتسجيل العام مش مفتوح |
| 8 | اللابتوب | رسمة لوحة بقائمة غامقة وأرقام (386,900) | **لقطة حقيقية من لوحة شركة تجريبية**، ومكتوب تحتها إن الأسامي والأرقام وهمية | **ماينفعش نعرض أرقام مش حقيقية كأنها من النظام** |
| 9 | شريط الإمكانيات | 6 | نفس الـ6، وصياغة «إدارة الفريق والصلاحيات» | — |
| 10 | الأنشطة | 3 كروت بلقطات شاشة | نفس الـ3 بـ**رسومات مبسّطة من غير أرقام** | ممكن تتبدّل بلقطات حقيقية من الديمو |
| 11 | 3 خطوات | اعمل حساب، وجهّز نشاطك، وابدأ البيع | اعمل حساب لشركتك، واختار نظامك، وابدأ الشغل، ومعاها جملة إن التسجيل العام لسه مش مفتوح | — |
| 12 | الشريط الغامق | «اعمل حساب الآن» و«شاهد جولة سريعة» | «سجّل على واتساب» و«أو ابعت إيميل» | مفيش تسجيل عام ولا فيديو جولة |
| 13 | أقسام زيادة | — | «نظامين، شركة واحدة»، ورحلة «من الحجز أو البيعة لحد الرقم في اللوحة»، و«بياناتك بتاعتك»، والباقات (**نصها زي ما هو**)، والأسئلة، والفوتر | كانت موجودة في الموقع، واتعاد تصميمها |

## 4. الوصول والمقاسات

**لوحة الشركة:**
- **36 صورة** على 1440 و1280 و1024 و768 و390، **ومفيش ولا صفحة بتتسحب جنب**.
- القائمة على الموبايل بتتفتح من الزرار، وبتشتغل بالكيبورد.

**الموقع (من شغل الـagent):**
- **المقاسات:** 1440 و1280 و1024 و768 و390، عربي وإنجليزي، ومفيش سحب جنب.
- **الضغط:** كل حاجة بتتداس 44px على الأقل.
- **قائمة الموبايل:** التركيز بيفضل جواها، وبتتقفل بـEsc.
- **الحركة:** «قلّل الحركة» بيوقفها.

**اتراجع في المراجعة دي:** الـ22 صورة اللي فوق، ومفيش ولا واحدة منهم بتتسحب جنب.

**ماتعملش:** موبايل حقيقي، وقارئ شاشة حقيقي. **محتاجين مراجعة يدوية.**

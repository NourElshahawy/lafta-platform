# LAFTA — ملاحظات معمارية (مسودة، من الكود بس)

**التاريخ:** 13 نوفمبر 2026 · **الحالة:** مسودة. **مااتضافتش لـ`docs/architecture/`.** كل نقطة هنا ليها دليل في الكود على `main` (`a70c3d9`)، ومفيش فيها أي تصميم جديد ولا اقتراح تنفيذ. الاقتراح إنها تبقى ملف جديد `docs/architecture/LAFTA_ARCHITECTURE_SALES_PATH.md` بعد موافقتك.

## 1. دورات الحياة في مسار البيع (المنفّذ فعلًا)

```
pos_registers ─< pos_sessions (open → closed) ─< pos_sales ─< pos_sale_lines
   (مخزن+فرع)        opened_by/closed_by              created_by، customer_id اختياري، method: cash|card، snapshot ثابت
                     قفل: الفرق → حساب العجز/الزيادة   قيد: خزنة|بنك ← إيراد + ضريبة؛ تكلفة ← مخزون

sales_orders: quote → confirmed (reserve) → delivered (stockOut + قيد التكلفة) → invoiced
              quote|confirmed → cancelled (release)
invoices:     issued → paid  (paid ≤ total؛ الجزئي = paid < total)؛ المصدر: sales_order أو booking
payments:     كل دفعة صف، بمفتاح تكرار؛ قيد: خزنة|بنك ← مديونية العملاء
returns:      draft → submitted → approved|rejected → posted → refunded
              posted/refunded مقفولين بـplatform_policy_approvals + trigger
```

**مبادئ مطبّقة في كل المسار:**
- كل مستند فلوس عليه نسخة ثابتة (`snapshot`) ورقم مسلسل.
- القيد المرحّل مابيتعدّلش، بيتعكس بس.
- الفلوس بالقروش كأعداد صحيحة، والضريبة بالـbasis points.
- مفتاح تكرار على كل حركة فلوس أو مخزون.
- الصلاحية بتتشيّك في الفرع على السيرفر.
- المخزون مابيبقاش بالسالب.

**اللي مش موجود في النموذج** (مش اقتراح، توصيف):
- فاتورة مستقلة.
- مسودة فاتورة.
- إلغاء أو void لفاتورة أو بيعة.
- تسليم جزئي.
- عربون أو رصيد دائن للعميل.
- دفع مقسوم.
- خصم على مستوى المستند.

## 2. العملاء: سجل واحد، أربع طرق للدخول

جدول `customers` واحد (`name`، `phone`، `email`، `source`) لكل شركة، مشترك بين الحجوزات والكاشير والمبيعات والمتجر وCRM. مفيش قيد فريد غير `(org_id, id)`.

| الطريقة | الصلاحية | مطابقة الموجود |
|---|---|---|
| `catalog/service.ts createCustomer` | `booking.manage` (`main`) | مفيش |
| `crm/service.ts` (تحويل عميل محتمل) | `crm.manage` | تليفون بعد تنظيفه من الرموز |
| `store/service.ts` (طلب أونلاين) | زائر | تليفون مطابق بالحرف |
| الحجز من البوابة أو الموقع | زائر | لم يُراجع |

**النتيجة المعمارية:** هوية العميل مش متعرّفة في مكان واحد. أي قرار في Q-CUST-02 أو Q-CRM-01 لازم يتطبّق في الأربع طرق.

## 3. نطاق الصلاحيات: استثناء واحد للقاعدة

القاعدة في `CLAUDE.md`: القوائم والمجاميع بتتفلتر بالفرع، و`requireInAnyBranch` للسجلات على مستوى الشركة بس.

**الاستثناء اللي لقيناه:** `store/service.ts saveProduct` (سطر 136) بيستخدم `requireInAnyBranch(ctx.access, "store.manage")`، وباقي عمليات المتجر بتستخدم صلاحية فرع الشحن (سطر 80، 94، 428). منتجات المتجر بتتباع من مخزن الشحن بس، فالأقرب للقاعدة صلاحية فرع الشحن. **متسجّل كسؤال (Q-STORE-03)، مش متصلّح** (ممنوع تعديل الكود في المرحلة دي).

## 4. حدود الباقة كبوابة على العمليات

`plans/service.ts assertWithinPlan` بيرفض إضافة فرع أو عضو أو قراءة فاتورة لما التجربة تخلص (`plan_expired`) أو الحد يكمل (`plan_limit`). البيع والشراء نفسهم مش متأثرين. **أثر على الفرع:** `setupPointOfSale` بيعمل فرع لشركة مالهاش فرع، فبيترفض بعد التجربة. القرار في Q-ERP-08 وG-06.

## 5. البريد واللينكات

`mail/outbox.ts`: البريد `file` افتراضيًا محليًا، و`off` في الإنتاج. الدعوات بترجع اللينك للمالك لما البريد مايخرجش من السيرفر. **استرجاع كلمة السر مالوش نفس البديل** (Q-SEC-04).

## 6. ملاحظات على ملفات المعمار الموجودة

| الملف | الملاحظة |
|---|---|
| `LAFTA_ARCHITECTURE_ADAPTIVE_DASHBOARD.md` | «operator console ... is not built»: بقى قديم (D-PLATFORM-CONSOLE-001). تعليق E-12 |
| `LAFTA_ARCHITECTURE_COST_GUARDRAILS.md` | «OCR counting rules OPEN»: العدّ والتجديد اتحسموا (D-COST-002/003). تعليق E-11 |
| `LAFTA_ARCHITECTURE_ACCESS_SCOPE.md` | سليم. ممكن يتضاف استثناء القسم 3 كملاحظة |
| `LAFTA_ARCHITECTURE_PLATFORM_OPERATOR.md` | سليم |
| على الفرع: `LAFTA_ARCHITECTURE_SITE_ENTRY_ONBOARDING.md`، `LAFTA_ARCHITECTURE_OWNER_POS_AND_CATALOG.md` | بيوصفوا شغل الفرع؛ يدخلوا مع دمجه |

# PHI TECH — نظام إدارة الإدارات والربط التشغيلي (Departments OS)

> **نطاق المستند:** مركز القيادة التنفيذي لتوزيع الأدوار، عقود التسليم، وبوابات المنع (Gates) بين إدارات **فاي تك (PHI TECH — المنصورة • القاهرة • الرياض)**.
> **مصادر الحقيقة المرتبطة (بدون تكرار):**
> - معايير UI/UX + السكيلز الهندسية والبرومبتات الفنية: [`skill-standard.md`](../skill-standard.md)
> - سجل البيانات الحي والمنطق التفاعلي: [`lib/departments/registry.ts`](../lib/departments/registry.ts)
> - شاشة الإدارة التفاعلية داخل النظام: `/departments` ([`app/departments/page.tsx`](../app/departments/page.tsx))
> - واجهة الفحص والتنبيه الحية: `/api/departments/status` ([`app/api/departments/status/route.ts`](../app/api/departments/status/route.ts))
> - حوكمة الوكلاء في المستودع: [`AGENTS.md`](../AGENTS.md)

---

## 1. الهيكل التشغيلي: الفصل بين الإدارات وطبقة الربط وخارطة التطوير

لتفادي التضارب أثناء التشغيل والتوسع، يُقسّم الهيكل الإداري لفاي تك إلى **3 إدارات تشغيلية دائمة** + **خارطة تطوير تابعة للهندسة** + **طبقة ربط وبوابات حاكمة**:

| المعرّف | الإدارة / الطبقة | التصنيف | الأقسام في الدليل | وحدات العمل الرئيسية | المرجع المباشر |
| --- | --- | --- | --- | --- | --- |
| `marketing` | **إدارة التسويق والنمو** | إدارة تشغيلية | أقسام 1–8 | الهوية والعلامة، المحتوى والريلز، الإعلانات الممولة وUTM، العملاء المحتملين (واتساب، CRM، SLA ساعة)، الجودة والتقارير الأسبوعية | لوحة المتجر `/website-admin` |
| `design` | **التصميم (UI/UX)** | إدارة تشغيلية | قسم 9 | Borderless Glossy UI، الوضع الداكن + الألوان الستة، خط `Cairo` والمقياس السلس، الأبعاد والطبقات، الأداء والطباعة | [`skill-standard.md`](../skill-standard.md) (القسم الأول) |
| `engineering` | **الهندسة والسكيلز الشغالة** | إدارة تشغيلية | قسم 10 (9 سكيلز) | المحاسبة/ERP، EVM، جودة المقاولات، توثيق HMAC، أمن الكوبايلوت، كوبايلوت المتجر، كوبايلوت تيليجرام، الخصوصية، جودة الكود وDocker | [`skill-standard.md`](../skill-standard.md) (القسم الثاني) |
| `roadmap` | **التطوير المقترح (Backlog)** | خارطة الهندسة | قسم 11 (8 مبادرات) | أمان OWASP/Zod، Rate Limiting موزّع، ZATCA وإقفال الفترات، الأكواد وHSE، CI وتنظيف الجذر، Healthchecks، SEO/WCAG، `AGENTS.md` (نشط) | [`skill-standard.md`](../skill-standard.md) (القسم الثالث) |
| `integration` | **الربط بين الإدارات** | طبقة حوكمة | قسم 13 (6 عقود) | صفحة الهبوط، التتبع والخصوصية، بلوكر رابط الإيميل، كوبايلوت المتجر كـ Intake، بلوكا البرومبتات، مراجعة الادعاءات الفنية | [`lib/departments/registry.ts`](../lib/departments/registry.ts) |

> **قاعدة الانتقال:** أي مبادرة تكتمل في عمود **التطوير المقترح (قسم 11)** تُغلق وتنتقل رسمياً إلى عمود **الهندسة والسكيلز الشغالة (قسم 10)**.

---

## 2. مصفوفة المسؤوليات (RACI) ومؤشرات الأداء (KPIs)

| النشاط / المسار | التسويق (`marketing`) | التصميم (`design`) | الهندسة (`engineering`) | الإدارة العليا (`admin`) | المؤشر الحاكم (KPI / SLA) |
| --- | --- | --- | --- | --- | --- |
| الهوية وصفحات الهبوط | **R** (العرض والـ Copy) | **A / R** (الـ UI) | **C** (الأداء والمسار) | **I** | التوافق `100%` مع معيار القسم الأول في `skill-standard.md` |
| الإعلانات وروابط UTM والبكسل | **A / R** | **I** | **C** (موافقة الخصوصية) | **I** | تشغيل البكسل `0%` قبل موافقة الزائر الصريحة |
| استقبال Leads في المتجر والكوبايلوت | **C** (تغذية الـ FAQ والعروض) | **C** (تجربة الودجت) | **A / R** (الثبات والـ API) | **R** (المتابعة المباشرة) | الرد الأول والمتابعة **≤ 60 دقيقة** |
| مراجعة الادعاءات الفنية والمقاولات | **R** | **I** | **A** (التحقق الهندسي) | **C** | مطابقة `100%` لأرقام [`construction_standards_and_terms.md`](../knowledge_docs/construction_standards_and_terms.md) |
| قواعد تدريب الكوبايلوت والموافقة | **C** | **I** | **C** (فحص `Fail-Closed`) | **A** (نشر يدوي في `/website-admin`) | `0` تعديلات مباشرة دون مراجعة بشرية |
| التحول إلى الإيراد الفعلي (ERP Attribution) | **C** | **I** | **A / R** (الربط والمحاسبة) | **A** | قياس صافي الطلبات والإيرادات لكل حملة/مصدر |

*(R = منفذ، A = مسؤول اعتماد نهائي، C = مستشار مراجع، I = مطّلع)*

---

## 3. عقود الربط والبوابات بين الإدارات (قسم 13 — Handoff Contracts)

| # | نقطة الربط | من ← إلى | المدخل | البوابة الإلزامية (Gate) | المخرج والـ SLA | المسار الفعلي |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | **صفحة الهبوط والحملات** | التسويق ← التصميم | العرض، النص البيعي، `utm_*` | التزام كامل بـ Borderless Glossy، خط `Cairo`، لمس `≥44px` | صفحة جاهزة بدون كسر RTL (`SLA: 24h`) | [`app/site/store-catalog.ts`](../app/site/store-catalog.ts) |
| 2 | **التتبع والخصوصية** | التسويق ← الخصوصية | أكواد Pixel وأحداث التحويل | عدم تفعيل أي بكسل تتبع قبل موافقة الزائر الصريحة (لا MAC/IMEI) | تتبع قانوني نظيف ومتوافق مع الجوال (`SLA: فوري`) | [`lib/client-device-info.ts`](../lib/client-device-info.ts) |
| 3 | **بلوكر قبل الإطلاق (الإيميل)** | الهندسة ← الإطلاق | روابط تأكيد التسجيل في Auth | استخدام `resolvePublicAuthOrigin` + ضبط `Site URL` في Supabase لغير `localhost` | تفعيل الحسابات على `https://www.phi-tech.org` (`Blocking`) | [`lib/auth-feedback.ts`](../lib/auth-feedback.ts) |
| 4 | **كوبايلوت المتجر كـ CRM Intake** | التسويق ← كوبايلوت المتجر ← المبيعات | زائر قادم من الإعلان | تطبيق `response-policy.ts` و`handoff.ts` والتحقق من العروض السارية من الداتابيز | تسجيل طلب/محادثة وإشعار تيليجرام + متابعة **≤ 60 دقيقة** | [`app/api/store-copilot/route.ts`](../app/api/store-copilot/route.ts) |
| 5 | **بلوكا البرومبتات المنفصلان** | التسويق + الهندسة | طلب محتوى أو تطوير | استخدام `PROMPT-MKT-*` للمحتوى/الإعلانات و`PROMPT-ENG-*` للكود | مخرجات متسقة خالية من الاجتهاد العشوائي | [`skill-standard.md`](../skill-standard.md) |
| 6 | **مراجعة الادعاءات الفنية** | التسويق ← الهندسة | أرقام هالك، سماكات، ضمان، مدد | مطابقة مع [`copilot_engineering_checklists.md`](../config/copilot_engineering_checklists.md) قبل النشر | محتوى تسويقي دقيق لا يناقض الكوبايلوت (`SLA: 120m`) | [`knowledge_docs/construction_standards_and_terms.md`](../knowledge_docs/construction_standards_and_terms.md) |

---

## 4. بوابة ما قبل الإطلاق (Pre-Launch Blockers)

يجب التحقق من النقاط التالية قبل تفعيل أي ميزانية إعلانات ممولة جديدة:

1. **[مُعالَج في الكود / مطلوب ضبطه في لوحة Supabase] رابط تأكيد الإيميل (`localhost` Blocker):**
   - في الكود: تم إصلاح [`app/signup/page.tsx`](../app/signup/page.tsx) و[`app/login/login_logic.ts`](../app/login/login_logic.ts) لاستخدام `resolvePublicAuthOrigin(...)` في [`lib/auth-feedback.ts`](../lib/auth-feedback.ts) والاعتماد على `NEXT_PUBLIC_SITE_URL`.
   - في لوحة Supabase: تأكد في **Authentication ← URL Configuration** أن `Site URL` مضبوط على الدومين الفعلي (مثل `https://www.phi-tech.org`) مع إدراج `/login` و`/signup` في `Redirect URLs`.
2. **التزام البكسل والخصوصية:** عدم حقن أي سكربت تتبع إعلاني إلا بعد موافقة الزائر الصريحة.
3. **سياسات وعروض المتجر النشطة:** مراجعة جدول العروض والسياسات في `/website-admin` لأن [`response-policy.ts`](../lib/copilot/response-policy.ts) يرفض ذكر أي خصم غير منشور.
4. **تشغيل عامل تيليجرام كوبايلوت من مصدر واحد فقط:** عدم تشغيل النسخة المحلية ونسخة Railway/Render معاً بنفس `TELEGRAM_BOT_TOKEN` لمنع تعارض `409 Conflict`.
5. **تطبيق ترويسات أمان OWASP:** متابعة تنفيذ مبادرة `owasp-security-headers-and-zod` على الإنتاج.

---

## 5. دورة إسناد العملاء والإيراد (UTM → Store Copilot → ERP Attribution)

1. يدخل العميل من الإعلان (`?utm_source=meta&utm_campaign=...`).
2. يتفاعل عبر المتجر أو كوبايلوت المتجر (بضوابط [`app/api/store-copilot/route.ts`](../app/api/store-copilot/route.ts)).
3. عند إتمام الطلب أو الصيانة أو طلب العقار ([`app/api/website-store/route.ts`](../app/api/website-store/route.ts)) يُسجل في `user_requests` ويُرسل تنبيه فوري على تيليجرام ([`lib/store-order-telegram.ts`](../lib/store-order-telegram.ts)).
4. تتابع الإدارة الطلب خلال مهلة **60 دقيقة** (تُراقَب حياً عبر `/api/departments/status` وزر التنبيه الاستباقي في `/departments`).
5. بعد الترسية والتنفيذ تُربط الفواتير والمصروفات بالمشروع في شاشات الـ ERP لقياس العائد الحقيقي لكل حملة.

---

## 6. فهرس البرومبتات حسب الإدارة

- **برومبتات التسويق والنمو (`PROMPT-MKT-*` — القسم 8):** محفوظة داخل [`lib/departments/registry.ts`](../lib/departments/registry.ts) وقابلة للنسخ الفوري من تبويب **البرومبتات والمراجعة** في `/departments` (`PROMPT-MKT-01` هوية وإعلانات، `PROMPT-MKT-02` تدقيق فني للمحتوى، `PROMPT-MKT-03` تحليل Leads وإسناد الـ UTM).
- **برومبتات الهندسة والتصميم (`PROMPT-ENG-*` — القسم 12):** مرجعها الكامل والنصوص التفصيلية في [`skill-standard.md`](../skill-standard.md) مع اختصارات النسخ السريع في `/departments`.

---

## 7. إيقاع المراجعة الأسبوعي (Weekly Sync Checklist)

1. مراجعة نسبة الالتزام بمهلة الـ `SLA` (60 دقيقة) لطلبات `store_order` و`property_inquiry` و`maintenance_request`.
2. فحص عبارات البحث الفاشلة (`copilot_search_misses`) واقتراحات مدرّب الكوبايلوت المعلّقة في `/website-admin`.
3. مطابقة العروض والأسعار المنشورة في الإعلانات مع الكتالوج الفعلي في `/website-admin`.
4. تشغيل بوابة الجودة الأسبوعية: `npm run typecheck` واختبارات `tests/*.test.mjs`.
5. تقييم تقدم مبادرات قسم 11 (خارطة التطوير) وترحيل أي مبادرة مكتملة إلى قسم 10.

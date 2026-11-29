# AGENTS.md — دليل حوكمة الوكلاء والهندسة لمشروع فاي تك (PHI TECH)

مرحباً بك في مستودع **فاي تك (PHI TECH — نظام إدارة المقاولات والمحاسبة والمتجر الذكي)**. التزم بالقواعد التالية تلقائياً في كل مهمة:

## 1. المراجع الرئيسية (اقرأها قبل التعديلات الجوهرية)
- خريطة الإدارات والربط وبوابات الإطلاق: `docs/departments-os.md` و`lib/departments/registry.ts`.
- معيار التصميم UI/UX، الألوان، الأحجام، السكيلز، والبرومبتات: `skill-standard.md`.

## 2. معايير التصميم UI/UX (ملزمة لأي واجهة أو صفحة جديدة)
- اللغة والاتجاه: واجهة عربية `RTL` (`lang="ar" dir="rtl"` داخل `.phi-brand`) مع الوضع الداكن الافتراضي (`data-mode="dark"`) ودعم النهاري (`data-mode="light"`) ولوحات التركيز `amber | cyan | emerald`.
- **Borderless Glossy Layered UI:** ممنوع وضع حدود `1px solid` لفصل البطاقات أو الحقول؛ اصنع العمق عبر توكنز `app/globals.css` و`app/phi-scale.css` (`--surface-card`, `--surface-subcard`, `.specular-top`, `.sunken-well`, `--shadow-ambient`).
- الخطوط والأرقام: خط `Cairo` المستضاف محلياً مع `tabular-nums` (`"tnum"`) للأرقام، والحد الأدنى للخط العربي `12px` (`--fs-xs`)، وهدف لمس `44px` على الجوال (`<=800px`).
- المكتبات: استخدم فقط المكتبات المثبتة في `package.json` (`lucide-react`, `framer-motion`, `recharts`, `leaflet` عبر `dynamic` مع `ssr: false`، `jspdf`, `react-hot-toast`, `@tanstack/react-query`).

## 3. سلامة المحاسبة والـ ERP (ERP Integrity)
- القيد المزدوج متزن دائماً (`المدين = الدائن`) بدون تعديل مباشر للأرصدة خارج الـ RPCs المعتمدة.
- عزل كامل بـ `company_id` وسياسات RLS في كل الجداول والتقارير، مع الالتزام بمعادلات `lib/evmAnalysis.ts` (`PMBOK EVM`) وتوقيع المستندات في `lib/document-verification.ts`.
- تأكد أن روابط تأكيد البريد تمر عبر `resolvePublicAuthOrigin` و`getAuthEmailRedirectTo` في `lib/auth-feedback.ts` لعدم إرسال روابط `localhost` في الإنتاج.

## 4. أمن الكوبايلوت، الخصوصية، وعامل تيليجرام
- **أمن كوبايلوت المتجر:** `proposal-security.ts` يعمل بمبدأ `Fail-Closed` (ممنوع كشف أسرار أو بيانات عملاء للإيجنت الخارجي)، والسياسات والتحويل تحكمها `response-policy.ts` و`handoff.ts`.
- **الخصوصية:** ممنوع محاولة قراءة أو جمع `MAC` أو `IMEI` أو تتبع خفي؛ استخدم معرف الجلسة المصرّح به وخريطة Leaflet بموافقة العميل الصريحة.
- **تيليجرام كوبايلوت:** يعمل بنمط Long Polling من نسخة واحدة فقط على نفس `TELEGRAM_BOT_TOKEN` لتجنب تعارض `409 Conflict`.

## 5. بوابة التحقق قبل التسليم (Release Gate)
- قبل إنهاء أي تعديل برمجي، شغّل:
  - `npm run typecheck`
  - الاختبارات المرتبطة بالتعديل في `tests/*.test.mjs`
- تحقق من خلو الملفات من أي أسرار أو مفاتيح حقيقية، ولا تنفّذ `git commit` أو `git push` دون طلب صريح من المستخدم.

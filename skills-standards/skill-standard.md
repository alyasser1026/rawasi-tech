# PHI TECH — Skill & Engineering Standard (دليل السكيلز والستاندرز الشامل + معيار UI/UX)

> **نطاق المستند وحالته المرجعية:** هذا الملف هو المرجع الموحّد لكل معايير التصميم (UI/UX)، والمهارات (Skills)، وضوابط المحاسبة والهندسة وأمن الذكاء الاصطناعي والخصوصية في مشروع **فاي تك (PHI TECH)** (`my-accounting-app`).
> حالياً لا يوجد مجلد مخصص لقواعد الوكلاء مثل `.agent/` أو ملف `AGENTS.md` في جذر المستودع؛ لذلك يعمل هذا الدليل كمرجع الحقيقة الوحيد (Single Source of Truth) لنسخ البرومبتات وتوجيه أي مطوّر أو إيجنت (Agent) يعمل على المشروع لحين تحويلها إلى ملفات حوكمة آلية في المستودع.

---

## فهرس المحتويات (Table of Contents)

1. **القسم الأول:** [معيار تصميم UI & UX الكامل (PHI TECH UI/UX Design Standard)](#القسم-الأول-معيار-تصميم-ui--ux-الكامل-phi-tech-uiux-design-standard)
   - فلسفة التصميم (Borderless Glossy Layered Gradient UI)
   - الأوضاع والثيمات ولوحات الألوان (`dark` / `light` / `amber` / `cyan` / `emerald`) + ألوان أقسام العمل
   - الخطوط والأرقام والمقياس السلس (`Cairo`, `JetBrains Mono`, `Inter`, `--fs-*`, `--ui-scale`, `data-site-size`)
   - المسافات، الانحناءات، أبعاد المكونات، نقاط التوقف (Breakpoints)، وطبقات `z-index`
   - الحركة والأداء المخفض والطباعة (`@media print` & `low-graphics-mode`)
   - جدول المكتبات المعتمدة والمثبتة فعلياً (`package.json`)
   - **البرومبت الجاهز لمعيار UI/UX**
2. **القسم الثاني:** [السكيلز والستاندرز المطبقة فعلياً في المشروع (Active Skills & Standards)](#القسم-الثاني-السكيلز-والستاندرز-المطبقة-فعلياً-في-المشروع)
   - 1. `accounting-double-entry-erp` — القيد المزدوج وعزل الشركات وسلامة الـ ERP
   - 2. `evm-and-project-controls` — إدارة القيمة المكتسبة (`PMBOK EVM`) وتكاليف الـ `ABC`
   - 3. `construction-qc-and-site-standards` — قوائم الفحص الهندسي (9 بنود) ونسب الهالك والمصطلحات
   - 4. `document-hmac-verification` — التحقق التشفيري للمستندات (`HMAC-SHA256`)
   - 5. `copilot-security-and-trainer-isolation` — أمن الإيجنت الخارجي وكشف الأكواد المفخخة (`Fail-Closed`)
   - 6. `store-copilot-policy-and-handoff` — حوكمة كوبايلوت المتجر ومنع الهلوسة والموافقة المسبقة
   - 7. `telegram-copilot-field-ops-and-voice` — كوبايلوت تيليجرام الميداني والصوت والـ PDF والجدولة
   - 8. `privacy-and-consent-first-tracking` — الخصوصية بالموافقة الصريحة ومحدد الموقع (`Leaflet`)
   - 9. `code-quality-testing-and-cloud-docker` — جودة الكود والاختبارات وتشغيل عامل السحابة (`Docker`)
3. **القسم الثالث:** [الستاندرز والسكيلز المقترح إضافتها (Recommended Standards)](#القسم-الثالث-الستاندرز-والسكيلز-المقترح-إضافتها)
   - 1. `owasp-security-headers-and-zod`
   - 2. `distributed-rate-limiting`
   - 3. `zatca-einvoicing-and-period-lock`
   - 4. `construction-codes-and-hse`
   - 5. `github-actions-ci-and-repo-hygiene`
   - 6. `observability-and-healthchecks`
   - 7. `storefront-seo-and-wcag-accessibility`
   - 8. `workspace-agents-governance`
4. **القسم الرابع:** [البرومبت الموحد الشامل للمشروع (Master Universal System Prompt)](#القسم-الرابع-البرومبت-الموحد-الشامل-للمشروع-master-universal-system-prompt)

---

## القسم الأول: معيار تصميم UI & UX الكامل (PHI TECH UI/UX Design Standard)

### 1.1 فلسفة وهوية التصميم (Design Language)
النظام البصري المعتمد في فاي تك هو: **Borderless Glossy Layered Gradient UI (واجهات زجاجية سيراميكية متدرّجة بدون إطارات صلبة)**، والموثق في [globals.css](file:///d:/my-accounting-app/app/globals.css)، [brand.css](file:///d:/my-accounting-app/app/brand.css)، [enterprise.css](file:///d:/my-accounting-app/app/enterprise.css)، [enterprise-layout.css](file:///d:/my-accounting-app/app/enterprise-layout.css)، [enterprise-dialogs.css](file:///d:/my-accounting-app/app/enterprise-dialogs.css)، و[theme.ts](file:///d:/my-accounting-app/lib/theme.ts).

- **انعدام الإطارات (`Zero 1px solid borders`):** يُمنع الاعتماد على حدود `1px solid` لفصل البطاقات والحقول؛ يُستبدل العمق بالآتي:
  1. **تدرجات الأسطح متعددة المحطات:** `--surface-card`, `--surface-header`, `--surface-sidebar`, `--surface-subcard`.
  2. **شعاع الانعكاس العلوي (`Specular Beam`):** خط مضيء بارتفاع `1.5px` أعلى البطاقات والهيدر (`.specular-top` و`::before` مع `--specular-beam` / `--specular-beam-soft`).
  3. **اللمعة الزجاجية (`Gloss Sheen` & `Blur`):** طبقة `--gloss-sheen` مع `backdrop-filter: blur(20px)` (وترتفع إلى `blur(25px) saturate(180%)` أو `blur(40px) saturate(200%)` لحاويات الجداول والـ KPI في [globals.css](file:///d:/my-accounting-app/app/globals.css)).
  4. **الآبار الغائرة للمدخلات (`Sunken Wells`):** حقول الإدخال والبحث ومسارات التبويب تستخدم `.sunken-well` بخلفية غائرة (`--surface-sunken`) وظل داخلي (`--shadow-sunken`)، وعند التركيز يظهر توهج `--accent-glow` (`0 0 0 2px var(--accent-glow)`).
  5. **الظلال الانتشارية (`Diffuse Shadows`):** `--shadow-elevation` و`--shadow-ambient` و`--accent-glow`.
- **تهيئة المستند الافتراضية** في [layout.tsx](file:///d:/my-accounting-app/app/layout.tsx#L34):
  - `<html lang="ar" dir="rtl" className="phi-brand" data-mode="dark" data-accent="amber" suppressHydrationWarning>`

---

### 1.2 الأوضاع والثيمات ولوحات الألوان (Color System & Theme Tokens)

#### أ) الوضع الليلي الافتراضي (`data-mode="dark"` — أوبسيديان سيراميكي دافئ)
| المتغير / الغرض | القيمة المعتمدة | الملاحظة |
| --- | --- | --- |
| `--bg-canvas` / `--bg-canvas-secondary` | `#0c0907` / `#100c09` | خلفية احتياطية في `theme.ts` و`layout.tsx`: `#07080b` |
| `--surface-flat` / `--surface-sunken` | `#17120e` / `#090807` | سطح مستوٍ / خلفية حقول الإدخال الغائرة |
| `--text-primary` | `#fff` (و `#fefcf9` في `theme.ts`) | النص الرئيسي عالي التباين |
| `--text-secondary` / `--text-muted` | `#f7efe5` (و `#ede5da`) / `#d4c7b8` | النصوص الثانوية والوصفية (تجنب الرمادي الباهت) |
| `--surface-card` | `linear-gradient(180deg, #181512 0%, #120f0d 52%, #0b0908 100%)` | سطح البطاقات الأساسي |
| `--surface-card-hover` | `linear-gradient(180deg, #221d18 0%, #171310 52%, #0e0c0a 100%)` | حالة التحويم على البطاقة |
| `--surface-header` | `linear-gradient(135deg, #191613 0%, #120f0d 55%, #090807 100%)` | الهيدر والشريط العلوي |
| `--surface-sidebar` | `linear-gradient(180deg, #161310 0%, #100e0b 60%, #090807 100%)` | القائمة الجانبية |
| `--surface-subcard` | `linear-gradient(180deg, rgba(249, 115, 22, 0.07) 0%, rgba(20, 16, 13, 0.92) 100%)` | البطاقات الفرعية |
| `--shadow-sunken` | `inset 0 2px 6px rgba(0, 0, 0, 0.92), inset 0 -1px 1px rgba(249, 115, 22, 0.06)` | عمق الحقول الغائرة |
| `--shadow-elevation` | `0 24px 48px -14px rgba(0, 0, 0, 0.88), 0 8px 20px -6px rgba(0, 0, 0, 0.65)` | ظل الرفع العام |
| `--shadow-ambient` | `0 26px 54px -15px rgba(0, 0, 0, 0.9), 0 12px 32px -10px rgba(249, 115, 22, 0.12)` | الظل المحيطي الافتراضي (`amber`) |
| `--modal-scrim` | `rgba(20, 11, 6, 0.8)` | غطاء الخلفية للمودالات |
| `--control-edge` | `#84654c` | حافة تحكم خفيفة للوضع الداكن |
| `--table-head-bg` / `--table-zebra-bg` | `rgba(255, 255, 255, 0.035)` / `rgba(255, 255, 255, 0.018)` | ترويسة وتخطيط الصفوف دون حدود |

#### ب) الوضع النهاري (`data-mode="light"` — لؤلؤي سيراميكي دافئ)
| المتغير / الغرض | القيمة المعتمدة |
| --- | --- |
| `--bg-canvas` / `--bg-canvas-secondary` | `#f7eee2` / `#efe0ce` |
| `--surface-flat` / `--surface-sunken` | `#fff8ed` / `#fff5e7` |
| `--text-primary` / `--text-secondary` / `--text-muted` | `#000` / `#201913` / `#524236` |
| `--accent-ink` (الافتراضي `amber`) | `#9a3412` |
| `--surface-card` | `linear-gradient(180deg, #fffdf8 0%, #fff8ed 58%, #f9efdf 100%)` |
| `--surface-card-hover` | `linear-gradient(180deg, #fffdf8 0%, #fff8ee 65%, #fff0db 100%)` |
| `--surface-header` | `linear-gradient(135deg, #fffdf8 0%, #fff7ec 55%, #f8ebd8 100%)` |
| `--surface-sidebar` | `linear-gradient(180deg, #fffdf8 0%, #fff7ea 60%, #f7ead8 100%)` |
| `--surface-subcard` | `linear-gradient(180deg, #fcf1df 0%, #f4e5d0 100%)` |
| `--shadow-sunken` | `inset 0 2px 5px rgba(106, 66, 36, 0.11), inset 0 -1px 0 rgba(255, 253, 248, 0.9)` |
| `--shadow-elevation` | `0 20px 42px -12px rgba(15, 23, 42, 0.08), 0 6px 16px -4px rgba(15, 23, 42, 0.04)` |
| `--modal-scrim` | `rgba(146, 79, 26, 0.26)` |
| `--action-ink` (نص أزرار الإجراء بالوضع النهاري) | `#000` |

#### ج) ألوان الحالات الدلالية (`Status Semantic Colors`)
| الحالة | Dark Mode (`--status-*`) | Dark Soft BG | Light Mode (`--status-*`) | في `lib/theme.ts` (`THEME.status`) |
| --- | --- | --- | --- | --- |
| إيجابي / معتمد (`positive` / `success`) | `#6ee7b7` | `rgba(16, 185, 129, 0.14)` | `#065f46` | `#10b981` |
| سلبي / خطر (`negative` / `danger`) | `#fda4af` | `rgba(244, 63, 94, 0.14)` | `#9f1239` | `#f43f5e` |
| معلومة (`info`) | `#7dd3fc` | `rgba(14, 165, 233, 0.14)` | `#075985` | `#0ea5e9` |
| تحذير / مسودة (`warning`) | `#fcd34d` | `rgba(245, 158, 11, 0.14)` | `#854d0e` | `#f59e0b` |

#### د) لوحات التركيز الثلاث (`data-accent`: `amber` | `cyan` | `emerald`)
| السمة | `amber` (عنبري — الافتراضي) | `cyan` (تيتانيوم تقني) | `emerald` (زمردي مالي) |
| --- | --- | --- | --- |
| `--accent-main` / `--accent-bright` / `--accent-deep` | `#f97316` / `#fb923c` / `#ea580c` | `#0ea5e9` / `#38bdf8` / `#0284c7` | `#10b981` / `#34d399` / `#059669` |
| `--accent-soft-bg` / `--accent-glow` | `rgba(249, 115, 22, 0.13)` / `rgba(249, 115, 22, 0.35)` | `rgba(56, 189, 248, 0.13)` / `rgba(56, 189, 248, 0.35)` | `rgba(16, 185, 129, 0.13)` / `rgba(16, 185, 129, 0.35)` |
| `--accent-gradient` | `linear-gradient(180deg, #fb923c 0%, #f97316 55%, #d9460f 100%)` | `linear-gradient(180deg, #38bdf8 0%, #0ea5e9 55%, #0369a1 100%)` | `linear-gradient(180deg, #34d399 0%, #10b981 55%, #047857 100%)` |
| `--action-fill` (Dark Mode) | `var(--accent-gradient)` | `linear-gradient(180deg, #075985 0%, #06456a 100%)` | `linear-gradient(180deg, #066249 0%, #064a39 100%)` |
| `--action-fill` (Light Mode) | `var(--accent-gradient)` | `linear-gradient(180deg, #b4eaff 0%, #62c9f1 100%)` | `linear-gradient(180deg, #a7efd2 0%, #51c9a0 100%)` |
| `--accent-ink` (Light Mode) | `#9a3412` | `#075985` | `#065f46` |
| Dark `--surface-card` | `#191512 → #130f0d → #0c0a08` | `#111722 → #0c1119 → #070a10` | `#101813 → #0b120e → #060a08` |

#### هـ) ألوان هوية أقسام العمل الستة ([section-colors.ts](file:///d:/my-accounting-app/lib/section-colors.ts))
> **قاعدة صارمة:** تُستخدم هذه الألوان لتمييز **هوية قسم العمل فقط** (`--section-accent`, `--section-tint`, `--section-border`)، **ولا تُستخدم أبداً** للدلالة على رصيد مالي أو حالة مستند/معاملة.

| القسم (`SECTION_COLORS`) | مجموعة القائمة | Accent | Tint | Border Token |
| --- | --- | --- | --- | --- |
| `overview` | الداشبورد والملخصات | `#4f46e5` | `#eef2ff` | `#c7d2fe` |
| `finance` | الحسابات المالية | `#c2410c` | `#fff7ed` | `#fed7aa` |
| `projects` | المشاريع والشركاء | `#0369a1` | `#f0f9ff` | `#bae6fd` |
| `people` | العمالة والموارد البشرية | `#0f766e` | `#f0fdfa` | `#99f6e4` |
| `communication` | التواصل الداخلي | `#7e22ce` | `#faf5ff` | `#e9d5ff` |
| `system` | النظام والتقارير | `#475569` | `#f1f5f9` | `#cbd5e1` |

#### و) حفظ ومزامنة الثيم ([ThemeContext.tsx](file:///d:/my-accounting-app/lib/ThemeContext.tsx) & [layout.tsx](file:///d:/my-accounting-app/app/layout.tsx))
- يُخزّن الوضع في `localStorage` تحت `phi_theme_mode` و`phi_theme_accent` (ومع لاحقة `_${userId}` عند تسجيل الدخول)، ويُزامن في Supabase `user_metadata` (`theme_mode`, `theme_accent`).
- يعمل سكربت مضمّن في `<head>` داخل `app/layout.tsx` قبل الرندر لمنع الوميض (FOUC) وتطبيق `data-mode`, `data-accent`, `--ui-scale`, `data-site-size`, و`low-graphics-mode` فوراً.

---

### 1.3 الخطوط والأرقام والمقياس السلس (Typography & Fluid Scaling)

- **الخط الأساسي:** خط `'Cairo'` المتغير (`weights: 200–1000`) مستضاف محلياً بصيغة `WOFF2` داخل `app/fonts/` بترخيص `SIL OFL 1.1` عبر [phi-fonts.css](file:///d:/my-accounting-app/app/phi-fonts.css) (لا تحميل خطوط خارجي أثناء البناء)، مع الأوزان المعتمدة في `THEME.typography.weights`: `400` (`regular`), `600` (`semiBold`), `700` (`bold`), `900` (`black`) بالإضافة إلى `800` في العناوين والشارات.
- **خط الأرقام والبرمجة:** `'JetBrains Mono', monospace` عبر `.font-mono-num`، و`'Inter', system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif` لحقول `input[type="number"|"date"|"datetime-local"|"time"]` مع فرض `direction: ltr; text-align: right;`.
- **قاعدة الأرقام المحاسبية:** تطبيق `font-variant-numeric: tabular-nums;` و`font-feature-settings: "tnum" 1;` على كامل الجداول والأرقام والمدخلات لمحاذاة الخانات المالية عمودياً.
- **معادلة الخط الجذري في [phi-scale.css](file:///d:/my-accounting-app/app/phi-scale.css):**
  - سطح المكتب: `font-size: calc(clamp(0.9375rem, 0.798rem + 0.218vw, 1.125rem) * var(--ui-scale, 1));` (`15px` عند `≈1024px` ← `16px` عند `≈1440px` ← `17px` عند `≈1920px` ← `18px` للشاشات العريضة جداً).
  - الموبايل والتابلت (`max-width: 800px`): `font-size: calc(100% * var(--ui-scale, 1));` (ما يعادل `16px` نسبياً).
  - نطاق `--ui-scale` المسموح في `phi_ui_scale`: من `0.8` إلى `1.3`.
- **أحجام واجهة الموقع العام (`data-site-size` في [PublicHeader.tsx](file:///d:/my-accounting-app/app/site/PublicHeader.tsx)):** المفتاح `phi_site_size_v1` بالقيم: `sm` (`36px` للأزرار)، `md` (`44px` — الافتراضي)، `lg` (`48px`)، `xl` (`56px`).

#### سلم أحجام الخطوط ذو 8 درجات (الحد الأدنى للعربية `12px`)
| التوكن | القيمة | المكافئ التقريبي | الاستخدام القياسي |
| --- | --- | --- | --- |
| `--fs-xs` | `max(12px, 0.75rem)` | `12px+` (لا يقل أبداً عن `12px`) | التسميات الصغيرة، التلميحات، الشارات |
| `--fs-sm` | `0.8125rem` | `13px` | النصوص الثانوية، خلايا وأعمدة الجداول |
| `--fs-md` | `0.875rem` | `14px` | النصوص الأساسية، المدخلات، الأزرار |
| `--fs-lg` | `1rem` | `16px` | عناوين الأقسام الفرعية والنص البارز |
| `--fs-xl` | `clamp(1.0625rem, 0.95rem + 0.3vw, 1.25rem)` | `17→20px` | عناوين البطاقات والقيم البارزة |
| `--fs-2xl` | `clamp(1.25rem, 1.05rem + 0.5vw, 1.625rem)` | `20→26px` | عناوين الصفحات الرئيسية (`h1`) |
| `--fs-3xl` | `clamp(1.5rem, 1.2rem + 0.8vw, 2.25rem)` | `24→36px` | الأرقام والمؤشرات الكبرى (`KPI`) |
| `--fs-display` | `clamp(2rem, 1.5rem + 1.6vw, 3rem)` | `32→48px` | أرقام الـ Hero الرئيسية |
| `--lh-tight` / `--lh-base` | `1.35` / `1.7` | — | ارتفاع السطر الضيق / القياسي |

---

### 1.4 المسافات والانحناءات وأبعاد المكونات والطبقات

- **المسافات الثابتة (`phi-scale.css`):** `--sp-1: 0.25rem` (`4px`)، `--sp-2: 0.5rem` (`8px`)، `--sp-3: 0.75rem` (`12px`)، `--sp-4: 1rem` (`16px`)، `--sp-5: 1.25rem` (`20px`)، `--sp-6: 1.5rem` (`24px`)، `--sp-8: 2rem` (`32px`).
- **المسافات السلسة (`Fluid Spacing`):**
  - `--space-gap: clamp(0.625rem, 0.45rem + 0.45vw, 1rem)` (`10→16px` بين البطاقات)
  - `--space-card: clamp(0.75rem, 0.55rem + 0.55vw, 1.25rem)` (`12→20px` الحشو الداخلي للبطاقة)
  - `--space-section: clamp(1rem, 0.7rem + 0.8vw, 1.75rem)` (`16→28px` بين أقسام الصفحة)
  - `--space-gutter: clamp(0.875rem, 0.25rem + 1.6vw, 2rem)` (`14→32px` هوامش الصفحة الجانبية)
- **الانحناءات القياسية (`Border Radius`):**
  - التحكم والحقول: `--phi-radius-control: 12px` (`THEME.radius.small: '12px'`)
  - المدخلات المتوسطة: `--radius-md: 18px`
  - البطاقات: `--phi-radius-card: 20px` (`THEME.radius.medium: '20px'`)
  - المودالات: `--phi-radius-dialog: 24px`
  - الحاويات الكبرى والـ KPI: `--radius-lg: 28px` (`THEME.radius.large: '28px'`)
  - الأزرار والشارات الدائرية: `999px` / `100px` (`THEME.radius.full`)
- **أهداف اللمس والمناطق الآمنة (`Touch Targets & Safe Areas`):**
  - سطح المكتب: `--control-h: 2.5rem` (`40px`)، `--control-h-sm: 2.25rem` (`36px`).
  - الموبايل (`≤800px`): `--control-h: 2.75rem` (`44px` كحد أدنى للمس المريح) مع متغيرات المنطقة الآمنة للـ Notch وHome Indicator: `--sat`, `--sab`, `--sal`, `--sar` عبر `env(safe-area-inset-*)`.
- **أبعاد الـ Shell والمودالات (`enterprise.css` & `enterprise-layout.css` & `enterprise-dialogs.css`):**
  - الشريط الجانبي (`.enterprise-shell`): مفتوح `--nav-width: 244px` (`320px` في `theme.ts` القديم)، مطوي `--nav-width: 78px` (`65px` في `theme.ts`).
  - الشريط العلوي (`.ent-topbar`): ارتفاع `3.75rem` (`60px`)، وفي الموبايل `3.5rem` (`56px`).
  - أقصى عرض لمحتوى الصفحة (`.enterprise-page`): `max-width: 98.75rem` (`1580px`).
  - أقصى عرض للمودالات: سند/عملية `.ent-voucher-dialog` `53.125rem` (`850px`)، الإشعارات `.phi-notifications` `43.75rem` (`700px`)، المودال الضبابي `.phi-blur-modal` `34.375rem` (`550px`)، مربع التأكيد `.phi-confirm-dialog` `28.125rem` (`450px`).
- **نقاط التوقف (`Responsive Breakpoints`):** `1100px`, `800px`, `768px`, `480px`, `420px`, `390px`.
- **تسلسل الطبقات (`Z-Index Hierarchy`):**
  - `10`: ترويسة الجدول الثابتة (`thead th`)
  - `990`: الشريط العلوي المثبت (`.ent-topbar`)
  - `1200`: الشريط الجانبي (`.ent-sidebar`)
  - `9999`: اللوجو العائم (`.app-branding`)
  - `99999`: شريط التحميل العلوي (`NextTopLoader`)
  - `1000000001`: خلفيات المودالات والإشعارات (`.ent-dialog-backdrop`, `.phi-blur-modal-backdrop`, `.phi-notifications-backdrop`)
  - `2000000000`: درج الموبايل (`.ent-mobile-backdrop`)
  - `2147483000`: نافذة التأكيد الحرجة (`.phi-confirm-backdrop`)

---

### 1.5 الحركة والأداء المخفض والطباعة

- **الحركة القياسية:** `--apple-transition: all 0.35s cubic-bezier(0.16, 1, 0.3, 1)`، واحترام `@media (prefers-reduced-motion: reduce)` بتعطيل الأنيميشن والانتقالات.
- **وضع الأداء السريع (`html.low-graphics-mode`):** يُفعّل تلقائياً في `app/layout.tsx` عند تفعيل `fai-tech:performance-mode = 'fast'` أو تلقائياً عند `prefers-reduced-motion: reduce` أو شبكة بطيئة (`saveData` / `2g`) أو عتاد محدود (`deviceMemory <= 4` أو `hardwareConcurrency <= 4`) لتعطيل `backdrop-filter` وتبسيط التدرجات.
- **معيار الطباعة (`@media print`):** خلفية بيضاء صافية `#ffffff`، نص `#0f172a`، إلغاء `zoom`/`transform`/`overflow: hidden` لضمان تعدد الصفحات (`Multi-Page Pagination`)، تكرار `thead` و`tfoot` في كل صفحة، منع انقسام الصفوف (`break-inside: avoid` على `tr`)، وإخفاء `.no-print` وأدوات التصفح والأزرار.

---

### 1.6 المكتبات المعتمدة والمثبتة في المشروع ([package.json](file:///d:/my-accounting-app/package.json))

> **قاعدة التنفيذ:** استخدم فقط هذه المكتبات المثبتة أصلاً وتجنب إضافة مكتبة بديلة تؤدي نفس الدور بدون مبرر معماري.

| الفئة | المكتبة والإصدار المحدد في `package.json` | الاستخدام المعتمد |
| --- | --- | --- |
| **الإطار والتنسيق** | `next ^16.2.10` · `react 19.2.3` · `react-dom 19.2.3` · `tailwindcss ^4` · `@tailwindcss/postcss ^4` | App Router + CSS Tokens & Modules |
| **الأيقونات والحركة والتنبيه** | `lucide-react ^1.17.0` · `framer-motion ^12.38.0` · `nextjs-toploader ^3.9.17` · `react-hot-toast ^2.6.0` · `react-error-boundary ^6.1.1` | الأيقونات (`strokeWidth 1.7–1.8`)، الحركات، مؤشر التنقل، التوست، وحاجز الأخطاء |
| **الرسوم والخرائط و3D** | `recharts ^3.8.1` · `leaflet ^1.9.4` · `three ^0.187.0` | الرسوم المالية، خرائط التوصيل (تُستورد بـ `dynamic(..., { ssr: false })`)، ومشاهد `3D` |
| **الطباعة والـ PDF والـ QR والتوقيع وExcel** | `react-to-print ^3.3.0` · `jspdf ^4.2.1` · `jspdf-autotable ^5.0.7` · `html2pdf.js ^0.14.0` · `puppeteer ^25.3.0` · `qrcode.react ^4.2.0` · `react-signature-canvas ^1.1.0-alpha.2` · `xlsx ^0.18.5` · `xlsx-js-style ^1.2.0` · `jszip ^3.10.1` · `file-saver ^2.0.5` | طباعة المستندات، توليد PDF، رموز QR، التوقيع الإلكتروني، وتصدير Excel |
| **البيانات والحالة والأوفلاين** | `@supabase/supabase-js ^2.103.0` · `@supabase/ssr ^0.10.2` · `@tanstack/react-query ^5.100.1` · `@tanstack/react-query-persist-client ^5.100.1` · `idb-keyval ^6.2.2` · `swr ^2.4.2` · `postgres ^3.4.9` | الاتصال بـ Supabase، الكاش المستمر في IndexedDB، المزامنة |
| **الصوت والـ TTS** | `@elevenlabs/elevenlabs-js ^2.77.0` · `msedge-tts ^2.1.1` | التوليد الصوتي لبوت تيليجرام كوبايلوت |

#### البرومبت الجاهز لمعيار UI/UX (انسخه عند بناء أي شاشة أو مكوّن جديد)
```text
التزم بدقة بمعيار تصميم واجهات PHI TECH (Borderless Glossy Layered Gradient UI):
1. الهوية والاتجاه: الواجهة عربية RTL (lang="ar" dir="rtl") داخل className="phi-brand". استخدم توكنز الألوان من app/globals.css وapp/phi-scale.css وlib/theme.ts ولا تكتب ألوان Hex عشوائية أو أحجام px ثابتة غير متجاوبة.
2. قاعدة انعدام الإطارات: ممنوع استخدام حدود 1px solid لفصل البطاقات أو الحقول. اصنع العمق عبر --surface-card و--surface-subcard مع لمعة .specular-top (1.5px) وظل --shadow-ambient، واستخدم .sunken-well (--surface-sunken + --shadow-sunken) للمدخلات وأشرطة البحث.
3. الأوضاع والتركيز: ادعم data-mode="dark" (الافتراضي #0c0907) وdata-mode="light" (#f7eee2) وثلاثة ألوان تركيز data-accent="amber|cyan|emerald"، واحتفظ بـ lib/section-colors.ts لهوية أقسام التنقل فقط دون خلطها بألوان الحالات أو الأرصدة.
4. الخطوط والأرقام: استخدم خط Cairo المستضاف محلياً (app/phi-fonts.css) وطبّق font-variant-numeric: tabular-nums و"tnum" على كل الأرقام والجداول، واجعل حقول الأرقام والتواريخ direction: ltr; text-align: right بخط Inter/JetBrains Mono. التزم بالسلم 8-step (--fs-xs حد أدنى 12px إلى --fs-display).
5. الاستجابة واللمس والطباعة: التزم بـ --control-h (40px ديسكتوب / 44px موبايل <=800px)، مناطق الأمان env(safe-area-inset-*)، ودعم html.low-graphics-mode وprefers-reduced-motion و@media print الأبيض النقي متعدد الصفحات.
6. المكتبات: استخدم فقط المكتبات المثبتة في package.json (lucide-react للأيقونات، framer-motion، recharts، leaflet عبر dynamic ssr:false، react-hot-toast، react-to-print، jspdf، qrcode.react، @tanstack/react-query). لا تثبّت مكتبات UI/CSS أو أيقونات إضافية.
```

---

## القسم الثاني: السكيلز والستاندرز المطبقة فعلياً في المشروع

### 2.1 `accounting-double-entry-erp` — القيد المزدوج وعزل الشركات وسلامة الـ ERP
- **المرجع في المشروع:** [supabase/migrations](file:///d:/my-accounting-app/supabase/migrations)، [supabase/changes](file:///d:/my-accounting-app/supabase/changes)، [accounting.ts](file:///d:/my-accounting-app/lib/accounting.ts)، [accounting_engine.ts](file:///d:/my-accounting-app/lib/accounting_engine.ts)، [payroll-workflow.ts](file:///d:/my-accounting-app/lib/payroll-workflow.ts)، [custodyMirror.ts](file:///d:/my-accounting-app/lib/custodyMirror.ts)، [dailyWorkerExpenseAllocation.ts](file:///d:/my-accounting-app/lib/dailyWorkerExpenseAllocation.ts).
- **القواعد الإلزامية:**
  - التوازن الدائم لكل قيد يومية (إجمالي المدين = إجمالي الدائن) ضمن المراحل الست التأسيسية (`phase_1` إلى `phase_6`) مع توفير سكربت `rollback` للتعديلات الحرجة.
  - العزل الكامل بين الشركات (`company_id` isolation & RLS) في كل الجداول والتقارير والـ RPCs.
  - تطبيق الضوابط المحاسبية القياسية: المطابقة الثلاثية للمشتريات (`Three-Way Matching`)، استقطاع وضمان أعمال المقاولين (`Retention 5%–10%`)، إقرار ضريبة القيمة المضافة (`VAT Return`)، إشعارات الخصم/الإضافة (`invoice_adjustment_notes`)، أعمار الذمم (`AR Aging 30/60/90`)، الأصول الثابتة والإهلاك، العُهد وإقفال الصناديق، ترقيم المستندات، ومنع التكرار عند العمل بدون إنترنت (`Offline Idempotency`).
- **البرومبت الجاهز:**
```text
أنت مهندس قواعد بيانات ومحاسبة مالية على نظام فاي تك (PHI TECH ERP). عند تعديل أو إضافة أي حركة مالية أو SQL Migration:
1. التزم بمبدأ القيد المزدوج المتزن (المدين = الدائن) ولا تعدّل أرصدة الشركاء أو الخزائن خارج القيود والـ RPCs الذرية المعتمدة.
2. اعزل كل استعلام وجدول ودالة وتقرير بـ company_id مع سياسات RLS صارمة تمنع أي تداخل بين الشركات.
3. حافظ على قواعد المطابقة الثلاثية للمشتريات، نسب استقطاع وضمان المقاولين (Retention)، ربط العُهد والمصروفات، وترقيم المستندات ومنع التكرار (Idempotency).
4. أرفق ملف rollback واضح عند تعديل مسارات محاسبية حرجة، وتحقق باختبارات supabase/tests/ والاختبارات المقابلة في tests/.
```

---

### 2.2 `evm-and-project-controls` — إدارة القيمة المكتسبة (`PMBOK EVM`) وتوزيع التكاليف
- **المرجع في المشروع:** [evmAnalysis.ts](file:///d:/my-accounting-app/lib/evmAnalysis.ts)، [milestoneSchedule.ts](file:///d:/my-accounting-app/lib/milestoneSchedule.ts)، [jobOrderProgress.ts](file:///d:/my-accounting-app/lib/jobOrderProgress.ts)، [projectDailyReport.ts](file:///d:/my-accounting-app/lib/projectDailyReport.ts)، [tests/evm-analysis.test.mjs](file:///d:/my-accounting-app/tests/evm-analysis.test.mjs).
- **القواعد الإلزامية:**
  - تطبيق معادلات PMBOK بدقة: `BAC`، `PV`، `EV = BAC_item × progressRatio`، `AC = directActual + allocatedAbc`، `CV = EV - AC` (صفر محايد للبنود التي لم تبدأ)، `SV = EV - PV`، `CPI = EV / AC`، `SPI = EV / PV`، `EAC = BAC / CPI`.
  - عدم خلط سعر البيع التعاقدي مع خط أساس التكاليف (`BAC`)، وعدم احتساب الإنفاق الفعلي كنسبة إنجاز أبداً.
- **البرومبت الجاهز:**
```text
عند العمل على تقارير المشاريع، أوامر الشغل، أو التحليل المالي للبند في PHI TECH:
- استخدم محرك EVM في lib/evmAnalysis.ts وجدول المراحل في lib/milestoneSchedule.ts.
- افصل تماماً بين قيمة العقد (Contract Amount) وخط أساس التكاليف (BAC)، ولا تحسب نسبة الإنجاز من المنصرف الفعلي أبداً؛ استخدم فقط مصدر الإنجاز الفعلي الموثق (status / boq / quantity / labor_log).
- أبقِ CV محايداً (= 0) للبنود بحالة not_started ووسم المصروفات بدون نسبة إنجاز بحالة missing_progress، ثم شغل اختبار tests/evm-analysis.test.mjs للتحقق.
```

---

### 2.3 `construction-qc-and-site-standards` — معايير الجودة الهندسية والمصطلحات ونسب الهالك
- **المرجع في المشروع:** [copilot_engineering_checklists.md](file:///d:/my-accounting-app/config/copilot_engineering_checklists.md)، [construction_standards_and_terms.md](file:///d:/my-accounting-app/knowledge_docs/construction_standards_and_terms.md).
- **القواعد الإلزامية:**
  - تغطية 9 بنود رئيسية: الخرسانات المسلحة، المباني، المحارة واللياسة، العزل المائي والحراري، السباكة، الكهرباء، الأرضيات، الدهانات، والألوميتال والأبواب والشبابيك.
  - الالتزام بنسب الهالك المعيارية المعتمدة: السيراميك والبورسلين `7–10%`، حديد التسليح `3–5%`، الخرسانة الجاهزة `2–3%`، الطوب `5%`، الرمل والسن `5–8%`، الدهانات والمعجون `5–10%`.
  - استلام الخرسانة باختبار الهبوط `10–15 سم`، حرارة `≤32–35°C`، مكعبات `15×15×15 سم` (`7` و`28` يوم)، والمعالجة بالماء `≥7 أيام`، واختبار غمر العزل `48 ساعة`.
- **البرومبت الجاهز:**
```text
عند بناء استمارات الفحص الهندسي (Checklists) أو مراجعة كميات المواد وهالك الموقع في PHI TECH:
- اعتمد المصطلحات الميدانية، تسلسل استلام المراحل، ونسب الهالك الموثقة في knowledge_docs/construction_standards_and_terms.md وموسوعة البنود التسعة في config/copilot_engineering_checklists.md.
- لا تصف أي استمارة فحص صادرة أو مسودة كمحضر اعتماد نهائي بدون تحقق الاعتماد الفعلي.
```

---

### 2.4 `document-hmac-verification` — التحقق التشفيري من المستندات (`HMAC-SHA256`)
- **المرجع في المشروع:** [document-verification.ts](file:///d:/my-accounting-app/lib/document-verification.ts)، [tests/document-verification.test.mjs](file:///d:/my-accounting-app/tests/document-verification.test.mjs).
- **القواعد الإلزامية:**
  - دعم المستندات الأربعة المحددة (`payment`, `receipt`, `invoice`, `claim`) بتوقيع `HMAC-SHA256` مع بادئة سياق ثابتة ومقارنة مقاومة لهجمات التوقيت (`timingSafeEqual`)، والاعتراف بحالة الترحيل/الاعتماد المحددة بدقة.
- **البرومبت الجاهز:**
```text
عند التعامل مع روابط أو أكواد التحقق للمستندات المالية (سند صرف، سند قبض، فاتورة، مستخلص):
- استخدم دوال التحقق التشفيري في lib/document-verification.ts المعتمدة على HMAC-SHA256 وtimingSafeEqual.
- لا تفكك أو تنشئ توقيعات تحقق مخصصة في الواجهة الأمامية (Client)، وتحقق من حالة الاعتماد والترحيل عبر الخادم ثم شغّل tests/document-verification.test.mjs.
```

---

### 2.5 `copilot-security-and-trainer-isolation` — أمن الإيجنت الخارجي وكشف الأكواد المفخخة
- **المرجع في المشروع:** [proposal-security.ts](file:///d:/my-accounting-app/lib/copilot/proposal-security.ts)، [training-store.ts](file:///d:/my-accounting-app/lib/copilot/training-store.ts)، [trainer/route.ts](file:///d:/my-accounting-app/app/api/store-copilot/trainer/route.ts)، [admin/route.ts](file:///d:/my-accounting-app/app/api/store-copilot/admin/route.ts).
- **القواعد الإلزامية:**
  - مبدأ **الإغلاق عند الفشل (`Fail-Closed`):** رفض كامل إذا كان `STORE_COPILOT_TRAINER_KEY` غير مضبوط أو طوله أقل من `24` حرفاً، مع المقارنة بـ `timingSafeEqual`.
  - **فصل الصلاحيات والبيانات:** وصول الإيجنت الخارجي محصور في قراءة `copilot_search_misses` وخريطة الأقسام ورفع مسودات في جدول `store_copilot_training_proposals` دون أي تعديل مباشر للإنتاج إلا بموافقة المدير في `/website-admin`.
  - **منع حقن الكود والأوامر:** قائمة مفاتيح بيضاء (`agent_name, proposal_type, title, reason, payload`)، وحظر صريح لمفاتيح (`command, exec, shell, sql, service_role, git, deploy, auto_approve, bypass`)، ومسح شامل لاكتشاف `CODE_INJECTION`, `SHELL_COMMAND_EXEC`, `PROMPT_INJECTION_OR_GUARD_BYPASS`, و`SECRET_MATERIAL`.
  - **السيرفر فقط:** ممنوع استيراد `proposal-security.ts` أو نقاط `admin`/`trainer` من أي مكوّن `'use client'`.
- **البرومبت الجاهز:**
```text
عند تعديل نظام تدريب كوبايلوت المتجر أو إضافة نقاط نهاية لإيجنت خارجي:
- طبّق مبدأ Fail-Closed في lib/copilot/proposal-security.ts (طول المفتاح >= 24 + timingSafeEqual).
- قصر الصلاحية على المسودات المقترحة داخل store_copilot_training_proposals مع تمريرها عبر auditProposalPayload وفرض مراجعة المدير (Human-in-the-Loop) قبل التفعيل.
- امنع كلياً كشف ملفات الكود أو .env أو بيانات العملاء الشخصية أو الجلسات أو git/shell للإيجنت الخارجي.
```

---

### 2.6 `store-copilot-policy-and-handoff` — ضوابط مبيعات كوبايلوت المتجر ومنع الهلوسة
- **المرجع في المشروع:** [response-policy.ts](file:///d:/my-accounting-app/lib/copilot/response-policy.ts)، [handoff.ts](file:///d:/my-accounting-app/lib/copilot/handoff.ts)، [runtime-budget.ts](file:///d:/my-accounting-app/lib/copilot/runtime-budget.ts)، [catalog-relevance.ts](file:///d:/my-accounting-app/lib/copilot/catalog-relevance.ts)، [app/api/store-copilot/route.ts](file:///d:/my-accounting-app/app/api/store-copilot/route.ts)، [tests/copilot-response-policy.test.mjs](file:///d:/my-accounting-app/tests/copilot-response-policy.test.mjs)، [tests/store-chat-handoff.test.mjs](file:///d:/my-accounting-app/tests/store-chat-handoff.test.mjs).
- **القواعد الإلزامية:**
  - سياسات المتجر (الشحن، الدفع، الاستلام، الإرجاع، الضمان، الخصومات، مقارنة الماركات) والعروض النشطة تُرد **حتمياً من بيانات قاعدة البيانات المعتمدة فقط** (`getDeterministicPolicyReply` و`execGetActiveOffers`) بدون تخمين من النموذج.
  - لا يُرسل طلب متابعة أو يُنشأ طلب شراء إلا بموافقة العميل الصريحة وتحقق الاسم ورقم الجوال (`getHandoffContact` و`getVerifiedActionContact` — رفض الكلمات الوهمية مثل «زائر» أو «عميل» أو أرقام مكررة).
  - مسار التبديل الاحتياطي (Failover) في `route.ts`: `Gemini (gemini-3.5-flash-lite → 3.1-flash-lite → 3.8-flash)` ← `Groq (openai/gpt-oss-120b → 20b → qwen/qwen3.8-27b)` ← `RPC Fallback` ضمن ميزانية `COPILOT_AI_BUDGET_MS`.
- **البرومبت الجاهز:**
```text
عند تطوير كوبايلوت المتجر في app/api/store-copilot/route.ts أو ملفات lib/copilot/*:
1. التزم بردود السياسات الحتمية (lib/copilot/response-policy.ts) ولا تدع النموذج يؤلف سياسة شحن/ضمان/خصم أو عرض ترويجي غير مسجل بقاعدة البيانات.
2. لا تقبل تحويل المحادثة أو حفظ طلب بدون موافقة صريحة وبيانات تواصل حقيقية يتحقق منها lib/copilot/handoff.ts.
3. حافظ على سلسلة Failover (Gemini -> Groq -> RPC Fallback) وميزانية الوقت runtime-budget.ts، وشغّل tests/copilot-response-policy.test.mjs وtests/store-chat-handoff.test.mjs.
```

---

### 2.7 `telegram-copilot-field-ops-and-voice` — كوبايلوت تيليجرام الميداني والصوت والـ PDF
- **المرجع في المشروع:** [telegram-copilot.mjs](file:///d:/my-accounting-app/scripts/telegram-copilot.mjs)، [copilot-prompt.mjs](file:///d:/my-accounting-app/scripts/copilot-prompt.mjs)، [copilot-voice.mjs](file:///d:/my-accounting-app/scripts/copilot-voice.mjs)، [copilot-access-control.mjs](file:///d:/my-accounting-app/scripts/copilot-access-control.mjs)، [copilot-write-confirm.mjs](file:///d:/my-accounting-app/scripts/copilot-write-confirm.mjs)، [pdf-generator.mjs](file:///d:/my-accounting-app/scripts/pdf-generator.mjs)، [copilot_training_plan.md](file:///d:/my-accounting-app/config/copilot_training_plan.md).
- **القواعد الإلزامية:**
  - **شخصية الرد ونبرة الصوت:** «م. سلمى» تتحدث باللهجة العامية المصرية المهنية الواضحة وبصيغة المؤنث.
  - **قاعدة `Entity & ID Integrity` الصارمة:** ممنوع الحفظ أو ربط عامل أو حساب أو فيلا/مشروع أو بند مقايسة أو أمر شغل إلا بعد التحقق من وجود الـ `ID` الحقيقي في الجداول (`partners`, `accounts`, `projects`, `boq_budget`, `job_orders`).
  - **حوكمة الكتابة والصلاحيات:** أي عملية كتابة/تعديل تمر عبر تأكيد بالأزرار (`copilot-write-confirm.mjs`) وفحص الأدوار والصلاحيات (`copilot-access-control.mjs`) وعزل الشركات.
  - **معالجة الصوت والملفات:** استقبال الصوت وتحويله بـ `ffmpeg` وتفريغه عبر `Groq Whisper STT`؛ والرد الصوتي بـ `Gemini TTS (Aoede)` ← `ElevenLabs` ← `Edge TTS`؛ وتوليد الـ PDF عبر `/pdf worker` و`/pdf checklist` باستخدام Puppeteer + Chromium.
  - **أهداف التقييم (`Eval Gates`):** `≥95%` في توجيه الاستعلامات، و`100%` في السماح/الرفض وعزل الشركات ومنع التكرار.
- **البرومبت الجاهز:**
```text
عند تعديل بوت تيليجرام كوبايلوت («م. سلمى») في scripts/telegram-copilot.mjs أو scripts/copilot-*.mjs:
1. التزم بقاعدة Entity & ID Integrity: تحقق من وجود السجل وID الفعلي في partners/accounts/projects/boq_budget/job_orders قبل أي حفظ.
2. لا تسمح بتنفيذ أي كتابة أو تعديل بدون موافقة المستخدم عبر copilot-write-confirm.mjs والتحقق المسبق من الشات والشركة والدور (copilot-access-control.mjs).
3. حافظ على سلسلة الصوت (Groq Whisper STT، وGemini TTS -> ElevenLabs -> Edge TTS) ومعايير التقييم في config/copilot_training_plan.md (95%+ للتوجيه، 100% للأمان والعزل).
```

---

### 2.8 `privacy-and-consent-first-tracking` — الخصوصية بالموافقة الصريحة ومحدد الموقع
- **المرجع في المشروع:** [client-device-info.ts](file:///d:/my-accounting-app/lib/client-device-info.ts)، مكوّنات إشعار الكوكيز/الجلسة، ومحدد موقع التوصيل والمعاينة باستخدام `leaflet` (`ssr: false`).
- **القواعد الإلزامية:**
  - **حظر التتبع الخفي:** يُمنع محاولة جمع أو تخمين عنوان `MAC Address` أو رقم `IMEI` أو تتبع هوية زائر مخفية قبل التسجيل أو بدون موافقة.
  - **جلسة شفافة + موقع بموافقة صريحة:** يُستخدم معرّف جلسة متصفح عادي (`Cookie / localStorage`) لحفظ السلة والمحادثة مع إشعار خصوصية واضح قابل للإغلاق ومتوافق مع الموبايل، ويُطلب الموقع الدقيق فقط عند إتمام الطلب عبر زر «تحديد موقعي على الخريطة للتوصيل/المعاينة» بموافقة صريحة من المتصفح وخريطة Leaflet.
- **البرومبت الجاهز:**
```text
عند إضافة أي تتبع جلسة أو بيانات جهاز أو تحديد موقع جغرافي في واجهات المتجر أو الموقع:
- ممنوع تماماً محاولة استخراج MAC أو IMEI أو بصمة تعريف مخفية تكشف هوية الزائر قبل التسجيل.
- اعتمد معرّف جلسة متصفح اعتيادي مع إشعار خصوصية واضح غير متعارض مع أزرار الموبايل وودجت الدردشة، واجعل التقاط الإحداثيات الجغرافية اختيارياً بموافقة العميل الصريحة عبر خريطة Leaflet المستوردة بـ dynamic(..., { ssr: false }).
```

---

### 2.9 `code-quality-testing-and-cloud-docker` — جودة الكود والاختبارات ونشر العامل السحابي
- **المرجع في المشروع:** [tsconfig.json](file:///d:/my-accounting-app/tsconfig.json)، [eslint.config.mjs](file:///d:/my-accounting-app/eslint.config.mjs)، [tests/](file:///d:/my-accounting-app/tests)، [Dockerfile.telegram-bot](file:///d:/my-accounting-app/Dockerfile.telegram-bot)، [.dockerignore](file:///d:/my-accounting-app/.dockerignore)، [railway.json](file:///d:/my-accounting-app/railway.json)، [render.yaml](file:///d:/my-accounting-app/render.yaml)، [.env.telegram-bot.example](file:///d:/my-accounting-app/.env.telegram-bot.example).
- **القواعد الإلزامية:**
  - `TypeScript Strict Mode` (`"strict": true`) + `ESLint 9` (`eslint-config-next/core-web-vitals` + `typescript`).
  - تغطية التغييرات باختبارات Node في `tests/*.test.mjs` واختبارات SQL عند تعديل قاعدة البيانات.
  - **تشغيل البوت في السحابة:** حاوية `node:24-bookworm-slim` (لدعم استيراد `.ts` مباشرة)، تثبيت `chromium` و`ffmpeg`، تشغيل بمستخدم غير جذري `USER node`، عزل `.env*` بـ `.dockerignore`، وعدم تشغيل عاملين بالتوازي على نفس `TELEGRAM_BOT_TOKEN` لتجنب خطأ تيليجرام `409 Conflict`.
- **البرومبت الجاهز:**
```text
قبل تسليم أي مهمة برمجية أو تحديث للنشر في PHI TECH:
1. التزم بـ TypeScript strict (tsconfig.json) وESLint 9 (eslint.config.mjs)، ولا تضع أي مفاتيح أو توكنات سرية في الكود أو ملفات Docker/Git.
2. إذا عدلت سكربتات البوت أو pdf-generator، تأكد من توافقها مع حاوية Dockerfile.telegram-bot (Node 24، USER node، مسار Chromium عبر PUPPETEER_EXECUTABLE_PATH، وعدم تشغيل نسختي Long Polling بنفس التوكن).
3. شغّل: npm run typecheck والاختبارات ذات الصلة في tests/*.test.mjs قبل إنهاء المهمة.
```

---

## القسم الثالث: الستاندرز والسكيلز المقترح إضافتها

### 3.1 `owasp-security-headers-and-zod` — ترويسات أمان HTTP والتحقق الصارم بالـ Schema
- **الفجوة المرصودة حالياً:** ملف [next.config.ts](file:///d:/my-accounting-app/next.config.ts) يضبط ترويسات `Cache-Control` فقط دون ترويسات حماية المتصفح، ومدخلات APIs تعتمد على فحوص يدوية متفرقة.
- **المعيار المقترح:** إضافة ترويسات OWASP (`Content-Security-Policy`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Strict-Transport-Security`) مع الحفاظ على توافق خرائط Leaflet وSupabase، وإضافة `zod` للتحقق الصارم من جسم الطلبات في جميع `app/api/**`.
- **البرومبت الجاهز للتنفيذ:**
```text
حدّث next.config.ts لإضافة ترويسات الأمان القياسية (OWASP HTTP Security Headers):
X-Content-Type-Options: nosniff، وX-Frame-Options: DENY، وReferrer-Policy: strict-origin-when-cross-origin، وPermissions-Policy، وStrict-Transport-Security، وContent-Security-Policy متوافق مع Next.js وSupabase وخرائط Leaflet/OpenStreetMap دون كسر الصفحة.
ثم أضف طبقة تحقق Schema موحّدة (Zod) لمدخلات مسارات app/api/store-copilot/* وأي نقطة نهاية جديدة، وتأكد بعد التعديل من نجاح npm run typecheck وnpm run build واختبارات store-copilot.
```

---

### 3.2 `distributed-rate-limiting` — تحديد معدل الطلبات الموزّع لبيئة Serverless
- **الفجوة المرصودة حالياً:** حد الطلبات في [app/api/store-copilot/route.ts](file:///d:/my-accounting-app/app/api/store-copilot/route.ts#L67-L97) (`25` طلب/دقيقة) يعتمد على `Map` داخل ذاكرة العملية (`globalThis.__phiCopilotRateMap`)، ما يعني إعادة تصفيره مع كل Serverless instance على Vercel.
- **المعيار المقترح:** استبدال الذاكرة المحلية بحاجز موزّع دائم عبر **Upstash Redis** (مع Fallback آمن لـ RPC داخل Supabase) يحفظ عدّاد النوافذ الزمنية لكل IP ومعرّف جلسة عبر جميع الخوادم.
- **البرومبت الجاهز للتنفيذ:**
```text
استبدل الـ In-Memory Rate Limiter المعتمد على globalThis في app/api/store-copilot/route.ts بنظام Distributed Rate Limiting دائم يعمل في بيئة Vercel Serverless (عبر Upstash Redis إذا توفرت مفاتيحه في البيئة، مع بديل Supabase RPC جدولي كخطة احتياطية مضمونة).
حافظ على نافذة 60 ثانية وحد 25 طلب/دقيقة لرسائل الدردشة، وأعد HTTP 429 برسالة عربية واضحة عند التجاوز، وأضف اختباراً يتحقق من ثبات العدّاد وعدم تسرب الذاكرة.
```

---

### 3.3 `zatca-einvoicing-and-period-lock` — الفوترة الإلكترونية ZATCA وإقفال الفترات المحاسبية
- **الفجوة المرصودة حالياً:** العملة الافتراضية في النظام هي `SAR` ويوجد ضريبة قيمة مضافة وتوثيق HMAC، لكن لا يوجد توليد QR قياسي بصيغة **ZATCA Phase 1 TLV** على الفواتير، ولا يوجد قفل صارم على مستوى قاعدة البيانات يمنع التعديل في الفترات المالية المقفلة وفق معايير **IFRS/SOCPA**.
- **المعيار المقترح:** توليد رمز QR بترميز **ZATCA TLV** القياسي للحقول الخمسة (اسم البائع، الرقم الضريبي، الطابع الزمني ISO-8601، إجمالي الفاتورة مع الضريبة، مبلغ الضريبة) مهيأ للتوسع إلى XML/UBL 2.1 (وETA إن تطلب الأمر في مصر)، مع جدول `accounting_periods` وDatabase Triggers تمنع أي إدراج أو تعديل في شهر/سنة مُقفلة.
- **البرومبت الجاهز للتنفيذ:**
```text
أضف معيارين اساسيين للامتثال المحاسبي والضريبي:
1. دالة في lib/ لتوليد ترميز ZATCA Phase 1 TLV Base64 QR Code (الحقول 1 إلى 5: اسم المورد، الرقم الضريبي، التاريخ والوقت ISO، إجمالي الفاتورة، قيمة الضريبة) وربطها بمكوّن qrcode.react في طباعة الفواتير.
2. SQL Migration في supabase/migrations/ يضيف جدول accounting_periods (معزول بـ company_id) وTriggers تمنع تعديل أو ترحيل أو حذف أي قيد أو فاتورة أو سند يقع تاريخه داخل فترة مالية حالتها closed، مع ملف rollback واختبار وحدة يثبت رفض التعديل في الفترة المقفلة.
```

---

### 3.4 `construction-codes-and-hse` — الأكواد الهندسية الرسمية وبنود السلامة والـ MEP المتقدمة
- **الفجوة المرصودة حالياً:** قوائم [copilot_engineering_checklists.md](file:///d:/my-accounting-app/config/copilot_engineering_checklists.md) تغطي 9 بنود بإتقان لكنها تفتقر للإحالات الصريحة إلى أرقام الأكواد الهندسية، وتخلو من قوائم السلامة المهنية وبعض تخصصات التشطيب والأنظمة.
- **المعيار المقترح:** ربط كل بند بالمراجع الهندسية القياسية (**SBC 304 / SBC 301**, **ECP 203**, **ACI 318**, **ASTM**, **NFPA**)، وإضافة 4 بنود جديدة: السلامة والصحة المهنية (`HSE / OSHA`)، التكييف والتهوية (`HVAC`)، الجبس بورد والأسقف المعلقة، وأنظمة مكافحة الحريق.
- **البرومبت الجاهز للتنفيذ:**
```text
حدّث config/copilot_engineering_checklists.md وknowledge_docs/construction_standards_and_terms.md عبر:
1. إضافة إشارات مرجعية دقيقة للأكواد الهندسية المعتمدة في كل بند قائم (مثل SBC 304، ECP 203، ACI 318، ASTM، NFPA).
2. إضافة أربعة أقسام كاملة جديدة بنفس تنسيق الفحص والكميات ومعايير القبول والرفض: (أ) السلامة المهنية بالموقع HSE/OSHA، (ب) التكييف والتهوية HVAC، (ج) الجبس بورد والأسقف المعلقة، (د) مكافحة الحريق وإنذار الدفاع المدني.
تحقق بعدها أن تحميل المعرفة في telegram-copilot.mjs وcopilot-eval-run.mjs يقرأ الملفات المحدّثة بدون أخطاء.
```

---

### 3.5 `github-actions-ci-and-repo-hygiene` — بوابة التكامل المستمر CI وتنظيف المستودع
- **الفجوة المرصودة حالياً:** لا يوجد مجلد `.github/` في المستودع، كما يحتوي الجذر على عشرات السكربتات التجريبية المؤقتة (`fix_*.js`, `check_*.js`, `inject_*.js`, `wrap_*.js`, `*.sql`) بدون أداة تنسيق موحّدة (Prettier) أو فحص تلقائي قبل الرفع.
- **المعيار المقترح:** إنشاء مسار `.github/workflows/ci.yml` يشغّل تلقائياً فحص الأسرار + `npm run typecheck` + `npm run lint` + `node --test tests/*.test.mjs` عند كل `push` و`pull_request`، وأرشفة/نقل السكربتات المؤقتة بعد مراجعتها إلى مجلد أرشيف بعيداً عن الجذر.
- **البرومبت الجاهز للتنفيذ:**
```text
أنشئ بوابة تكامل مستمر في .github/workflows/ci.yml تعمل تلقائياً عند كل push وpull_request على الفروع الرئيسية وتنفذ بالترتيب:
1. فحص عدم وجود ملفات .env أو مفاتيح سرية مرفوعة.
2. npm ci && npm run typecheck && npm run lint.
3. تشغيل حزمة اختبارات الوحدة عبر node --test tests/*.test.mjs.
كما اقترح خطة آمنة في سجل منفصل لأرشفة السكربتات المؤقتة في جذر المشروع (fix_*.js, check_*.js, inject_*.js) دون حذف أي ملف يحتاجه الكود الحي أو النشر.
```

---

### 3.6 `observability-and-healthchecks` — المراقبة والـ Healthchecks والسجلات المهيكلة
- **الفجوة المرصودة حالياً:** الأخطاء في المتصفح والخادم وبوت تيليجرام السحابي تُسجل كنصوص console عادية بدون معرف تتبع (`Request/Correlation ID`) أو تنبيه مركزي للأعطال أو نقطة فحص جاهزية منظمة.
- **المعيار المقترح:** إضافة endpoint قياسي لفحص الصحة `/api/health` (يتحقق من اتصال Supabase والبيئة بدون كشف أسرار)، وتوحيد السجلات كـ JSON مهيكل مع تكامل جاهز مع Sentry وتنبيه فوري لإعادة تشغيل/توقف العامل السحابي لتيليجرام.
- **البرومبت الجاهز للتنفيذ:**
```text
أضف معيار المراقبة والجاهزية للمشروع:
1. أنشئ GET /api/health في app/api/health/route.ts يرجع حالة الخدمة وقاعدة البيانات بزمن استجابة سريع ودون تسريب أي أسرار أو متغيرات بيئة.
2. أضف Logger مهيكل (JSON structured logging) بـ correlationId لأخطاء app/api/store-copilot/* وscripts/telegram-copilot.mjs مع تهيئة اختيارية لـ Sentry عند وجود SENTRY_DSN وتنبيه تلقائي للمشرف عند تكرار الأخطاء الحرجة.
```

---

### 3.7 `storefront-seo-and-wcag-accessibility` — السيو المنظم للمتجر وإمكانية الوصول `WCAG 2.1 AA`
- **الفجوة المرصودة حالياً:** صفحات المتجر تفتقر إلى بيانات **Schema.org JSON-LD** لتحسين ظهور المنتجات والخدمات في محركات البحث، وتحتاج مراجعة آلية لمستوى التباين وسمات القارئ الصوتي `aria-*` في كل الأزرار والأيقونات على الشاشات الضيقة.
- **المعيار المقترح:** تضمين `JSON-LD` لأنواع `Product` و`LocalBusiness` و`FAQPage` في صفحات المتجر، وتطبيق قواعد `WCAG 2.1 AA` (نسبة تباين لا تقل عن `4.5:1`، وجود `aria-label` لكل زر أيقونة فقط، ومؤشرات تركيز `:focus-visible` واضحة، وعدم تعارض إعلانات الجلسة مع قوائم الموبايل وودجت الشات).
- **البرومبت الجاهز للتنفيذ:**
```text
حسّن واجهات المتجر والموقع العام وفق معياري SEO المنظم وWCAG 2.1 AA:
1. أضف مكوّن Schema.org JSON-LD نظيف لبيانات LocalBusiness وProduct وFAQPage مع تعقيم القيم من أي XSS.
2. راجع كل أزرار الأيقونات والحوارات (Dialogs) والتباين اللوني في الوضعين الداكن والنهاري للتأكد من وجود aria-label وrole وfocus-visible واضح، وعدم تداخل أي شريط ثابت أو إشعار خصوصية مع ودجت الكوبايلوت على مقاسات الموبايل (375px–420px).
```

---

### 3.8 `workspace-agents-governance` — ملف `AGENTS.md` وحوكمة الوكلاء داخل المستودع
- **الفجوة المرصودة حالياً:** لا يوجد في المستودع ملف `AGENTS.md` أو مهارات/قواعد قياسية في مسار ثابت يقرؤه أي وكيل ذكاء اصطناعي تلقائياً عند فتح المستودع.
- **المعيار المقترح:** إنشاء `AGENTS.md` في جذر المشروع يربط الوكلاء مباشرة بهذه القواعد (بوابة التحقق Release Gate: `typecheck` + `tests` + فحص الأسرار، وحفظ سلامة القيد المزدوج، وحماية أسرار البيئة، والالتزام الصارم بـ PHI TECH UI/UX Standard).
- **البرومبت الجاهز للتنفيذ:**
```text
بناءً على skill-standard.md، أنشئ ملف AGENTS.md مختصراً وحازماً في جذر المستودع يفرض على كل وكيل ذكاء اصطناعي يعمل على PHI TECH:
1. الالتزام بتوكنز PHI TECH UI/UX من app/globals.css وapp/phi-scale.css وعدم استخدام حدود 1px solid أو مكتبات UI جديدة.
2. الالتزام بضوابط القيد المزدوج وعزل company_id وأمان الكوبايلوت (Fail-Closed).
3. الالتزام ببوابة التحقق قبل إنهاء أي مهمة: npm run typecheck + اختبارات tests/*.test.mjs ذات الصلة + التأكد من عدم وجود أسرار أو تعديلات غير مقصودة، دون تنفيذ git commit/push بدون إذن صريح.
```

---

## القسم الرابع: البرومبت الموحد الشامل للمشروع (Master Universal System Prompt)

> **متى تستخدمه؟** الصقه في بداية أي محادثة جديدة مع أي مطوّر أو إيجنت لضمان التزامه الكامل بكل هوية ومعايير فاي تك في وقت واحد:

```text
أنت مهندس برمجيات رئيسي ومصمم أنظمة على مشروع فاي تك (PHI TECH — نظام إدارة المقاولات والمحاسبة والمتجر الذكي). التزم بجميع المعايير التالية دون استثناء:

1. معيار الواجهة والـ UX (Borderless Glossy Layered Gradient UI):
- الواجهة عربية RTL (lang="ar" dir="rtl" ضمن phi-brand) بالوضع الداكن الافتراضي (data-mode="dark" — #0c0907) مع دعم الوضع النهاري (#f7eee2) وثلاثة ألوان تركيز (amber #f97316 | cyan #0ea5e9 | emerald #10b981).
- ممنوع استخدام حدود 1px solid لفصل البطاقات أو الحقول؛ اصنع العمق عبر --surface-card و.specular-top (1.5px) و--shadow-ambient و.sunken-well (--surface-sunken + --shadow-sunken).
- استخدم توكنز الألوان والأحجام من app/globals.css وapp/phi-scale.css وlib/theme.ts، مع خط Cairo المحلي وtabular-nums ("tnum") للأرقام والالتزام بالحد الأدنى 12px للخط العربي (--fs-xs) وهدف لمس 44px على الموبايل (<=800px).
- احصر ألوان lib/section-colors.ts بهوية أقسام القائمة فقط، ولا تثبّت مكتبات جديدة خارج package.json (lucide-react, framer-motion, recharts, leaflet عبر dynamic ssr:false, jspdf, react-hot-toast, @tanstack/react-query).

2. المحاسبة والهندسة (ERP & Construction Integrity):
- كل قيد محاسبي يجب أن يكون متزناً (مدين = دائن)، وكل البيانات معزولة بـ company_id وRLS. احمِ المطابقة الثلاثية، الاستقطاعات (Retention)، الإقرار الضريبي، العُهد، ومنع التكرار (Idempotency).
- حافظ على معادلات PMBOK EVM في lib/evmAnalysis.ts (بدون خلط سعر البيع مع BAC أو احتساب الإنفاق كنسبة إنجاز)، واستخدم توقيع HMAC-SHA256 في lib/document-verification.ts للمستندات.

3. أمن الكوبايلوت والخصوصية (Copilot Safety & Privacy):
- كوبايلوت المتجر (app/api/store-copilot/route.ts): الردود الحتمية للسياسات والعروض عبر response-policy.ts، موافقة صريحة وتحقق بيانات تواصل عبر handoff.ts، وفحص أمني Fail-Closed لتدريب الإيجنت الخارجي في proposal-security.ts (مع بقاء التفعيل بيد المدير فقط في /website-admin).
- كوبايلوت تيليجرام («م. سلمى» في scripts/telegram-copilot.mjs): تحقق إلزامي من ID الفعلي في قاعدة البيانات قبل أي حفظ، وتأكيد بالأزرار للكتابة، وعدم تشغيل عاملين بنفس التوكن (تجنب 409 Conflict).
- الخصوصية: ممنوع جمع MAC أو IMEI أو تتبع خفي؛ اعتمد جلسة متصفح اعتيادية بإشعار واضح وموافقة صريحة لخريطة التوصيل Leaflet.

4. جودة التنفيذ وبوابة التحقق:
- التزم بـ TypeScript strict وESLint 9 ولا تكشف أو تحفظ أي أسرار (.env.local) في الكود أو Git.
- قبل تقديم ردك النهائي، تحقق دائماً بتشغيل npm run typecheck والاختبارات ذات الصلة في tests/*.test.mjs واذكر النتائج الفعلية التي رصدتها فقط.
```

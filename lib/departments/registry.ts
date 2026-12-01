/**
 * lib/departments/registry.ts
 * السجل الموحّد الحي لإدارات فاي تك، عقود الربط بينها، بلوكرات ما قبل الإطلاق،
 * خارطة التطوير المقترحة، فهرس البرومبتات، ودالة تقييم مهلة الرد (SLA 60 دقيقة).
 * وحدة TypeScript نقية خالية من استيرادات المتصفح أو Node لسهولة الاختبار وإعادة الاستخدام.
 */

export type DepartmentId = 'marketing' | 'design' | 'engineering' | 'roadmap' | 'integration';
export type DepartmentKind = 'operational' | 'backlog' | 'governance';
export type ItemStatus = 'active' | 'in_progress' | 'planned' | 'blocked';

export interface DepartmentSubUnit {
  id: string;
  title: string;
  summary: string;
  status: ItemStatus;
}

export interface DepartmentDef {
  id: DepartmentId;
  code: string;
  name: string;
  kind: DepartmentKind;
  blueprintSections: string;
  ownerRole: string;
  kpis: string[];
  appRoutes: Array<{ label: string; path: string }>;
  docRefs: string[];
  subUnits: DepartmentSubUnit[];
}

export interface DepartmentHandoff {
  id: string;
  title: string;
  fromDepartment: DepartmentId;
  toDepartment: DepartmentId;
  owner: string;
  input: string;
  gateRule: string;
  output: string;
  slaMinutes: number;
  blocking: boolean;
  appRoute: string;
  docRefs: string[];
}

export interface ReleaseBlocker {
  id: string;
  title: string;
  departmentId: DepartmentId;
  severity: 'critical' | 'high' | 'medium';
  defaultStatus: 'open' | 'resolved' | 'needs_env';
  autoCheckKey?: 'siteUrlConfigured' | 'signupEmailRedirectPatched' | 'telegramConfigured' | 'pendingTrainerProposals';
  verificationStep: string;
  docRef: string;
}

export interface RoadmapSkillItem {
  id: string;
  code: string;
  title: string;
  priority: 'critical' | 'high' | 'medium';
  defaultStatus: ItemStatus;
  targetFiles: string[];
  standardSection: string;
  prompt: string;
}

export interface PromptRegistryItem {
  id: string;
  code: string;
  departmentId: DepartmentId;
  title: string;
  whenToUse: string;
  prompt: string;
}

export interface LeadSlaInput {
  id?: string | null;
  refCode?: string | null;
  type?: string | null;
  customerName?: string | null;
  status?: string | null;
  createdAt?: string | null;
}

export interface LeadSlaRecord {
  id: string;
  refCode: string;
  type: string;
  customerName: string;
  status: string;
  createdAt: string;
  ageMinutes: number;
}

export interface LeadSlaSummary {
  slaMinutes: number;
  totalOpen: number;
  withinSla: number;
  breachedCount: number;
  breachedLeads: LeadSlaRecord[];
}

export const DEPARTMENTS: DepartmentDef[] = [
  {
    id: 'marketing',
    code: 'DEPT-MKT',
    name: 'إدارة التسويق والنمو',
    kind: 'operational',
    blueprintSections: 'أقسام 1–8',
    ownerRole: 'مدير التسويق والنمو + المبيعات',
    kpis: [
      'زمن الاستجابة للعميل المحتمل ≤ 60 دقيقة',
      'نسبة تفعيل بكسل التتبع بدون موافقة = 0%',
      'تقرير أداء أسبوعي وإسناد UTM للمبيعات',
    ],
    appRoutes: [
      { label: 'قسم التسويق واستوديو الإنتاج', path: '/website-admin/marketing' },
      { label: 'لوحة المتجر والمحتوى', path: '/website-admin' },
      { label: 'المتجر العام', path: '/store' },
    ],
    docRefs: ['docs/departments-os.md', 'lib/store-order-telegram.ts', 'app/api/website-store/route.ts'],
    subUnits: [
      { id: 'mkt-identity', title: 'الهوية والعلامة', summary: 'اللوجو، الألوان، صفحة فيسبوك والرسالة التسويقية', status: 'active' },
      { id: 'mkt-content', title: 'المحتوى والفيديو', summary: 'ريلز، فيديوهات تعريفية، تصميمات الحملات', status: 'active' },
      { id: 'mkt-ads', title: 'الإعلانات الممولة', summary: 'فيسبوك وإنستجرام، إدارة الميزانية وتتبع UTM', status: 'active' },
      { id: 'mkt-leads', title: 'العملاء المحتملين (Leads)', summary: 'واتساب، كوبايلوت المتجر كـ CRM، متابعة خلال ساعة (SLA 60m)', status: 'active' },
      { id: 'mkt-qc', title: 'الجودة والتقارير', summary: 'تشيك فحص الحملات، تقارير أسبوعية، إدارة المخاطر', status: 'active' },
    ],
  },
  {
    id: 'design',
    code: 'DEPT-UX',
    name: 'التصميم (UI/UX)',
    kind: 'operational',
    blueprintSections: 'قسم 9',
    ownerRole: 'مصمم النظام وتجربة المستخدم',
    kpis: [
      'استخدام حدود 1px solid داخل البطاقات والحقول = 0',
      'الحد الأدنى لأهداف اللمس على الموبايل = 44px',
      'حد أدنى لحجم الخط العربي = 12px مع دعم الطباعة البيضاء',
    ],
    appRoutes: [
      { label: 'بوابة العملاء', path: '/website' },
      { label: 'لوحة القيادة', path: '/Dashboard' },
    ],
    docRefs: ['skill-standard.md', 'app/globals.css', 'app/phi-scale.css', 'lib/theme.ts'],
    subUnits: [
      { id: 'ux-lang', title: 'فلسفة التصميم والهوية', summary: 'Borderless Glossy Layered Gradient UI بدون إطارات صلبة', status: 'active' },
      { id: 'ux-colors', title: 'الألوان والثيمات', summary: 'الوضع الداكن الافتراضي والنهاري + amber/cyan/emerald + ألوان الأقسام الستة', status: 'active' },
      { id: 'ux-type', title: 'الخطوط والمقاييس', summary: 'خط Cairo المستضاف محلياً + tabular-nums + مقياس سلس 8 خطوات', status: 'active' },
      { id: 'ux-layout', title: 'المكونات والمسافات', summary: 'انحناءات 12–28px، آبار الإدخال الغائرة، وتدرج طبقات z-index', status: 'active' },
      { id: 'ux-motion', title: 'الحركة والأداء', summary: 'وضع low-graphics-mode للشبكات البطيئة والعتاد المحدود + الطباعة متعددة الصفحات', status: 'active' },
    ],
  },
  {
    id: 'engineering',
    code: 'DEPT-ENG',
    name: 'الهندسة والسكيلز الشغالة',
    kind: 'operational',
    blueprintSections: 'قسم 10 (9 سكيلز)',
    ownerRole: 'قيادة الهندسة والأنظمة المالية والذكاء الاصطناعي',
    kpis: [
      'نجاح npm run typecheck بدون أخطاء = 100%',
      'تقييم توجيه كوبايلوت ≥ 95% وأمان العزل = 100%',
      'اختلال القيد المزدوج أو التسريب بين الشركات = 0',
    ],
    appRoutes: [
      { label: 'غرفة المشاريع', path: '/projects' },
      { label: 'الرقابة والأخطاء', path: '/audit' },
      { label: 'مستخدمو البوت', path: '/bot-users' },
    ],
    docRefs: ['skill-standard.md', 'lib/evmAnalysis.ts', 'lib/document-verification.ts', 'lib/copilot/proposal-security.ts'],
    subUnits: [
      { id: 'eng-erp', title: 'المحاسبة والـ ERP', summary: 'القيد المزدوج، عزل company_id، المطابقة الثلاثية، الاستقطاعات، الأوفلاين Idempotency', status: 'active' },
      { id: 'eng-evm', title: 'القيمة المكتسبة EVM', summary: 'معادلات PMBOK وتوزيع التكاليف ABC في lib/evmAnalysis.ts', status: 'active' },
      { id: 'eng-qc', title: 'جودة المقاولات', summary: 'موسوعة فحص 9 بنود + نسب الهالك والمصطلحات الميدانية', status: 'active' },
      { id: 'eng-hmac', title: 'توثيق المستندات', summary: 'تحقق تشفيري HMAC-SHA256 ومقارنة timingSafeEqual', status: 'active' },
      { id: 'eng-copilot-sec', title: 'أمن الكوبايلوت', summary: 'عزل الإيجنت الخارجي Fail-Closed وكشف الأكواد المفخخة', status: 'active' },
      { id: 'eng-store-ai', title: 'كوبايلوت المتجر', summary: 'سياسات حتمية، مبيعات، تحويل لمهندس، وتحويل Gemini/Groq/RPC', status: 'active' },
      { id: 'eng-tg-ai', title: 'كوبايلوت تيليجرام', summary: '«م. سلمى» ميداني، صوت (Groq/Gemini/ElevenLabs)، تقارير PDF وجدولة', status: 'active' },
      { id: 'eng-privacy', title: 'الخصوصية', summary: 'جلسة شفافة + محدد موقع Leaflet بموافقة صريحة (منع MAC/IMEI)', status: 'active' },
      { id: 'eng-code', title: 'جودة الكود والنشر', summary: 'TypeScript strict، ESLint 9، اختبارات tests/، حاوية Docker للسحابة', status: 'active' },
    ],
  },
  {
    id: 'roadmap',
    code: 'DEPT-RDM',
    name: 'التطوير المقترح (Backlog)',
    kind: 'backlog',
    blueprintSections: 'قسم 11 (8 مبادرات)',
    ownerRole: 'فريق الهندسة والأمان والجودة',
    kpis: [
      'إغلاق البلوكرات الحرجة للأمان والامتثال الضريبي وفق الأولوية',
      'ترحيل كل مبادرة مكتملة إلى قسم 10 فور التحقق',
    ],
    appRoutes: [
      { label: 'إدارة الإدارات', path: '/departments' },
      { label: 'إقرار ضريبة القيمة المضافة', path: '/vat-return' },
    ],
    docRefs: ['skill-standard.md', 'next.config.ts', 'AGENTS.md'],
    subUnits: [
      { id: 'rdm-owasp', title: 'أمان HTTP وZod', summary: 'ترويسات OWASP في next.config.ts وتحقق Schema صارم', status: 'planned' },
      { id: 'rdm-rate', title: 'تحديد معدل الطلبات', summary: 'Distributed Rate Limiting لبيئة Vercel Serverless', status: 'planned' },
      { id: 'rdm-zatca', title: 'الفوترة الإلكترونية ZATCA', summary: 'TLV QR المرحلة 1 + إقفال الفترات المحاسبية IFRS/SOCPA', status: 'planned' },
      { id: 'rdm-hse', title: 'الأكواد والسلامة HSE', summary: 'أكواد SBC/ECP/ACI/ASTM + بنود HSE وHVAC والجبس والحريق', status: 'planned' },
      { id: 'rdm-ci', title: 'التكامل المستمر CI', summary: 'GitHub Actions للفحص الآلي + تنظيف سكربتات الجذر', status: 'planned' },
      { id: 'rdm-obs', title: 'المراقبة وHealthchecks', summary: 'نقطة /api/health وسجلات JSON مهيكلة وتنبيهات Sentry', status: 'planned' },
      { id: 'rdm-seo', title: 'السيو والوصول WCAG', summary: 'Schema.org JSON-LD للمتجر ومراجعة WCAG 2.1 AA', status: 'planned' },
      { id: 'rdm-agents', title: 'حوكمة الوكلاء', summary: 'ملف AGENTS.md في جذر المستودع لتوجيه جميع الوكلاء', status: 'active' },
    ],
  },
  {
    id: 'integration',
    code: 'DEPT-INT',
    name: 'الربط بين الإدارات والبوابات',
    kind: 'governance',
    blueprintSections: 'قسم 13 (6 عقود ربط)',
    ownerRole: 'مدير النظام والتشغيل (الإدارة العليا)',
    kpis: [
      'نسبة تفعيل بلوكرات الإطلاق الحرجة = 100%',
      'تصفير التناقض بين الادعاءات الإعلانية وأدلة الهندسة',
    ],
    appRoutes: [
      { label: 'مركز الإدارة والتشغيل', path: '/departments' },
      { label: 'إدارة الموقع والمتجر', path: '/website-admin' },
    ],
    docRefs: ['docs/departments-os.md', 'lib/auth-feedback.ts', 'lib/copilot/response-policy.ts'],
    subUnits: [
      { id: 'int-landing', title: 'صفحة الهبوط', summary: 'تُبنى على معيار UI/UX (قسم 9) دون استثناءات', status: 'active' },
      { id: 'int-tracking', title: 'التتبع والخصوصية', summary: 'بكسل الإعلانات يلتزم بمعيار 10.8 وموافقة الزائر', status: 'active' },
      { id: 'int-email', title: 'بلوكر قبل الإطلاق', summary: 'إصلاح رابط تأكيد الإيميل من localhost إلى النطاق العام', status: 'active' },
      { id: 'int-copilot', title: 'كوبايلوت المتجر', summary: 'نقطة استقبال العملاء من الإعلانات ومراقبة SLA ساعة', status: 'active' },
      { id: 'int-prompts', title: 'بلوكا البرومبتات', summary: 'قسم 8 للمحتوى والتسويق + قسم 12 للبرمجة والهندسة', status: 'active' },
      { id: 'int-claims', title: 'الادعاءات الفنية', summary: 'مصدرها أقسام الهندسة والمقاولات بعد مراجعة موثقة', status: 'active' },
    ],
  },
];

export const DEPARTMENT_HANDOFFS: DepartmentHandoff[] = [
  {
    id: 'handoff-landing',
    title: 'صفحة الهبوط والعروض الترويجية',
    fromDepartment: 'marketing',
    toDepartment: 'design',
    owner: 'مسؤول التسويق + مصمم الواجهة',
    input: 'العرض البيعي، النص المختصر، رابط الحملة ومعاملات UTM',
    gateRule: 'تطبيق Borderless Glossy UI، خط Cairo، حجم لمس 44px للموبايل، واختبار التباين وRTL',
    output: 'صفحة/قسم هبوط منشور ومتوافق مع الموبايل',
    slaMinutes: 1440,
    blocking: false,
    appRoute: '/store',
    docRefs: ['skill-standard.md', 'app/globals.css', 'app/phi-scale.css'],
  },
  {
    id: 'handoff-privacy',
    title: 'التتبع وبكسل الإعلانات',
    fromDepartment: 'marketing',
    toDepartment: 'engineering',
    owner: 'مسؤول الإعلانات + مهندس الواجهة',
    input: 'معرّف Meta / TikTok Pixel وأحداث التحويل المطلوبة',
    gateRule: 'الالتزام بمعيار الخصوصية 10.8: عدم تشغيل أي بكسل قبل موافقة الزائر، ومنع تتبع MAC/IMEI',
    output: 'تتبع قانوني وشفاف مربوط بجلسة المتصفح',
    slaMinutes: 60,
    blocking: true,
    appRoute: '/website-admin',
    docRefs: ['lib/client-device-info.ts', 'skill-standard.md'],
  },
  {
    id: 'handoff-email-blocker',
    title: 'بلوكر قبل الإطلاق: رابط تأكيد الإيميل',
    fromDepartment: 'engineering',
    toDepartment: 'marketing',
    owner: 'مهندس البنية التحتية + مدير النظام',
    input: 'متغير NEXT_PUBLIC_SITE_URL وإعدادات Supabase Auth',
    gateRule: 'عدم إرسال أي رابط تفعيل حساب يشير إلى localhost في صفحة التسجيل أو استعادة الجلسة',
    output: 'روابط تفعيل صالحة توجه العميل والموظف إلى النطاق الفعلي',
    slaMinutes: 30,
    blocking: true,
    appRoute: '/signup',
    docRefs: ['lib/auth-feedback.ts', 'app/signup/page.tsx', 'app/login/login_logic.ts'],
  },
  {
    id: 'handoff-store-copilot',
    title: 'كوبايلوت المتجر كـ CRM Intake للعملاء المحتملين',
    fromDepartment: 'marketing',
    toDepartment: 'integration',
    owner: 'فريق المبيعات + كوبايلوت المتجر',
    input: 'زيارات الحملات واستفسارات العملاء من الإعلانات',
    gateRule: 'الردود الحتمية للسياسات والعروض عبر response-policy.ts والتحويل بالموافقة الصريحة via handoff.ts',
    output: 'طلب/استفسار موثق في user_requests + تنبيه تيليجرام + متابعة خلال 60 دقيقة',
    slaMinutes: 60,
    blocking: true,
    appRoute: '/website-admin',
    docRefs: ['app/api/store-copilot/route.ts', 'lib/copilot/response-policy.ts', 'lib/copilot/handoff.ts'],
  },
  {
    id: 'handoff-prompts-split',
    title: 'فصل بلوكي البرومبتات (محتوى ⇄ كود)',
    fromDepartment: 'integration',
    toDepartment: 'marketing',
    owner: 'قائد التشغيل',
    input: 'المهمة المطلوبة (تسويقية أم برمجية)',
    gateRule: 'استخدام برومبتات القسم 8 للتسويق والمحتوى، وبرومبتات skill-standard.md للتصميم والهندسة فقط',
    output: 'تنفيذ منضبط بدون تداخل أدوار أو هلوسة',
    slaMinutes: 15,
    blocking: false,
    appRoute: '/departments',
    docRefs: ['skill-standard.md', 'docs/departments-os.md'],
  },
  {
    id: 'handoff-technical-claims',
    title: 'مراجعة الادعاءات الفنية والكميات قبل النشر',
    fromDepartment: 'marketing',
    toDepartment: 'engineering',
    owner: 'مهندس الجودة والمكتب الفني',
    input: 'مسودة الإعلان، نص الريلز، أو جدول المواصفات والأسعار',
    gateRule: 'مطابقة الأرقام مع دليل المصطلحات ونسب الهالك وموسوعة الفحص والتنفيذ قبل الإعلان',
    output: 'مادة تسويقية معتمدة فنياً ومطابقة لردود كوبايلوت المتجر وتيليجرام',
    slaMinutes: 120,
    blocking: true,
    appRoute: '/website-admin',
    docRefs: ['knowledge_docs/construction_standards_and_terms.md', 'config/copilot_engineering_checklists.md'],
  },
];

export const PRE_LAUNCH_BLOCKERS: ReleaseBlocker[] = [
  {
    id: 'blk-email-localhost',
    title: 'توجيه رابط تأكيد البريد الإلكتروني للنطاق الإنتاجي (منع localhost)',
    departmentId: 'integration',
    severity: 'critical',
    defaultStatus: 'needs_env',
    autoCheckKey: 'signupEmailRedirectPatched',
    verificationStep: 'تأكد من ضبط NEXT_PUBLIC_SITE_URL في Vercel وضبط Site URL وRedirect URLs في Supabase Auth على النطاق الفعلي.',
    docRef: 'lib/auth-feedback.ts',
  },
  {
    id: 'blk-site-url-env',
    title: 'تعريف متغير NEXT_PUBLIC_SITE_URL بنطاق إنتاج غير محلي',
    departmentId: 'engineering',
    severity: 'critical',
    defaultStatus: 'needs_env',
    autoCheckKey: 'siteUrlConfigured',
    verificationStep: 'فحص وجود NEXT_PUBLIC_SITE_URL بقيمة https://... على الخادم لتفادي أي رجوع افتراضي غير مضبوط.',
    docRef: 'app/signup/page.tsx',
  },
  {
    id: 'blk-pixel-privacy',
    title: 'التزام التتبع والبكسل بموافقة الخصوصية الصريحة (معيار 10.8)',
    departmentId: 'marketing',
    severity: 'critical',
    defaultStatus: 'resolved',
    verificationStep: 'تأكيد أن شريط الكوكيز لا يحجب ويدجت الكوبايلوت على الموبايل وعدم وجود أي تتبع لـ MAC أو IMEI.',
    docRef: 'lib/client-device-info.ts',
  },
  {
    id: 'blk-telegram-alerts',
    title: 'جاهزية تنبيهات تيليجرام لطلبات المتجر وتجاوز SLA (60 دقيقة)',
    departmentId: 'integration',
    severity: 'high',
    defaultStatus: 'needs_env',
    autoCheckKey: 'telegramConfigured',
    verificationStep: 'التحقق من ضبط TELEGRAM_BOT_TOKEN وTELEGRAM_CHAT_ID مع تشغيل نسخة Polling واحدة فقط.',
    docRef: 'lib/store-order-telegram.ts',
  },
  {
    id: 'blk-copilot-trainer-queue',
    title: 'مراجعة واعتماد اقتراحات مدرّب الكوبايلوت المعلقة قبل الحملات',
    departmentId: 'marketing',
    severity: 'medium',
    defaultStatus: 'open',
    autoCheckKey: 'pendingTrainerProposals',
    verificationStep: 'فتح /website-admin لمراجعة أو رفض أي مسودة مقترحة وتحديث العروض النشطة.',
    docRef: 'lib/copilot/proposal-security.ts',
  },
];

export const ROADMAP_SKILLS: RoadmapSkillItem[] = [
  {
    id: 'rdm-owasp-zod',
    code: 'owasp-security-headers-and-zod',
    title: 'أمان HTTP (OWASP Headers) + تحقق Zod لـ APIs',
    priority: 'critical',
    defaultStatus: 'planned',
    targetFiles: ['next.config.ts', 'app/api/store-copilot/route.ts'],
    standardSection: 'skill-standard.md#3.1',
    prompt: 'حدّث next.config.ts لإضافة ترويسات الأمان القياسية (OWASP Security Headers: CSP متوافق مع Leaflet وSupabase، X-Frame-Options: DENY، X-Content-Type-Options: nosniff، Referrer-Policy، HSTS)، ثم أضف تحقق Schema صارم بـ Zod في مسارات app/api/.',
  },
  {
    id: 'rdm-rate-limit',
    code: 'distributed-rate-limiting',
    title: 'تحديد معدل الطلبات الموزّع لـ Vercel Serverless',
    priority: 'high',
    defaultStatus: 'planned',
    targetFiles: ['app/api/store-copilot/route.ts'],
    standardSection: 'skill-standard.md#3.2',
    prompt: 'استبدل In-Memory Rate Limiter في app/api/store-copilot/route.ts بنظام موزّع دائم عبر Upstash Redis (مع بديل Supabase RPC جدولي) لحفظ حد 25 طلب/دقيقة عبر جميع Serverless instances وإرجاع HTTP 429 عند التجاوز.',
  },
  {
    id: 'rdm-zatca-period',
    code: 'zatca-einvoicing-and-period-lock',
    title: 'الفوترة الإلكترونية ZATCA TLV QR + إقفال الفترات المحاسبية',
    priority: 'critical',
    defaultStatus: 'planned',
    targetFiles: ['supabase/migrations', 'lib/'],
    standardSection: 'skill-standard.md#3.3',
    prompt: 'أضف دالة توليد رمز QR بترميز ZATCA Phase 1 TLV (الحقول 1–5) لطباعة الفواتير، وأنشئ SQL Migration لجدول accounting_periods مع Triggers تمنع التعديل أو الترحيل في الفترات المغلقة وفق IFRS/SOCPA.',
  },
  {
    id: 'rdm-codes-hse',
    code: 'construction-codes-and-hse',
    title: 'ربط الأكواد الهندسية (SBC/ECP/ACI) + بنود HSE وHVAC',
    priority: 'medium',
    defaultStatus: 'planned',
    targetFiles: ['config/copilot_engineering_checklists.md', 'knowledge_docs/construction_standards_and_terms.md'],
    standardSection: 'skill-standard.md#3.4',
    prompt: 'حدّث config/copilot_engineering_checklists.md لربط البنود التسعة بأكواد SBC 304/301 وECP 203 وACI 318 وASTM وNFPA، وأضف 4 قوائم فحص جديدة: السلامة HSE/OSHA، التكييف HVAC، الجبس بورد، ومكافحة الحريق.',
  },
  {
    id: 'rdm-ci-hygiene',
    code: 'github-actions-ci-and-repo-hygiene',
    title: 'بوابة CI على GitHub Actions + تنظيف سكربتات الجذر',
    priority: 'high',
    defaultStatus: 'planned',
    targetFiles: ['.github/workflows/ci.yml'],
    standardSection: 'skill-standard.md#3.5',
    prompt: 'أنشئ .github/workflows/ci.yml لتشغيل فحص الأسرار وnpm run typecheck وnpm run lint وnode --test tests/*.test.mjs عند كل push وPR، وضع خطة لأرشفة السكربتات المؤقتة في جذر المستودع.',
  },
  {
    id: 'rdm-observability',
    code: 'observability-and-healthchecks',
    title: 'المراقبة ونقطة فحص الجاهزية /api/health والسجلات المهيكلة',
    priority: 'medium',
    defaultStatus: 'planned',
    targetFiles: ['app/api/health/route.ts', 'scripts/telegram-copilot.mjs'],
    standardSection: 'skill-standard.md#3.6',
    prompt: 'أنشئ app/api/health/route.ts لفحص صحة الخادم وSupabase دون كشف أسرار، وأضف JSON structured logging بـ correlationId مع تهيئة اختيارية لـ Sentry عند وجود SENTRY_DSN.',
  },
  {
    id: 'rdm-seo-wcag',
    code: 'storefront-seo-and-wcag-accessibility',
    title: 'السيو المنظم Schema.org JSON-LD وإمكانية الوصول WCAG 2.1 AA',
    priority: 'medium',
    defaultStatus: 'planned',
    targetFiles: ['app/site/', 'app/store/'],
    standardSection: 'skill-standard.md#3.7',
    prompt: 'أضف بيانات Schema.org JSON-LD لأنواع LocalBusiness وProduct وFAQPage في صفحات المتجر، وراجع التباين اللوني وسمات aria-label وfocus-visible وتوافق الموبايل RTL وفق WCAG 2.1 AA.',
  },
  {
    id: 'rdm-agents-md',
    code: 'workspace-agents-governance',
    title: 'حوكمة الوكلاء عبر ملف AGENTS.md في جذر المستودع',
    priority: 'high',
    defaultStatus: 'active',
    targetFiles: ['AGENTS.md'],
    standardSection: 'skill-standard.md#3.8',
    prompt: 'تحديث وصيانة ملف AGENTS.md في جذر المستودع لفرض معايير الواجهة والمحاسبة وأمن الكوبايلوت وبوابة التحقق قبل إنهاء أي مهمة.',
  },
];

export const PROMPT_REGISTRY: PromptRegistryItem[] = [
  {
    id: 'prm-mkt-01',
    code: 'PROMPT-MKT-01',
    departmentId: 'marketing',
    title: 'هوية الإعلان وصياغة صفحة الهبوط والريلز',
    whenToUse: 'عند كتابة إعلان ممول أو سكريبت ريلز أو عرض حملة جديدة للمنصة أو المتجر.',
    prompt: 'اكتب حملة متكاملة لفاي تك (المقاولات والتوريدات — المنصورة، القاهرة، الرياض) بهوية مهنية واضحة: (1) Hook لأول 3 ثوانٍ لريلز يعالج ألم العميل الحقيقي في ضبط التكاليف أو جودة التشطيب، (2) نص إعلان فيسبوك/إنستجرام يتضمن عرضاً محدداً وقابلاً للتحقق، (3) عنوان وCTA لصفحة الهبوط مع بنية UTM واضحة، (4) حصر أي رقم فني أو نسبة هالك أو ضمان للعرض على المراجعة الهندسية قبل النشر.',
  },
  {
    id: 'prm-mkt-02',
    code: 'PROMPT-MKT-02',
    departmentId: 'marketing',
    title: 'مراجعة وتدقيق الادعاءات الفنية قبل النشر',
    whenToUse: 'قبل نشر أي منشور أو فيديو يذكر سماكات خرسانة، نسب هالك، مدد تنفيذ، أو ضمانات.',
    prompt: 'راجع النص التسويقي التالي مقارنة بملفي knowledge_docs/construction_standards_and_terms.md وconfig/copilot_engineering_checklists.md، واستخرج أي رقم أو مواصفة أو وعد ضمان غير مطابق لمعايير التنفيذ أو العروض المعتمدة في المتجر، واقترح صياغة بديلة دقيقة متوافقة مع ردود كوبايلوت المتجر.',
  },
  {
    id: 'prm-mkt-03',
    code: 'PROMPT-MKT-03',
    departmentId: 'marketing',
    title: 'تحليل أسبوعي للـ Leads وإسناد العائد (UTM Attribution)',
    whenToUse: 'في المراجعة الأسبوعية بين التسويق والمبيعات والمحاسبة.',
    prompt: 'حلّل بيانات العملاء المحتملين في الفترة الأسبوعية: عدد الطلبات الجديدة حسب المصدر والحملة، نسبة الالتزام بمتابعة SLA خلال 60 دقيقة، أكثر الاستفسارات التي لم يجد لها كوبايلوت المتجر تطابقاً (copilot_search_misses)، وقائمة الطلبات المحوّلة إلى فواتير أو مشروعات فعلية لترتيب ميزانية الإعلانات.',
  },
  {
    id: 'prm-eng-01',
    code: 'PROMPT-ENG-01',
    departmentId: 'design',
    title: 'معيار تصميم UI/UX — Borderless Glossy RTL',
    whenToUse: 'قبل بناء أو تعديل أي صفحة أو مكوّن في الواجهة.',
    prompt: 'التزم بدقة بمعيار UI/UX في skill-standard.md (القسم الأول): واجهة عربية RTL ضمن .phi-brand، الوضع الداكن #0c0907 والنهاري #f7eee2، ألوان التركيز amber|cyan|emerald، منع حدود 1px solid تماماً، الاعتماد على --surface-card و.specular-top و.sunken-well، خط Cairo مع tabular-nums، لمس موبايل >= 44px، والاكتفاء بالمكتبات المثبتة في package.json فقط.',
  },
  {
    id: 'prm-eng-02',
    code: 'PROMPT-ENG-02',
    departmentId: 'engineering',
    title: 'سلامة القيد المزدوج وعزل الشركات والـ EVM',
    whenToUse: 'عند تعديل أي شاشة مالية أو SQL Migration أو تقرير مشاريع.',
    prompt: 'التزم بـ accounting-double-entry-erp وevm-and-project-controls في skill-standard.md: توازن المدين والدائن، عزل company_id وRLS، الحفاظ على المطابقة الثلاثية والاستقطاعات وIdempotency، وفصل خط أساس التكاليف BAC عن سعر البيع في lib/evmAnalysis.ts مع ملف rollback واختبارات التحقق.',
  },
  {
    id: 'prm-eng-03',
    code: 'PROMPT-ENG-03',
    departmentId: 'engineering',
    title: 'أمن الكوبايلوت، الخصوصية، وحماية التدريب الخارجي',
    whenToUse: 'عند تعديل كوبايلوت المتجر أو تيليجرام أو تتبع الزوار.',
    prompt: 'التزم بضوابط lib/copilot/proposal-security.ts (Fail-Closed)، response-policy.ts (ردود سياسات حتمية من الداتابيز)، handoff.ts (موافقة صريحة وتحقق تواصل)، Entity & ID Integrity في تيليجرام كوبايلوت، ومنع أي جمع لـ MAC أو IMEI مع قصر الموقع الجغرافي على موافقة العميل عبر Leaflet ssr:false.',
  },
  {
    id: 'prm-eng-04',
    code: 'PROMPT-ENG-04',
    departmentId: 'integration',
    title: 'فحص بلوكرات قبل الإطلاق وبوابة الجودة',
    whenToUse: 'قبل أي نشر للإنتاج أو إطلاق حملة إعلانية ممولة.',
    prompt: 'تحقق من جاهزية البلوكرات قبل الإطلاق: (1) استخدام resolvePublicAuthOrigin وNEXT_PUBLIC_SITE_URL لمنع روابط تأكيد البريد على localhost، (2) موافقة الخصوصية قبل البكسل، (3) تشغيل Poller واحد لتيليجرام كوبايلوت لمنع 409 Conflict، (4) نجاح npm run typecheck وnode --test tests/*.test.mjs بدون أسرار مكشوفة.',
  },
  {
    id: 'prm-eng-05',
    code: 'PROMPT-ENG-05',
    departmentId: 'roadmap',
    title: 'البرومبت الموحد الشامل للمشروع (Master Prompt)',
    whenToUse: 'في بداية أي جلسة تطوير جديدة على المشروع.',
    prompt: 'انسخ نص القسم الرابع الكامل من skill-standard.md (Master Universal System Prompt) مع قراءة AGENTS.md وdocs/departments-os.md قبل بدء التنفيذ، والتزم بتشغيل npm run typecheck والاختبارات ذات الصلة قبل التسليم.',
  },
];

export const WEEKLY_SYNC_CHECKLIST = [
  { id: 'wk-sla', label: 'مراجعة الطلبات المفتوحة المتأخرة عن مهلة 60 دقيقة وإرسال تنبيه تيليجرام عند اللزوم' },
  { id: 'wk-misses', label: 'فحص كلمات البحث الفاشلة واقتراحات مدرّب الكوبايلوت المعلقة في /website-admin' },
  { id: 'wk-claims', label: 'مطابقة العروض والمواصفات في الإعلانات الممولة مع الكتالوج وأدلة الهندسة' },
  { id: 'wk-roadmap', label: 'مراجعة تقدم مبادرات قسم 11 (التطوير المقترح) ونقل المنجز إلى قسم 10' },
  { id: 'wk-release', label: 'تشغيل فحوصات الجودة (npm run typecheck + tests/*.test.mjs) والتأكد من خلو السجلات من الأخطاء' },
] as const;

const CLOSED_LEAD_STATUSES = new Set([
  'تم التواصل',
  'تم التنفيذ',
  'مكتمل',
  'مغلق',
  'ملغي',
  'ملغى',
  'تم التأكيد',
  'مؤكد',
  'closed',
  'completed',
  'done',
  'resolved',
  'cancelled',
  'canceled',
  'contacted',
]);

export function isLeadOpenForSla(status?: string | null): boolean {
  const normalized = String(status ?? '').trim().toLowerCase();
  if (!normalized) return true;
  if (CLOSED_LEAD_STATUSES.has(normalized)) return false;
  return true;
}

export function evaluateLeadSla(
  leads: readonly LeadSlaInput[],
  nowMs = Date.now(),
  slaMinutes = 60
): LeadSlaSummary {
  const threshold = Number.isFinite(slaMinutes) && slaMinutes > 0 ? slaMinutes : 60;
  const openRecords: LeadSlaRecord[] = [];

  for (const item of leads) {
    if (!item || !isLeadOpenForSla(item.status)) continue;
    const rawDate = String(item.createdAt || '').trim();
    if (!rawDate) continue;
    const createdMs = Date.parse(rawDate);
    if (!Number.isFinite(createdMs)) continue;

    const ageMinutes = Math.max(0, Math.floor((nowMs - createdMs) / 60_000));
    openRecords.push({
      id: String(item.id || item.refCode || `lead-${openRecords.length + 1}`),
      refCode: String(item.refCode || '—').trim(),
      type: String(item.type || 'store_order').trim(),
      customerName: String(item.customerName || 'عميل المتجر').trim(),
      status: String(item.status || 'جديد').trim() || 'جديد',
      createdAt: rawDate,
      ageMinutes,
    });
  }

  const breachedLeads = openRecords
    .filter((lead) => lead.ageMinutes > threshold)
    .sort((a, b) => b.ageMinutes - a.ageMinutes);

  return {
    slaMinutes: threshold,
    totalOpen: openRecords.length,
    withinSla: openRecords.length - breachedLeads.length,
    breachedCount: breachedLeads.length,
    breachedLeads,
  };
}

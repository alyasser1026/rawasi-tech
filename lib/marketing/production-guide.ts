/**
 * lib/marketing/production-guide.ts
 * المحرك البرمجي النقي للدليل الجامع لمهارات ومعايير إنتاج الصور والفيديو والمونتاج
 * (MEDIA PRODUCTION MASTER — AR v1.0)
 *
 * وحدة TypeScript نقية خالية من استيرادات المتصفح أو Node لسهولة الاختبار وإعادة الاستخدام.
 */

export type SourcePathId = 'A01' | 'A02' | 'A03' | 'A04';
export type OutputTypeId =
  | 'B01' | 'B02' | 'B03' | 'B04' | 'B05' | 'B06'
  | 'B07' | 'B08' | 'B09' | 'B10' | 'B11';
export type SkillId =
  | 'S01' | 'S02' | 'S03' | 'S04' | 'S05' | 'S06' | 'S07'
  | 'S08' | 'S09' | 'S10' | 'S11' | 'S12' | 'S13' | 'S14'
  | 'S15' | 'S16' | 'S17' | 'S18' | 'S19' | 'S20' | 'S21';
export type GateId = 'G00' | 'G01' | 'G02' | 'G03' | 'G04' | 'G05' | 'G06' | 'G07';
export type GateStatus = 'pending' | 'passed' | 'needs_fix' | 'na';

export interface SourcePathDef {
  id: SourcePathId;
  title: string;
  shortTitle: string;
  description: string;
  requiresStartEndByDefault: boolean;
  baseSkills: SkillId[];
  workflowSteps: string[];
}

export interface OutputTypeDef {
  id: OutputTypeId;
  title: string;
  shortTitle: string;
  description: string;
  skills: SkillId[];
  defaultAspectRatio: string;
  defaultDurationSec: number;
}

export interface SkillDef {
  id: SkillId;
  title: string;
  summary: string;
}

export interface GateDef {
  id: GateId;
  title: string;
  description: string;
}

export interface PlatformCapability {
  id: string;
  name: string;
  kind: 'image' | 'video';
  supportsStartEnd: boolean;
  maxDurationSec?: number;
  aspectRatios: string[];
  apiIntegrated: boolean;
  providerKey: string;
  notes: string;
}

export const SOURCE_PATHS: SourcePathDef[] = [
  {
    id: 'A01',
    title: 'A01 — من فكرة إلى صور مولّدة ثم START وEND ثم فيديو',
    shortTitle: 'توليد كامل من فكرة',
    description: 'مسار زوج الفريمات الإلزامي: صورة أساس ← Start Keyframe فعلي ← End Keyframe فعلي ← تحريك ← مونتاج.',
    requiresStartEndByDefault: true,
    baseSkills: ['S01', 'S02', 'S03', 'S04', 'S05', 'S06', 'S08', 'S09', 'S11', 'S19', 'S20'],
    workflowSteps: [
      'S01: تثبيت بطاقة المشروع والأهداف والقيود',
      'S02 + S03: السيناريو وتقطيع المشاهد ومكتبة الهوية (C/P/E/V)',
      'S20: اختيار منصات الصور والفيديو الداعمة لـ Start+End',
      'S04: توليد/استلام الصور المرشحة وتثبيت صورة الأساس',
      'S05: تجهيز Start Keyframe فعلي وفحصه (G02)',
      'S06: تجهيز End Keyframe من نفس البداية والمراجع وفحصه (G03)',
      'S08: إخراج الحركة والتحريك وفق زوج الفريمات (G04)',
      'S09 + S10 + S12/S13: المونتاج والمؤثرات والصوت واللون (G05/G06)',
      'S19: فحص الجودة الـ 16 بنداً والتصدير النهائي (G07)',
    ],
  },
  {
    id: 'A02',
    title: 'A02 — مشروع مبني على صور واقعية موجودة',
    shortTitle: 'صور واقعية (مواقع/منتجات)',
    description: 'حفظ الأصل أولاً، تحديد التغييرات المسموحة، وإمكانية إضافة شخصية/مؤثرات أو تحريك من الصورة الحقيقية.',
    requiresStartEndByDefault: false,
    baseSkills: ['S01', 'S03', 'S07', 'S09', 'S10', 'S11', 'S19', 'S20'],
    workflowSteps: [
      'S01 + S03 + S07: حفظ الصور الأصلية وفصلها عن النسخ المعلّمة',
      'فحص الكادر والمنظور وتحديد المساحة المسموح بتغييرها فقط',
      'S05/S06 + S08 (عند التحريك) أو S09 + S10 (عند عرض الصور والمؤثرات)',
      'تثبيت منظور وظلال أي شخصية مضافة قبل التحريك',
      'S11 + S12/S13 + S19: مطابقة اللون والصوت وفحص الجودة والتسليم',
    ],
  },
  {
    id: 'A03',
    title: 'A03 — فيديو موجود يحتاج مونتاجاً أو مؤثرات',
    shortTitle: 'مونتاج فيديو جاهز',
    description: 'العمل يبدأ من قص ومزامنة الفيديو الأصلي وإضافة تتبع/أسهم/نصوص عربية دون إعادة توليد الفيديو كاملاً.',
    requiresStartEndByDefault: false,
    baseSkills: ['S01', 'S03', 'S09', 'S10', 'S11', 'S19'],
    workflowSteps: [
      'S01 + S03: استلام الفيديو الأصلي وحفظ نسخته الخام',
      'S09: فحص المدة ومعدل الإطارات وتنفيذ القص والمونتاج الأولي (G05)',
      'S10: إضافة الأسهم والتتبع والعزل والنصوص العربية (G06)',
      'S11 + S12/S13: ضبط اللون والصوت حسب الحاجة',
      'S19: فحص الملف النهائي والتصدير (G07)',
    ],
  },
  {
    id: 'A04',
    title: 'A04 — مشروع مختلط (تصوير حقيقي + صور مولّدة + جرافيك)',
    shortTitle: 'مصادر مختلطة',
    description: 'تصنيف كل أصل وتوحيد الكادر واللون والصوت والتمييز الواضح بين الدليل الواقعي والتوضيح المولّد.',
    requiresStartEndByDefault: true,
    baseSkills: ['S01', 'S02', 'S03', 'S04', 'S05', 'S06', 'S07', 'S08', 'S09', 'S10', 'S11', 'S19', 'S20'],
    workflowSteps: [
      'تصنيف كل أصل (تصوير حقيقي / مولّد / جرافيك / صوت)',
      'تشغيل مسار A01/A02/A03 لكل جزء حسب مصدره',
      'توحيد الكادر والتوقيت والهوية قبل الدمج',
      'S09 + S10 + S11: الدمج ومطابقة الإضاءة واللون والصوت',
      'S19: فحص النسخة المدمجة كاملة والتأكد من صدق التمييز بين الواقعي والمولّد',
    ],
  },
];

export const OUTPUT_TYPES: OutputTypeDef[] = [
  { id: 'B01', title: 'B01 — ريل أو فيديو قصير (Reels / TikTok / Shorts)', shortTitle: 'ريل / فيديو قصير', description: 'رسالة واحدة، مدخل سريع، تكوين مقروء على الهاتف وقفلة واضحة.', skills: ['S01', 'S02', 'S14', 'S19'], defaultAspectRatio: '9:16', defaultDurationSec: 30 },
  { id: 'B02', title: 'B02 — فيديو طويل / شرح / وثائقي / مقابلة', shortTitle: 'فيديو طويل / شرح', description: 'فصول واضحة، تدرج معلومات، ومصادر موثقة بدون قالب إعلان مكرر.', skills: ['S02', 'S09', 'S12', 'S13', 'S15', 'S19'], defaultAspectRatio: '16:9', defaultDurationSec: 180 },
  { id: 'B03', title: 'B03 — تسويق وإعلان (Campaign Ad)', shortTitle: 'تسويق وإعلان', description: 'جمهور، عرض موثق، دليل متاح، نداء فعل (CTA)، ونسخ اختبار A/B مع فحص الادعاءات.', skills: ['S16', 'S19'], defaultAspectRatio: '9:16', defaultDurationSec: 30 },
  { id: 'B04', title: 'B04 — فيلر / لقطة ربط / B-roll / Loop', shortTitle: 'فيلر / B-roll', description: 'لقطة ربط أو خلفية متكررة تخدم الوصلة بين مشهدين دون إضافة قصة فرعية.', skills: ['S17', 'S09'], defaultAspectRatio: '9:16', defaultDurationSec: 6 },
  { id: 'B05', title: 'B05 — تريلر أو إعلان تشويقي (Teaser)', shortTitle: 'تريلر تشويقي', description: 'وعد مشاهدة وتصاعد تشويقي بدون حرق النهاية.', skills: ['S02', 'S09', 'S13', 'S17', 'S19'], defaultAspectRatio: '16:9', defaultDurationSec: 45 },
  { id: 'B06', title: 'B06 — مسلسل أو سلسلة حلقات متكررة', shortTitle: 'مسلسل / حلقات', description: 'دليل عالم وشخصيات وخط زمني وسجل استمرارية بين الحلقات (مثل فاي الصغير).', skills: ['S02', 'S03', 'S18', 'S19'], defaultAspectRatio: '9:16', defaultDurationSec: 60 },
  { id: 'B07', title: 'B07 — فيلم قصير أو قصة مستقلة', shortTitle: 'فيلم قصير', description: 'شخصية وهدف وعائق وتحول ونهاية مقصودة دون فرض CTA تسويقي.', skills: ['S02', 'S03', 'S09', 'S11', 'S12', 'S13', 'S19'], defaultAspectRatio: '16:9', defaultDurationSec: 90 },
  { id: 'B08', title: 'B08 — تعليم صنعة أو شرح خطوات عملية', shortTitle: 'تعليم صنعة / خطوات', description: 'أداة، قبضة، تلامس، مسار، ضغط، أثر مادة وإنهاء خطوة بدقة هندسية.', skills: ['S02', 'S03', 'S10', 'S19', 'S21'], defaultAspectRatio: '9:16', defaultDurationSec: 45 },
  { id: 'B09', title: 'B09 — عرض منتج أو خدمة', shortTitle: 'عرض منتج / خدمة', description: 'حفظ شكل وشعار ولون ومواصفات المنتج الفعلية دون اختلاق ميزات.', skills: ['S03', 'S10', 'S11', 'S16', 'S19'], defaultAspectRatio: '9:16', defaultDurationSec: 30 },
  { id: 'B10', title: 'B10 — موشن جرافيك ونصوص ورسوم توضيحية', shortTitle: 'موشن جرافيك', description: 'طبقات نصية عربية سليمة ورسوم بيانية موثقة وحركة تخدم العلاقة.', skills: ['S02', 'S10', 'S11', 'S19'], defaultAspectRatio: '16:9', defaultDurationSec: 45 },
  { id: 'B11', title: 'B11 — إعادة تأطير أو ترجمة أو توطين نسخة', shortTitle: 'تأطير / توطين', description: 'تكييف نسخة قائمة لمقاس أو لغة أو عملة أخرى مع حفظ المعنى.', skills: ['S07', 'S09', 'S10', 'S19', 'S20'], defaultAspectRatio: '9:16', defaultDurationSec: 30 },
];

export const SKILLS_CATALOG: Record<SkillId, SkillDef> = {
  S01: { id: 'S01', title: 'فهم الطلب وتوجيه المشروع', summary: 'تحديد A وB وبطاقة المشروع والقيود.' },
  S02: { id: 'S02', title: 'الفكرة والسيناريو والتقطيع', summary: 'الرسالة، ترتيب المشاهد، وبطاقات اللقطات.' },
  S03: { id: 'S03', title: 'مكتبة الهوية والمراجع والاستمرارية', summary: 'معرفات ثابتة C / P / E / V وعدم خلط النسخ.' },
  S04: { id: 'S04', title: 'توليد الصور / تنظيم صور الأساس', summary: 'برومبت الصورة الأساسية واختيار النسخة.' },
  S05: { id: 'S05', title: 'تجهيز Start Keyframe', summary: 'تثبيت الكادر والهوية والأداة والوضعية الابتدائية.' },
  S06: { id: 'S06', title: 'تجهيز End Keyframe', summary: 'بناء النهاية من نفس البداية والمراجع مع قابلية الوصول.' },
  S07: { id: 'S07', title: 'تجهيز الصور الواقعية', summary: 'حفظ الأصل وتحديد مساحة التغيير والمنظور.' },
  S08: { id: 'S08', title: 'إخراج الحركة والتحريك من الصور', summary: 'فصل فعل الشخصية والكاميرا والمؤثرات.' },
  S09: { id: 'S09', title: 'المونتاج وإدارة النسخ', summary: 'القص والترتيب والتوقيت والانتقالات دون الكتابة فوق الأصل.' },
  S10: { id: 'S10', title: 'المؤثرات والتركيب والنصوص العربية', summary: 'التتبع والحجب والظلال وفحص العربية بصرياً.' },
  S11: { id: 'S11', title: 'الكاميرا والإضاءة واللون', summary: 'توحيد الإضاءة واللون وحركة الكاميرا.' },
  S12: { id: 'S12', title: 'الحوار والتعليق والأداء الصوتي', summary: 'النص واللهجة والصوت والمزامنة.' },
  S13: { id: 'S13', title: 'الموسيقى والمؤثرات والمزج', summary: 'فصل المسارات والمزج ووصلات الموسيقى.' },
  S14: { id: 'S14', title: 'بناء الريل والفيديو القصير', summary: 'مدخل سريع وإيقاع واضح ومقروئية على الهاتف.' },
  S15: { id: 'S15', title: 'بناء الفيديو الطويل', summary: 'فصول وتدرج معلومات وتغطية بصرية.' },
  S16: { id: 'S16', title: 'الرسالة التسويقية والمنتج والقياس', summary: 'الجمهور، العرض، الدليل، الـ CTA، وفحص الادعاءات.' },
  S17: { id: 'S17', title: 'الفيلر والمواد المساندة والتريلر', summary: 'وضع FILLER للربط ووضع TRAILER للتشويق.' },
  S18: { id: 'S18', title: 'المسلسلات واستمرارية العالم والحلقات', summary: 'دليل العالم وسجل الشخصيات والأحداث.' },
  S19: { id: 'S19', title: 'فحص الجودة والتصدير والتسليم', summary: 'فحص الـ 16 بنداً وسجل القبول.' },
  S20: { id: 'S20', title: 'مطابقة الأدوات والمنصات والتكلفة', summary: 'التحقق من قدرات المنصة ودعم Start+End قبل التشغيل.' },
  S21: { id: 'S21', title: 'إخراج الشرح العملي وحركة الصنعة', summary: 'الأداة، القبضة، التلامس، المسار، الضغط، وأثر المادة.' },
};

export const QUALITY_GATES: GateDef[] = [
  { id: 'G00', title: 'موجز قابل للعمل', description: 'الهدف والمصدر والناتج والافتراضات محددة بوضوح.' },
  { id: 'G01', title: 'مراجع صالحة (C/P/E/V)', description: 'الأصول قابلة للفتح والنسخة الحالية للشخصية/المنتج محددة.' },
  { id: 'G02', title: 'Start Keyframe جاهز', description: 'فريم بداية فعلي يثبت الكادر والقبضة والهوية والإضاءة.' },
  { id: 'G03', title: 'End Keyframe متوافق', description: 'فريم نهاية فعلي مرتبط بنفس نسخة البداية وقابل للوصول.' },
  { id: 'G04', title: 'حركة مقبولة زمنياً', description: 'فحص اللقطة كاملة للتلامس والهوية والمادة واليد.' },
  { id: 'G05', title: 'مونتاج أولي متسق', description: 'الترتيب والمدة والقطع والصوت الأساسي مضبوطون.' },
  { id: 'G06', title: 'مؤثرات وصوت ولون ونص عربي', description: 'التتبع والحجب والعربية والمزامنة والمزج مقبولون.' },
  { id: 'G07', title: 'ملف التسليم النهائي', description: 'فتح الملف النهائي كاملاً ومطابقة مواصفات الوجهة.' },
];

export const ACCEPTANCE_ITEMS: Array<{ id: string; label: string }> = [
  { id: 'ac01', label: '01. مطابقة الهدف والنوع والمصدر والمدة المطلوبة' },
  { id: 'ac02', label: '02. ثبات هوية الشخصية والمنتج والملابس والصوت' },
  { id: 'ac03', label: '03. ثبات الأداة والقبضة واليد الحاملة وطريقة استخدامها' },
  { id: 'ac04', label: '04. سلامة المكان والمنظور والفتحات وحجم العناصر' },
  { id: 'ac05', label: '05. تطابق START وEND وقدرة الحركة على الربط بينهما' },
  { id: 'ac06', label: '06. واقعية التلامس والضغط وانتقال الوزن وتطور المادة' },
  { id: 'ac07', label: '07. استمرارية اللقطة والقطع واتجاه الحركة والزمن' },
  { id: 'ac08', label: '08. صحة التتبع والحجب والظلال وثبات المسارات والأسهم' },
  { id: 'ac09', label: '09. سلامة العربية والأرقام والنص الحرفي ووقت القراءة' },
  { id: 'ac10', label: '10. وضوح الكلام ومزامنته وسلامة الصوت من التشويه' },
  { id: 'ac11', label: '11. مطابقة الإضاءة واللون خاصة للمنتج والمادة الواقعية' },
  { id: 'ac12', label: '12. صحة الادعاءات والتمييز بين التوضيح المولّد والدليل الواقعي' },
  { id: 'ac13', label: '13. ثبات الشخصيات والأحداث بين الحلقات في السلسلة' },
  { id: 'ac14', label: '14. ظهور العناصر داخل الكادر ومناطق العرض الفعلية للمنصة' },
  { id: 'ac15', label: '15. فتح الملف النهائي كاملاً وسلامة بدايته ونهايته وصوته' },
  { id: 'ac16', label: '16. تسليم الملفات المطلوبة فعلاً مع وصف دقيق لحالتها' },
];

export const SOCIAL_PLATFORMS = [
  'Instagram Reels',
  'TikTok',
  'YouTube Shorts',
  'YouTube',
  'Facebook',
  'X (Twitter)',
  'LinkedIn',
  'Snapchat',
  'WhatsApp Status',
] as const;

export const IMAGE_PLATFORMS: PlatformCapability[] = [
  {
    id: 'gemini_image',
    name: 'Gemini Image / Nano Banana (مباشر من الاستوديو)',
    kind: 'image',
    supportsStartEnd: true,
    aspectRatios: ['9:16', '16:9', '1:1', '4:5'],
    apiIntegrated: true,
    providerKey: 'GEMINI_API_KEY',
    notes: 'يعمل مباشرة من الاستوديو باستخدام GEMINI_API_KEY ويحفظ النتيجة تلقائياً في ستوريدج تيليجرام.',
  },
  {
    id: 'midjourney',
    name: 'Midjourney v6/v7 (برومبت جاهز + رفع لتيليجرام)',
    kind: 'image',
    supportsStartEnd: false,
    aspectRatios: ['9:16', '16:9', '1:1', '4:5'],
    apiIntegrated: false,
    providerKey: 'EXTERNAL',
    notes: 'يجهز الاستوديو البرومبت الكامل بصيغة T03/T04 لنسخه ثم رفع الصورة الناتجة وحفظها.',
  },
  {
    id: 'flux_pro',
    name: 'Flux Pro / Kontext (برومبت جاهز + رفع لتيليجرام)',
    kind: 'image',
    supportsStartEnd: true,
    aspectRatios: ['9:16', '16:9', '1:1', '4:5'],
    apiIntegrated: false,
    providerKey: 'EXTERNAL',
    notes: 'ممتاز لتعديل فريم النهاية مع الحفاظ على الهوية — انسخ برومبت T04 وارفع النتيجة.',
  },
  {
    id: 'manual_photo',
    name: 'تصوير واقعي / رفع يدوي مباشر',
    kind: 'image',
    supportsStartEnd: true,
    aspectRatios: ['9:16', '16:9', '1:1', '4:5'],
    apiIntegrated: true,
    providerKey: 'TELEGRAM_STORAGE',
    notes: 'لمسار A02 (صور مواقع ومنتجات حقيقية) — تُرفع مباشرة إلى ستوريدج تيليجرام مع حفظ الأصل.',
  },
];

export const VIDEO_PLATFORMS: PlatformCapability[] = [
  {
    id: 'veo_3',
    name: 'Google Veo 3 / Veo 2 (Start + End Keyframe)',
    kind: 'video',
    supportsStartEnd: true,
    maxDurationSec: 8,
    aspectRatios: ['9:16', '16:9'],
    apiIntegrated: false,
    providerKey: 'VEO_API',
    notes: 'يدعم Start/End Frame — يجهز الاستوديو حزمة T05 الكاملة مع روابط الفريمات للتنفيذ والرفع.',
  },
  {
    id: 'kling_2',
    name: 'Kling AI 1.6 / 2.1 (Start + End Keyframe)',
    kind: 'video',
    supportsStartEnd: true,
    maxDurationSec: 10,
    aspectRatios: ['9:16', '16:9', '1:1'],
    apiIntegrated: false,
    providerKey: 'KLING_API',
    notes: 'قوي جداً في ربط Start + End Keyframe وحركة اليد والأدوات — انسخ T05 وارفع المقطع لستوريدج تيليجرام.',
  },
  {
    id: 'runway_gen4',
    name: 'Runway Gen-3 / Gen-4 (Start/End + Motion)',
    kind: 'video',
    supportsStartEnd: true,
    maxDurationSec: 10,
    aspectRatios: ['9:16', '16:9'],
    apiIntegrated: false,
    providerKey: 'RUNWAY_API',
    notes: 'يدعم First/Last Keyframe وتحكم الكاميرا — مناسب للريلز والإعلانات.',
  },
  {
    id: 'higgsfield',
    name: 'Higgsfield Cinema / Motion',
    kind: 'video',
    supportsStartEnd: true,
    maxDurationSec: 10,
    aspectRatios: ['9:16', '16:9'],
    apiIntegrated: false,
    providerKey: 'HIGGSFIELD_API',
    notes: 'ممتاز لحركات الكاميرا السينمائية — راجع دعم فريم النهاية داخل الموديل المختار قبل التشغيل.',
  },
  {
    id: 'sora',
    name: 'OpenAI Sora',
    kind: 'video',
    supportsStartEnd: true,
    maxDurationSec: 20,
    aspectRatios: ['9:16', '16:9', '1:1'],
    apiIntegrated: false,
    providerKey: 'SORA_API',
    notes: 'يدعم Storyboard والفريمات المرجعية — انسخ برومبت T05 وارفع النتيجة.',
  },
  {
    id: 'real_footage',
    name: 'تصوير حقيقي / مونتاج خارجي (A03)',
    kind: 'video',
    supportsStartEnd: false,
    maxDurationSec: 600,
    aspectRatios: ['9:16', '16:9', '1:1'],
    apiIntegrated: true,
    providerKey: 'TELEGRAM_STORAGE',
    notes: 'لمقاطع التصوير الحقيقي أو المونتاج الجاهز — رفع مباشر لتيليجرام (≤20MB) أو رابط أرشيف خارجي.',
  },
];

export interface ComputedProductionPlan {
  sourcePath: SourcePathDef;
  outputTypes: OutputTypeDef[];
  skills: SkillId[];
  applicableGates: GateId[];
  requiresStartEnd: boolean;
  workflowSteps: string[];
  recommendedAspectRatio: string;
}

export function computeProductionPlan(
  sourcePathId: SourcePathId,
  outputTypeIds: OutputTypeId[],
  options: { hasVoiceover?: boolean; hasMusic?: boolean } = {}
): ComputedProductionPlan {
  const sourcePath = SOURCE_PATHS.find((s) => s.id === sourcePathId) || SOURCE_PATHS[0];
  const validOutputs = outputTypeIds
    .map((id) => OUTPUT_TYPES.find((o) => o.id === id))
    .filter((x): x is OutputTypeDef => Boolean(x));
  const effectiveOutputs = validOutputs.length ? validOutputs : [OUTPUT_TYPES[0]];

  const skillSet = new Set<SkillId>(sourcePath.baseSkills);
  for (const out of effectiveOutputs) {
    for (const sk of out.skills) skillSet.add(sk);
  }
  if (options.hasVoiceover) skillSet.add('S12');
  if (options.hasMusic) skillSet.add('S13');

  const skills = Array.from(skillSet).sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));
  const requiresStartEnd = sourcePath.requiresStartEndByDefault;

  const applicableGates: GateId[] = ['G00', 'G01'];
  if (requiresStartEnd || skillSet.has('S05')) applicableGates.push('G02');
  if (requiresStartEnd || skillSet.has('S06')) applicableGates.push('G03');
  if (skillSet.has('S08')) applicableGates.push('G04');
  if (skillSet.has('S09')) applicableGates.push('G05');
  if (skillSet.has('S10') || skillSet.has('S11') || skillSet.has('S12') || skillSet.has('S13')) {
    applicableGates.push('G06');
  }
  applicableGates.push('G07');

  return {
    sourcePath,
    outputTypes: effectiveOutputs,
    skills,
    applicableGates,
    requiresStartEnd,
    workflowSteps: sourcePath.workflowSteps,
    recommendedAspectRatio: effectiveOutputs[0]?.defaultAspectRatio || '9:16',
  };
}

export function isEndKeyframeStale(scene: {
  start_keyframe_url?: string | null;
  end_keyframe_url?: string | null;
  start_version?: number | null;
  end_based_on_start_version?: number | null;
}): boolean {
  if (!scene.end_keyframe_url) return false;
  const sv = Number(scene.start_version || 0);
  const ev = Number(scene.end_based_on_start_version || 0);
  return sv > 0 && sv !== ev;
}

export function getPlatformCapability(kind: 'image' | 'video', id: string): PlatformCapability | null {
  const list = kind === 'image' ? IMAGE_PLATFORMS : VIDEO_PLATFORMS;
  return list.find((p) => p.id === id) || null;
}

export function buildUtmUrl(
  baseUrl: string,
  params: { utm_source?: string; utm_medium?: string; utm_campaign?: string; utm_content?: string }
): string {
  const cleanBase = (baseUrl || 'https://www.phi-tech.org/store').trim();
  try {
    const u = new URL(cleanBase.startsWith('http') ? cleanBase : `https://${cleanBase}`);
    if (params.utm_source?.trim()) u.searchParams.set('utm_source', params.utm_source.trim());
    if (params.utm_medium?.trim()) u.searchParams.set('utm_medium', params.utm_medium.trim());
    if (params.utm_campaign?.trim()) u.searchParams.set('utm_campaign', params.utm_campaign.trim());
    if (params.utm_content?.trim()) u.searchParams.set('utm_content', params.utm_content.trim());
    return u.toString();
  } catch {
    return cleanBase;
  }
}

export interface PromptSceneInput {
  scene_code?: string;
  title?: string;
  goal?: string;
  duration_sec?: number;
  identity_refs?: string[];
  start_state?: string;
  end_state?: string;
  action_craft?: string;
  camera_motion?: string;
  vfx_arabic_text?: string;
  audio_notes?: string;
  keep_constants?: string;
  acceptance_criteria?: string;
  start_version?: number;
}

export interface PromptProjectInput {
  title?: string;
  aspect_ratio?: string;
  source_path?: SourcePathId;
  dialect?: string;
}

export interface PromptIdentityInput {
  asset_code: string;
  name: string;
  kind: string;
  fixed_traits?: string;
}

function formatIdentityBlock(refs: string[] | undefined, assets: PromptIdentityInput[]): string {
  if (!refs?.length) return 'لم تُحدد مراجع هوية بعد';
  return refs
    .map((code) => {
      const found = assets.find((a) => a.asset_code === code);
      return found
        ? `${found.asset_code} (${found.name}${found.fixed_traits ? ` — الثوابت: ${found.fixed_traits}` : ''})`
        : code;
    })
    .join(' | ');
}

/** القالب T03 — برومبت توليد صورة أساس */
export function buildBaseImagePrompt(
  scene: PromptSceneInput,
  project: PromptProjectInput,
  identityAssets: PromptIdentityInput[] = []
): string {
  const ratio = project.aspect_ratio || '9:16';
  const refs = formatIdentityBlock(scene.identity_refs, identityAssets);
  return [
    `كوّن لقطة بنسبة ${ratio} اعتماداً على المراجع الفعلية: [${refs}].`,
    `المشهد: ${scene.scene_code || 'SC01'} — ${scene.title || 'بدون عنوان'} (${scene.goal || 'توضيح الرسالة'}).`,
    `حالة البداية والوضعية والقبضة: ${scene.start_state || 'وضعية ابتدائية واضحة ومتزنة مع قبضة صحيحة للأداة'}.`,
    `الكاميرا والمنظور والإضاءة: ${scene.camera_motion || 'كادر ثابت متزن بإضاءة طبيعية واضحة'}.`,
    scene.vfx_arabic_text ? `مساحة النص والعناصر البصرية التي يجب إبقاؤها ظاهرة: ${scene.vfx_arabic_text}.` : '',
    `الثوابت التي يلزم الحفاظ عليها: ${scene.keep_constants || 'الهوية، الزي، الأداة، المنظور، والبيئة المرجعية'}.`,
    `ملاحظة مسار: تنتج هذه المرحلة صورة أساس، ثم يُجهز منها START وEND حسب الخطة.`,
  ]
    .filter(Boolean)
    .join('\n');
}

/** القالب T04 — تجهيز البداية والنهاية */
export function buildStartEndPrompt(
  scene: PromptSceneInput,
  project: PromptProjectInput,
  identityAssets: PromptIdentityInput[] = []
): string {
  const refs = formatIdentityBlock(scene.identity_refs, identityAssets);
  return [
    `[T04 — زوج الفريمات START → END] (${project.aspect_ratio || '9:16'} | المدة: ${scene.duration_sec || 6} ثانية)`,
    `مراجع الهوية الثابتة: ${refs}`,
    `START (v${Math.max(1, Number(scene.start_version || 1))}): ${scene.start_state || 'الوضع الابتدائي للكادر والأداة والمادة'}.`,
    `END (مبني على نفس START والمراجع): ${scene.end_state || 'الحالة النهائية القابلة للوصول خلال المدة المحددة'}.`,
    `الفعل والتغير المسموح بينهما: ${scene.action_craft || 'تقدم الفعل العملي مع ثبات اليد والقبضة وأثر المادة'}.`,
    `حركة الكاميرا المفسّرة للمنظور: ${scene.camera_motion || 'حركة كاميرا خفيفة ومتصلة'}.`,
    `الثوابت بين البداية والنهاية: ${scene.keep_constants || 'نفس الشخصية والملابس والإضاءة والمكان والأداة'}.`,
  ].join('\n');
}

/** القالب T05 — برومبت الحركة */
export function buildMotionPrompt(
  scene: PromptSceneInput,
  project: PromptProjectInput,
  identityAssets: PromptIdentityInput[] = []
): string {
  const dur = Math.max(2, Number(scene.duration_sec || 6));
  const t1 = Math.round(dur / 3);
  const t2 = Math.round((dur * 2) / 3);
  const refs = formatIdentityBlock(scene.identity_refs, identityAssets);
  return [
    `ابدأ من START (v${Math.max(1, Number(scene.start_version || 1))}) واصل بسلاسة إلى END خلال ${dur} ثوانٍ (${project.aspect_ratio || '9:16'}).`,
    `[0–${t1}ث]: بداية الفعل — ${scene.start_state || 'الوضعية الابتدائية وتلامس الأداة/العنصر'}.`,
    `[${t1}–${t2}ث]: تطور الحركة والصنعة — ${scene.action_craft || 'تنفيذ الفعل بواقعية وتدرج طبيعي للمادة'}.`,
    `[${t2}–${dur}ث]: إنهاء الفعل والوصول للحالة النهائية — ${scene.end_state || 'الاستقرار على كادر النهاية'}.`,
    `الكاميرا: ${scene.camera_motion || 'حركة مستقلة هادئة لا تحجب التفاصيل'}.`,
    `ثوابت الهوية والمكان: ${refs} | ${scene.keep_constants || 'حفظ الهوية والأداة والمنظور'}.`,
    scene.vfx_arabic_text ? `مؤثرات ونصوص تُضاف لاحقاً في المونتاج: ${scene.vfx_arabic_text}.` : '',
    scene.audio_notes ? `الصوت: ${scene.audio_notes}.` : '',
    `شروط القبول: ${scene.acceptance_criteria || 'تلامس واقعي، ثبات الهوية والأداة، والوصول الطبيعي لـ END'}.`,
  ]
    .filter(Boolean)
    .join('\n');
}

/** تصدير حزمة الإنتاج الكاملة (T01 + T02 + T10) بصيغة Markdown */
export function buildProductionPackMarkdown(params: {
  campaignName: string;
  project: {
    title: string;
    goal?: string;
    source_path: SourcePathId;
    output_types: OutputTypeId[];
    active_skills: SkillId[];
    aspect_ratio?: string;
    resolution?: string;
    fps?: number;
    duration_sec?: number;
    target_platforms?: string[];
    image_platform?: string;
    video_platform?: string;
    script_text?: string;
    voiceover_text?: string;
  };
  scenes: Array<
    PromptSceneInput & {
      base_image_url?: string;
      start_keyframe_url?: string;
      end_keyframe_url?: string;
      video_clip_url?: string;
      voiceover_url?: string;
      prompt_base_image?: string;
      prompt_start_end?: string;
      prompt_motion?: string;
    }
  >;
  identityAssets?: PromptIdentityInput[];
}): string {
  const { campaignName, project, scenes, identityAssets = [] } = params;
  const lines: string[] = [
    `# حزمة الإنتاج الكاملة — ${project.title}`,
    `**الحملة:** ${campaignName}`,
    `**المسار:** ${project.source_path} | **الأنواع:** ${(project.output_types || []).join(' + ')}`,
    `**المهارات المفعّلة:** ${(project.active_skills || []).join(', ')}`,
    `**الإعدادات:** ${project.aspect_ratio || '9:16'} | ${project.resolution || '1080x1920'} | ${project.fps || 24}fps | ${project.duration_sec || 30}s`,
    `**المنصات:** ${(project.target_platforms || []).join('، ') || '—'}`,
    `**أداة الصور:** ${project.image_platform || '—'} | **أداة الفيديو:** ${project.video_platform || '—'}`,
    '',
    '## الاسكربت',
    project.script_text || '_لم يُكتب بعد_',
    '',
    '## نص التعليق الصوتي',
    project.voiceover_text || '_غير محدد_',
    '',
    `## بطاقات المشاهد (${scenes.length})`,
  ];

  scenes.forEach((sc, idx) => {
    lines.push(
      '',
      `### ${idx + 1}. ${sc.scene_code || `SC0${idx + 1}`} — ${sc.title || 'مشهد'} (${sc.duration_sec || 6}ث)`,
      `- **الهدف:** ${sc.goal || '—'}`,
      `- **مراجع الهوية:** ${(sc.identity_refs || []).join('، ') || '—'}`,
      `- **البداية:** ${sc.start_state || '—'}`,
      `- **الفعل / الصنعة:** ${sc.action_craft || '—'}`,
      `- **النهاية:** ${sc.end_state || '—'}`,
      `- **الكاميرا:** ${sc.camera_motion || '—'}`,
      `- **المؤثرات / النص العربي:** ${sc.vfx_arabic_text || '—'}`,
      `- **الأصول:** Base=${sc.base_image_url || '—'} | START=${sc.start_keyframe_url || '—'} | END=${sc.end_keyframe_url || '—'} | Video=${sc.video_clip_url || '—'} | Audio=${sc.voiceover_url || '—'}`,
      '',
      '**برومبت الصورة الأساسية (T03):**',
      '```',
      sc.prompt_base_image || buildBaseImagePrompt(sc, project, identityAssets),
      '```',
      '**برومبت الحركة (T05):**',
      '```',
      sc.prompt_motion || buildMotionPrompt(sc, project, identityAssets),
      '```'
    );
  });

  return lines.join('\n');
}

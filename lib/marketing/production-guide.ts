/**
 * lib/marketing/production-guide.ts
 * المحرك البرمجي النقي للدليل الجامع لمهارات ومعايير إنتاج الصور والفيديو والمونتاج
 * (MEDIA PRODUCTION MASTER — AR v1.1)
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
export type BrandProfileId = 'BP-PHI01' | 'CUSTOM';
export type AudienceSegmentId = 'AUD-01' | 'AUD-02' | 'AUD-03' | 'AUD-04';
export type ContentGoalId = 'GOAL-01' | 'GOAL-02' | 'GOAL-03' | 'GOAL-04' | 'GOAL-05';

export interface BrandProfileDef {
  id: BrandProfileId;
  name: string;
  nameEn: string;
  summary: string;
  domains: string[];
  markets: string[];
  palette: {
    primary: string;
    charcoal: string;
    darkSurface: string;
    light: string;
  };
  identityNote: string;
}

export interface AudienceSegmentDef {
  id: AudienceSegmentId;
  title: string;
  potentialNeed: string;
  suitableContent: string;
  recommendedCta: string;
  note: string;
}

export interface ContentGoalDef {
  id: ContentGoalId;
  title: string;
  description: string;
}

export const DEFAULT_COLOR_PALETTE =
  'برتقالي فاي تك #FF6800 | أسود فحمي #1E1E1E | سطح داكن #0D0D0D | أبيض نقي #FFFFFF';

export const PHI_MAN_CANONICAL_SPEC = {
  assetCode: 'C01',
  version: 3,
  nameAr: 'فاي مان — Phi Man v3',
  tagline: 'SECURE SOLUTIONS • DELIVERING TRUST | MORE THAN DELIVERY • A SAFER TOMORROW',
  referenceSheets: [
    'docs/characters/super-phi/01-hero-front.jpg',
    'docs/characters/super-phi/02-hero-front-equipped.jpg',
    'docs/characters/super-phi/03-turnaround-0-45-90-135.jpg',
    'docs/characters/super-phi/04-turnaround-0-45-90-135-equipped.jpg',
    'docs/characters/super-phi/05-poses-engineering-01-06.jpg',
    'docs/characters/super-phi/06-poses-action-mobility-01-06.jpg',
    'docs/characters/super-phi/07-scooter-turnaround-phitech-logo.jpg',
    'docs/characters/super-phi/08-mode4-rage-overdrive.jpg',
    'docs/characters/super-phi/09-superphi-rage-aura.jpg',
    'docs/characters/super-phi/10-poses-combat-action-01-06.jpg',
    'docs/characters/super-phi/11-action-combat-01-08.jpg',
    'docs/characters/super-phi/12-action-rage-vfx-09-16.jpg',
    'docs/characters/super-phi/13-action-weapons-07-14.jpg',
    'docs/characters/super-phi/14-action-unarmed-martial-15-22.jpg',
  ],
  modes: [
    {
      id: 'M1_PRESENTATION',
      nameAr: 'وضع التقديم',
      nameEn: 'Presentation Mode',
      description: 'وش واضح، إضاءة هادية، وحركات إيد طبيعية لشرح خدمات الشركة.',
      sheets: [] as string[],
    },
    {
      id: 'M2_SITE',
      nameAr: 'وضع الموقع',
      nameEn: 'Site & Engineering Mode',
      description: 'أدوات فحص، مخططات، وتجهيزات تتغير حسب المهمة.',
      sheets: [] as string[],
    },
    {
      id: 'M3_HERO',
      nameAr: 'وضع البطل',
      nameEn: 'Hero Mode',
      description: 'إضاءة أقوى ودرع حماية مستوحى من شعار فاي تك، للقطات الإعلانية.',
      sheets: [] as string[],
    },
    {
      id: 'M4_RAGE',
      nameAr: 'وضع الهياج',
      nameEn: 'Rage / Overdrive Mode',
      description: 'الحزمة الكاملة للبدلة القتالية المدرّعة والعباءة البرتقالية والمطرقة ودرع الطاقة والاسكوتر وحركات الأكشن والقتال والهالة النارية المستقلة (الملف بالكامل docs/characters/super-phi/ — 14 لوحة من 01 إلى 14).',
      sheets: [
        'docs/characters/super-phi/01-hero-front.jpg',
        'docs/characters/super-phi/02-hero-front-equipped.jpg',
        'docs/characters/super-phi/03-turnaround-0-45-90-135.jpg',
        'docs/characters/super-phi/04-turnaround-0-45-90-135-equipped.jpg',
        'docs/characters/super-phi/05-poses-engineering-01-06.jpg',
        'docs/characters/super-phi/06-poses-action-mobility-01-06.jpg',
        'docs/characters/super-phi/07-scooter-turnaround-phitech-logo.jpg',
        'docs/characters/super-phi/08-mode4-rage-overdrive.jpg',
        'docs/characters/super-phi/09-superphi-rage-aura.jpg',
        'docs/characters/super-phi/10-poses-combat-action-01-06.jpg',
        'docs/characters/super-phi/11-action-combat-01-08.jpg',
        'docs/characters/super-phi/12-action-rage-vfx-09-16.jpg',
        'docs/characters/super-phi/13-action-weapons-07-14.jpg',
        'docs/characters/super-phi/14-action-unarmed-martial-15-22.jpg',
      ],
    },
  ],
  fixedTraits:
    'Pixar-grade athletic 3D superhero mascot with balanced heroic proportions and clean matte-satin shading; aerodynamic ribbed dark charcoal helmet (#1E1E1E) with glowing orange V-chevron brow crest (#FF6800) and circular side ear-pods with glowing orange rings; smooth dark charcoal face (#141414) with expressive warm amber-brown eyes and friendly subtle glowing orange smile (strictly NO human skin); matte dark charcoal armored suit (#1E1E1E) with layered shoulder pauldrons with orange trim, centered glowing orange Φ chest emblem, clean minimal glowing orange seams on chest/forearms/thighs/shins, armored knee pads, black gloves, and black lace-up safety boots with orange heel/side accents; dark tactical utility belt with orange-rimmed rectangular buckle holding two symmetrical silver masonry trowels with orange handles holstered on both hips; vibrant solid orange superhero cape (#FF6800) draped cleanly behind shoulders.',
  allowedChanges:
    '4 Official Character Modes: (1) Presentation Mode — clear friendly face, calm studio lighting, natural hand gestures for explaining PHI TECH services; (2) Site Mode — inspection tools, blueprints, rugged tablet, spirit level, tool case, and branded PHI TECH scooter varying by task; (3) Hero Mode — stronger commercial lighting with signature Φ war hammer (right hand) and translucent glowing-orange hexagonal crane-truss energy shield (left hand); (4) Rage/Overdrive Mode — intense combat expression, blazing orange energy aura, and maximum-power hammer & shield for climax/high-impact shots.',
} as const;

export const DEFAULT_LIGHTING_STYLE =
  'إضاءة موقع طبيعية متزنة تبرز ملمس المواد والتفاصيل الهندسية بدقة BT.709 بدون تلوين كاذب للمنتج';

export const SCENE_TRANSITIONS: string[] = [
  'قطع مباشر (Hard Cut)',
  'تلاشي ناعم (Crossfade)',
  'ربط حركة (Match Cut)',
  'مسح بحركة الكاميرا/العنصر (Whip/Wipe)',
  'تهدئة ختامية (Fade Out)',
];

export const BRAND_PROFILES: Record<BrandProfileId, BrandProfileDef> = {
  'BP-PHI01': {
    id: 'BP-PHI01',
    name: 'فاي تك للمقاولات والتوريدات',
    nameEn: 'PHI TECH / PhiTech — CONTRACTING & TRADING',
    summary:
      'كيان يجمع أعمال المقاولات والتشطيبات وتوريد مواد البناء، مع المتجر الإلكتروني وحلول المنازل الذكية والأمان والصيانة، ويقدم العلاقة بين جودة شغل الموقع وتوفير المواد واستخدام التقنية ومتابعة العميل.',
    domains: [
      'المقاولات والتشطيبات المتكاملة (دهانات، بلاط، أساسات، عزل)',
      'توريد مواد البناء ومنتجات التشطيب والمتجر الإلكتروني والتوصيل',
      'السمارت هوم والأمان (الأقفال الذكية، كاميرات المراقبة، أجهزة الإنذار)',
      'الصيانة والمتابعة (ترجع شروط الضمان أو السعر أو المدة لمرجعها الفعلي)',
    ],
    markets: ['الرياض', 'المنصورة / الدقهلية', 'القاهرة'],
    palette: {
      primary: '#FF6800',
      charcoal: '#1E1E1E',
      darkSurface: '#0D0D0D',
      light: '#FFFFFF',
    },
    identityNote:
      'فاي مان (C01 v3) وفاي الصغير (C02) معرفات منفصلة لا تُدمج صفاتها تلقائياً، ولا يُعاد تلوين مرجع أحدث دون طلب صريح. مرجع فاي مان المعتمد (C01 v3 — 7 لوحات استوديو في docs/characters/super-phi/): بطل 3D رياضي متوازن النسب بجودة Pixar، بخوذة فحمية انسيابية مضلعة (#1E1E1E) بشريط V برتقالي متوهج (#FF6800) وسماعات جانبية بحلقات مضيئة، ووجه فحمي أملس (#141414) بعيون عسلية دافئة وابتسامة برتقالية ودودة بدون بشرة بشرية، وبدلة درع فحمية مطفية بشعار Φ برتقالي على الصدر وخطوط إضاءة نظيفة، وحزام أدوات يحمل مسطرينَي محارة فضيين بمقبض برتقالي على الجانبين، وعباءة برتقالية، ومعداته التوقيعية (مطرقة Φ الثقيلة + درع الطاقة السداسي بعمودَي الترس + سكوتر فاي تك الرسمي).',
  },
  CUSTOM: {
    id: 'CUSTOM',
    name: 'علامة تجارية أخرى / مخصصة',
    nameEn: 'CUSTOM BRAND PROFILE',
    summary: 'ملف منشأة مخصص يُحدد اسمه وجمهوره وهويته ورسالته وفق بطاقة المشروع الحالية.',
    domains: ['حسب مجال المشروع المحدد في بطاقة T01'],
    markets: ['حسب النطاق الجغرافي الفعلي للمشروع'],
    palette: {
      primary: '#FF6800',
      charcoal: '#1E1E1E',
      darkSurface: '#0D0D0D',
      light: '#FFFFFF',
    },
    identityNote: 'ثبّت مراجع C/P/E/V المرفقة للمشروع الحالي والتزم بالحقائق المعتمدة فقط.',
  },
};

export const AUDIENCE_SEGMENTS: AudienceSegmentDef[] = [
  {
    id: 'AUD-01',
    title: 'AUD-01 — صاحب وحدة أو منزل يحتاج تشطيباً أو تجديداً',
    potentialNeed: 'فهم مراحل الشغل، جودة التنفيذ، ضبط التكلفة، واختيار المواد والتنسيق بينها.',
    suitableContent: 'شرح صنعة، مراحل تنفيذ حقيقية، تفاصيل جودة، وخدمة واضحة مرتبطة باحتياجه.',
    recommendedCta: 'استفسار عن الخدمة أو طلب مناقشة المشروع وفق وسيلة التواصل المتاحة.',
    note: 'شريحة تنظيمية مقترحة للتخطيط التحريري وليست نتائج دراسة سوق.',
  },
  {
    id: 'AUD-02',
    title: 'AUD-02 — مقاول أو مهندس أو فريق تنفيذ يحتاج مواد ومنتجات',
    potentialNeed: 'معلومات منتج دقيقة، وملاءمة المادة للاستخدام، وتوفرها وسعرها وشروط توريدها الفعلية.',
    suitableContent: 'عرض منتج أو طريقة استخدام موثقة أو مقارنة محددة المعايير أو شرح توريد.',
    recommendedCta: 'طلب منتج أو عرض توريد بحسب ما تسمح به بيانات العرض الفعلية.',
    note: 'شريحة تنظيمية مقترحة للتخطيط التحريري وليست نتائج دراسة سوق.',
  },
  {
    id: 'AUD-03',
    title: 'AUD-03 — صاحب منزل أو محل يحتاج حلولاً ذكية أو أنظمة أمان',
    potentialNeed: 'فهم وظيفة القفل أو الكاميرا أو الإنذار، وكيفية استخدام النظام وملاءمته لاحتياجه.',
    suitableContent: 'سيناريو استخدام واضح، وعرض الموديل الفعلي، وشرح ميزة مثبتة دون مبالغة.',
    recommendedCta: 'استفسار عن الحل أو المنتج أو الخدمة المتاحة.',
    note: 'شريحة تنظيمية مقترحة للتخطيط التحريري وليست نتائج دراسة سوق.',
  },
  {
    id: 'AUD-04',
    title: 'AUD-04 — عميل يحتاج صيانة أو متابعة للمكان أو التجهيزات',
    potentialNeed: 'فهم المشكلة والخدمة المطلوبة والخطوة التالية ونطاق المسؤولية.',
    suitableContent: 'شرح مشكلة وحالة موثقة وخدمة محددة، مع فصل العرض التوضيحي عن الحالة الواقعية.',
    recommendedCta: 'تقديم طلب صيانة أو استفسار وفق المسار المتاح.',
    note: 'شريحة تنظيمية مقترحة للتخطيط التحريري وليست نتائج دراسة سوق.',
  },
];

export const CONTENT_GOALS: ContentGoalDef[] = [
  { id: 'GOAL-01', title: 'GOAL-01 — التعريف والوعي', description: 'توضيح من هي المنشأة ومجالاتها وفي أي سوق تستهدف القطعة الجمهور.' },
  { id: 'GOAL-02', title: 'GOAL-02 — بناء الثقة', description: 'إظهار أدوات وعمل ومادة واقعية أو شرح دقيق مع وضوح ما تثبته اللقطة فعلاً.' },
  { id: 'GOAL-03', title: 'GOAL-03 — التعليم وتسهيل القرار', description: 'مساعدة المشاهد على فهم خطوة صنعة أو خاصية منتج أو فرق بين خيارات محددة.' },
  { id: 'GOAL-04', title: 'GOAL-04 — الاستفسار أو الطلب', description: 'توجيه المهتم إلى فعل واضح مرتبط بالخدمة أو المنتج والعرض الفعلي.' },
  { id: 'GOAL-05', title: 'GOAL-05 — المتابعة والصيانة', description: 'توضيح الخدمة المتاحة والخطوة التالية للعميل الذي لديه احتياج قائم.' },
];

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
    id: 'replicate_avatar_lora',
    name: 'Replicate — أفاتار مدرّب (Flux Dev LoRA + Flux 1.1 Pro مباشر)',
    kind: 'image',
    supportsStartEnd: true,
    aspectRatios: ['9:16', '16:9', '1:1', '4:5', '3:4'],
    apiIntegrated: true,
    providerKey: 'REPLICATE_API_TOKEN',
    notes: 'يستخدم موديل LoRA المدرّب للأفاتار مع كلمة التفعيل (Trigger Word) أو Flux 1.1 Pro، ويحفظ في تيليجرام تلقائياً.',
  },
  {
    id: 'replicate_flux_kontext',
    name: 'Replicate — Flux Kontext Pro (توليد END مع تثبيت هوية الأفاتار 100%)',
    kind: 'image',
    supportsStartEnd: true,
    aspectRatios: ['9:16', '16:9', '1:1', '4:5', '3:4'],
    apiIntegrated: true,
    providerKey: 'REPLICATE_API_TOKEN',
    notes: 'يبني فريم النهاية (END) أو تعديل اللقطة مباشرة من فريم البداية (START) مع ثبات تام للوجه والخوذة والمكان.',
  },
  {
    id: 'replicate_flux_pro',
    name: 'Replicate — Flux 1.1 Pro Ultra (جودة سينمائية مباشرة)',
    kind: 'image',
    supportsStartEnd: true,
    aspectRatios: ['9:16', '16:9', '1:1', '4:5'],
    apiIntegrated: true,
    providerKey: 'REPLICATE_API_TOKEN',
    notes: 'توليد صور احترافية مباشرة من Replicate مع دعم صورة مرجع (Image Prompt) والحفظ في تيليجرام.',
  },
  {
    id: 'replicate_flux_schnell',
    name: 'Replicate — Flux Schnell (موفر فائق للتجارب · ~330 صورة بـ $1)',
    kind: 'image',
    supportsStartEnd: true,
    aspectRatios: ['9:16', '16:9', '1:1', '4:5', '3:4'],
    apiIntegrated: true,
    providerKey: 'REPLICATE_API_TOKEN',
    notes: 'أسرع وأرخص موديل صور على Replicate (~0.003$/صورة) — مثالي لاختبار الكادرات والتكوينات قبل الإنتاج النهائي.',
  },
  {
    id: 'replicate_imagen4_fast',
    name: 'Replicate — Google Imagen 4 Fast (جودة عالية بتكلفة منخفضة)',
    kind: 'image',
    supportsStartEnd: true,
    aspectRatios: ['9:16', '16:9', '1:1', '4:3', '3:4'],
    apiIntegrated: true,
    providerKey: 'REPLICATE_API_TOKEN',
    notes: 'توليد سريع وجودة قوية لنصوص وواجهات ومشاهد فاي تك بتكلفة اقتصادية.',
  },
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
    id: 'replicate_kling_2_1',
    name: 'Replicate — Kling v2.1 Pro (1080p 24fps · Start + End مباشر)',
    kind: 'video',
    supportsStartEnd: true,
    maxDurationSec: 10,
    aspectRatios: ['9:16', '16:9', '1:1'],
    apiIntegrated: true,
    providerKey: 'REPLICATE_API_TOKEN',
    notes: 'يحوّل زوج الفريمات START → END مباشرة عبر Replicate إلى فيديو 1080p ويحفظه في تيليجرام.',
  },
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

export function getPlatformCapability(
  kind: 'image' | 'video',
  id: string,
  customPlatforms: PlatformCapability[] = []
): PlatformCapability | null {
  const base = kind === 'image' ? IMAGE_PLATFORMS : VIDEO_PLATFORMS;
  const extra = (customPlatforms || []).filter((p) => p.kind === kind);
  return extra.find((p) => p.id === id) || base.find((p) => p.id === id) || null;
}

export function mergePlatformCatalog(
  kind: 'image' | 'video',
  customPlatforms: PlatformCapability[] = []
): PlatformCapability[] {
  const base = kind === 'image' ? IMAGE_PLATFORMS : VIDEO_PLATFORMS;
  const extra = (customPlatforms || []).filter((p) => p.kind === kind);
  const seen = new Set(base.map((p) => p.id));
  return [...base, ...extra.filter((p) => !seen.has(p.id))];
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

export interface ProjectV11Meta {
  brand_profile_id: BrandProfileId;
  custom_brand_name?: string;
  audience_segment: AudienceSegmentId;
  target_market: string;
  customer_need: string;
  service_product: string;
  primary_goal: ContentGoalId;
  single_message: string;
  evidence_source: string;
  cta_action: string;
  kpi_metric: string;
  color_palette: string;
  lighting_style: string;
  agent_master_prompt: string;
  custom_rules: string;
  custom_platforms: PlatformCapability[];
}

export interface SceneV11Meta {
  splits: Array<{ from_sec: number; to_sec: number; label: string }>;
  color_lighting: string;
  transition_note: string;
  prompt_editing_t06: string;
}

const isObj = (v: unknown): v is Record<string, any> =>
  !!v && typeof v === 'object' && !Array.isArray(v);

export function extractProjectMeta(episodeLog?: unknown): ProjectV11Meta {
  const raw = isObj(episodeLog) ? episodeLog : {};
  const customPlatforms: PlatformCapability[] = Array.isArray(raw.custom_platforms)
    ? raw.custom_platforms
        .filter((p: any) => p && typeof p.id === 'string' && typeof p.name === 'string')
        .map((p: any) => ({
          id: String(p.id),
          name: String(p.name),
          kind: p.kind === 'image' ? 'image' : 'video',
          supportsStartEnd: Boolean(p.supportsStartEnd),
          maxDurationSec: Number(p.maxDurationSec || 10) || 10,
          aspectRatios: Array.isArray(p.aspectRatios) ? p.aspectRatios.map(String) : ['9:16', '16:9'],
          apiIntegrated: Boolean(p.apiIntegrated),
          providerKey: String(p.providerKey || 'EXTERNAL'),
          notes: String(p.notes || 'منصة/موديل مضاف يدوياً'),
        }))
    : [];

  return {
    brand_profile_id: raw.brand_profile_id === 'CUSTOM' ? 'CUSTOM' : 'BP-PHI01',
    custom_brand_name: typeof raw.custom_brand_name === 'string' ? raw.custom_brand_name : '',
    audience_segment: (['AUD-01', 'AUD-02', 'AUD-03', 'AUD-04'].includes(raw.audience_segment)
      ? raw.audience_segment
      : 'AUD-01') as AudienceSegmentId,
    target_market: typeof raw.target_market === 'string' && raw.target_market.trim() ? raw.target_market : 'الرياض',
    customer_need: typeof raw.customer_need === 'string' ? raw.customer_need : '',
    service_product: typeof raw.service_product === 'string' ? raw.service_product : '',
    primary_goal: (['GOAL-01', 'GOAL-02', 'GOAL-03', 'GOAL-04', 'GOAL-05'].includes(raw.primary_goal)
      ? raw.primary_goal
      : 'GOAL-02') as ContentGoalId,
    single_message: typeof raw.single_message === 'string' ? raw.single_message : '',
    evidence_source: typeof raw.evidence_source === 'string' ? raw.evidence_source : '',
    cta_action: typeof raw.cta_action === 'string' ? raw.cta_action : '',
    kpi_metric: typeof raw.kpi_metric === 'string' ? raw.kpi_metric : '',
    color_palette:
      typeof raw.color_palette === 'string' && raw.color_palette.trim()
        ? raw.color_palette
        : DEFAULT_COLOR_PALETTE,
    lighting_style:
      typeof raw.lighting_style === 'string' && raw.lighting_style.trim()
        ? raw.lighting_style
        : DEFAULT_LIGHTING_STYLE,
    agent_master_prompt: typeof raw.agent_master_prompt === 'string' ? raw.agent_master_prompt : '',
    custom_rules: typeof raw.custom_rules === 'string' ? raw.custom_rules : '',
    custom_platforms: customPlatforms,
  };
}

export function mergeProjectMeta(
  existingEpisodeLog: unknown,
  patch: Partial<ProjectV11Meta>
): Record<string, unknown> {
  const base = isObj(existingEpisodeLog) ? { ...existingEpisodeLog } : {};
  const merged = { ...extractProjectMeta(base), ...patch };
  return { ...base, ...merged };
}

export function extractSceneMeta(timingSplits?: unknown): SceneV11Meta {
  if (Array.isArray(timingSplits)) {
    return {
      splits: timingSplits as SceneV11Meta['splits'],
      color_lighting: '',
      transition_note: SCENE_TRANSITIONS[0],
      prompt_editing_t06: '',
    };
  }
  const raw = isObj(timingSplits) ? timingSplits : {};
  return {
    splits: Array.isArray(raw.splits) ? raw.splits : [],
    color_lighting: typeof raw.color_lighting === 'string' ? raw.color_lighting : '',
    transition_note:
      typeof raw.transition_note === 'string' && raw.transition_note.trim()
        ? raw.transition_note
        : SCENE_TRANSITIONS[0],
    prompt_editing_t06: typeof raw.prompt_editing_t06 === 'string' ? raw.prompt_editing_t06 : '',
  };
}

export function mergeSceneMeta(
  existingTimingSplits: unknown,
  patch: Partial<SceneV11Meta>
): Record<string, unknown> {
  const current = extractSceneMeta(existingTimingSplits);
  return {
    ...current,
    ...patch,
  };
}

export function extractHexColors(colorPaletteText?: string): string[] {
  const text = colorPaletteText || DEFAULT_COLOR_PALETTE;
  const matches = text.match(/#(?:[0-9A-Fa-f]{6})/g) || [];
  const unique = Array.from(new Set(matches.map((m) => m.toUpperCase())));
  return unique.length > 0 ? unique : ['#FF6800', '#1E1E1E', '#0D0D0D', '#FFFFFF'];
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
  timing_splits?: unknown;
}

export interface PromptProjectInput {
  code?: string;
  title?: string;
  goal?: string;
  aspect_ratio?: string;
  resolution?: string;
  fps?: number;
  duration_sec?: number;
  source_path?: SourcePathId;
  output_types?: Array<OutputTypeId | string>;
  active_skills?: Array<SkillId | string>;
  target_platforms?: string[];
  image_platform?: string;
  video_platform?: string;
  dialect?: string;
  has_voiceover?: boolean;
  has_music?: boolean;
  episode_log?: unknown;
}

export interface PromptIdentityInput {
  asset_code: string;
  name: string;
  kind: string;
  fixed_traits?: string;
  allowed_changes?: string;
  media_url?: string;
  external_url?: string;
}

export interface ReplicateAvatarSpec {
  owner: string;
  model: string;
  slug: string;
  version: string;
  triggerWord: string;
  loraScale: number;
  trainingId: string;
  status: string;
}

export function formatReplicateAvatarUrl(spec: {
  owner: string;
  model: string;
  version?: string;
  triggerWord: string;
  loraScale?: number;
  trainingId?: string;
  status?: string;
}): string {
  const owner = String(spec.owner || 'phitech').trim();
  const model = String(spec.model || '').trim();
  if (!owner || !model) return '';
  const qs = new URLSearchParams();
  if (spec.version?.trim()) qs.set('version', spec.version.trim());
  if (spec.triggerWord?.trim()) qs.set('trigger', spec.triggerWord.trim());
  qs.set('scale', String(Number(spec.loraScale || 0.95) || 0.95));
  if (spec.trainingId?.trim()) qs.set('training', spec.trainingId.trim());
  if (spec.status?.trim()) qs.set('status', spec.status.trim());
  return `https://replicate.com/${encodeURIComponent(owner)}/${encodeURIComponent(model)}#${qs.toString()}`;
}

export function parseReplicateAvatarUrl(url?: string | null): ReplicateAvatarSpec | null {
  const clean = String(url || '').trim();
  if (!clean) return null;
  try {
    const u = new URL(clean);
    if (!u.hostname.endsWith('replicate.com')) return null;
    const parts = u.pathname.replace(/^\/+|\/+$/g, '').split('/');
    if (parts.length < 2) return null;
    const owner = decodeURIComponent(parts[0]);
    const model = decodeURIComponent(parts[1]);
    const rawParams = u.hash ? u.hash.slice(1) : u.search.slice(1);
    const params = new URLSearchParams(rawParams);
    const version = (params.get('version') || '').trim();
    const triggerWord = (params.get('trigger') || '').trim();
    const loraScale = Math.max(0.1, Math.min(1.5, Number(params.get('scale') || 0.95) || 0.95));
    const trainingId = (params.get('training') || '').trim();
    const status = (params.get('status') || (version ? 'succeeded' : 'pending')).trim();
    return {
      owner,
      model,
      slug: `${owner}/${model}`,
      version,
      triggerWord,
      loraScale,
      trainingId,
      status,
    };
  } catch {
    return null;
  }
}

function collectTriggerWords(refs: string[] | undefined, assets: PromptIdentityInput[]): string[] {
  const triggers: string[] = [];
  const check = (a: PromptIdentityInput) => {
    const spec = parseReplicateAvatarUrl(a.external_url);
    if (spec?.triggerWord && !triggers.includes(spec.triggerWord)) {
      triggers.push(spec.triggerWord);
    }
  };
  if (refs?.length) {
    for (const code of refs) {
      const found = assets.find((a) => a.asset_code === code);
      if (found) check(found);
    }
  }
  return triggers;
}

function formatIdentityBlock(refs: string[] | undefined, assets: PromptIdentityInput[]): string {
  if (!refs?.length) return 'لم تُحدد مراجع هوية بعد';
  return refs
    .map((code) => {
      const found = assets.find((a) => a.asset_code === code);
      if (!found) return code;
      const rep = parseReplicateAvatarUrl(found.external_url);
      const repNote = rep?.triggerWord ? ` — Trigger: ${rep.triggerWord}` : '';
      return `${found.asset_code} (${found.name}${found.fixed_traits ? ` — الثوابت: ${found.fixed_traits}` : ''}${repNote})`;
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
  const triggers = collectTriggerWords(scene.identity_refs, identityAssets);
  const pMeta = extractProjectMeta(project.episode_log);
  const sMeta = extractSceneMeta(scene.timing_splits);
  const colorLighting = sMeta.color_lighting || `${pMeta.color_palette} | ${pMeta.lighting_style}`;
  return [
    triggers.length ? `Trigger: ${triggers.join(', ')}` : '',
    `[T03 — صورة الأساس | ${pMeta.brand_profile_id}] كوّن لقطة بنسبة ${ratio} اعتماداً على المراجع الفعلية: [${refs}].`,
    `المشهد: ${scene.scene_code || 'SC01'} — ${scene.title || 'بدون عنوان'} (${scene.goal || 'توضيح الرسالة'}).`,
    `حالة البداية والوضعية والقبضة: ${scene.start_state || 'وضعية ابتدائية واضحة ومتزنة مع قبضة صحيحة للأداة'}.`,
    `الكاميرا والمنظور: ${scene.camera_motion || 'كادر ثابت متزن بإضاءة طبيعية واضحة'}.`,
    `الألوان والإضاءة (S11): ${colorLighting}.`,
    scene.vfx_arabic_text ? `مساحة النص والعناصر البصرية التي يجب إبقاؤها ظاهرة: ${scene.vfx_arabic_text}.` : '',
    `الثوابت التي يلزم الحفاظ عليها: ${scene.keep_constants || 'الهوية، الزي، الأداة، المنظور، والبيئة المرجعية'}.`,
    pMeta.custom_rules ? `قواعد مستحدثة ملزمة: ${pMeta.custom_rules}.` : '',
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
  const triggers = collectTriggerWords(scene.identity_refs, identityAssets);
  const pMeta = extractProjectMeta(project.episode_log);
  const sMeta = extractSceneMeta(scene.timing_splits);
  return [
    triggers.length ? `Trigger: ${triggers.join(', ')}` : '',
    `[T04 — زوج الفريمات START → END] (${project.aspect_ratio || '9:16'} | المدة: ${scene.duration_sec || 6} ثانية)`,
    `مراجع الهوية الثابتة: ${refs}`,
    `START (v${Math.max(1, Number(scene.start_version || 1))}): ${scene.start_state || 'الوضع الابتدائي للكادر والأداة والمادة'}.`,
    `END (مبني على نفس START والمراجع): ${scene.end_state || 'الحالة النهائية القابلة للوصول خلال المدة المحددة'}.`,
    `الفعل والتغير المسموح بينهما (S21): ${scene.action_craft || 'تقدم الفعل العملي مع ثبات اليد والقبضة وأثر المادة'}.`,
    `الكاميرا والألوان والإضاءة: ${scene.camera_motion || 'حركة كاميرا خفيفة ومتصلة'} | ${sMeta.color_lighting || pMeta.lighting_style}.`,
    `الثوابت بين البداية والنهاية: ${scene.keep_constants || 'نفس الشخصية والملابس والإضاءة والمكان والأداة'}.`,
    `تنبيه استمرارية: لا تُغلق الحالة النهائية بتحول مستحيل خلال المدة أو تغيّر عشوائي للون/الهوية.`,
  ]
    .filter(Boolean)
    .join('\n');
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
  const pMeta = extractProjectMeta(project.episode_log);
  const sMeta = extractSceneMeta(scene.timing_splits);
  return [
    `ابدأ من START (v${Math.max(1, Number(scene.start_version || 1))}) واصل بسلاسة إلى END خلال ${dur} ثوانٍ (${project.aspect_ratio || '9:16'}).`,
    `[0–${t1}ث]: بداية الفعل — ${scene.start_state || 'الوضعية الابتدائية وتلامس الأداة/العنصر'}.`,
    `[${t1}–${t2}ث]: تطور الحركة والصنعة — ${scene.action_craft || 'تنفيذ الفعل بواقعية وتدرج طبيعي للمادة'}.`,
    `[${t2}–${dur}ث]: إنهاء الفعل والوصول للحالة النهائية — ${scene.end_state || 'الاستقرار على كادر النهاية'}.`,
    `الكاميرا: ${scene.camera_motion || 'حركة مستقلة هادئة لا تحجب التفاصيل'}.`,
    `الإضاءة واللون: ${sMeta.color_lighting || `${pMeta.color_palette} · ${pMeta.lighting_style}`}.`,
    `الانتقال المقترح لنهاية اللقطة: ${sMeta.transition_note || SCENE_TRANSITIONS[0]}.`,
    `ثوابت الهوية والمكان: ${refs} | ${scene.keep_constants || 'حفظ الهوية والأداة والمنظور'}.`,
    scene.vfx_arabic_text ? `مؤثرات ونصوص تُضاف لاحقاً في المونتاج: ${scene.vfx_arabic_text}.` : '',
    scene.audio_notes ? `الصوت: ${scene.audio_notes}.` : '',
    `شروط القبول: ${scene.acceptance_criteria || 'تلامس واقعي، ثبات الهوية والأداة، والوصول الطبيعي لـ END'}.`,
  ]
    .filter(Boolean)
    .join('\n');
}

/** القالب T06 — برومبت المونتاج والمؤثرات والتتبع والنصوص العربية (S09 + S10 + S11) */
export function buildEditingVfxPrompt(
  scene: PromptSceneInput,
  project: PromptProjectInput,
  identityAssets: PromptIdentityInput[] = []
): string {
  const pMeta = extractProjectMeta(project.episode_log);
  const sMeta = extractSceneMeta(scene.timing_splits);
  const dur = Math.max(2, Number(scene.duration_sec || 6));
  const refs = formatIdentityBlock(scene.identity_refs, identityAssets);
  return [
    `[T06 — مونتاج ومؤثرات عربية | ${scene.scene_code || 'SC01'}] (${project.aspect_ratio || '9:16'} | ${project.fps || 24}fps | المدة: ${dur}ث)`,
    `النطاق والربط: قص متسق مع ${sMeta.transition_note || SCENE_TRANSITIONS[0]} دون الكتابة فوق الأصل.`,
    `التتبع والنص العربي والمؤثرات (S10): ${scene.vfx_arabic_text || 'إضافة عنوان توضيحي عربي مقروء داخل منطقة الأمان السفلية/العليا مع ظل خفيف والتزام الخط العربي الصحيح من اليمين لليسار'}.`,
    `مطابقة اللون والإضاءة (S11): ${sMeta.color_lighting || `${pMeta.color_palette} | ${pMeta.lighting_style}`} — الحفاظ على لون المنتج/المادة الحقيقي بدون تلوين كاذب.`,
    `الصوت والمزج (S12/S13): ${scene.audio_notes || (project.has_voiceover ? 'تعليق صوتي واضح مع خفض الموسيقى أثناء الكلام (Ducking)' : 'صوت موقعي طبيعي نقي بدون تشويه')}.`,
    `الثوابت الواجب حمايتها (S03): ${refs} | ${scene.keep_constants || 'عدم طمس الأداة أو المنتج أو تشويه المنظور'}.`,
    `تحقق القبول: تطابق النص العربي بصرياً، ثبات الأسهم على الموضع المتتبع، وعدم خروج العناصر عن منطقة أمان ${
      (project.target_platforms || []).join(' / ') || 'المنصة المستهدفة'
    }.`,
  ].join('\n');
}

/** القسم 15 + القسم 00 + T01 — برومبت التشغيل الشامل الجاهز للتسليم لأي إيجنت */
export function buildAgentMasterPrompt(params: {
  campaignName?: string;
  campaign?: {
    objective?: string;
    target_audience?: string;
    landing_url?: string;
    utm_source?: string;
    utm_medium?: string;
    utm_campaign?: string;
    claims_verified?: boolean;
  } | null;
  project: PromptProjectInput;
  scenes: PromptSceneInput[];
  identityAssets?: PromptIdentityInput[];
}): string {
  const { campaignName, campaign, project, scenes, identityAssets = [] } = params;
  const meta = extractProjectMeta(project.episode_log);
  const brand = BRAND_PROFILES[meta.brand_profile_id] || BRAND_PROFILES['BP-PHI01'];
  const aud = AUDIENCE_SEGMENTS.find((a) => a.id === meta.audience_segment);
  const goalDef = CONTENT_GOALS.find((g) => g.id === meta.primary_goal);
  const sp = SOURCE_PATHS.find((s) => s.id === (project.source_path || 'A01')) || SOURCE_PATHS[0];
  const imgPlat = getPlatformCapability('image', project.image_platform || 'gemini_image', meta.custom_platforms);
  const vidPlat = getPlatformCapability('video', project.video_platform || 'veo_3', meta.custom_platforms);
  const utm = campaign
    ? buildUtmUrl(campaign.landing_url || 'https://www.phi-tech.org/store', {
        utm_source: campaign.utm_source,
        utm_medium: campaign.utm_medium,
        utm_campaign: campaign.utm_campaign || project.code,
      })
    : '';

  const sceneSummary = scenes.length
    ? scenes
        .map(
          (sc, i) =>
            `  ${i + 1}. ${sc.scene_code || `SC0${i + 1}`} — ${sc.title || 'مشهد'} (${sc.duration_sec || 6}ث) | مراجع: ${(sc.identity_refs || []).join('، ') || '—'} | الصنعة: ${sc.action_craft || '—'}`
        )
        .join('\n')
    : '  - لم تُضف مشاهد بعد؛ التزم بتوليد البطاقات T02 أولاً.';

  const idSummary = identityAssets.length
    ? identityAssets
        .map((a) => {
          const rep = parseReplicateAvatarUrl(a.external_url);
          const repTxt = rep ? ` | أفاتار Replicate: ${rep.slug} (Trigger: ${rep.triggerWord || '—'})` : '';
          return `  - ${a.asset_code} (${a.name} · ${a.kind}): الثوابت [${a.fixed_traits || '—'}]${a.media_url ? ` | مرجع: ${a.media_url}` : ''}${repTxt}`;
        })
        .join('\n')
    : '  - استخدم المراجع المرفقة في جدول الهوية بهذا الملف بدون دمج شخصيات مختلفة.';

  return [
    `أنت إيجنت إنتاج إعلامي وهندسي تنفّذ هذا المشروع بدقة وفق «الدليل الجامع MEDIA PRODUCTION MASTER — AR (الإصدار 1.1)».`,
    ``,
    `1) بطاقة المنشأة والجمهور والهدف (القسم 00):`,
    `- ملف المنشأة: ${meta.brand_profile_id === 'CUSTOM' ? meta.custom_brand_name || 'علامة مخصصة' : `${brand.id} — ${brand.name} (${brand.nameEn})`}`,
    `- الحملة / المشروع: ${campaignName || 'حملة فاي تك'} ← ${project.title || 'مشروع فيديو'}`,
    `- الشريحة المستهدفة: ${aud ? aud.title : meta.audience_segment} (تصنيف تخطيطي تحريري) | السوق/المدينة: ${meta.target_market}`,
    `- احتياج العميل: ${meta.customer_need || aud?.potentialNeed || project.goal || 'توضيح جودة التنفيذ وسهولة القرار'}`,
    `- الخدمة / المنتج: ${meta.service_product || 'حسب مشاهد المشروع المرفقة'}`,
    `- الهدف الأساسي: ${goalDef ? goalDef.title : meta.primary_goal}`,
    `- الرسالة الواحدة: ${meta.single_message || project.goal || project.title || 'توضيح القيمة العملية بدقة'}`,
    `- الدليل المعتمد: ${meta.evidence_source || (campaign?.claims_verified ? 'بيانات معتمدة داخل ملف الحملة' : 'التزم بما يظهر في اللقطات الفعلية فقط ولا تختلق أرقاماً أو أسعاراً أو ضمانات')}`,
    meta.cta_action ? `- الفعل المطلوب (CTA): ${meta.cta_action}${utm ? ` | الرابط: ${utm}` : ''}` : utm ? `- رابط التتبع: ${utm}` : '',
    meta.kpi_metric ? `- مؤشر القياس (KPI): ${meta.kpi_metric}` : '',
    ``,
    `2) المسار الهندسي والمواصفات التقنية (A + B + S + S20):`,
    `- المصدر والنوع: ${sp.id} (${sp.shortTitle}) + ${(project.output_types || ['B01']).join(' + ')}`,
    `- المهارات المفعّلة: ${(project.active_skills || sp.baseSkills).join(', ')}`,
    `- الإعدادات: ${project.aspect_ratio || '9:16'} | ${project.resolution || '1080x1920'} | ${project.fps || 24}fps | المدة المستهدفة: ${project.duration_sec || 30}ث | اللهجة: ${project.dialect || 'عامية مصرية احترافية'}`,
    `- المنصات: ${(project.target_platforms || []).join('، ') || 'Reels / TikTok / Shorts'}`,
    `- أداة الصور: ${imgPlat?.name || project.image_platform || 'Gemini Image'} | أداة الفيديو: ${vidPlat?.name || project.video_platform || 'Veo 3'}`,
    sp.requiresStartEndByDefault
      ? `- قاعدة صارمة (A01): نفّذ بالترتيب: صورة أساس (T03) ← فريم بداية فعلي START (S05) ← فريم نهاية فعلي END مبني على نفس البداية والمراجع (S06/T04) ← فحص اتساقهما ← تحريك من زوج الفريمات (S08/T05) ← مونتاج ومؤثرات عربية وصوت (T06). أي تغيير في START يستوجب إعادة فحص END.`
      : `- قاعدة المصدر (${sp.id}): احفظ الأصل بدون إعادة توليد غير لازمة، وطبّق START/END فقط على اللقطات أو الفروع التي تشترط ذلك.`,
    ``,
    `3) الهوية والألوان والإضاءة والمراجع (S03 + S11):`,
    `- لوحة الألوان المعتمدة: ${meta.color_palette}`,
    `- أسلوب الإضاءة واللون: ${meta.lighting_style}`,
    `- تنبيه فاي تك: ${brand.identityNote}`,
    `- مراجع الهوية:`,
    idSummary,
    ``,
    `4) القواعد والتحديثات المستحدثة:`,
    meta.custom_rules?.trim()
      ? meta.custom_rules.trim()
      : `- لا تقصّ العناصر عن مناطق أمان الموبايل، وتأكد بصرياً من صحة كل نص عربي واتجاه القبضة وتلامس الأدوات قبل اعتماد اللقطة.`,
    ``,
    `5) خريطة المشاهد المطلوب تنفيذها (${scenes.length}):`,
    sceneSummary,
    ``,
    `6) قاعدة التسليم والنزاهة (البند 10 من القسم 15):`,
    `- فرّق بوضوح بين الخطة، البرومبت، الفريم الثابت، اللقطة المولّدة، والملف النهائي المفحوص؛ لا تعلن أن لقطة فُحصت وهي لم تُشاهد فعلياً، والتزم بقائمة القبول الـ 16 (T10).`,
  ]
    .filter((line) => line !== undefined && line !== null && !(line === '' && false))
    .join('\n');
}

/** تصدير حزمة الإنتاج الكاملة (القسم 15 + القسم 00 + T01 + T02 + T03..T06 + T10) بصيغة Markdown */
export function buildProductionPackMarkdown(params: {
  campaignName: string;
  campaign?: {
    objective?: string;
    target_audience?: string;
    landing_url?: string;
    utm_source?: string;
    utm_medium?: string;
    utm_campaign?: string;
    claims_verified?: boolean;
  } | null;
  project: {
    code?: string;
    title: string;
    goal?: string;
    source_path: SourcePathId;
    output_types: OutputTypeId[];
    active_skills: SkillId[];
    aspect_ratio?: string;
    resolution?: string;
    fps?: number;
    duration_sec?: number;
    dialect?: string;
    has_voiceover?: boolean;
    has_music?: boolean;
    target_platforms?: string[];
    image_platform?: string;
    video_platform?: string;
    script_text?: string;
    voiceover_text?: string;
    episode_log?: unknown;
    gates_state?: Record<string, GateStatus>;
    acceptance_checklist?: Record<string, 'passed' | 'needs_fix' | 'na'>;
  };
  scenes: Array<
    PromptSceneInput & {
      base_image_url?: string;
      start_keyframe_url?: string;
      start_version?: number;
      end_keyframe_url?: string;
      end_guide_url?: string;
      video_clip_url?: string;
      voiceover_url?: string;
      external_video_url?: string;
      prompt_base_image?: string;
      prompt_start_end?: string;
      prompt_motion?: string;
    }
  >;
  identityAssets?: PromptIdentityInput[];
}): string {
  const { campaignName, campaign, project, scenes, identityAssets = [] } = params;
  const meta = extractProjectMeta(project.episode_log);
  const brand = BRAND_PROFILES[meta.brand_profile_id] || BRAND_PROFILES['BP-PHI01'];
  const aud = AUDIENCE_SEGMENTS.find((a) => a.id === meta.audience_segment);
  const goalDef = CONTENT_GOALS.find((g) => g.id === meta.primary_goal);
  const masterPrompt =
    meta.agent_master_prompt?.trim() ||
    buildAgentMasterPrompt({ campaignName, campaign, project, scenes, identityAssets });
  const utmLink = campaign
    ? buildUtmUrl(campaign.landing_url || 'https://www.phi-tech.org/store', {
        utm_source: campaign.utm_source,
        utm_medium: campaign.utm_medium,
        utm_campaign: campaign.utm_campaign || project.code,
      })
    : '';

  const lines: string[] = [
    `# حزمة الإنتاج الكاملة — ${project.title}`,
    `> مرجع التشغيل: **MEDIA PRODUCTION MASTER — AR v1.1** | ملف المنشأة: **${meta.brand_profile_id}**`,
    '',
    '## 1. برومبت التشغيل الشامل للإيجنت (انسخه وأعطه للإيجنت مباشرة — القسم 15)',
    '```text',
    masterPrompt,
    '```',
    '',
    '## 2. بطاقة المنشأة والحملة والمشروع (T01 + القسم 00)',
    `- **الحملة:** ${campaignName}${utmLink ? ` | **رابط UTM:** ${utmLink}` : ''}`,
    `- **المنشأة:** ${meta.brand_profile_id === 'CUSTOM' ? meta.custom_brand_name || 'علامة مخصصة' : `${brand.name} (${brand.nameEn})`}`,
    `- **الشريحة المستهدفة:** ${aud ? aud.title : meta.audience_segment} *(تقسيم تحريري للتخطيط)*`,
    `- **السوق / المدينة:** ${meta.target_market} | **الاحتياج:** ${meta.customer_need || '—'}`,
    `- **الخدمة / المنتج:** ${meta.service_product || '—'}`,
    `- **الهدف الأساسي:** ${goalDef ? goalDef.title : meta.primary_goal}`,
    `- **الرسالة الواحدة:** ${meta.single_message || project.goal || '—'}`,
    `- **الدليل / المصدر:** ${meta.evidence_source || '—'} | **الفعل المطلوب (CTA):** ${meta.cta_action || '—'} | **KPI:** ${meta.kpi_metric || '—'}`,
    `- **المسار:** ${project.source_path} | **الأنواع:** ${(project.output_types || []).join(' + ')}`,
    `- **المهارات المفعّلة:** ${(project.active_skills || []).join(', ')}`,
    `- **الإعدادات:** ${project.aspect_ratio || '9:16'} | ${project.resolution || '1080x1920'} | ${project.fps || 24}fps | ${project.duration_sec || 30}s | اللهجة: ${project.dialect || '—'}`,
    `- **المنصات:** ${(project.target_platforms || []).join('، ') || '—'}`,
    `- **أداة الصور:** ${project.image_platform || '—'} | **أداة الفيديو:** ${project.video_platform || '—'}`,
    '',
    '## 3. نظام الألوان والإضاءة ومكتبة الهوية (S03 + S11)',
    `- **لوحة الألوان المعتمدة:** ${meta.color_palette}`,
    `- **أسلوب الإضاءة واللون:** ${meta.lighting_style}`,
    `- **قاعدة استمرارية العلامة:** ${brand.identityNote}`,
    '',
  ];

  if (identityAssets.length > 0) {
    lines.push('| الكود | الاسم | النوع | الثوابت | المسموح بتغييره | الصورة / المرجع |');
    lines.push('|---|---|---|---|---|---|');
    identityAssets.forEach((a) => {
      const refUrl = a.media_url || a.external_url || '—';
      lines.push(
        `| ${a.asset_code} | ${a.name} | ${a.kind} | ${a.fixed_traits || '—'} | ${a.allowed_changes || '—'} | ${refUrl} |`
      );
    });
    identityAssets.forEach((a) => {
      if (a.media_url) {
        lines.push('', `![${a.asset_code} — ${a.name}](${a.media_url})`);
      }
    });
  } else {
    lines.push('_لم تُسجّل مراجع هوية في مكتبة المشروع بعد._');
  }

  if (meta.custom_rules.trim() || meta.custom_platforms.length > 0) {
    lines.push('', '## 4. التحديثات والقواعد والمنصات المستحدثة (S20)');
    if (meta.custom_rules.trim()) {
      lines.push('### قواعد مستحدثة معتمدة', meta.custom_rules.trim());
    }
    if (meta.custom_platforms.length > 0) {
      lines.push('', '### منصات/موديلات مضافة ديناميكياً');
      meta.custom_platforms.forEach((p) => {
        lines.push(
          `- **${p.name}** (${p.kind === 'image' ? 'صور' : 'فيديو'}) · Start+End: ${p.supportsStartEnd ? 'نعم' : 'لا'} · ${p.notes}`
        );
      });
    }
  }

  lines.push(
    '',
    '## 5. الاسكربت والتعليق الصوتي (S02 + S12)',
    '### الاسكربت الكامل',
    project.script_text || '_لم يُكتب بعد_',
    '',
    '### نص التعليق الصوتي (Voiceover)',
    project.voiceover_text || '_غير محدد_',
    '',
    `## 6. بطاقات المشاهد التفصيلية والصور والبرومبتات (${scenes.length})`
  );

  scenes.forEach((sc, idx) => {
    const sMeta = extractSceneMeta(sc.timing_splits);
    lines.push(
      '',
      `### ${idx + 1}. ${sc.scene_code || `SC0${idx + 1}`} — ${sc.title || 'مشهد'} (${sc.duration_sec || 6}ث)`,
      `- **الهدف:** ${sc.goal || '—'}`,
      `- **مراجع الهوية:** ${(sc.identity_refs || []).join('، ') || '—'}`,
      `- **البداية (START):** ${sc.start_state || '—'}`,
      `- **الفعل / الصنعة (S21):** ${sc.action_craft || '—'}`,
      `- **النهاية (END):** ${sc.end_state || '—'}`,
      `- **الكاميرا:** ${sc.camera_motion || '—'}`,
      `- **الألوان والإضاءة (S11):** ${sMeta.color_lighting || meta.color_palette}`,
      `- **الانتقال:** ${sMeta.transition_note || SCENE_TRANSITIONS[0]}`,
      `- **المؤثرات / النص العربي (S10):** ${sc.vfx_arabic_text || '—'}`,
      `- **ملاحظات الصوت:** ${sc.audio_notes || '—'}`,
      `- **الثوابت:** ${sc.keep_constants || '—'}`,
      `- **شروط القبول:** ${sc.acceptance_criteria || '—'}`,
      `- **الأصول:** Base=${sc.base_image_url || '—'} | START=${sc.start_keyframe_url || '—'} | END=${sc.end_keyframe_url || '—'} | Video=${sc.video_clip_url || sc.external_video_url || '—'} | Audio=${sc.voiceover_url || '—'}`,
    );
    if (sc.base_image_url) lines.push(`  - صورة الأساس: ![${sc.scene_code} Base](${sc.base_image_url})`);
    if (sc.start_keyframe_url) lines.push(`  - فريم البداية START: ![${sc.scene_code} START](${sc.start_keyframe_url})`);
    if (sc.end_keyframe_url) lines.push(`  - فريم النهاية END: ![${sc.scene_code} END](${sc.end_keyframe_url})`);
    lines.push(
      '',
      '**برومبت الصورة الأساسية (T03):**',
      '```text',
      sc.prompt_base_image || buildBaseImagePrompt(sc, project, identityAssets),
      '```',
      '**برومبت زوج الفريمات START → END (T04):**',
      '```text',
      sc.prompt_start_end || buildStartEndPrompt(sc, project, identityAssets),
      '```',
      '**برومبت الحركة (T05):**',
      '```text',
      sc.prompt_motion || buildMotionPrompt(sc, project, identityAssets),
      '```',
      '**برومبت المونتاج والمؤثرات العربية (T06):**',
      '```text',
      sMeta.prompt_editing_t06 || buildEditingVfxPrompt(sc, project, identityAssets),
      '```'
    );
  });

  lines.push('', '## 7. بوابات الجودة (G00–G07) وقائمة القبول النهائي (T10 — 16 بنداً)');
  QUALITY_GATES.forEach((g) => {
    const st = project.gates_state?.[g.id] || 'pending';
    lines.push(`- **${g.id} — ${g.title}:** \`${st}\` (${g.description})`);
  });
  lines.push('');
  ACCEPTANCE_ITEMS.forEach((it) => {
    const st = project.acceptance_checklist?.[it.id] || 'needs_fix';
    lines.push(`- [${st === 'passed' ? 'x' : ' '}] ${it.label} — \`${st}\``);
  });

  return lines.join('\n');
}

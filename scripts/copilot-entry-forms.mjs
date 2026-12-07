import { getCopilotDate } from './copilot-tool-policy.mjs';
import {
  buildFieldSuggestions,
  buildModelTemplates,
  formatTemplateDetails,
} from './copilot-project-templates.mjs';
import {
  buildBudgetFieldSuggestions,
  buildBudgetTemplates,
  findProjectFromChoice,
  formatBudgetTemplateDetails,
} from './copilot-budget-templates.mjs';

const ENTRY_TTL_MS = 20 * 60 * 1000;
const APP_URL = 'https://rawasi-tech.vercel.app';
const BACK = '⬅️ رجوع';
const CANCEL = '✖️ إلغاء';
const SKIP = '⏭️ تخطّي';
const KEEP = '✓ كما هو';
const DONE = '✓ إنهاء المعاينة';
const SUBMIT_DIRECT = '✅ تجهيز للتأكيد والحفظ';
const MANUAL_ENTRY = '✏️ إدخال البيانات يدوياً';
const EDIT_FIELD = '✏️ تعديل خانة';
const TODAY = 'اليوم';
const NO_KEYBOARD = { remove_keyboard: true };

const date = { key: 'date', label: 'التاريخ', prompt: 'اكتب التاريخ بالصيغة YYYY-MM-DD أو اختار «اليوم».', type: 'date' };
const project = { key: 'project', label: 'المشروع', prompt: 'اكتب اسم المشروع، أو تخطّى لو العملية عامة.', optional: true };
const order = { key: 'order', label: 'أمر الشغل', prompt: 'اكتب رقم أمر الشغل للمشروع اللي اخترته.', dependsOn: 'project' };
const amount = { key: 'amount', label: 'المبلغ (ريال)', prompt: 'اكتب المبلغ بالريال، مثل 350 أو 350.50.', type: 'amount' };
const optionalNumber = { type: 'optional_number' };
const voucherMethod = { key: 'method', label: 'طريقة الدفع', prompt: 'اختار طريقة الدفع.', options: ['نقدي', 'تحويل بنكي', 'شيك'] };
const voucherNote = { key: 'description', label: 'البيان', prompt: 'اكتب بيان السند لو موجود.', optional: true };

const forms = {
  project: {
    label: 'مشروع جديد',
    path: '/projects',
    button: 'اعتماد المشروع',
    adminOnly: true,
    directSubmitTool: 'add_project',
    fields: [
      { key: 'property_name', label: 'اسم المشروع / الفيلا', prompt: 'اكتب اسم المشروع أو الفيلا (مثال: فيلا 912 أو برج النيل).' },
      { key: 'unit_type', label: 'نوع النموذج (Type)', prompt: 'اختار النموذج من الأزرار أو اكتب نموذج جديد (مثل AM أو AE أو C)، أو اختار تخطّي.', optional: true },
      { ...optionalNumber, key: 'unit_area', label: 'المساحة (م²)', prompt: 'اختار مساحة مشابهة أو اكتب المساحة بالمتر المربع (مثال: 523.27)، أو اختار تخطّي.', optional: true },
      { key: 'client_name', label: 'العميل المالك', prompt: 'اختار العميل أو اكتب اسم العميل المالك (يُربط تلقائياً بسجل الشركاء لو مسجل)، أو اختار تخطّي.', optional: true },
      { ...optionalNumber, key: 'contract_value', label: 'قيمة التعاقد', prompt: 'اختار قيمة مشابهة أو اكتب قيمة التعاقد بالأرقام، أو اختار تخطّي.', optional: true },
      { key: 'project_manager', label: 'مدير المشروع', prompt: 'اختار مدير المشروع أو اكتب اسمه، أو اختار تخطّي.', optional: true },
      { key: 'engineer_in_charge', label: 'المهندس المسؤول بالموقع', prompt: 'اختار المهندس المشرف أو اكتب اسمه، أو اختار تخطّي.', optional: true },
      { key: 'location_address', label: 'عنوان الموقع', prompt: 'اختار الموقع أو اكتب العنوان، أو اختار تخطّي.', optional: true },
      { key: 'status', label: 'حالة المشروع', prompt: 'اختار حالة المشروع (الافتراضي: قيد التنفيذ)، أو اختار تخطّي.', options: ['قيد التنفيذ', 'قيد الدراسة', 'جاري تجهيز الموقع', 'متوقف مؤقتا'], optional: true },
      { key: 'notes', label: 'ملاحظات', prompt: 'اكتب أي ملاحظات إضافية، أو اختار تخطّي.', optional: true },
    ],
    finish: 'اضغط «✅ تجهيز للتأكيد والحفظ» لعرض كارت التأكيد النهائي، أو «✏️ تعديل خانة» لتغيير أي قيمة.',
  },
  budget: {
    label: 'ميزانية مشروع',
    path: '/projects',
    button: 'حفظ بند الميزانية',
    adminOnly: true,
    directSubmitTool: 'add_boq_budget',
    fields: [
      { key: 'site_ref', label: 'المشروع / الفيلا', prompt: 'اختار المشروع أو الفيلا من الأزرار أو اكتب اسمها (مثال: فيلا 602).' },
      { key: 'work_item', label: 'البند الهندسي', prompt: 'اختار البند من الأزرار أو اكتب اسم البند (مثال: تأسيس حوائط وأسقف دهان أو أعمال تقفيل مساطر).' },
      { ...optionalNumber, key: 'contract_quantity', label: 'الكمية التعاقدية', prompt: 'اختار الكمية (مساحة المشروع أو كمية مشابهة) أو اكتبها بالأرقام.', optional: true },
      { key: 'unit', label: 'وحدة القياس', prompt: 'اختار وحدة القياس أو اكتبها.', options: ['م2', 'مقطوعية', 'متر طولي', 'عدد', 'م3'], optional: true },
      { ...optionalNumber, key: 'unit_contract_price', label: 'سعر الوحدة التعاقدي', prompt: 'اختار سعر مشابه أو اكتب سعر الوحدة التعاقدي بالأرقام.', optional: true },
      { ...optionalNumber, key: 'retention_percentage', label: 'نسبة الاستقطاع (%)', prompt: 'اختار نسبة الاستقطاع المئوية أو اكتبها (الافتراضي 10%).', options: ['10', '5', '0'], optional: true },
      { ...optionalNumber, key: 'estimated_labor_cost', label: 'ميزانية العمالة', prompt: 'اختار قيمة مشابهة أو اكتب تكلفة العمالة التقديرية (أو 0 / تخطّي).', optional: true },
      { ...optionalNumber, key: 'estimated_material_cost', label: 'ميزانية الخامات', prompt: 'اختار قيمة مشابهة أو اكتب تكلفة الخامات التقديرية (أو 0 / تخطّي).', optional: true },
      { ...optionalNumber, key: 'estimated_subcontractor_cost', label: 'ميزانية مقاول الباطن', prompt: 'اختار قيمة مشابهة أو اكتب تكلفة مقاول الباطن التقديرية (أو 0 / تخطّي).', optional: true },
      { ...optionalNumber, key: 'estimated_expenses_cost', label: 'ميزانية المصروفات', prompt: 'اختار قيمة مشابهة أو اكتب تكلفة المصروفات التقديرية (أو 0 / تخطّي).', optional: true },
    ],
    finish: 'اضغط «✅ تجهيز للتأكيد والحفظ» لعرض كارت التأكيد النهائي، أو «✏️ تعديل خانة» لتغيير أي قيمة.',
  },
  job_order: {
    label: 'أمر شغل جديد',
    path: '/joborders',
    button: 'إصدار أمر التشغيل',
    writeOnly: true,
    directSubmitTool: 'add_job_order_draft',
    fields: [
      { key: 'site_ref', label: 'المشروع / الفيلا', prompt: 'اختار المشروع أو الفيلا من الأزرار أو اكتب اسمها (مثال: فيلا 602).' },
      { key: 'work_item', label: 'بند المقايسة (BOQ)', prompt: 'اختار البند المسجل على المشروع من الأزرار أو اكتب اسمه.' },
      { key: 'executor_type', label: 'جهة التنفيذ', prompt: 'اختار جهة التنفيذ: تنفيذ ذاتي (عمالة الشركة) أم مقاول باطن.', options: ['تنفيذ ذاتي', 'مقاول باطن'] },
      { key: 'contractor_name', label: 'مقاول الباطن', prompt: 'اختار مقاول الباطن من القائمة أو اكتب اسمه المسجل في الشركاء.', dependsOnValue: { key: 'executor_type', value: 'مقاول باطن' } },
      { ...optionalNumber, key: 'assigned_qty', label: 'الكمية المسندة', prompt: 'اختار كمية البند التعاقدية أو اكتب الكمية المطلوبة (أو تخطّي لاستخدام كمية البند).', optional: true },
      { ...optionalNumber, key: 'unit_price', label: 'سعر الوحدة', prompt: 'اختار سعر الوحدة التقديري المقترح أو اكتب السعر (أو تخطّي للتنفيذ الذاتي ليُحسب من ميزانية البند).', optional: true },
      { key: 'start_date', label: 'تاريخ البدء', prompt: 'اختار «اليوم» أو اكتب التاريخ بصيغة YYYY-MM-DD.', type: 'date' },
      { ...optionalNumber, key: 'retention_percent', label: 'نسبة ضمان الأعمال (%)', prompt: 'اختار نسبة الضمان المئوية أو اكتبها (الافتراضي 10%).', options: ['10', '5', '0'], optional: true },
      { key: 'notes', label: 'ملاحظات العمل', prompt: 'اكتب أي شروط أو ملاحظات فنية، أو اختار تخطّي.', optional: true },
    ],
    finish: 'اضغط «✅ تجهيز للتأكيد والحفظ» لعرض كارت التأكيد النهائي، أو «✏️ تعديل خانة» لتغيير أي قيمة.',
  },
  expense: {
    label: 'مصروف', path: '/expenses', button: 'إضافة مصروف جديد',
    fields: [date, project, order,
      { key: 'payee', label: 'المستفيد', prompt: 'اكتب اسم المستفيد لو موجود.', optional: true },
      { key: 'description', label: 'البيان', prompt: 'اكتب سبب المصروف، مثل نقل خامات للموقع.' },
      { ...amount, label: 'إجمالي المصروف حسب المستند (ريال)', prompt: 'اكتب الإجمالي النهائي من المستند، مثل 350 أو 350.50.' },
      { key: 'method', label: 'طريقة القيد', prompt: 'اختار طريقة القيد.', options: ['آجل', 'تسوية داخلية', 'عهدة'] },
    ],
    finish: 'في الشاشة اختار التصنيف وحساب المصروف. أدخل الكمية وسعر الوحدة والضريبة والخصم من المستند، واستخدم الإجمالي للمطابقة.',
  },
  receipt: {
    label: 'سند قبض', path: '/ReceiptVouchers', button: 'سند قبض جديد',
    fields: [date, { key: 'payer', label: 'الدافع', prompt: 'اكتب اسم العميل أو الطرف الدافع.' }, amount, voucherMethod,
      { key: 'invoice', label: 'رقم الفاتورة', prompt: 'لو التحصيل لفاتورة، اكتب رقمها. لو مفيش، اختار تخطّي.', optional: true },
      project, order, voucherNote,
    ],
    finish: 'في الشاشة اختار العميل والفاتورة والحسابات من بيانات الشركة، وراجع المبلغ قبل الحفظ.',
  },
  payment: {
    label: 'سند صرف', path: '/PaymentVouchers', button: 'سند صرف جديد',
    fields: [date, { key: 'payee', label: 'المستفيد', prompt: 'اكتب اسم المستفيد أو المستلم المباشر.' }, amount, voucherMethod,
      { key: 'reference', label: 'رقم المرجع', prompt: 'لو فيه رقم تحويل أو شيك، اكتبه. لو مفيش، اختار تخطّي.', optional: true },
      project, order, voucherNote,
    ],
    finish: 'في الشاشة اختار المستفيد من بيانات الشركة، وراجع الحسابات واحفظ السند كمسودة.',
  },
  labor: {
    label: 'يومية عامل', path: '/labor_logs', button: 'تسجيل يومية عامل',
    fields: [
      date,
      { key: 'worker_name', label: 'اسم العامل', prompt: 'اكتب اسم العامل الرباعي أو الثنائي.' },
      project,
      { key: 'work_item', label: 'البند المنفذ', prompt: 'اكتب اسم البند، مثل جبس تجليد أو محارة أو مباني.' },
      { key: 'tareeha', label: 'الطريحة المستهدفة', prompt: 'اكتب الطريحة المطلوبة بالأرقام (مثل 50)، أو تخطّى.', optional: true },
      { key: 'productivity', label: 'الإنتاجية المنفذة', prompt: 'اكتب الكمية الفعلية اللي أنجزها العامل (مثل 35)، أو تخطّى.', optional: true },
      { ...amount, label: 'الأجر اليومي (ريال)', prompt: 'اكتب يومية العامل بالريال، مثل 200.' },
    ],
    finish: 'تقدر كمان تكتب في الشات مباشرة: «ضيفلي يومية عامل [الاسم] بند [البند] طريحة [العدد] عمل [المنفذ] يومية [المبلغ]» عشان البوت يسجلها كمسودة فوراً في شاشة يوميات العمالة.',
  },
};

const normalize = value => value.replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').toLowerCase().trim();
const asciiDigits = value => value.replace(/[٠-٩۰-۹]/g, digit => String(digit.charCodeAt(0) & 0x0f));

function keyboard(rows) {
  return { keyboard: rows, resize_keyboard: true, one_time_keyboard: true };
}

function chunkButtons(items, perRow = 2) {
  const rows = [];
  for (let i = 0; i < items.length; i += perRow) {
    rows.push(items.slice(i, i + perRow));
  }
  return rows;
}

function formType(value) {
  if (value === 'يوميه') return 'labor';
  if (['مشروع', 'مشروع جديد', 'فيلا', 'فيلا جديده', 'عقار', 'عقار جديد', 'project'].includes(value)) return 'project';
  if (['ميزانيه', 'ميزانيه مشروع', 'ميزانيه جديده', 'مقايسه', 'بند ميزانيه', 'budget'].includes(value)) return 'budget';
  if (['امر شغل', 'امر شغل جديد', 'امر تشغيل', 'امر تشغيل جديد', 'اوامر الشغل', 'job_order', 'joborder'].includes(value)) return 'job_order';
  return Object.keys(forms).find(key => value === key || value === normalize(forms[key].label) || value === normalize(forms[key].label + ' جديد'));
}

function startCommand(value) {
  if (value === '/add_project' || value === '/addproject') return 'project';
  if (value === '/add_budget' || value === '/addbudget') return 'budget';
  if (value === '/add_job_order' || value === '/addjoborder' || value === '/add_jo') return 'job_order';
  const command = value.match(/^\/add(?:\s+(.*))?$/);
  if (command) return command[1] ?? '';
  return value.match(/^(?:(?:عاوز|عايز)\s+)?(?:اعمل\s+)?(?:اضافه|اضف|اضيف|ضيف|اصدار|انشاء|عمل)\s+(عمليه|مستند|مصروف|سند قبض|سند صرف|يوميه عامل|يوميه|مشروع|مشروع جديد|ميزانيه|ميزانيه مشروع|مقايسه|امر شغل|امر شغل جديد|امر تشغيل|امر تشغيل جديد)$/)?.[1];
}

function readValue(field, input, now) {
  if (field.type === 'date') {
    const value = [TODAY, 'النهارده'].includes(input) ? getCopilotDate(new Date(now)) : asciiDigits(input).replace(/\//g, '-');
    if (!/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) return null;
    const parsed = new Date(value + 'T00:00:00Z');
    return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value ? value : null;
  }
  if (field.type === 'amount') {
    const value = asciiDigits(input).replace('٫', '.');
    return /^\d{1,12}(?:\.\d{1,2})?$/.test(value) && Number(value) > 0 ? Number(value).toFixed(2) : null;
  }
  if (field.type === 'optional_number') {
    const value = asciiDigits(input).replace(/[,،\s%]/g, '').replace('٫', '.');
    return /^\d{1,12}(?:\.\d{1,2})?$/.test(value) && Number(value) >= 0 ? Number(value) : null;
  }
  if (field.options) {
    const value = normalize(input);
    if (field === voucherMethod && ['كاش', 'نقدي (كاش)'].includes(value)) return 'نقدي';
    const optMatch = field.options.find(option => normalize(option) === value);
    if (optMatch) return optMatch;
    // للوحدة في الميزانية نسمح بكتابة أي وحدة مخصصة
    if (field.key === 'unit') {
      const custom = input.replace(/\s+/g, ' ').trim();
      return custom && custom.length <= 40 ? custom : null;
    }
    return null;
  }
  const value = input.replace(/\s+/g, ' ').trim();
  return value && value.length <= 200 ? value : null;
}

function visibleFields(form, values) {
  return form.fields.filter((field) => {
    if (field.dependsOn && !values[field.dependsOn]) return false;
    if (field.dependsOnValue && values[field.dependsOnValue.key] !== field.dependsOnValue.value) return false;
    return true;
  });
}

function calcBoqEstimatedTotal(b) {
  if (!b || typeof b !== 'object') return 0;
  return Number((
    (Number(b.estimated_labor_cost) || 0) +
    (Number(b.estimated_material_cost) || 0) +
    (Number(b.estimated_subcontractor_cost) || 0) +
    (Number(b.estimated_expenses_cost) || 0)
  ).toFixed(2));
}

function getProjectBoqSubItems(boqBudgets = [], projectId = null) {
  if (!projectId) return [];
  const rows = (boqBudgets || []).filter((b) => String(b.project_id) === String(projectId) && b.work_item);
  const sub = rows.filter((b) => b.item_type === 'فرعي');
  return sub.length > 0 ? sub : rows;
}

function formatBoqChoiceLabel(b) {
  const name = String(b?.work_item || '').trim();
  const est = calcBoqEstimatedTotal(b);
  const estStr = est > 0 ? ` (${est.toLocaleString('en-US', { maximumFractionDigits: 0 })})` : '';
  const maxName = 52;
  const trimmed = name.length > maxName ? name.slice(0, maxName - 1) + '…' : name;
  return `${trimmed}${estStr}`;
}

function findBoqFromChoice(rows = [], rawInput = '') {
  const clean = normalize(String(rawInput || '').replace(/\s*\([\d,.\s]+\)\s*$/, '').replace(/…$/, ''));
  if (!clean) return null;
  return (
    rows.find((b) => normalize(formatBoqChoiceLabel(b)) === normalize(rawInput)) ||
    rows.find((b) => normalize(b.work_item || '') === clean) ||
    rows.find((b) => normalize(b.work_item || '').startsWith(clean) || clean.startsWith(normalize(b.work_item || ''))) ||
    rows.find((b) => normalize(b.work_item || '').includes(clean)) ||
    null
  );
}

function buildJobOrderFieldSuggestions(session, fieldKey) {
  const cat = session.jobOrderCatalog;
  if (!cat) return [];
  if (fieldKey === 'site_ref') {
    const boqProjectIds = new Set((cat.boqBudgets || []).filter((b) => b.item_type === 'فرعي').map((b) => String(b.project_id)));
    const sorted = [...(cat.projects || [])].sort((a, b) => {
      const aHas = boqProjectIds.has(String(a.id)) ? 1 : 0;
      const bHas = boqProjectIds.has(String(b.id)) ? 1 : 0;
      return bHas - aHas;
    });
    const out = [];
    for (const p of sorted) {
      const name = String(p.Property || p.project_name || '').trim();
      if (!name) continue;
      const label = p.unit_type ? `${name} (${p.unit_type})` : name;
      if (!out.includes(label)) out.push(label);
      if (out.length >= 10) break;
    }
    return out;
  }
  if (fieldKey === 'work_item') {
    const subRows = getProjectBoqSubItems(cat.boqBudgets, session.targetProject?.id);
    return subRows.slice(0, 10).map(formatBoqChoiceLabel);
  }
  if (fieldKey === 'contractor_name') {
    return (cat.contractors || [])
      .map((c) => String(c.name || '').trim())
      .filter(Boolean)
      .slice(0, 10);
  }
  if (fieldKey === 'assigned_qty') {
    const qty = Number(session.selectedBoq?.contract_quantity || 0);
    return qty > 0 ? [String(qty)] : [];
  }
  if (fieldKey === 'unit_price') {
    const boq = session.selectedBoq;
    if (!boq) return [];
    const qty = Number(session.values.assigned_qty || boq.contract_quantity || 0);
    if (session.values.executor_type === 'تنفيذ ذاتي') {
      const est = calcBoqEstimatedTotal(boq);
      if (est > 0 && qty > 0) return [String(Number((est / qty).toFixed(2)))];
      if (est > 0) return [String(est)];
      return [];
    }
    const subEst = Number(boq.estimated_subcontractor_cost || 0);
    if (subEst > 0 && qty > 0) return [String(Number((subEst / qty).toFixed(2)))];
    if (subEst > 0) return [String(subEst)];
    return [];
  }
  return [];
}

function buildJobOrderCalcSummaryLines(session) {
  const boq = session.selectedBoq;
  const estBudget = calcBoqEstimatedTotal(boq);
  const qty = Number(session.values.assigned_qty || boq?.contract_quantity || 1);
  let unitPrice = Number(session.values.unit_price || 0);
  if (session.values.executor_type === 'تنفيذ ذاتي' && unitPrice <= 0 && estBudget > 0 && qty > 0) {
    unitPrice = Number((estBudget / qty).toFixed(2));
  }
  const totalOrder = Number((qty * unitPrice).toFixed(2));
  const fmt = (n) => Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });
  return [
    '────────────────────────────',
    `🎯 إجمالي ميزانية البند المربوط: ${fmt(estBudget)}`,
    `💵 قيمة الأمر (${fmt(qty)} × ${fmt(unitPrice)}): ${fmt(totalOrder)}`,
  ];
}

function buildDirectSubmitArgs(form, values) {
  const args = {};
  for (const field of form.fields) {
    const val = values[field.key];
    if (val !== null && val !== undefined && val !== '') {
      args[field.key] = val;
    }
  }
  for (const extraKey of [
    'down_payment', 'engineer_phone', 'current_stage',
    'main_category', 'sub_category', 'boq_item_id',
    'tech_count', 'tech_daily_wage', 'tech_days',
    'helper_count', 'helper_daily_wage', 'helper_days',
  ]) {
    const val = values[extraKey];
    if (val !== null && val !== undefined && val !== '') {
      args[extraKey] = val;
    }
  }
  return args;
}

function showTemplatePicker(session, notice = '') {
  const templates = session.templates || [];
  if (session.type === 'budget') {
    const targetName = session.values.site_ref || 'المشروع';
    const modelNote = session.targetProject?.unit_type ? ` (نموذج ${session.targetProject.unit_type})` : '';
    const details = templates.map((tpl, idx) => formatBudgetTemplateDetails(tpl, idx + 1)).join('\n');
    const rows = [
      ...templates.map((tpl) => [tpl.label]),
      [MANUAL_ENTRY],
      [BACK, CANCEL],
    ];
    return {
      text: [
        `${notice}✨ لقيت ${templates.length} قوالب ميزانية مشابهة لـ «${targetName}»${modelNote}:`,
        '────────────────────────────',
        details,
        '────────────────────────────',
        'اختار 📦 لنسخ كامل بنود ميزانية فيلا مشابهة دفعة واحدة، أو 📋 لنسخ بند واحد وتعديله، أو «✏️ إدخال البيانات يدوياً».',
      ].join('\n'),
      replyMarkup: keyboard(rows),
    };
  }

  const unitType = session.values.unit_type || '';
  const details = templates.map((tpl, idx) => formatTemplateDetails(tpl, idx + 1)).join('\n');
  const rows = [
    ...templates.map((tpl) => [tpl.label]),
    [MANUAL_ENTRY],
    [BACK, CANCEL],
  ];
  return {
    text: [
      `${notice}✨ لقيت ${templates.length} نماذج بيانات مشابهة لنموذج «${unitType}» في الشركة:`,
      '────────────────────────────',
      details,
      '────────────────────────────',
      'اختار أي نموذج من الأزرار عشان نملألك المساحة والبيانات تلقائياً (وتقدر تعدل أي خانة بعدها)، أو اختار «✏️ إدخال البيانات يدوياً».',
    ].join('\n'),
    replyMarkup: keyboard(rows),
  };
}

function showEditFieldPicker(session, notice = '') {
  const form = forms[session.type];
  const fields = visibleFields(form, session.values);
  const titleName = session.values.property_name || session.values.site_ref || form.label;
  const rows = [
    ...chunkButtons(fields.map((f) => f.label), 2),
    [BACK, CANCEL],
  ];
  return {
    text: `${notice}✏️ اختار الخانة اللي عايز تعدّلها في «${titleName}»:`,
    replyMarkup: keyboard(rows),
  };
}

function buildBudgetCalcSummaryLines(values) {
  const qty = Number(values.contract_quantity || 0);
  const price = Number(values.unit_contract_price || 0);
  const totalContract = qty * price;
  const totalEst =
    Number(values.estimated_labor_cost || 0) +
    Number(values.estimated_material_cost || 0) +
    Number(values.estimated_subcontractor_cost || 0) +
    Number(values.estimated_expenses_cost || 0);
  const profit = totalContract - totalEst;
  const margin = totalContract > 0 ? `${((profit / totalContract) * 100).toFixed(1)}%` : '0%';
  const fmt = (n) => Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });
  return [
    '────────────────────────────',
    `💵 إجمالي التعاقد: ${fmt(totalContract)}`,
    `💰 إجمالي الميزانية التقديرية: ${fmt(totalEst)}`,
    `📈 الربح المتوقع: ${fmt(profit)} (هامش ${margin})`,
  ];
}

function show(session, notice = '', { canAddProject = true, canAddJobOrder = true } = {}) {
  if (!session.type) {
    const rows = [
      ['مصروف', 'سند قبض', 'سند صرف'],
      canAddProject
        ? ['يومية عامل', 'أمر شغل جديد', 'مشروع جديد']
        : (canAddJobOrder ? ['يومية عامل', 'أمر شغل جديد'] : ['يومية عامل']),
      ...(canAddProject ? [['ميزانية مشروع']] : []),
      [CANCEL],
    ];
    return { text: notice + 'اختار نوع العملية عشان تبدأ.', replyMarkup: keyboard(rows) };
  }

  if (session.phase === 'template_pick' && Array.isArray(session.templates) && session.templates.length > 0) {
    return showTemplatePicker(session, notice);
  }

  if (session.phase === 'edit_pick') {
    return showEditFieldPicker(session, notice);
  }

  const form = forms[session.type];
  const fields = visibleFields(form, session.values);
  const field = session.phase === 'edit_field'
    ? fields.find((f) => f.key === session.editFieldKey)
    : fields[session.index];

  if (!field) {
    const rows = fields
      .filter(item => session.values[item.key] !== null && session.values[item.key] !== undefined && session.values[item.key] !== '')
      .map(item => `• ${item.label}: ${session.values[item.key]}`);
    if (form.directSubmitTool) {
      const icon = session.type === 'budget' ? '📊' : session.type === 'job_order' ? '📋' : '🏗️';
      const calcLines = session.type === 'budget'
        ? buildBudgetCalcSummaryLines(session.values)
        : session.type === 'job_order'
          ? buildJobOrderCalcSummaryLines(session)
          : [];
      return {
        text: [
          notice + `${icon} مراجعة بيانات ${form.label}`,
          ...rows,
          ...calcLines,
          '',
          form.finish,
        ].join('\n'),
        replyMarkup: keyboard([[SUBMIT_DIRECT], [EDIT_FIELD, BACK], [CANCEL]]),
      };
    }
    const allRows = fields.map(item => `• ${item.label}: ${session.values[item.key] ?? '—'}`);
    const paymentHint = session.type === 'expense' && session.values.method === 'عهدة'
      ? 'اختار العهدة المفتوحة المرتبطة بالمصروف.'
      : 'راجع الحساب الدائن في الشاشة.';
    return {
      text: [notice + `معاينة ${form.label} — جاهزة للمراجعة`, ...allRows, '',
        `في فاي تك، اختار الشركة واضغط «${form.button}» لإدخال البيانات وحفظها.`, form.finish,
        ...(session.type === 'expense' ? [paymentHint] : []), APP_URL + form.path, '',
        'الحفظ من شاشة فاي تك. ارجع لتعديل البيانات أو اختار إنهاء المعاينة.'].join('\n'),
      replyMarkup: keyboard([[BACK, DONE], [CANCEL]]),
    };
  }

  const previous = session.values[field.key];
  let choices = field.options ?? (field.type === 'date' ? [TODAY] : []);
  if (session.type === 'project' && (!choices || choices.length === 0) && Array.isArray(session.companyProjects) && session.companyProjects.length > 0) {
    choices = buildFieldSuggestions(session.companyProjects, field.key, session.values.unit_type || '', 6);
  } else if (session.type === 'budget' && (!choices || choices.length === 0) && session.budgetCatalog) {
    choices = buildBudgetFieldSuggestions({
      fieldKey: field.key,
      targetProject: session.targetProject,
      workItem: session.values.work_item || '',
      projects: session.budgetCatalog.projects,
      boqBudgets: session.budgetCatalog.boqBudgets,
      boqItems: session.budgetCatalog.boqItems,
      limit: field.key === 'site_ref' ? 8 : 6,
    });
  } else if (session.type === 'job_order' && (!choices || choices.length === 0) && session.jobOrderCatalog) {
    choices = buildJobOrderFieldSuggestions(session, field.key);
  }

  const perRow =
    field.key === 'work_item' ? 1
      : (field.options && field.options.length <= 3) ? field.options.length
        : field.key === 'unit_type' || field.type === 'optional_number' || field.key === 'unit' ? 3
          : 2;
  const choiceRows = choices.length > 0 ? chunkButtons(choices, perRow) : [];
  const controls = [...(field.optional ? [SKIP] : []), ...(previous ? [KEEP] : []), BACK, CANCEL];
  const suffix = previous ? `\nالقيمة الحالية: ${previous}` : '';
  const header = session.phase === 'edit_field'
    ? `${notice}✏️ تعديل: ${field.label}`
    : `${notice}${form.label} · خطوة ${session.index + 1} من ${fields.length}\n${field.label}`;
  return {
    text: `${header}\n${field.prompt}${suffix}`,
    replyMarkup: keyboard([...choiceRows, controls]),
  };
}

export function createCopilotEntryForms({ now = Date.now } = {}) {
  // The worker accepts one configured private chat, with the same chat and sender ID.
  let active = null;

  function clear({ chatId, userId }) {
    if (!active || active.chatId !== chatId || active.userId !== userId) return false;
    active = null;
    return true;
  }

  function hasActiveSession({ chatId, userId }) {
    return Boolean(active && active.chatId === chatId && active.userId === userId);
  }

  function isProjectFlow(input = '', actor = null) {
    if (actor && active && active.chatId === actor.chatId && active.userId === actor.userId && active.type === 'project') {
      return true;
    }
    const v = normalize(String(input || '').trim());
    if (v === '/add_project' || v === '/addproject') return true;
    const cmd = startCommand(v);
    if (cmd !== undefined) {
      const t = formType(cmd);
      return t === 'project' || cmd === '';
    }
    if (actor && active && active.chatId === actor.chatId && active.userId === actor.userId && !active.type) {
      return formType(v) === 'project';
    }
    return false;
  }

  function isBudgetFlow(input = '', actor = null) {
    if (actor && active && active.chatId === actor.chatId && active.userId === actor.userId && active.type === 'budget') {
      return true;
    }
    const v = normalize(String(input || '').trim());
    if (v === '/add_budget' || v === '/addbudget') return true;
    const cmd = startCommand(v);
    if (cmd !== undefined) {
      const t = formType(cmd);
      return t === 'budget' || cmd === '';
    }
    if (actor && active && active.chatId === actor.chatId && active.userId === actor.userId && !active.type) {
      return formType(v) === 'budget';
    }
    return false;
  }

  function isJobOrderFlow(input = '', actor = null) {
    if (actor && active && active.chatId === actor.chatId && active.userId === actor.userId && active.type === 'job_order') {
      return true;
    }
    const v = normalize(String(input || '').trim());
    if (v === '/add_job_order' || v === '/addjoborder' || v === '/add_jo') return true;
    const cmd = startCommand(v);
    if (cmd !== undefined) {
      const t = formType(cmd);
      return t === 'job_order' || cmd === '';
    }
    if (actor && active && active.chatId === actor.chatId && active.userId === actor.userId && !active.type) {
      return formType(v) === 'job_order';
    }
    return false;
  }

  function handle({ chatId, userId }, input = '', { canAddProject = true, canAddJobOrder = true, companyProjects = null, budgetCatalog = null, jobOrderCatalog = null } = {}) {
    if (!Number.isSafeInteger(chatId) || chatId < 1 || chatId !== userId) return null;
    const text = input.trim();
    const value = normalize(text);
    const time = now();
    const session = active?.chatId === chatId && active.userId === userId ? active : null;
    const command = startCommand(value);
    const starting = command !== undefined;

    if (['/new', '/reset', '/help', '/start', '/menu'].includes(value) || /^\/ask\s+\S/.test(value)) return null;
    if (text === CANCEL || value === '/cancel') {
      return { text: clear({ chatId, userId }) ? 'ألغيت خطوات الإدخال.' : 'مفيش عملية مفتوحة. اكتب /add أو /add_project أو /add_budget أو /add_job_order للبدء.', replyMarkup: NO_KEYBOARD };
    }
    if (session && time - session.updatedAt >= ENTRY_TTL_MS) {
      clear({ chatId, userId });
      if (!starting) return { text: 'انتهت مدة المعاينة. اكتب /add أو /add_project أو /add_budget أو /add_job_order عشان تبدأ من جديد.', replyMarkup: NO_KEYBOARD };
    } else if (starting && session?.type) {
      return show(session, 'فيه معاينة مفتوحة حالياً. كمّلها أو اختار «إلغاء» قبل ما تبدأ واحدة جديدة.\n\n', { canAddProject, canAddJobOrder });
    }

    if (starting) {
      const requestedType = formType(command);
      if (requestedType && forms[requestedType]?.adminOnly && !canAddProject) {
        const msg = requestedType === 'budget'
          ? '🔒 إضافة ميزانيات المشاريع متاحة للمدير فقط.'
          : '🔒 إضافة المشاريع الجديدة متاحة للمدير فقط.';
        return { text: msg, replyMarkup: NO_KEYBOARD };
      }
      if (requestedType && forms[requestedType]?.writeOnly && !canAddJobOrder) {
        return { text: '🔒 إصدار أوامر الشغل غير متاح لدور القراءة فقط.', replyMarkup: NO_KEYBOARD };
      }
      active = {
        chatId,
        userId,
        type: requestedType,
        index: 0,
        phase: 'field',
        values: {},
        templates: [],
        targetProject: null,
        selectedBoq: null,
        editFieldKey: null,
        companyProjects: Array.isArray(companyProjects) ? companyProjects : [],
        budgetCatalog: budgetCatalog || null,
        jobOrderCatalog: jobOrderCatalog || null,
        updatedAt: time,
      };
      return show(active, '', { canAddProject, canAddJobOrder });
    }
    if (!session) {
      return [BACK, DONE, SUBMIT_DIRECT, MANUAL_ENTRY, EDIT_FIELD, KEEP, SKIP, '/back', '/done', '/skip', '/resume'].includes(text)
        ? { text: 'مفيش عملية مفتوحة. اكتب /add أو /add_project أو /add_budget أو /add_job_order للبدء.', replyMarkup: NO_KEYBOARD }
        : null;
    }

    session.updatedAt = time;
    if (Array.isArray(companyProjects) && companyProjects.length > 0 && (!session.companyProjects || session.companyProjects.length === 0)) {
      session.companyProjects = companyProjects;
    }
    if (budgetCatalog && !session.budgetCatalog) {
      session.budgetCatalog = budgetCatalog;
    }
    if (jobOrderCatalog && !session.jobOrderCatalog) {
      session.jobOrderCatalog = jobOrderCatalog;
    }
    if (value === '/resume') return show(session, '', { canAddProject, canAddJobOrder });

    if (!session.type) {
      const picked = formType(value);
      if (picked && forms[picked]?.adminOnly && !canAddProject) {
        clear({ chatId, userId });
        const msg = picked === 'budget'
          ? '🔒 إضافة ميزانيات المشاريع متاحة للمدير فقط.'
          : '🔒 إضافة المشاريع الجديدة متاحة للمدير فقط.';
        return { text: msg, replyMarkup: NO_KEYBOARD };
      }
      if (picked && forms[picked]?.writeOnly && !canAddJobOrder) {
        clear({ chatId, userId });
        return { text: '🔒 إصدار أوامر الشغل غير متاح لدور القراءة فقط.', replyMarkup: NO_KEYBOARD };
      }
      session.type = picked;
      return show(session, session.type ? '' : 'اختار نوع من القائمة.\n\n', { canAddProject, canAddJobOrder });
    }

    const form = forms[session.type];
    const fields = visibleFields(form, session.values);

    // 1) شاشة اختيار قالب مشابه (للنموذج في المشاريع أو للبند/الحزمة في الميزانية)
    if (session.phase === 'template_pick') {
      if (text === BACK || value === '/back') {
        session.phase = 'field';
        session.templates = [];
        const backKey = session.type === 'budget' ? 'site_ref' : 'unit_type';
        session.index = Math.max(0, fields.findIndex((f) => f.key === backKey));
        return show(session, '', { canAddProject });
      }
      if (text === MANUAL_ENTRY || value === 'يدوي' || value === 'يدويا') {
        session.phase = 'field';
        session.templates = [];
        return show(session, 'تمام، هنكمل الإدخال خانة بخانة مع اقتراحات سريعة:\n\n', { canAddProject });
      }
      const numPick = Number(asciiDigits(text));
      const matchedTpl =
        session.templates.find((t) => t.label === text || normalize(t.label) === value) ||
        (Number.isInteger(numPick) && numPick >= 1 && numPick <= session.templates.length ? session.templates[numPick - 1] : null);
      if (!matchedTpl) {
        return show(session, 'اختار قالب من الأزرار أو اضغط «✏️ إدخال البيانات يدوياً».\n\n', { canAddProject });
      }

      // حالة حزمة ميزانية كاملة (نسخ عدة بنود من فيلا مشابهة دفعة واحدة)
      if (session.type === 'budget' && matchedTpl.kind === 'bundle') {
        const siteRef = session.values.site_ref;
        const submitCalls = matchedTpl.items.map((itemArgs) => ({
          name: 'add_boq_budget',
          args: { site_ref: siteRef, ...itemArgs },
        }));
        clear({ chatId, userId });
        return {
          text: `⏳ تم تجهيز ${submitCalls.length} بند من ميزانية «${matchedTpl.sourceName}» للعرض والتأكيد...`,
          replyMarkup: NO_KEYBOARD,
          submitCalls,
        };
      }

      // حالة قالب بند ميزانية فردي
      if (session.type === 'budget') {
        const keepSite = session.values.site_ref;
        session.values = {
          ...matchedTpl.values,
          site_ref: keepSite,
        };
        session.phase = 'field';
        session.templates = [];
        session.index = fields.length;
        return show(session, `✅ تم نسخ بيانات بند الميزانية من «${matchedTpl.sourceName}»!\n\n`, { canAddProject });
      }

      // حالة قالب مشروع مشابه
      const keepName = session.values.property_name;
      const keepType = session.values.unit_type || matchedTpl.values.unit_type;
      session.values = {
        ...matchedTpl.values,
        property_name: keepName,
        ...(keepType ? { unit_type: keepType } : {}),
      };
      session.phase = 'field';
      session.templates = [];
      session.index = fields.length;
      return show(session, `✅ تم نسخ المساحة والبيانات المشابهة من «${matchedTpl.sourceName}»!\n\n`, { canAddProject });
    }

    // 2) شاشة اختيار خانة للتعديل من المراجعة النهائية
    if (session.phase === 'edit_pick') {
      if (text === BACK || value === '/back') {
        session.phase = 'field';
        session.index = fields.length;
        return show(session, '', { canAddProject });
      }
      const pickedField = fields.find((f) => f.label === text || normalize(f.label) === value || f.key === value);
      if (!pickedField) {
        return show(session, 'اختار اسم الخانة من الأزرار.\n\n', { canAddProject });
      }
      session.phase = 'edit_field';
      session.editFieldKey = pickedField.key;
      return show(session, '', { canAddProject });
    }

    // 3) تعديل خانة واحدة ثم الرجوع مباشرة للمراجعة
    if (session.phase === 'edit_field') {
      const targetField = fields.find((f) => f.key === session.editFieldKey);
      if (!targetField || text === BACK || value === '/back') {
        session.phase = 'field';
        session.editFieldKey = null;
        session.index = fields.length;
        return show(session, '', { canAddProject });
      }
      const skipping = text === SKIP || value === '/skip';
      if (skipping && !targetField.optional) {
        return show(session, 'الخانة دي مطلوبة.\n\n', { canAddProject });
      }
      const next = skipping ? null : text === KEEP ? session.values[targetField.key] : readValue(targetField, text, time);
      if (next == null && !skipping) {
        return show(session, 'اكتب قيمة صحيحة للخانة دي.\n\n', { canAddProject });
      }
      session.values[targetField.key] = next;
      session.phase = 'field';
      session.editFieldKey = null;
      session.index = fields.length;
      return show(session, `✓ تم تحديث «${targetField.label}».\n\n`, { canAddProject });
    }

    const field = fields[session.index];
    if (text === BACK || value === '/back') {
      if (session.index > 0) session.index--;
      else if (Object.keys(session.values).length === 0) session.type = null;
      else return show(session, 'دي أول خطوة. تقدر تعدّلها أو تلغي الإدخال.\n\n', { canAddProject });
      return show(session, '', { canAddProject });
    }
    if (!field) {
      if (form.directSubmitTool && text === EDIT_FIELD) {
        session.phase = 'edit_pick';
        return show(session, '', { canAddProject });
      }
      if (form.directSubmitTool && (text === SUBMIT_DIRECT || text === DONE || value === '/done')) {
        const submitCall = {
          name: form.directSubmitTool,
          args: buildDirectSubmitArgs(form, session.values),
        };
        clear({ chatId, userId });
        return {
          text: '⏳ جارٍ تجهيز كارت التأكيد النهائي...',
          replyMarkup: NO_KEYBOARD,
          submitCall,
        };
      }
      if (text === DONE || value === '/done') {
        clear({ chatId, userId });
        return { text: 'انتهت المعاينة. تقدر ترجع للملخص فوق أو تبدأ عملية جديدة بـ /add.', replyMarkup: NO_KEYBOARD };
      }
      return show(
        session,
        form.directSubmitTool
          ? 'اختار «✅ تجهيز للتأكيد والحفظ» أو «✏️ تعديل خانة» أو «رجوع».\n\n'
          : 'اختار «رجوع» للتعديل أو «إنهاء المعاينة».\n\n',
        { canAddProject }
      );
    }

    const skipping = text === SKIP || value === '/skip';
    const previous = session.values[field.key];
    if (!text) return show(session, 'اكتب الإجابة كنص أو استخدم الاختيارات.\n\n', { canAddProject });
    if (skipping && !field.optional) return show(session, 'الخانة دي مطلوبة.\n\n', { canAddProject });
    if (text === DONE || text === SUBMIT_DIRECT || (value.startsWith('/') && !skipping)) {
      return show(session, 'كمّل الخانة الحالية، أو اختار رجوع أو إلغاء.\n\n', { canAddProject });
    }
    let next = skipping ? null : text === KEEP ? previous : readValue(field, text, time);
    if (next == null && !skipping) return show(session, 'اكتب قيمة صحيحة للخانة دي.\n\n', { canAddProject });

    // لو المستخدم اختار مشروعاً من أزرار الميزانية أو أمر الشغل مثل «فيلا 602 (AM)» -> نطبّعه للاسم الرسمي ونربط targetProject
    if ((session.type === 'budget' || session.type === 'job_order') && field.key === 'site_ref' && next) {
      const projectsList = session.type === 'job_order'
        ? (session.jobOrderCatalog?.projects || [])
        : (session.budgetCatalog?.projects || []);
      const matched = findProjectFromChoice(projectsList, next);
      if (matched) {
        session.targetProject = matched;
        next = matched.Property || matched.project_name || next;
      } else {
        session.targetProject = null;
        next = next.replace(/\s*\([^)]*\)\s*$/, '').trim();
      }
      if (session.type === 'job_order') {
        session.selectedBoq = null;
      }
    }

    // في أمر الشغل: عند اختيار بند المقايسة -> نربط selectedBoq الرسمي وننظف اسم البند من رقم الميزانية
    if (session.type === 'job_order' && field.key === 'work_item' && next) {
      const subRows = getProjectBoqSubItems(session.jobOrderCatalog?.boqBudgets || [], session.targetProject?.id);
      const matchedBoq = findBoqFromChoice(subRows, next);
      if (matchedBoq) {
        session.selectedBoq = matchedBoq;
        next = matchedBoq.work_item;
      } else {
        session.selectedBoq = null;
        next = next.replace(/\s*\([\d,.\s]+\)\s*$/, '').trim();
      }
    }

    if (next !== previous) {
      session.values[field.key] = next;
      for (const dependent of form.fields.filter(item => item.dependsOn === field.key || item.dependsOnValue?.key === field.key)) {
        delete session.values[dependent.key];
      }
    }
    session.index++;

    // 1) في المشاريع: بعد إدخال نوع النموذج (unit_type) -> اعرض قوالب المشاريع المشابهة
    if (
      session.type === 'project' &&
      field.key === 'unit_type' &&
      next &&
      Array.isArray(session.companyProjects) &&
      session.companyProjects.length > 0
    ) {
      const templates = buildModelTemplates(session.companyProjects, next, 6);
      if (templates.length > 0) {
        session.templates = templates;
        session.phase = 'template_pick';
        return show(session, '', { canAddProject });
      }
    }

    // 2) في الميزانية: بعد اختيار المشروع (site_ref) -> اعرض قوالب الميزانية المشابهة (نفس النموذج أولاً!)
    if (
      session.type === 'budget' &&
      field.key === 'site_ref' &&
      next &&
      session.budgetCatalog &&
      Array.isArray(session.budgetCatalog.boqBudgets) &&
      session.budgetCatalog.boqBudgets.length > 0
    ) {
      const templates = buildBudgetTemplates({
        targetProject: session.targetProject,
        projects: session.budgetCatalog.projects,
        boqBudgets: session.budgetCatalog.boqBudgets,
      });
      if (templates.length > 0) {
        session.templates = templates;
        session.phase = 'template_pick';
        return show(session, '', { canAddProject });
      }
    }

    return show(session, '', { canAddProject });
  }

  return { handle, clear, hasActiveSession, isProjectFlow, isBudgetFlow, isJobOrderFlow };
}

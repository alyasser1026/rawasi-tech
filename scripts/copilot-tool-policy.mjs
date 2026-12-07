import { TOOL_STATUS, isToolFlagEnabled, registryEntry } from './copilot-tool-registry.mjs';
import { getBotSettings, resolveCompanyCurrencyLabel } from './copilot-bot-settings.mjs';
import { SECTIONS, allowedSectionsFor, formatSectionReply, validateQueryArgs } from './copilot-section-query.mjs';
import { validateWebsiteArgs } from './copilot-website-knowledge.mjs';
import { normalizeFlexibleDateToken } from './copilot-natural-entries.mjs';

function resolveCurrency(result, access) {
  return resolveCompanyCurrencyLabel({
    companyId: access?.companyId,
    companyName: access?.companyName,
    currency: result?.currency_label || result?.currency || access?.companyCurrency,
  });
}

const CHECKLIST = 'get_engineering_checklist_and_specs';
const LABOR = 'get_labor_daily_logs';
const TAREEHA = 'get_tareeha_deficits';
const PROJECTS = 'get_all_projects_and_villas';
const DAILY_REPORT = 'get_daily_comprehensive_report';
const ADD_LABOR = 'add_labor_daily_log_draft';
const ADD_EXPENSE = 'add_expense_draft';
const ADD_PAYMENT_VOUCHER = 'add_payment_voucher_draft';
const ADD_JOURNAL = 'add_journal_entry_draft';
const ADD_JOB_ORDER = 'add_job_order_draft';
const ADD_PARTNER = 'add_partner';
const ADD_PROJECT = 'add_project';
const ADD_BOQ_BUDGET = 'add_boq_budget';
const UPDATE_OPERATION = 'update_operation_draft';
const QUERY = 'query_company_data';
const WEBSITE = 'get_public_website_info';
/** أدوار البوت اللي ما بتشوفش مبالغ في استعلام الأقسام. */
const NO_MONEY_ROLES = new Set(['engineer', 'viewer']);
export function canSeeQueryMoney(access) {
  return !NO_MONEY_ROLES.has(access?.telegramRole);
}
export function allowedQuerySections(access) {
  return allowedSectionsFor(module => hasModulePermission(access, module, 'view'), canSeeQueryMoney(access));
}
const DAY_MS = 86_400_000;
const TOOLS_ENABLED = process.env.COPILOT_TOOLS_ENABLED !== 'false';

export function getCopilotDate(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone: 'Asia/Riyadh', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now);
  const part = type => parts.find(value => value.type === type).value;
  return [part('year'), part('month'), part('day')].join('-');
}

export function getCopilotYesterdayDate(now = new Date()) {
  return getCopilotDate(new Date(now.getTime() - DAY_MS));
}

/** Mirrors rawasi_private.can_access: permissions[module] is an action array or an {action: true} map. */
export function hasModulePermission(access, moduleName, action = 'view') {
  if (access?.fullCompanyAccess === true) return true;
  const actions = access?.permissions?.[moduleName];
  return Array.isArray(actions) ? actions.includes(action) : actions?.[action] === true;
}

/** Registry-driven gate: status, own flag, company scope and module permission (= the table's RLS module). */
function passesGates(entry, access) {
  if (!entry || !isToolFlagEnabled(entry)) return false;
  if (!entry.requiresCompany && !entry.permission) return true;
  if (!access?.companyId || !access.userId) return false;
  const required = [...(entry.permission ? [entry.permission] : []), ...(entry.requiredPermissions ?? [])];
  return required.every(({ module, action }) => hasModulePermission(access, module, action));
}

function isEnabled(name, access) {
  if (!TOOLS_ENABLED) return false;
  const entry = registryEntry(name);
  const declared = entry?.declaration && (entry.status === TOOL_STATUS.ACTIVE || entry.status === TOOL_STATUS.PILOT);
  return Boolean(declared) && passesGates(entry, access);
}

/** Same gate the model's tool calls go through — for flows outside the model. */
export function canUseCopilotTool(name, access) {
  return isEnabled(name, access);
}

/** Gate for internal (never declared) tools used by server-side flows such as /pdf. */
export function canUseInternalTool(name, access) {
  if (!TOOLS_ENABLED) return false;
  const entry = registryEntry(name);
  return entry?.status === TOOL_STATUS.INTERNAL && passesGates(entry, access);
}

export function getEnabledCopilotDeclarations(declarations, access) {
  if (!TOOLS_ENABLED) return [];
  return declarations.filter(({ name }) => isEnabled(name, access));
}

/**
 * رسائل الأدوات المكتوبة للمستخدم (عامل مش مسجل، «تقصد مين؟»، بند مش في المقايسة…) بتوصله زي ما هي.
 * أي خطأ تقني (رسائل قاعدة البيانات أو الشبكة) بيفضل مخفي ورا الرسالة العامة.
 */
function userFacingToolError(error) {
  if (typeof error !== 'string') return null;
  const text = error.trim();
  if (!text || text.length > 700 || !/[\u0600-\u06FF]/.test(text)) return null;
  if (/[{}]|https?:|violates|duplicate key|relation |column |syntax error|permission denied|jwt|PGRST|stack/i.test(text)) return null;
  if (/^تعذّر جلب البيانات|^بيانات فاي تك غير متاحة/.test(text)) return null;
  return text;
}

function safeText(value, maxLength) {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  return text && text.length <= maxLength && !/[\u0000-\u001f\u007f]/.test(text) ? text : null;
}

function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = new Date(value + 'T00:00:00Z');
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value ? parsed : null;
}

function resolveDateToken(value, now = new Date()) {
  if (typeof value !== 'string') return null;
  return normalizeFlexibleDateToken(value, now);
}

function getToolArgs(name, supplied, now) {
  if (!supplied || typeof supplied !== 'object' || Array.isArray(supplied)) return null;
  if (name === CHECKLIST) {
    if (Object.keys(supplied).some(key => !['item_name', 'topic'].includes(key))) return null;
    const item = safeText(supplied.item_name, 120);
    const topic = supplied.topic === undefined ? null : safeText(supplied.topic, 120);
    return item && (topic || supplied.topic === undefined) ? { item_name: item, ...(topic && { topic }) } : null;
  }

  if (name === QUERY) return validateQueryArgs(supplied, value => resolveDateToken(value, now));
  if (name === WEBSITE) return validateWebsiteArgs(supplied);

  if (name === TAREEHA) {
    // لا تقبل أي args من المستخدم — company_id في الـ closure
    if (Object.keys(supplied).length !== 0) return null;
    return {};
  }

  if (name === PROJECTS) {
    if (Object.keys(supplied).some(key => !['filter_mode', 'date'].includes(key))) return null;
    const filterMode = ['all', 'worked_today', 'active_in_progress', 'models', 'partners'].includes(supplied.filter_mode)
      ? supplied.filter_mode
      : 'all';
    const date = supplied.date !== undefined ? resolveDateToken(supplied.date, now) : getCopilotDate(now);
    return date ? { filter_mode: filterMode, date } : null;
  }

  if (name === DAILY_REPORT) {
    if (Object.keys(supplied).some(key => !['date', 'villa_filter'].includes(key))) return null;
    const date = supplied.date !== undefined ? resolveDateToken(supplied.date, now) : getCopilotDate(now);
    if (!date) return null;
    const villaFilter = supplied.villa_filter !== undefined ? safeText(supplied.villa_filter, 80) : null;
    return { date, ...(villaFilter ? { villa_filter: villaFilter } : {}) };
  }

  if (name === ADD_LABOR) {
    const allowedKeys = [
      'worker_name', 'helper_name', 'helper_wage', 'skill_level',
      'work_item', 'site_ref', 'job_order', 'tareeha', 'productivity',
      'daily_wage', 'attendance_value', 'unit', 'work_date', 'notes', 'sub_contractor',
      'debit_account', 'credit_account', 'payment_method'
    ];
    if (Object.keys(supplied).some(key => !allowedKeys.includes(key))) return null;
    const workerName = safeText(supplied.worker_name, 80);
    if (!workerName) return null;
    const workDate = supplied.work_date !== undefined ? resolveDateToken(supplied.work_date, now) : getCopilotDate(now);
    if (!workDate) return null;
    return {
      worker_name: workerName,
      work_date: workDate,
      ...(safeText(supplied.helper_name, 80) ? { helper_name: safeText(supplied.helper_name, 80) } : {}),
      ...(safeText(supplied.skill_level, 40) ? { skill_level: safeText(supplied.skill_level, 40) } : {}),
      ...(safeText(supplied.work_item, 200) ? { work_item: safeText(supplied.work_item, 200) } : {}),
      ...(safeText(supplied.site_ref, 80) ? { site_ref: safeText(supplied.site_ref, 80) } : {}),
      ...(safeText(supplied.job_order, 80) ? { job_order: safeText(supplied.job_order, 80) } : {}),
      ...(safeText(supplied.unit, 20) ? { unit: safeText(supplied.unit, 20) } : {}),
      ...(safeText(supplied.sub_contractor, 80) ? { sub_contractor: safeText(supplied.sub_contractor, 80) } : {}),
      ...(safeText(supplied.notes, 200) ? { notes: safeText(supplied.notes, 200) } : {}),
      ...(safeText(supplied.debit_account, 100) ? { debit_account: safeText(supplied.debit_account, 100) } : {}),
      ...(safeText(supplied.credit_account, 100) ? { credit_account: safeText(supplied.credit_account, 100) } : {}),
      ...(safeText(supplied.payment_method, 40) ? { payment_method: safeText(supplied.payment_method, 40) } : {}),
      ...(Number.isFinite(Number(supplied.tareeha)) ? { tareeha: Number(supplied.tareeha) } : {}),
      ...(Number.isFinite(Number(supplied.productivity)) ? { productivity: Number(supplied.productivity) } : {}),
      ...(Number.isFinite(Number(supplied.daily_wage)) ? { daily_wage: Number(supplied.daily_wage) } : {}),
      ...(Number.isFinite(Number(supplied.helper_wage)) ? { helper_wage: Number(supplied.helper_wage) } : {}),
      ...(Number.isFinite(Number(supplied.attendance_value)) ? { attendance_value: Number(supplied.attendance_value) } : {}),
    };
  }

  if (name === ADD_EXPENSE) {
    const allowedKeys = [
      'description', 'total_price', 'quantity', 'unit_price',
      'site_ref', 'work_item', 'job_order_id', 'main_category',
      'creditor_account', 'payment_account', 'debit_account', 'credit_account',
      'payee_name', 'payment_method', 'is_paid', 'exp_date', 'vat_amount', 'discount_amount',
      'paid_amount', 'notes'
    ];
    if (Object.keys(supplied).some(key => !allowedKeys.includes(key))) return null;
    const description = safeText(supplied.description, 160);
    const totalPrice = Number(supplied.total_price);
    if (!description || !Number.isFinite(totalPrice) || totalPrice <= 0) return null;
    const expDate = supplied.exp_date !== undefined ? resolveDateToken(supplied.exp_date, now) : getCopilotDate(now);
    if (!expDate) return null;
    const resolvedCreditorAccount =
      safeText(supplied.creditor_account, 100) || safeText(supplied.debit_account, 100);
    const resolvedPaymentAccount =
      safeText(supplied.payment_account, 100) || safeText(supplied.credit_account, 100);
    return {
      description,
      total_price: totalPrice,
      exp_date: expDate,
      ...(Number.isFinite(Number(supplied.quantity)) && Number(supplied.quantity) > 0 ? { quantity: Number(supplied.quantity) } : { quantity: 1 }),
      ...(Number.isFinite(Number(supplied.unit_price)) && Number(supplied.unit_price) > 0 ? { unit_price: Number(supplied.unit_price) } : {}),
      ...(Number.isFinite(Number(supplied.vat_amount)) && Number(supplied.vat_amount) >= 0 ? { vat_amount: Number(supplied.vat_amount) } : { vat_amount: 0 }),
      ...(Number.isFinite(Number(supplied.discount_amount)) && Number(supplied.discount_amount) >= 0 ? { discount_amount: Number(supplied.discount_amount) } : {}),
      ...(Number.isFinite(Number(supplied.paid_amount)) && Number(supplied.paid_amount) >= 0 ? { paid_amount: Number(supplied.paid_amount) } : {}),
      ...(typeof supplied.is_paid === 'boolean' ? { is_paid: supplied.is_paid } : {}),
      ...(safeText(supplied.site_ref, 80) ? { site_ref: safeText(supplied.site_ref, 80) } : {}),
      ...(safeText(supplied.work_item, 200) ? { work_item: safeText(supplied.work_item, 200) } : {}),
      ...(safeText(supplied.job_order_id, 80) ? { job_order_id: safeText(supplied.job_order_id, 80) } : {}),
      ...(safeText(supplied.main_category, 80) ? { main_category: safeText(supplied.main_category, 80) } : {}),
      ...(resolvedCreditorAccount ? { creditor_account: resolvedCreditorAccount } : {}),
      ...(resolvedPaymentAccount ? { payment_account: resolvedPaymentAccount } : {}),
      ...(safeText(supplied.payee_name, 80) ? { payee_name: safeText(supplied.payee_name, 80) } : {}),
      ...(safeText(supplied.payment_method, 40) ? { payment_method: safeText(supplied.payment_method, 40) } : {}),
      ...(safeText(supplied.notes, 200) ? { notes: safeText(supplied.notes, 200) } : {}),
    };
  }

  if (name === ADD_PAYMENT_VOUCHER) {
    const allowedKeys = [
      'payee_name', 'amount', 'payment_method', 'site_ref',
      'description', 'debit_account', 'credit_account', 'date',
      'reference_no', 'notes'
    ];
    if (Object.keys(supplied).some(key => !allowedKeys.includes(key))) return null;
    const payeeName = safeText(supplied.payee_name, 100);
    const amount = Number(supplied.amount);
    if (!payeeName || !Number.isFinite(amount) || amount <= 0) return null;
    const date = supplied.date !== undefined ? resolveDateToken(supplied.date, now) : getCopilotDate(now);
    return {
      payee_name: payeeName,
      amount,
      date: date || getCopilotDate(now),
      ...(safeText(supplied.payment_method, 40) ? { payment_method: safeText(supplied.payment_method, 40) } : {}),
      ...(safeText(supplied.site_ref, 80) ? { site_ref: safeText(supplied.site_ref, 80) } : {}),
      ...(safeText(supplied.description, 160) ? { description: safeText(supplied.description, 160) } : {}),
      ...(safeText(supplied.debit_account, 100) ? { debit_account: safeText(supplied.debit_account, 100) } : {}),
      ...(safeText(supplied.credit_account, 100) ? { credit_account: safeText(supplied.credit_account, 100) } : {}),
      ...(safeText(supplied.reference_no, 60) ? { reference_no: safeText(supplied.reference_no, 60) } : {}),
      ...(safeText(supplied.notes, 200) ? { notes: safeText(supplied.notes, 200) } : {}),
    };
  }

  if (name === ADD_JOURNAL) {
    const description = safeText(supplied.description, 200);
    const amount = Number(supplied.amount);
    if (!description || !Number.isFinite(amount) || amount <= 0) return null;
    const entryDate = supplied.entry_date !== undefined ? resolveDateToken(supplied.entry_date, now) : getCopilotDate(now);
    return {
      description,
      amount,
      entry_date: entryDate || getCopilotDate(now),
      ...(safeText(supplied.debit_account, 100) ? { debit_account: safeText(supplied.debit_account, 100) } : {}),
      ...(safeText(supplied.credit_account, 100) ? { credit_account: safeText(supplied.credit_account, 100) } : {}),
      ...(safeText(supplied.site_ref, 100) ? { site_ref: safeText(supplied.site_ref, 100) } : {}),
    };
  }

  if (name === ADD_JOB_ORDER) {
    const workItem = safeText(supplied.work_item, 200);
    const assignedQty = supplied.assigned_qty !== undefined && supplied.assigned_qty !== null && supplied.assigned_qty !== ''
      ? Number(supplied.assigned_qty)
      : 0;
    if (!workItem) return null;
    if (assignedQty < 0 || !Number.isFinite(assignedQty)) return null;
    const startDate = supplied.start_date !== undefined ? resolveDateToken(supplied.start_date, now) : getCopilotDate(now);
    const retentionNum = supplied.retention_percent !== undefined && supplied.retention_percent !== null && supplied.retention_percent !== ''
      ? Number(supplied.retention_percent)
      : null;
    return {
      work_item: workItem,
      ...(assignedQty > 0 ? { assigned_qty: assignedQty } : {}),
      start_date: startDate || getCopilotDate(now),
      ...(supplied.unit_price !== undefined && supplied.unit_price !== null && supplied.unit_price !== '' && Number.isFinite(Number(supplied.unit_price)) ? { unit_price: Number(supplied.unit_price) } : {}),
      ...(retentionNum !== null && Number.isFinite(retentionNum) && retentionNum >= 0 && retentionNum <= 100 ? { retention_percent: retentionNum } : {}),
      ...(safeText(supplied.status, 40) ? { status: safeText(supplied.status, 40) } : {}),
      ...(safeText(supplied.contractor_name, 100) ? { contractor_name: safeText(supplied.contractor_name, 100) } : {}),
      ...(safeText(supplied.site_ref, 100) ? { site_ref: safeText(supplied.site_ref, 100) } : {}),
      ...(safeText(supplied.executor_type, 50) ? { executor_type: safeText(supplied.executor_type, 50) } : {}),
      ...(safeText(supplied.notes, 200) ? { notes: safeText(supplied.notes, 200) } : {}),
    };
  }

  if (name === ADD_PARTNER) {
    const partnerName = safeText(supplied.name, 120);
    if (!partnerName) return null;
    return {
      name: partnerName,
      ...(safeText(supplied.partner_type, 50) ? { partner_type: safeText(supplied.partner_type, 50) } : {}),
      ...(safeText(supplied.job_role, 80) ? { job_role: safeText(supplied.job_role, 80) } : {}),
      ...(safeText(supplied.phone, 40) ? { phone: safeText(supplied.phone, 40) } : {}),
      ...(Number.isFinite(Number(supplied.daily_wage)) ? { daily_wage: Number(supplied.daily_wage) } : {}),
      ...(safeText(supplied.code, 40) ? { code: safeText(supplied.code, 40) } : {}),
      ...(safeText(supplied.identity_number, 50) ? { identity_number: safeText(supplied.identity_number, 50) } : {}),
      ...(safeText(supplied.vat_number, 50) ? { vat_number: safeText(supplied.vat_number, 50) } : {}),
      ...(safeText(supplied.address, 150) ? { address: safeText(supplied.address, 150) } : {}),
    };
  }

  if (name === ADD_PROJECT) {
    const propertyName = safeText(supplied.property_name ?? supplied.Property ?? supplied.name, 140);
    if (!propertyName) return null;
    const posNum = (v) => (v !== undefined && v !== null && v !== '' && Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : null);
    const startDate = supplied.start_date !== undefined ? resolveDateToken(String(supplied.start_date), now) : null;
    const endDate = supplied.end_date !== undefined ? resolveDateToken(String(supplied.end_date), now) : null;
    const unitArea = posNum(supplied.unit_area);
    const contractValue = posNum(supplied.contract_value);
    const downPayment = posNum(supplied.down_payment);
    return {
      property_name: propertyName,
      ...(safeText(supplied.project_code, 40) ? { project_code: safeText(supplied.project_code, 40) } : {}),
      ...(safeText(supplied.client_name, 140) ? { client_name: safeText(supplied.client_name, 140) } : {}),
      ...(safeText(supplied.unit_type, 60) ? { unit_type: safeText(supplied.unit_type, 60) } : {}),
      ...(unitArea !== null ? { unit_area: unitArea } : {}),
      ...(contractValue !== null ? { contract_value: contractValue } : {}),
      ...(downPayment !== null ? { down_payment: downPayment } : {}),
      ...(safeText(supplied.project_manager, 100) ? { project_manager: safeText(supplied.project_manager, 100) } : {}),
      ...(safeText(supplied.engineer_in_charge, 100) ? { engineer_in_charge: safeText(supplied.engineer_in_charge, 100) } : {}),
      ...(safeText(supplied.engineer_phone, 40) ? { engineer_phone: safeText(supplied.engineer_phone, 40) } : {}),
      ...(safeText(supplied.location_address, 200) ? { location_address: safeText(supplied.location_address, 200) } : {}),
      ...(startDate ? { start_date: startDate } : {}),
      ...(endDate ? { end_date: endDate } : {}),
      ...(safeText(supplied.status, 60) ? { status: safeText(supplied.status, 60) } : {}),
      ...(safeText(supplied.current_stage, 80) ? { current_stage: safeText(supplied.current_stage, 80) } : {}),
      ...(safeText(supplied.notes, 500) ? { notes: safeText(supplied.notes, 500) } : {}),
    };
  }

  if (name === ADD_BOQ_BUDGET) {
    const siteRef = safeText(supplied.site_ref, 120);
    const workItem = safeText(supplied.work_item, 180);
    if (!siteRef || !workItem) return null;
    const nonNeg = (v) => (v !== undefined && v !== null && v !== '' && Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : null);
    const contractQuantity = nonNeg(supplied.contract_quantity);
    const unitContractPrice = nonNeg(supplied.unit_contract_price);
    const retentionPercentage = nonNeg(supplied.retention_percentage);
    const estLabor = nonNeg(supplied.estimated_labor_cost);
    const estMaterial = nonNeg(supplied.estimated_material_cost);
    const estSub = nonNeg(supplied.estimated_subcontractor_cost);
    const estExp = nonNeg(supplied.estimated_expenses_cost);
    const techCount = nonNeg(supplied.tech_count);
    const techWage = nonNeg(supplied.tech_daily_wage);
    const techDays = nonNeg(supplied.tech_days);
    const helperCount = nonNeg(supplied.helper_count);
    const helperWage = nonNeg(supplied.helper_daily_wage);
    const helperDays = nonNeg(supplied.helper_days);
    return {
      site_ref: siteRef,
      work_item: workItem,
      ...(safeText(supplied.unit, 40) ? { unit: safeText(supplied.unit, 40) } : {}),
      ...(safeText(supplied.main_category, 120) ? { main_category: safeText(supplied.main_category, 120) } : {}),
      ...(safeText(supplied.sub_category, 120) ? { sub_category: safeText(supplied.sub_category, 120) } : {}),
      ...(safeText(supplied.boq_item_id, 60) ? { boq_item_id: safeText(supplied.boq_item_id, 60) } : {}),
      ...(contractQuantity !== null ? { contract_quantity: contractQuantity } : {}),
      ...(unitContractPrice !== null ? { unit_contract_price: unitContractPrice } : {}),
      ...(retentionPercentage !== null ? { retention_percentage: retentionPercentage } : {}),
      ...(estLabor !== null ? { estimated_labor_cost: estLabor } : {}),
      ...(estMaterial !== null ? { estimated_material_cost: estMaterial } : {}),
      ...(estSub !== null ? { estimated_subcontractor_cost: estSub } : {}),
      ...(estExp !== null ? { estimated_expenses_cost: estExp } : {}),
      ...(techCount !== null ? { tech_count: techCount } : {}),
      ...(techWage !== null ? { tech_daily_wage: techWage } : {}),
      ...(techDays !== null ? { tech_days: techDays } : {}),
      ...(helperCount !== null ? { helper_count: helperCount } : {}),
      ...(helperWage !== null ? { helper_daily_wage: helperWage } : {}),
      ...(helperDays !== null ? { helper_days: helperDays } : {}),
    };
  }

  if (name === UPDATE_OPERATION) {
    const recordIdentifier = safeText(supplied.record_identifier, 100);
    if (!recordIdentifier) return null;
    return {
      record_identifier: recordIdentifier,
      ...(safeText(supplied.operation_type, 50) ? { operation_type: safeText(supplied.operation_type, 50) } : {}),
      ...(Number.isFinite(Number(supplied.new_amount)) ? { new_amount: Number(supplied.new_amount) } : {}),
      ...(Number.isFinite(Number(supplied.new_quantity)) ? { new_quantity: Number(supplied.new_quantity) } : {}),
      ...(Number.isFinite(Number(supplied.new_unit_price)) ? { new_unit_price: Number(supplied.new_unit_price) } : {}),
      ...(safeText(supplied.new_site_ref, 100) ? { new_site_ref: safeText(supplied.new_site_ref, 100) } : {}),
      ...(safeText(supplied.new_description, 200) ? { new_description: safeText(supplied.new_description, 200) } : {}),
      ...(safeText(supplied.new_account, 100) ? { new_account: safeText(supplied.new_account, 100) } : {}),
      ...(safeText(supplied.new_contractor, 100) ? { new_contractor: safeText(supplied.new_contractor, 100) } : {}),
      ...(safeText(supplied.new_notes, 200) ? { new_notes: safeText(supplied.new_notes, 200) } : {}),
    };
  }

  if (name === 'switch_company') {
    const ident = safeText(supplied?.company_identifier, 100);
    return { company_identifier: ident || '1' };
  }

  if (name !== LABOR) return null;
  const isFieldOpsMode = process.env.COPILOT_LIVE_FIELD_OPS_ENABLED === 'true';
  const allowedLaborKeys = isFieldOpsMode
    ? ['date', 'start_date', 'end_date', 'worker_name', 'site_ref']
    : ['date', 'start_date', 'end_date', 'worker_name'];
  if (Object.keys(supplied).some(key => !allowedLaborKeys.includes(key))) return null;
  const { date, start_date: start, end_date: end, worker_name: worker, site_ref: site } = supplied;
  const workerName = worker === undefined ? null : safeText(worker, 80);
  if (worker !== undefined && (!workerName || !/^[\p{L}\p{M}\p{N} .'\u2019-]+$/u.test(workerName))) return null;
  const siteRef = isFieldOpsMode && site !== undefined ? safeText(site, 80) : null;
  const workerFilter = {
    ...(workerName ? { worker_name: workerName } : {}),
    ...(siteRef ? { site_ref: siteRef } : {}),
  };

  if (date !== undefined) {
    if (start !== undefined || end !== undefined) return null;
    if (['today', 'اليوم', 'النهاردة', 'النهارده'].includes(date)) {
      return { date: getCopilotDate(now), ...workerFilter };
    }
    if (isFieldOpsMode && ['yesterday', 'امبارح', 'إمبارح', 'أمس', 'امس'].includes(date)) {
      return { date: getCopilotYesterdayDate(now), ...workerFilter };
    }
    return validDate(date) ? { date, ...workerFilter } : null;
  }

  if (isFieldOpsMode && start === undefined && end === undefined) {
    return { date: getCopilotDate(now), ...workerFilter };
  }

  const resolvedStart = isFieldOpsMode ? resolveDateToken(start, now) : start;
  const resolvedEnd = isFieldOpsMode ? resolveDateToken(end, now) : end;
  const first = validDate(resolvedStart);
  const last = validDate(resolvedEnd);
  if (!first || !last || last < first || last - first >= 31 * DAY_MS) return null;
  return { start_date: resolvedStart, end_date: resolvedEnd, ...workerFilter };
}

function formatProjectsReply(result, companyLabel, cur = 'ر.س') {
  const mode = result.filter_mode || 'all';
  const dateChecked = result.date_checked || '';
  const allProjects = Array.isArray(result.all_projects) ? result.all_projects : [];
  const workedToday = Array.isArray(result.worked_today_projects) ? result.worked_today_projects : [];
  const partners = Array.isArray(result.partners_list) ? result.partners_list : [];
  const s = getBotSettings();
  const isMozza = Boolean(s.mozzaModeEnabled);
  const pet = s.mozzaNickname || 'يا محاميحو';
  const addr = isMozza ? pet : 'يا باشمهندس';

  if (mode === 'partners') {
    const byType = {};
    for (const pt of partners) {
      const t = pt.partner_type || 'مش متحدد';
      if (!byType[t]) byType[t] = [];
      byType[t].push(pt);
    }
    const pLines = [
      isMozza
        ? `💖 من عيوني ${pet}! دي قايمة كل الشركاء والمقاولين والعمالة اللي متسجلين عندنا في ${companyLabel}:`
        : `👥 قايمة الشركاء والمقاولين والعمالة المتسجلين عندنا — ${companyLabel}`,
      `إجمالي الأسماء المتسجلة: ${result.partners_count ?? partners.length}`,
    ];
    for (const [typeLabel, list] of Object.entries(byType)) {
      pLines.push(`\n🔹 ${typeLabel} (${list.length}):`);
      for (const item of list.slice(0, 35)) {
        const roleTxt = item.job_role && item.job_role !== '—' ? ` — ${item.job_role}` : '';
        const phoneTxt = item.phone && item.phone !== '—' ? ` (📱 ${item.phone})` : '';
        pLines.push(`  • ${item.name}${roleTxt}${phoneTxt}`);
      }
      if (list.length > 35) pLines.push(`  ... وفيه كمان ${list.length - 35} اسم في نفس القسم.`);
    }
    return pLines.join('\n');
  }

  const lines = [
    ...(isMozza
      ? [`💖 من عيوني ${pet}! جمعتلك كل المشاريع والفلل اللي عندنا أهو:`]
      : [`🏗️ بص ${addr}، ده بيان المشاريع والفلل والمساحات اللي عندنا — ${companyLabel}`]),
    `📅 تاريخ اليوم: ${dateChecked}`,
    `• كل المشاريع المتسجلة عندنا: ${result.total_existing_projects ?? allProjects.length} مشروع (منهم ${result.active_in_progress_count ?? 0} شغالين دلوقتي)`,
    `• الفلل والمشاريع اللي اشتغلنا فيها النهارده (${dateChecked}): ${workedToday.length} مشروع`,
  ];

  if (mode === 'worked_today') {
    if (workedToday.length === 0) {
      lines.push(`\n⚠️ لسه متسجلش أي شغل النهارده (لا عمالة ولا مصروفات ولا خامات) على أي فيلا في يوم ${dateChecked} ${addr}.`);
    } else {
      lines.push('\n📌 الفلل والمشاريع اللي اشتغلنا فيها النهارده:');
      for (const p of workedToday) {
        const act = p.today_activity || {};
        const wagePart = act.wages_available ? ` بحساب ${act.labor_wages || 0} ${cur}` : '';
        lines.push(
          `• ${p.name} (${p.status} — واقفين في مرحلة: ${p.current_stage})` +
          `\n  - المهندس المسؤول: ${p.engineer_in_charge} | مدير المشروع: ${p.project_manager}` +
          `\n  - اللي تم النهارده: عمالة (${act.workers_count || 0})${wagePart} | مصروفات (${act.expenses_count || 0}) بمبلغ ${act.expenses_total || 0} ${cur} | خامات اتصرفت (${act.material_issues_count || 0}) بمبلغ ${act.material_issues_total || 0} ${cur}`
        );
      }
    }
  }

  if (allProjects.length > 0) {
    lines.push('\n📋 كل المشاريع والفلل ونماذجها ومساحاتها:');
    for (const p of allProjects) {
      const act = p.today_activity || {};
      const todayBadge = p.worked_on_date
        ? `✅ اشتغلنا فيها النهارده (${act.workers_count || 0} عامل / مصروفات ${act.expenses_total || 0} ${cur})`
        : '➖ مفيش شغل اتسجل عليها في اليوم ده';
      lines.push(
        `• ${p.name} [كود: ${p.project_code}] — حالتها: ${p.status}` +
        `\n  - النموذج: ${p.unit_type} | المساحة: ${p.unit_area}` +
        `\n  - المرحلة اللي شغالة دلوقتي: ${p.current_stage}` +
        `\n  - المهندس المسؤول: ${p.engineer_in_charge} | مدير المشروع: ${p.project_manager}` +
        (p.contract_value > 0 ? `\n  - قيمة العقد: ${p.contract_value.toLocaleString('en-US')} ${cur}` : '') +
        `\n  - أخبارها النهارده (${dateChecked}): ${todayBadge}`
      );
    }
  } else {
    lines.push('\nمفيش أي مشاريع متسجلة دلوقتي.');
  }

  return lines.join('\n');
}

export const REPORT_PART_SPLIT = '\n\u2063\u2063SPLIT\u2063\u2063\n';
export function splitReportParts(text) {
  return typeof text === 'string' && text.includes(REPORT_PART_SPLIT)
    ? text.split(REPORT_PART_SPLIT).map(p => p.trim()).filter(Boolean)
    : [text];
}

function formatLateEntriesReport(result, companyLabel, cur = 'ر.س') {
  const le = result.late_entries || {};
  const lines = [
    `🕒 تقرير الإضافات المتأخرة — ${companyLabel}`,
    `📅 حركات اتسجلت يوم ${result.report_date} لكن بتاريخ عملية مختلف`,
    '────────────────────────────',
  ];
  let any = false;
  const section = (title, part, line, totalLabel) => {
    if (!part) return;
    if (part.available === false) { lines.push(`${title}: غير متاح (الصلاحية أو المصدر).`); return; }
    const rows = Array.isArray(part.rows) ? part.rows : [];
    if (rows.length === 0) return;
    any = true;
    lines.push(`${title} (${rows.length}${part.total != null ? ` | ${totalLabel}: ${part.total} ${cur}` : ''}):`);
    for (const r of rows.slice(0, 15)) lines.push(`  - ${line(r)} 📅 بتاريخ ${r.date || '—'}`);
    if (rows.length > 15) lines.push(`  … و${rows.length - 15} حركة تانية`);
  };
  section('👷 يوميات عمالة', le.labor, r => `${r.worker_name} | ${r.site_ref} | ${r.work_item}${r.daily_wage != null ? ` | ${r.daily_wage} ${cur}` : ''} (${r.status})`, 'إجمالي اليوميات');
  if (le.labor && Array.isArray(le.labor.rows) && le.labor.rows.length > 0 && le.labor.total_wages != null) lines.push(`  إجمالي يوميات متأخرة: ${le.labor.total_wages} ${cur}`);
  section('🧾 مصروفات', le.expenses, r => `${r.description}: ${r.total_price} ${cur} | ${r.site_ref} | ${r.payee_name} (${r.status})`, 'الإجمالي');
  section('💸 سندات صرف وعُهد', le.payments, r => `${r.voucher_number} | ${r.partner_name} | ${r.amount} ${cur} | ${r.description}${r.category_label ? ` [${r.category_label}]` : ''} (${r.status})`, 'الإجمالي');
  section('💰 سندات قبض', le.receipts, r => `${r.receipt_number} | ${r.partner_name} | ${r.amount} ${cur}`, 'الإجمالي');
  section('📦 صرف خامات', le.materials, r => `${r.issue_number} | ${r.villa} | ${r.contractor} | ${r.total_amount} ${cur}`, 'الإجمالي');
  section('📑 مستخلصات مقاولين', le.claims, r => `${r.claim_number} | ${r.contractor_name} | ${r.projects} | ${r.net_amount} ${cur} (${r.status})`, 'الإجمالي');
  if (!any) lines.push('مفيش أي إضافات متأخرة النهارده. كل الحركات اللي اتسجلت بتاريخ اليوم نفسه ✅');
  return lines.join('\n');
}

function formatProjectsDailyDetailsReport(result, companyLabel, cur = 'ر.س') {
  const list = Array.isArray(result.project_daily_details) ? result.project_daily_details : [];
  if (list.length === 0) return '';

  const lines = [
    `🏗️ تقرير المشاريع اليومي التفصيلي الشامل — ${companyLabel}`,
    `📅 التاريخ: ${result.report_date} | عدد المشاريع: ${list.length}`,
    '════════════════════════════',
  ];

  for (const p of list) {
    const L = p.today_labor || {};
    const E = p.today_expenses || {};
    const V = p.today_vouchers || {};
    const C = p.today_custodies || {};
    const R = p.today_receipts || {};
    const M = p.today_materials || {};
    const SV = p.today_visits || {};
    const CT = p.contractors || {};
    const CM = p.cumulative || {};
    const PS = CM.payment_schedule || {};

    lines.push(
      `🏢 مشروع: ${p.name} [${p.project_code || '—'}]`,
      `• الحالة: ${p.status} | المرحلة: «${p.current_stage}» | الإنجاز: ${p.completion_percentage ?? 0}% | م/ ${p.engineer_in_charge}`,
      `• قيمة العقد: ${(p.contract_value || 0).toLocaleString('en-US')} ${cur} | الميزانية المعتمدة: ${(CM.estimated_budget || p.estimated_budget || 0).toLocaleString('en-US')} ${cur}`
    );

    // حركة اليوم على المشروع
    lines.push(`📌 حركات اليوم (${result.report_date}):`);
    if (L.available === false) {
      lines.push(`  • العمالة: غير متاح (صلاحية labor_logs)`);
    } else if (L.records_count > 0) {
      const wageSummary = L.wages_available === false
        ? 'غير متاح (صلاحية laborcost)'
        : `${L.total_wages ?? 0} ${cur} (فنيين: ${L.tech_days ?? 0} يوم / ${L.tech_cost ?? 0} ${cur} | مساعدين: ${L.helper_days ?? 0} يوم / ${L.helper_cost ?? 0} ${cur})`;
      lines.push(`  👷 العمالة (${L.records_count} يومية / ${L.attendance_days ?? 0} يوم حضور): ${wageSummary}`);
      for (const w of (L.workers || []).slice(0, 10)) {
        const wageTxt = L.wages_available === false ? '' : ` | ${w.daily_wage ?? 0} ${cur}`;
        const prodTxt = w.tareeha != null ? ` | طريحة ${w.tareeha} ومنفذ ${w.productivity ?? 0}` : '';
        lines.push(`    - ${w.worker_name} (${w.role_type}) | ${w.work_item}${wageTxt}${prodTxt} (${w.status})`);
      }
    } else {
      lines.push(`  👷 العمالة اليوم: 0 يومية مسجلة`);
    }

    if (E.available !== false) {
      lines.push(`  🧾 مصروفات المشروع اليوم (${E.count ?? 0}): ${E.total ?? 0} ${cur}`);
      for (const e of (E.items || []).slice(0, 6)) {
        lines.push(`    - ${e.description}: ${e.total_price} ${cur} (${e.main_category} / ${e.status})`);
      }
    }

    if (V.available !== false) {
      lines.push(`  💸 سندات الصرف بالمشروع اليوم (${V.count ?? 0}): ${V.total ?? 0} ${cur}${Number(V.labor_wage_vouchers_total) > 0 ? ` (منها صرف يوميات عمال: ${V.labor_wage_vouchers_total} ${cur})` : ''}`);
      for (const v of (V.items || []).slice(0, 6)) {
        lines.push(`    - ${v.voucher_number} | ${v.partner_name} | ${v.amount} ${cur} | ${v.description} [${v.category_label}]`);
      }
    }

    if (C.available !== false && C.count > 0) {
      lines.push(`  💼 عُهد المشروع اليوم (${C.count}): ${C.total ?? 0} ${cur} (حساب 125 — لا تُحسب كمصروف)`);
      for (const c of (C.items || []).slice(0, 5)) {
        lines.push(`    - ${c.voucher_number} | ${c.partner_name} | ${c.amount} ${cur} | ${c.description}`);
      }
    }

    if (R.available !== false && R.count > 0) {
      lines.push(`  💰 سندات قبض المشروع اليوم (${R.count}): ${R.total ?? 0} ${cur}`);
    }
    if (M.available !== false && M.issues_count > 0) {
      lines.push(`  📦 خامات منصرفة اليوم (${M.issues_count} إذن): ${M.total ?? 0} ${cur}`);
      for (const item of (M.items || []).slice(0, 5)) {
        lines.push(`    - ${item.item_name}: ${item.quantity} ${item.unit} (${item.total_price} ${cur})`);
      }
    }
    if (SV.count > 0) {
      lines.push(`  🦺 زيارات ميدانية اليوم (${SV.count}):`);
      for (const sv of SV.items || []) {
        lines.push(`    - ${sv.title} (${sv.boq_item_name}) | م/ ${sv.inspector_name} — ${sv.status}`);
      }
    }

    const activeOrders = Array.isArray(CT.active_job_orders) ? CT.active_job_orders : [];
    const deliveredOrders = Array.isArray(CT.delivered_job_orders) ? CT.delivered_job_orders : [];
    if (activeOrders.length > 0 || deliveredOrders.length > 0 || (CT.all_subclaims_count || 0) > 0) {
      lines.push(`  📑 المقاولين: أوامر شغل جارية (${activeOrders.length}) | مسلمة (${deliveredOrders.length}) | إجمالي المستخلصات (${CT.all_subclaims_count || 0}: ${(CT.all_subclaims_total || 0).toLocaleString('en-US')} ${cur})`);
    }

    // الموقف التراكمي لحد النهارده + جدول دفعات العميل
    lines.push(`📊 الموقف التراكمي للمشروع حتى ${result.report_date}:`);
    lines.push(
      `  • التكلفة الفعلية التراكمية: ${(CM.total_actual_cost || 0).toLocaleString('en-US')} ${cur} (عمالة ${(CM.actual_labor_cost || 0).toLocaleString('en-US')} | مصروفات ومستخلصات ${(CM.actual_expenses_cost || 0).toLocaleString('en-US')} | مواد ${(CM.actual_material_cost || 0).toLocaleString('en-US')}) | الانحراف: ${(CM.budget_variance || 0) >= 0 ? `+${(CM.budget_variance || 0).toLocaleString('en-US')}` : (CM.budget_variance || 0).toLocaleString('en-US')} ${cur}`
    );
    if (PS.milestones_count > 0) {
      lines.push(
        `  • جدول دفعات العميل: المجدول ${(PS.total_scheduled || 0).toLocaleString('en-US')} ${cur} | المحصل ${(PS.total_received || 0).toLocaleString('en-US')} ${cur} (${PS.collection_rate ?? 0}%) | المتبقي ${(PS.total_remaining || 0).toLocaleString('en-US')} ${cur}${PS.overdue_count > 0 ? ` | ⚠️ متأخر: ${PS.overdue_count} (${(PS.overdue_amount || 0).toLocaleString('en-US')} ${cur})` : ''}`
      );
      if (PS.next_due) {
        lines.push(`  • أقرب دفعة مستحقة: #${PS.next_due.number} «${PS.next_due.title}» — المتبقي ${(PS.next_due.remaining || 0).toLocaleString('en-US')} ${cur} (${PS.next_due.due_date || '—'} — ${PS.next_due.status_label} / ${PS.next_due.days_label})`);
      }
    } else if (Number(PS.total_received) > 0) {
      lines.push(`  • المحصل من العميل حتى الآن: ${(PS.total_received || 0).toLocaleString('en-US')} ${cur}`);
    }
    lines.push('────────────────────────────');
  }

  return lines.join('\n');
}

function formatComprehensiveReportReply(result, companyLabel, cur = 'ر.س') {
  const s1 = result.section_1_labor_today || {};
  const s2 = result.section_2_villas_and_projects || {};
  const s3 = result.section_3_expenses_today || {};
  const s4 = result.section_4_spent_on_labor || {};
  const s5 = result.section_5_materials_issued || {};
  const s6 = result.section_6_contractors_delivered || {};
  const s7 = result.section_7_completed_requests || {};

  const s = getBotSettings();
  const isMozza = Boolean(s.mozzaModeEnabled);
  const pet = s.mozzaNickname || 'يا محاميحو';
  const addr = isMozza ? pet : 'يا باشمهندس';
  const lines = [
    ...(isMozza
      ? [`💖 عيوني ليك ${pet}! ده التقرير اليومي المفصل لكل الشغل والحسابات النهارده:`]
      : [`📊 اتفضل ${addr}، ده التقرير اليومي المفصل الشامل — ${companyLabel}`]),
    `📊 التقرير اليومي المفصل الشامل — ${companyLabel}`,
    `📅 ليوم: ${result.report_date} | الفلل: ${result.villa_filter || 'كل المشاريع والفلل'}`,
    '────────────────────────────',
  ];

  // 1) العمالة
  if (s1.available === false) {
    lines.push(`1️⃣ العمالة اللي نزلت: غير متاح (محتاج صلاحية يوميات العمالة labor_logs).`);
  } else {
    lines.push(`1️⃣ العمالة اللي نزلت النهارده (${s1.records_count ?? 0} يومية / ${s1.unique_workers_count ?? 0} عامل):`);
    if (Array.isArray(s1.workers) && s1.workers.length > 0) {
      const wageSummary = s1.wages_available === false
        ? 'غير متاح (يتطلب صلاحية laborcost)'
        : `${s1.total_daily_wages ?? 0} ${cur}`;
      lines.push(`• إجمالي أيام الحضور: ${s1.total_attendance_days ?? 0} يوم | حساب اليوميات المسجلة: ${wageSummary}`);
      for (const w of s1.workers.slice(0, 15)) {
        const tareehaTxt = w.tareeha != null ? ` | طريحته: ${w.tareeha} وعمل: ${w.productivity ?? 0} (${w.completion_percentage || '—'})` : '';
        const wageTxt = s1.wages_available === false ? '' : ` | يوميته: ${w.daily_wage ?? 0} ${cur}`;
        lines.push(`  - ${w.worker_name} | ${w.site_ref} | شغال في بند: ${w.work_item}${wageTxt} (${w.status})${tareehaTxt}${w.note ? ` ⚠️ ${w.note}` : ''}`);
      }
    } else {
      lines.push(`• لسه متسجلش أي يوميات عمالة النهارده لحد دلوقتي ${addr}.`);
    }
  }

  // 2) الفلل والمشاريع
  lines.push('────────────────────────────');
  if (s2.available === false) {
    lines.push(`2️⃣ الفلل والمشاريع: غير متاح (راجع صلاحية المشاريع projects أو المصدر).`);
  } else {
    lines.push(`2️⃣ الفلل والمشاريع (${s2.worked_today_count ?? 0} فيلا اشتغلنا فيهم النهارده من أصل ${s2.total_company_projects ?? 0} مشاريع عندنا):`);
    if (Array.isArray(s2.worked_today_villas) && s2.worked_today_villas.length > 0) {
      lines.push(`• الفلل اللي كان فيها شغل النهارده: ${s2.worked_today_villas.join(' ، ')}`);
    } else {
      lines.push('• مفيش شغل اتسجل على فلل معينة في اليوم ده.');
    }
    if (Array.isArray(s2.all_company_projects) && s2.all_company_projects.length > 0) {
      lines.push('• حالة الفلل والمشاريع اللي عندنا:');
      for (const p of s2.all_company_projects.slice(0, 10)) {
        lines.push(`  - ${p.name} (${p.status}): واقفة في مرحلة «${p.current_stage}» | نموذج ${p.unit_type} (${p.unit_area}) | م/ ${p.engineer_in_charge}`);
      }
    }
  }

  // 3) المصروفات
  lines.push('────────────────────────────');
  if (s3.available === false) {
    lines.push(`3️⃣ المصروفات المسجلة: غير متاح (راجع صلاحية المصروفات expenses أو المصدر).`);
  } else {
    lines.push(`3️⃣ المصروفات المسجلة النهارده (${s3.expenses_count ?? 0} عملية بمبلغ إجمالي ${s3.total_expenses_amount ?? 0} ${cur}):`);
    if (Array.isArray(s3.expenses_list) && s3.expenses_list.length > 0) {
      for (const e of s3.expenses_list.slice(0, 10)) {
        lines.push(`  - ${e.description}: ${e.total_price} ${cur} | ${e.site_ref} | قسم: ${e.main_category} (${e.status})${e.note ? ` ⚠️ ${e.note}` : ''}`);
      }
    } else {
      lines.push('• مفيش أي مصروفات اتسجلت في اليوم ده.');
    }
  }

  // 4) اليوميات المسجلة للعمال + سندات صرف اليوميات الفعلية (بدون خلط العُهد 125)
  lines.push('────────────────────────────');
  if (s4.available === false) {
    lines.push(`4️⃣ اللي اتصرف للعمالة: غير متاح (يتطلب صلاحيات تكلفة العمالة والمصروفات وسندات الصرف).`);
  } else {
    const wagesTxt = s4.wages_available === false ? 'غير متاح (صلاحية laborcost)' : `${s4.daily_logs_wages_total ?? 0} ${cur}`;
    const vouchersTxt = s4.vouchers_available === false ? 'غير متاح (صلاحية payments)' : `${s4.labor_payment_vouchers_total ?? 0} ${cur}`;
    const expTxt = s4.expenses_available === false ? 'غير متاح (صلاحية expenses)' : `${s4.labor_expenses_total ?? 0} ${cur}`;
    const actualPaid = s4.total_actual_cash_paid_for_labor ?? (
      s4.expenses_available !== false && s4.vouchers_available !== false
        ? (Number(s4.labor_expenses_total ?? 0) + Number(s4.labor_payment_vouchers_total ?? 0))
        : null
    );
    const actualPaidTxt = actualPaid === null || actualPaid === undefined ? 'غير متاح بالكامل' : `${actualPaid} ${cur}`;
    lines.push(
      `4️⃣ اليوميات وسندات صرف العمالة النهارده:`,
      `• اليوميات المسجلة للعمال (labor_daily_logs): ${wagesTxt}`,
      `• سندات صرف يوميات/أجور مصروفة للعمال: ${vouchersTxt}`,
      ...(Number(s4.labor_expenses_total) > 0 || s4.expenses_available === false ? [`• مصروفات عمالة مباشرة: ${expTxt}`] : []),
      `• إجمالي المنصرف الفعلي للعمالة النهارده: ${actualPaidTxt}`
    );
    if (Number(s4.unpaid_daily_wages_today) > 0) {
      lines.push(`• يوميات مستحقة من النهارده لسه لم تُصرف بسند: ${s4.unpaid_daily_wages_today} ${cur}`);
    }
    if (Array.isArray(s4.labor_vouchers_details) && s4.labor_vouchers_details.length > 0) {
      for (const lv of s4.labor_vouchers_details.slice(0, 10)) {
        lines.push(`  - ${lv.voucher_number || 'مسودة'} | ${lv.partner_name} | ${lv.amount} ${cur} | ${lv.description}`);
      }
    }
  }

  // 4-أ) العُهد النقدية المسلّمة النهارده (حساب 125 — مستقلة عن يوميات العمال والمصروفات)
  if (s4.available !== false && Array.isArray(s4.custody_vouchers_today) && s4.custody_vouchers_today.length > 0) {
    lines.push('────────────────────────────');
    lines.push(`💼 العُهد النقدية المسلّمة النهارده (${s4.custody_vouchers_today.length} عهدة بإجمالي ${s4.custody_vouchers_today_total ?? 0} ${cur} — حساب 125، لا تُحسب ضمن اليوميات أو المصروفات):`);
    for (const c of s4.custody_vouchers_today.slice(0, 10)) {
      lines.push(`  - ${c.voucher_number} | ${c.partner_name} | ${c.amount} ${cur} | ${c.description} (${c.status})${c.note ? ` ⚠️ ${c.note}` : ''}`);
    }
  }

  // 4-ب) سندات الصرف والقبض النهارده (بخلاف العُهد)
  if (s4.available !== false && (Array.isArray(s4.non_custody_payment_vouchers_today) || Array.isArray(s4.all_payment_vouchers_today) || s4.receipt_vouchers_today)) {
    lines.push('────────────────────────────');
    const hasSplit = Array.isArray(s4.non_custody_payment_vouchers_today);
    const pv = hasSplit
      ? s4.non_custody_payment_vouchers_today
      : (Array.isArray(s4.all_payment_vouchers_today) ? s4.all_payment_vouchers_today : []);
    const pvTotal = hasSplit ? (s4.non_custody_payment_vouchers_today_total ?? 0) : (s4.all_payment_vouchers_today_total ?? 0);
    const pvNote = Array.isArray(s4.custody_vouchers_today) && s4.custody_vouchers_today.length > 0 ? ' — بخلاف العُهد' : '';
    lines.push(`💸 سندات الصرف النهارده (${pv.length} سند بإجمالي ${pvTotal} ${cur}${pvNote}):`);
    if (pv.length === 0) lines.push('• مفيش سندات صرف مصروفة في اليوم ده.');
    for (const v of pv.slice(0, 15)) {
      const tag = v.category_label ? ` [${v.category_label}]` : '';
      lines.push(`  - ${v.voucher_number} | ${v.partner_name} | ${v.amount} ${cur} | ${v.description}${tag} (${v.status})${v.note ? ` ⚠️ ${v.note}` : ''}`);
    }
    const rv = s4.receipt_vouchers_today;
    if (rv) {
      lines.push(`💰 سندات القبض النهارده (${rv.count} سند بإجمالي ${rv.total} ${cur}):`);
      for (const r of (rv.list || []).slice(0, 10)) {
        lines.push(`  - ${r.receipt_number} | ${r.partner_name} | ${r.amount} ${cur}${r.note ? ` ⚠️ ${r.note}` : ''}`);
      }
    }
  }

  // 5) الخامات اللي اتصرفت
  lines.push('────────────────────────────');
  if (s5.available === false) {
    lines.push(`5️⃣ الخامات اللي اتصرفت من المخازن: غير متاح (راجع صلاحية المخازن وصرف الخامات).`);
  } else {
    lines.push(`5️⃣ الخامات اللي اتصرفت من المخازن (${s5.issues_count_today ?? 0} إذن صرف بمبلغ ${s5.total_materials_cost_today ?? 0} ${cur}):`);
    if (Array.isArray(s5.items_issued) && s5.items_issued.length > 0) {
      for (const item of s5.items_issued.slice(0, 10)) {
        lines.push(`  - ${item.item_name}: سحبنا ${item.quantity} ${item.unit} (بحساب ${item.total_price} ${cur})`);
      }
    } else {
      lines.push('• مفيش خامات اتسحبت أو اتصرفت من المخزن في اليوم ده.');
    }
  }

  // 6) المقاولين اللي اتسلمت والمستخلصات
  lines.push('────────────────────────────');
  if (s6.available === false) {
    lines.push(`6️⃣ المقاولين اللي اتسلمت والمستخلصات وأوامر الشغل: غير متاح (راجع صلاحية أوامر الشغل والمستخلصات).`);
  } else {
    lines.push(
      `6️⃣ المقاولين اللي اتسلمت والمستخلصات وأوامر الشغل:`,
      `• أوامر شغل خلصت واتسلمت: ${s6.orders_available === false ? 'غير متاح' : (s6.delivered_job_orders_count ?? 0)} | أوامر شغل لسه شغالة: ${s6.orders_available === false ? 'غير متاح' : (s6.active_job_orders_count ?? 0)}`,
      `• مستخلصات اتعتمدت: ${s6.claims_available === false ? 'غير متاح' : (s6.approved_subclaims_count ?? 0)} | مستخلصات مستنية المراجعة: ${s6.claims_available === false ? 'غير متاح' : (s6.pending_subclaims_count ?? 0)}`
    );
    if (Array.isArray(s6.delivered_job_orders) && s6.delivered_job_orders.length > 0) {
      for (const o of s6.delivered_job_orders.slice(0, 5)) {
        lines.push(`  - أمر شغل اتسلم #${o.order_number}: المقاول ${o.contractor_name} | ${o.villa} (${o.status})`);
      }
    }
    if (Array.isArray(s6.subclaims_summary) && s6.subclaims_summary.length > 0) {
      for (const c of s6.subclaims_summary.slice(0, 5)) {
        lines.push(`  - مستخلص ${c.claim_number}: المقاول ${c.contractor_name} | ${c.projects} | الصافي بتاعه: ${c.net_amount} ${cur} (${c.status})`);
      }
    }
  }

  // 7) الركوستات والمهام اللي خلصت
  lines.push('────────────────────────────');
  if (s7.available === false) {
    lines.push(`7️⃣ الركوستات والطلبات والمهام اللي خلصت: غير متاح حالياً.`);
  } else {
    lines.push(
      `7️⃣ الركوستات والطلبات والمهام اللي خلصت:`,
      `• الركوستات اللي خلصت واتعتمدت: ${s7.completed_user_requests_count ?? 0} من أصل ${s7.total_user_requests_count ?? 0}`,
      `• التاسكات والمهام اللي خلصت: ${s7.completed_tasks_count ?? 0} من أصل ${s7.total_tasks_count ?? 0}`
    );
    if (Array.isArray(s7.completed_requests) && s7.completed_requests.length > 0) {
      for (const r of s7.completed_requests.slice(0, 5)) {
        lines.push(`  - طلب خلصان [${r.type || 'طلب'}]: ${r.subject || r.category} (${r.status})`);
      }
    } else if (Array.isArray(s7.all_recent_requests) && s7.all_recent_requests.length > 0) {
      lines.push('• آخر الطلبات المتسجلة عندنا:');
      for (const r of s7.all_recent_requests.slice(0, 5)) {
        lines.push(`  - [${r.type || 'طلب'}]: ${r.subject || 'من غير عنوان'} — حالته: ${r.status}`);
      }
    }
  }

  lines.push('────────────────────────────');
  lines.push(
    isMozza
      ? `💌 ده كل اللي تم النهارده بالتفصيل ${pet}! لو عايزني أعدل أي حاجة أو أسجلك عملية جديدة شاور بس يا روحي 😘`
      : `💡 ده ملخص كل اللي تم النهارده ${addr}، لو محتاج تفاصيل أي بند أو تعديل أي عملية قولّي فوراً.`
  );

  return lines.join('\n');
}

function formatAddLaborReply(result, companyLabel, cur = 'ر.س') {
  const s = getBotSettings();
  const isMozza = Boolean(s.mozzaModeEnabled);
  const pet = s.mozzaNickname || 'يا محاميحو';

  // حالة تعدد أوامر الشغل للبند الواحد ومطالبة المستخدم بالاختيار
  if (result.requires_job_order_choice) {
    const jos = result.candidate_job_orders || [];
    const joList = jos.map((j, i) =>
      `  ${i + 1}️⃣ أمر شغل رقم: [${j.order_number}] | المقاول: ${j.contractor} | الحالة: ${j.status}`
    ).join('\n');

    return [
      isMozza ? `⚠️ يا ${pet}، لقيت أكتر من أمر شغل للبند ده في الفيلا دي!` : `⚠️ يا باشمهندس، تم العثور على أكثر من أمر شغل لنفس البند في هذا المشروع:`,
      `🏛️ الموقع / الفيلا: ${result.site_ref}`,
      `🔨 البند: ${result.work_item}`,
      `👷‍♂️ العامل: ${result.worker_name}${result.helper_name ? ` + المساعد: ${result.helper_name}` : ''}`,
      `────────────────────────`,
      `📋 أوامر الشغل المتاحة بالميزانية:`,
      joList,
      `────────────────────────`,
      isMozza
        ? `اختار أمر الشغل اللي يعجبك وقولي: «أمر شغل ${jos[0]?.order_number || 'JO-...' }» وأنا هربطهولك في ثانية يا روحي! 💖`
        : `من فضلك اكتبلي رقم أمر الشغل المطلوب ربطه (مثال: «أمر شغل ${jos[0]?.order_number || 'JO-2026-0001' }») لإتمام الربط المحاسبي بدقة.`
    ].join('\n');
  }

  // حالة تسجيل فني + مساعد معاً (سجلين متوازيين)
  if (result.records && result.records.length > 0) {
    const r1 = result.records[0];
    const r2 = result.records[1];
    const opTag1 = r1.op_number ? `#${r1.op_number}` : (r1.id ? `LAB-${String(r1.id).slice(0, 8).toUpperCase()}` : '#');
    const opTag2 = r2.op_number ? `#${r2.op_number}` : (r2.id ? `LAB-${String(r2.id).slice(0, 8).toUpperCase()}` : '#');

    return [
      isMozza
        ? `💖 عيوني ليك ${pet}! سجلتلك يومية الفني والمساعد معاً في قاعدة البيانات!`
        : `✅ تمام يا باشمهندس، تم تسجيل يومية الفني والمساعد بنجاح:`,
      `الشركة: ${companyLabel}`,
      `━━━━━━━━━━━━━━━━━━━━━━━━`,
      `👨‍🔧 الفني: ${r1.worker_name} ${r1.worker_partner_id ? '(✓ شريك مسجل)' : ''} | اليومية: ${r1.daily_wage} ${cur} [${opTag1}]`,
      `👷‍♂️ المساعد: ${r2.worker_name} ${r2.worker_partner_id ? '(✓ شريك مسجل)' : ''} | اليومية: ${r2.daily_wage} ${cur} [${opTag2}]`,
      `🏛️ الفيلا / الموقع: ${r1.site_ref}`,
      `🔨 البند المنفذ: ${r1.work_item}`,
      r1.job_order_number ? `📋 أمر الشغل المربوط تلقائياً: [${r1.job_order_number}]` : `📋 أمر الشغل: غير محدد`,
      r1.productivity != null ? `⚡ الإنتاجية المنفذة: ${r1.productivity} ${r1.unit}` : null,
      r1.tareeha != null ? `🎯 الطريحة المستهدفة: ${r1.tareeha} ${r1.unit} (${r1.completion_percentage || '—'})` : null,
      r1.notes ? `📝 ملاحظات: ${r1.notes}` : null,
      `• الحالة: مسودات مربوطة بملفات الشركاء وجاهزة للاعتماد في شاشة يوميات العمالة.`,
      `━━━━━━━━━━━━━━━━━━━━━━━━`,
      isMozza
        ? `لو عايز تعدل في أي حاجة قولي: «عدل العملية ${r1.op_number || opTag1} خلي ...» يا قمر!`
        : `💡 للتعديل السريع: اكتب «عدل العملية ${r1.op_number || opTag1} خلي ...» أو اعمل Reply على الرسالة.`
    ].filter(Boolean).join('\n');
  }

  // حالة تسجيل عامل أو فني منفرد
  const r = result.record || {};
  const opTag = r.op_number ? `#${r.op_number}` : (r.id ? `LAB-${String(r.id).slice(0, 8).toUpperCase()}` : '#');
  return [
    isMozza
      ? `💖 عيوني ليك ${pet}، سجلتلك مسودة يومية العامل | العملية رقم [${opTag}]`
      : `✅ تمام يا باشمهندس، سجلتلك مسودة يومية العامل | العملية رقم [${opTag}]`,
    `🔢 رقم العملية للتعديل السريع: ${opTag}`,
    `الشركة: ${companyLabel}`,
    `━━━━━━━━━━━━━━━━━━━━━━━━`,
    `• اسم العامل: ${r.worker_name} ${r.worker_partner_id ? '(✓ شريك مسجل)' : ''}`,
    `• المسمى / المهارة: ${r.skill_level || 'صنايعي'}`,
    `• التاريخ: ${r.work_date}`,
    `• الفيلا / الموقع: ${r.site_ref}`,
    `• البند / العمل: ${r.work_item}`,
    r.job_order_number ? `• أمر الشغل المربوط تلقائياً: [${r.job_order_number}]` : null,
    `• اليومية (الأجر): ${r.daily_wage} ${cur} (حضور: ${r.attendance_value} يوم)`,
    r.debit_account ? `• حساب المدين: ${r.debit_account}` : null,
    r.credit_account ? `• حساب الدائن: ${r.credit_account}` : null,
    r.tareeha != null ? `• الطريحة: ${r.tareeha} ${r.unit} | الإنتاجية المنفذة: ${r.productivity ?? 0} ${r.unit} (${r.completion_percentage || '—'})` : (r.productivity != null ? `• الإنتاجية المنفذة: ${r.productivity} ${r.unit}` : null),
    r.tareeha != null ? `• موقف الطريحة: ${r.tareeha_deficit}` : null,
    r.notes ? `• ملاحظات: ${r.notes}` : null,
    `• الحالة: مسودة جاهزة للمراجعة والاعتماد من شاشة يوميات العمالة أو من الزرار تحت.`,
    `━━━━━━━━━━━━━━━━━━━━━━━━`,
    isMozza
      ? `💌 لو عايزني أعدل فيها أي حاجة يا روحي قولّي بس: «عدل العملية رقم ${r.op_number || opTag} وخلي ...» وأنا أعملهالك فوراً!`
      : `💡 لو حابب تعدل أي حاجة قولّي أو اكتب: «عدل العملية رقم ${r.op_number || opTag} وخلي ...» أو اعمل Reply على الرسالة دي.`,
  ].filter(Boolean).join('\n');
}

function formatAddExpenseReply(result, companyLabel, cur = 'ر.س') {
  const r = result.record || {};
  const opTag = r.op_number ? `#${r.op_number}` : (r.id ? `EXP-${String(r.id).slice(0, 8).toUpperCase()}` : '#');
  const s = getBotSettings();
  const isMozza = Boolean(s.mozzaModeEnabled);
  const pet = s.mozzaNickname || 'يا محاميحو';

  const lines = [
    isMozza
      ? `💖 من عيوني ${pet}، سجلتلك مسودة المصروف | العملية رقم [${opTag}]`
      : `✅ تمام يا باشمهندس، سجلتلك مسودة المصروف | العملية رقم [${opTag}]`,
    `🔢 رقم العملية للتعديل السريع: ${opTag}`,
    `📁 المكان / الشاشة: شاشة المصروفات والفواتير (/expenses)`,
    `• نوع الحركة: إثبات استحقاق مصروف / فاتورة خامات ومشتريات`,
    `الشركة: ${companyLabel}`,
    `━━━━━━━━━━━━━━━━━━━━━━━━`,
    `• البيان: ${r.description}`,
    `• الكمية: ${r.quantity || 1} | سعر الوحدة: ${r.unit_price} ${cur}`,
    `• المبلغ الإجمالي: ${r.total_price} ${cur}`,
    `• الضريبة: ${r.vat_amount > 0 ? `${r.vat_amount} ${cur}` : `غير شامل ضريبة (0 ${cur})`}`,
    r.is_paid && r.linked_voucher_number
      ? `• حالة السداد: 🟢 مسدد كاش فورياً - تم إصدار سند صرف مرتبط رقم [${r.linked_voucher_number}] وخصمه من الخزينة`
      : `• حالة السداد: 🟡 ${r.payment_method || 'آجل'} (استحقاق - لم يُصرف بعد، يتم الصرف من شاشة سندات الصرف)`,
    `• التاريخ: ${r.exp_date}`,
    `• الفيلا / الموقع: ${r.site_ref || 'عام'}`,
    r.job_order_number ? `• أمر الشغل المرتبط: #${r.job_order_number} (${r.job_order_item || '—'})` : (r.work_item ? `• البند المستهدف: ${r.work_item}` : null),
    `• حساب المدين: ${r.creditor_account || '511 - تكلفة مواد وخامات مباشرة'}`,
    `• حساب الدائن: ${r.payment_account || '219 - التزامات اخرى'}`,
    `• التصنيف: ${r.main_category}${r.matched_sample ? ` (مطابق لـ: ${r.matched_sample})` : ''}`,
    r.payee_name && r.payee_name !== '—' ? `• المستفيد / المورد: ${r.payee_name}` : null,
    `• الحالة: مسودة جاهزة للمراجعة والاعتماد من شاشة المصروفات أو الأزرار أدناه.`,
    `━━━━━━━━━━━━━━━━━━━━━━━━`,
  ];

  if (result.multiple_job_orders && Array.isArray(result.candidate_job_orders) && result.candidate_job_orders.length > 1) {
    lines.push(`⚠️ تنبيه: تم العثور على أكثر من أمر شغل لهذا البند. يرجى اختيار أمر الشغل المطلوب للربط من الأزرار بالأسفل:`);
  }

  lines.push(
    isMozza
      ? `💌 لو عايزني أعدل فيها أي حاجة يا روحي قولّي بس: «عدل العملية رقم ${r.op_number || opTag} وخلي ...» وأنا أعملهالك فوراً!`
      : `💡 لو حابب تعدل أي حاجة قولّي أو اكتب: «عدل العملية رقم ${r.op_number || opTag} وخلي ...» أو اعمل Reply على الرسالة دي.`
  );

  return lines.filter(Boolean).join('\n');
}

function formatAddPaymentVoucherReply(result, companyLabel, cur = 'ر.س') {
  const r = result.record || {};
  const opTag = r.op_number ? `#${r.op_number}` : (r.voucher_number || '#');
  const s = getBotSettings();
  const isMozza = Boolean(s.mozzaModeEnabled);
  const pet = s.mozzaNickname || 'يا محاميحو';

  return [
    isMozza
      ? `💖 من عيوني ${pet}، أنشأتلك مسودة سند الصرف | العملية رقم [${opTag}]`
      : `💸 تمام يا باشمهندس، تم تسجيل مسودة سند الصرف | العملية رقم [${opTag}]`,
    `🔢 رقم السند: ${r.voucher_number || opTag}`,
    `💸 المكان / الشاشة: شاشة سندات الصرف وسداد المستحقات (/PaymentVouchers)`,
    `• نوع الحركة: سند صرف ودفع نقدي فعلي (صرفه ودفع تمنه من الخزينة)`,
    `الشركة: ${companyLabel}`,
    `━━━━━━━━━━━━━━━━━━━━━━━━`,
    `• المستفيد: ${r.payee_name} ${r.partner_verified ? '✅ (مطابق ومسجل في الشركاء)' : '⚠️ (غير مسجل في سجل الشركاء)'}`,
    `• فئة المستفيد: ${r.partner_type || 'عامل'}`,
    `• المبلغ المنصرف: ${r.amount} ${cur}`,
    `• طريقة الدفع: ${r.payment_method || 'نقدي'}`,
    `• حساب المدين (المستلم): ${r.debit_account}`,
    `• حساب الدائن (الخزينة/المصدر): ${r.credit_account}`,
    `• التاريخ: ${r.date}`,
    `• الفيلا / الموقع: ${r.site_ref || 'عام'}`,
    `• البيان: ${r.description}`,
    `• الحالة: مسودة جاهزة للاعتماد والترحيل من شاشة سندات الصرف أو الأزرار أدناه.`,
    `━━━━━━━━━━━━━━━━━━━━━━━━`,
    isMozza
      ? `💌 لو عايزني أعدل في السند أي حاجة يا روحي قولّي بس: «عدل العملية رقم ${r.op_number || opTag} وخلي ...» وأنا أعملهالك فوراً!`
      : `💡 لو حابب تعدل أي حاجة اكتب: «عدل العملية رقم ${r.op_number || opTag} وخلي ...» أو اعمل Reply على الرسالة دي.`,
  ].filter(Boolean).join('\n');
}

function formatAddJournalReply(result, companyLabel, cur = 'ر.س') {
  const r = result.record || {};
  const opTag = r.op_number ? `#${r.op_number}` : (r.entry_number || '#');
  const s = getBotSettings();
  const isMozza = Boolean(s.mozzaModeEnabled);
  const pet = s.mozzaNickname || 'يا محاميحو';
  return [
    isMozza
      ? `💖 عيوني ليك ${pet}، سجلتلك قيد محاسبي جديد | العملية رقم [${opTag}]`
      : `📋 تمام يا باشمهندس، سجلتلك قيد محاسبي جديد | العملية رقم [${opTag}]`,
    `🔢 رقم العملية للتعديل السريع: ${opTag} (الكود: ${r.entry_number || '—'})`,
    `الشركة: ${companyLabel}`,
    `━━━━━━━━━━━━━━━━━━━━━━━━`,
    `📅 التاريخ: ${r.entry_date}`,
    `📝 البيان: ${r.description}`,
    `💰 المبلغ: ${r.amount} ${cur}`,
    `🟢 المدين (+): ${r.debit_account}`,
    `🔴 الدائن (-): ${r.credit_account}`,
    `🏗️ المشروع: ${r.site_ref}`,
    `📌 الحالة: ${r.status}`,
    `━━━━━━━━━━━━━━━━━━━━━━━━`,
    isMozza
      ? `💌 لو عايزني أعدل فيها أي حاجة يا روحي قولّي بس: «عدل العملية رقم ${r.op_number || opTag} وخلي ...» وأنا أعملهالك فوراً!`
      : `💡 لو حابب تعدل أي حاجة قولّي أو اكتب: «عدل العملية رقم ${r.op_number || opTag} وخلي ...» أو اعمل Reply على الرسالة دي.`,
  ].filter(Boolean).join('\n');
}

function formatAddJobOrderReply(result, companyLabel, cur = 'ر.س') {
  const r = result.record || {};
  const opTag = r.op_number ? `#${r.op_number}` : (r.order_number || '#');
  const s = getBotSettings();
  const isMozza = Boolean(s.mozzaModeEnabled);
  const pet = s.mozzaNickname || 'يا محاميحو';
  return [
    isMozza
      ? `💖 من عيوني ${pet}، سجلتلك أمر تشغيل جديد | العملية رقم [${opTag}]`
      : `🔨 تمام يا باشمهندس، سجلتلك أمر تشغيل جديد | العملية رقم [${opTag}]`,
    `🔢 رقم العملية للتعديل السريع: ${opTag} (الكود: ${r.order_number || '—'})`,
    `الشركة: ${companyLabel}`,
    `━━━━━━━━━━━━━━━━━━━━━━━━`,
    `📅 التاريخ: ${r.start_date}`,
    `🏗️ المشروع: ${r.site_ref}`,
    `👷 المنفذ: ${r.contractor_name || r.executor_type} (${r.executor_type})`,
    `📦 البند: ${r.work_item}`,
    r.boq_estimated_budget > 0 ? `🎯 إجمالي ميزانية البند المربوط: ${Number(r.boq_estimated_budget).toLocaleString('en-US', { maximumFractionDigits: 2 })} ${cur}` : null,
    `📐 الكمية: ${r.assigned_qty} | سعر الوحدة: ${r.unit_price} ${cur}`,
    `💵 قيمة الأمر: ${Number(r.total_amount || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })} ${cur}`,
    r.retention_percent !== undefined ? `🛡️ ضمان الأعمال: ${r.retention_percent}%` : null,
    `📌 الحالة: ${r.status}`,
    `━━━━━━━━━━━━━━━━━━━━━━━━`,
    isMozza
      ? `💌 لو عايزني أعدل فيها أي حاجة يا روحي قولّي بس: «عدل العملية رقم ${r.op_number || opTag} وخلي ...» وأنا أعملهالك فوراً!`
      : `💡 لو حابب تعدل أي حاجة قولّي أو اكتب: «عدل العملية رقم ${r.op_number || opTag} وخلي ...» أو اعمل Reply على الرسالة دي.`,
  ].filter(Boolean).join('\n');
}

function formatAddPartnerReply(result, companyLabel, cur = 'ر.س') {
  const s = getBotSettings();
  const isMozza = Boolean(s.mozzaModeEnabled);
  const pet = s.mozzaNickname || 'يا محاميحو';
  const addr = isMozza ? pet : 'يا باشمهندس';

  if (result.already_exists) {
    const rec = result.record || {};
    return [
      `⚠️ تنبيه ${addr}!`,
      `الشريك «${rec.name}» مسجّل بالفعل في سيستم الشركة (${companyLabel}):`,
      `• الكود: ${rec.code || '—'}`,
      `• النوع: ${rec.partner_type || '—'}`,
      rec.phone ? `• التليفون: ${rec.phone}` : null,
      rec.job_role ? `• المهنة / التخصص: ${rec.job_role}` : null,
      `\nلو عايز تعدل بياناته أو تسجل له يومية أو مصروف، اطلب مني في أي وقت!`,
    ].filter(Boolean).join('\n');
  }

  const rec = result.record || {};
  const opTag = rec.op_number ? `#${rec.op_number}` : (rec.code || '#');
  const intro = isMozza
    ? `💖 من عيوني يا روحي ${pet}! سجلتلك الشريك الجديد في السيستم | العملية رقم [${opTag}]:`
    : `✅ تم تسجيل الشريك الجديد بنجاح في سيستم فاي تك ${addr} | العملية رقم [${opTag}]:`;

  return [
    intro,
    `━━━━━━━━━━━━━━━━━━━━━━━━`,
    `🏢 الشركة: ${companyLabel}`,
    `👤 اسم الشريك: ${rec.name}`,
    `🏷️ نوع الشريك: ${rec.partner_type}`,
    `🔢 كود الشريك: ${rec.code}`,
    rec.job_role ? `💼 المهنة / التخصص: ${rec.job_role}` : null,
    rec.phone ? `📱 رقم الهاتف: ${rec.phone}` : null,
    rec.daily_wage ? `💰 اليومية المتفق عليها: ${rec.daily_wage} ${cur}` : null,
    `━━━━━━━━━━━━━━━━━━━━━━━━`,
    `⚡ الشريك نشط وجاهز فوراً لربط اليوميات والمصروفات وأوامر الشغل وسندات الصرف والقبض.`,
    isMozza
      ? `💌 لو عايزني أعدل في بياناته يا روحي قولّي: «عدل العملية رقم ${rec.op_number || opTag} وخلي ...»!`
      : `💡 لتعديل بياناته مستقبلاً قولّي: «عدل العملية رقم ${rec.op_number || opTag} وخلي ...» أو اعمل Reply على الرسالة دي.`,
  ].filter(Boolean).join('\n');
}

function formatAddProjectReply(result, companyLabel, cur = 'ر.س') {
  const s = getBotSettings();
  const isMozza = Boolean(s.mozzaModeEnabled);
  const pet = s.mozzaNickname || 'يا محاميحو';
  const addr = isMozza ? pet : 'يا باشمهندس';
  const rec = result.record || {};
  const fmtNum = (n) => (Number.isFinite(Number(n)) && Number(n) > 0 ? Number(n).toLocaleString('en-US') : null);

  if (result.already_exists) {
    return [
      `⚠️ تنبيه ${addr}!`,
      `المشروع «${rec.Property || '—'}» مسجّل بالفعل في شركة (${companyLabel}):`,
      rec.project_code ? `• الكود: ${rec.project_code}` : null,
      rec.client_name ? `• العميل: ${rec.client_name}` : null,
      rec.status ? `• الحالة: ${rec.status}` : null,
      `\nتقدر تسجل عليه يوميات أو مصروفات أو أوامر شغل فوراً.`,
    ].filter(Boolean).join('\n');
  }

  const opTag = rec.op_number ? `#${rec.op_number}` : (rec.project_code || '#');
  const intro = isMozza
    ? `💖 من عيوني ${pet}! سجلتلك المشروع الجديد في السيستم | العملية رقم [${opTag}]:`
    : `✅ تم تسجيل المشروع الجديد بنجاح في سيستم فاي تك ${addr} | العملية رقم [${opTag}]:`;

  return [
    intro,
    `━━━━━━━━━━━━━━━━━━━━━━━━`,
    `🏢 الشركة: ${companyLabel}`,
    `🏗️ اسم المشروع: ${rec.Property || '—'}`,
    rec.project_code ? `🔢 كود المشروع: ${rec.project_code}` : null,
    rec.client_name ? `👤 العميل المالك: ${rec.client_name}${rec.client_id ? ' (مربوط بسجل الشركاء)' : ''}` : null,
    rec.unit_type ? `🏠 النموذج: ${rec.unit_type}` : null,
    fmtNum(rec.unit_area) ? `📐 المساحة: ${fmtNum(rec.unit_area)} م²` : null,
    fmtNum(rec.contract_value) ? `💰 قيمة التعاقد: ${fmtNum(rec.contract_value)} ${cur}` : null,
    fmtNum(rec.estimated_budget) ? `📊 الميزانية التقديرية: ${fmtNum(rec.estimated_budget)} ${cur}` : null,
    fmtNum(rec.down_payment) ? `💵 الدفعة المقدمة: ${fmtNum(rec.down_payment)} ${cur}` : null,
    rec.project_manager ? `👔 مدير المشروع: ${rec.project_manager}` : null,
    rec.engineer_in_charge ? `👷 المهندس المسؤول: ${rec.engineer_in_charge}${rec.engineer_phone ? ` (${rec.engineer_phone})` : ''}` : null,
    rec.location_address ? `📍 الموقع: ${rec.location_address}` : null,
    rec.start_date ? `📅 تاريخ البدء: ${rec.start_date}${rec.end_date ? ` ← الانتهاء: ${rec.end_date}` : ''}` : null,
    `📌 الحالة: ${rec.status || 'قيد التنفيذ'} · المرحلة: ${rec.current_stage || 'تجهيز الموقع'}`,
    rec.notes ? `📝 ملاحظات: ${rec.notes}` : null,
    `━━━━━━━━━━━━━━━━━━━━━━━━`,
    `⚡ المشروع نشط وجاهز الآن في شاشة المشاريع والفلل (/projects) ولربط اليوميات والمصروفات وأوامر الشغل.`,
  ].filter(Boolean).join('\n');
}

function formatAddBoqBudgetReply(result, companyLabel, cur = 'ر.س') {
  const s = getBotSettings();
  const isMozza = Boolean(s.mozzaModeEnabled);
  const pet = s.mozzaNickname || 'يا محاميحو';
  const addr = isMozza ? pet : 'يا باشمهندس';
  const rec = result.record || {};
  const fmt = (n) => Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });

  if (result.already_exists) {
    return [
      `⚠️ تنبيه ${addr}!`,
      `بند الميزانية «${rec.work_item || '—'}» مسجّل بالفعل في «${rec.site_ref || '—'}» (${companyLabel}).`,
      rec.budget_code ? `• الكود: ${rec.budget_code}` : null,
    ].filter(Boolean).join('\n');
  }

  const opTag = rec.op_number ? `#${rec.op_number}` : (rec.budget_code || '#');
  const intro = isMozza
    ? `💖 من عيوني ${pet}! سجلتلك بند الميزانية في مقايسة المشروع | العملية رقم [${opTag}]:`
    : `✅ تم تسجيل بند الميزانية التقديرية بنجاح ${addr} | العملية رقم [${opTag}]:`;

  const margin = rec.total_contract_amount > 0
    ? `${((rec.expected_profit / rec.total_contract_amount) * 100).toFixed(1)}%`
    : '0%';

  return [
    intro,
    `━━━━━━━━━━━━━━━━━━━━━━━━`,
    `🏢 الشركة: ${companyLabel}`,
    `🏗️ المشروع: ${rec.site_ref || '—'}`,
    rec.budget_code ? `🔢 كود الميزانية: ${rec.budget_code}` : null,
    `📦 البند: ${rec.work_item || '—'}`,
    `📐 الكمية: ${fmt(rec.contract_quantity)} ${rec.unit || ''} × ${fmt(rec.unit_contract_price)} ${cur} = ${fmt(rec.total_contract_amount)} ${cur}`,
    rec.retention_percentage ? `🔒 الاستقطاع: ${rec.retention_percentage}%` : null,
    `💰 التكاليف التقديرية (الإجمالي: ${fmt(rec.total_estimated_budget)} ${cur}):`,
    rec.estimated_labor_cost ? `   • عمالة: ${fmt(rec.estimated_labor_cost)} ${cur}` : null,
    rec.estimated_material_cost ? `   • خامات: ${fmt(rec.estimated_material_cost)} ${cur}` : null,
    rec.estimated_subcontractor_cost ? `   • مقاول باطن: ${fmt(rec.estimated_subcontractor_cost)} ${cur}` : null,
    rec.estimated_expenses_cost ? `   • مصروفات: ${fmt(rec.estimated_expenses_cost)} ${cur}` : null,
    `📈 الربح المتوقع: ${fmt(rec.expected_profit)} ${cur} (هامش ${margin})`,
    `━━━━━━━━━━━━━━━━━━━━━━━━`,
    `⚡ البند متاح الآن في مقايسة المشروع (/projects) وجاهز لربط أوامر الشغل واليوميات.`,
  ].filter(Boolean).join('\n');
}

function formatUpdateOperationReply(result, companyLabel) {
  const u = result.updated || {};
  const opTag = u.op_number ? `#${u.op_number}` : (u.reference || '#');
  const nowStr = new Date().toLocaleString('ar-EG', { timeZone: 'Asia/Riyadh' });
  const changesList = Array.isArray(u.changes) ? u.changes.map(c => `  🔸 ${c}`).join('\n') : '  🔸 تم حفظ التعديلات بنجاح';
  const s = getBotSettings();
  const isMozza = Boolean(s.mozzaModeEnabled);
  const pet = s.mozzaNickname || 'يا محاميحو';
  return [
    `🔔 إشعار تعديل عملية معتمد | العملية رقم [${opTag}]`,
    `━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`,
    `🔢 رقم العملية السريع: ${opTag}`,
    `🆔 الكود المرجعي بالنظام: ${u.reference || '—'}`,
    `📂 تصنيف العملية: ${u.type || 'عملية مسجلة'}`,
    u.summary ? `📌 البيان الحالي: ${u.summary}` : null,
    `🏢 الشركة: ${companyLabel}`,
    `🕒 وقت التعديل: ${nowStr}`,
    `━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`,
    isMozza
      ? `💖 التعديلات اللي عملتهالك ${pet} (قبل ⬅️ بعد):`
      : `🔄 التعديلات اللي نفذتهالك يا باشمهندس (قبل ⬅️ بعد):`,
    changesList,
    `━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`,
    isMozza
      ? `✅ خلاص يا روحي حدثتلك السجل فوراً في قاعدة بيانات فاي تك.`
      : `✅ خلاص حدثتلك السجل فوراً في قاعدة بيانات فاي تك.`,
    `💡 لو محتاج تعدل حاجة تانية أو ترفق مستند: اكتب «عدل العملية ${u.op_number || opTag} ...» أو دوس على الزراير اللي تحت.`,
  ].filter(Boolean).join('\n');
}

export async function runEnabledCopilotTool(call, tools, access, now = new Date()) {
  if (!TOOLS_ENABLED) return 'الأدوات المتقدمة معطّلة حالياً. افتح فاي تك مباشرةً.';
  const name = call?.name;
  if (!isEnabled(name, access) || !tools || !Object.hasOwn(tools, name) || typeof tools[name] !== 'function') {
    return 'العملية دي مش متاحة من البوت بالإعدادات والصلاحيات الحالية. افتح الشاشة المختصة في فاي تك.';
  }

  const args = getToolArgs(name, call.args, now);
  if (!args) {
    if (name === LABOR) return 'حدّد تاريخ اليومية، أو تاريخ بداية ونهاية لفترة لا تتجاوز 31 يومًا. ولو عايز عامل معيّن، اذكر اسمه.';
    if (name === TAREEHA) return 'جرّب تاني — الطلب ده ما بياخدش معطيات إضافية.';
    if (name === ADD_LABOR) return 'اذكر اسم العامل والبند واليومية لتسجيل مسودة اليومية.';
    if (name === ADD_EXPENSE) return 'اذكر بيان المصروف والمبلغ بالريال لتسجيل مسودة المصروف.';
    if (name === ADD_PAYMENT_VOUCHER) return 'اذكر اسم المستفيد ومبلغ السند بالريال لتسجيل سند الصرف.';
    if (name === ADD_JOURNAL) return 'اذكر بيان القيد والمبلغ بالريال لتسجيل قيد اليومية.';
    if (name === ADD_JOB_ORDER) return 'اذكر بند العمل والكمية وسعر الوحدة والمقاول لتسجيل أمر الشغل.';
    if (name === UPDATE_OPERATION) return 'اذكر كود أو تفاصيل العملية والتعديل المطلوب.';
    if (name === PROJECTS || name === DAILY_REPORT) return 'حدّد التاريخ بصيغة YYYY-MM-DD أو اكتب «النهارده».';
    if (name === QUERY) return 'قولّي بتسأل عن إيه بالظبط (اسم الصنف أو البند أو المستند)، ولو فيه فترة تكون لحد سنة بصيغة YYYY-MM-DD.';
    if (name === WEBSITE) return 'قولّي بتسأل عن إيه في الموقع (منتج، وحدة عقارية، صيانة، بند تنفيذ...).';
    return 'اذكر اسم البند الهندسي ونوع الفحص المطلوب.';
  }

  const isFieldOpsMode = process.env.COPILOT_LIVE_FIELD_OPS_ENABLED === 'true';
  const canViewWages = hasModulePermission(access, 'laborcost', 'view');
  const execArgs = { ...args };
  if (name === QUERY) {
    const allowed = allowedQuerySections(access);
    if (!allowed.length) return 'صلاحياتك الحالية ما بتسمحش بالاستعلام عن أقسام الشركة من البوت. اطلب الصلاحية من المدير.';
    if (args.section !== 'all' && !allowed.includes(args.section)) {
      const label = SECTIONS[args.section]?.label || 'القسم ده';
      return SECTIONS[args.section]?.moneyOnly && !canSeeQueryMoney(access)
        ? `«${label}» فيها مبالغ مالية ومش متاحة لدورك في البوت.`
        : `مالكش صلاحية على «${label}». اطلبها من المدير أو اسأل عن قسم تاني.`;
    }
    execArgs.allowed_sections = allowed;
    execArgs.show_money = canSeeQueryMoney(access);
  } else if ((name === LABOR || name === PROJECTS) && isFieldOpsMode) {
    execArgs.include_wages = canViewWages;
  } else if (name === DAILY_REPORT) {
    execArgs.section_permissions = {
      labor_logs: hasModulePermission(access, 'labor_logs', 'view'),
      laborcost: canViewWages,
      projects: hasModulePermission(access, 'projects', 'view'),
      expenses: hasModulePermission(access, 'expenses', 'view'),
      payments: hasModulePermission(access, 'payments', 'view'),
      receipts: hasModulePermission(access, 'receipts', 'view'),
      inventory: hasModulePermission(access, 'inventory', 'view') || hasModulePermission(access, 'projects', 'view'),
      contractors: hasModulePermission(access, 'sub_claims', 'view') || hasModulePermission(access, 'subclaims', 'view') || hasModulePermission(access, 'projects', 'view'),
      requests: Boolean(access?.fullCompanyAccess) || hasModulePermission(access, 'projects', 'view'),
    };
  }

  let result;
  try {
    result = await tools[name](execArgs);
  } catch {
    return 'مصدر الاستعلام غير متاح حاليًا. جرّب من شاشة فاي تك وتحقق من الصلاحية والاتصال.';
  }
  if (result?.success !== true) {
    const friendly = userFacingToolError(result?.error);
    return friendly ? '⚠️ ' + friendly : 'ما قدرتش أكمّل الاستعلام. راجع صلاحية المصدر وتوافره في فاي تك.';
  }
  if (name === CHECKLIST) {
    const guidance = result.engineering_guidance;
    if (!result.reference_found || typeof guidance !== 'string' || !guidance.trim() || guidance.trim() === '## undefined') {
      return 'مالقيتش مرجع فحص مطابق للبند. اكتب اسم البند بدقة أو راجع مواصفة المشروع المعتمدة.';
    }
    return 'إرشاد من دليل فاي تك. معايير الاستلام الملزمة تتحدد من مواصفة مشروعك المعتمدة.\n\n' +
      guidance.slice(0, 1450);
  }

  const companyLabel = safeText(access?.companyName, 100) || access?.companyId || 'الشركة';
  const cur = resolveCurrency(result, access);

  if (name === PROJECTS) {
    return formatProjectsReply(result, companyLabel, cur);
  }
  if (name === DAILY_REPORT) {
    const projectPart = formatProjectsDailyDetailsReport(result, companyLabel, cur);
    return [
      formatComprehensiveReportReply(result, companyLabel, cur),
      ...(projectPart ? [projectPart] : []),
      formatLateEntriesReport(result, companyLabel, cur),
    ].join(REPORT_PART_SPLIT);
  }
  if (name === ADD_LABOR) {
    return formatAddLaborReply(result, companyLabel, cur);
  }
  if (name === ADD_EXPENSE) {
    const text = formatAddExpenseReply(result, companyLabel, cur);
    if (result.multiple_job_orders && Array.isArray(result.candidate_job_orders) && result.candidate_job_orders.length > 1) {
      const r = result.record || {};
      const opTag = r.op_number || (r.id ? String(r.id).slice(0, 8).toUpperCase() : '');
      const joButtons = result.candidate_job_orders.map(jo => ([
        {
          text: `📋 أمر شغل #${jo.order_number} (${jo.contractor_name} - ${jo.item_name})`.slice(0, 60),
          callback_data: `jo_pick:${r.id}:${jo.id}`,
        }
      ]));
      const baseButtons = opTag ? [
        [
          { text: `✅ اعتماد وترحيل #${opTag}`, callback_data: `op_approve:${opTag}` },
          { text: `📎 إرفاق صورة #${opTag}`, callback_data: `op_attach:${opTag}` },
        ],
        [
          { text: `🗑️ إلغاء المسودة #${opTag}`, callback_data: `op_delete:${opTag}` },
        ],
      ] : [];

      const strObj = new String(text);
      strObj.text = text;
      strObj.replyMarkup = { inline_keyboard: [...joButtons, ...baseButtons] };
      return strObj;
    }
    return text;
  }
  if (name === ADD_PAYMENT_VOUCHER) {
    return formatAddPaymentVoucherReply(result, companyLabel, cur);
  }

  if (name === ADD_JOURNAL) {
    return formatAddJournalReply(result, companyLabel, cur);
  }
  if (name === ADD_JOB_ORDER) {
    return formatAddJobOrderReply(result, companyLabel, cur);
  }
  if (name === ADD_PARTNER) {
    return formatAddPartnerReply(result, companyLabel, cur);
  }
  if (name === ADD_PROJECT) {
    return formatAddProjectReply(result, companyLabel, cur);
  }
  if (name === ADD_BOQ_BUDGET) {
    return formatAddBoqBudgetReply(result, companyLabel, cur);
  }
  if (name === UPDATE_OPERATION) {
    return formatUpdateOperationReply(result, companyLabel);
  }
  if (name === 'switch_company') {
    return result.message || 'تم التبديل بنجاح.';
  }
  if (name === QUERY) {
    return formatSectionReply(result, { companyLabel, cur }).slice(0, 3900);
  }
  if (name === WEBSITE) {
    return typeof result.text === 'string' && result.text.trim() ? result.text : 'مالقيتش محتوى مطابق في الموقع العام.';
  }

  if (name === TAREEHA) {
    const period = validDate(result.start_date) && validDate(result.end_date)
      ? result.start_date + ' إلى ' + result.end_date : 'آخر 30 يوم';
    const heading = 'عجوزات الطريحة المستحقة\nالشركة: ' + companyLabel + '\nالفترة: ' + period;
    const count = result.count;
    if (!Number.isSafeInteger(count) || count < 0) return heading + '\nالمصدر ما رجّعش بيانات صالحة.';
    const partialNote = result.partial === true ? '\nالنتيجة جزئية (سجلات كتير في الفترة) — العدد ده أقل حد، راجع شاشة اليوميات للعدد الكامل.' : '';
    if (count === 0) {
      const unrecordedOnly = Number.isSafeInteger(result.no_productivity) && result.no_productivity > 0
        ? '\nسجلات فيها طريحة من غير إنتاجية مسجلة (مش محسوبة): ' + result.no_productivity : '';
      return heading + '\nلا توجد عجوزات مستحقة حالياً.' + partialNote + unrecordedOnly;
    }
    const lines = Array.isArray(result.deficits) && result.deficits.length > 0
      ? '\n\nأبرز العجوزات:\n' + result.deficits.slice(0, 5).map(d => {
          const num = value => (Number.isFinite(Number(value)) ? Number(value) : '—');
          const unit = safeText(d.unit, 20) || '';
          return `• ${validDate(d.work_date) ? d.work_date : '—'} — ${safeText(d.worker_name, 60) || '—'} — ${safeText(d.site_ref, 60) || 'غير محدد'} — ${safeText(d.work_item, 60) || '—'} (المستهدف: ${num(d.expected)} / المنفذ: ${num(d.productivity)} ${unit} — إنجاز ${num(d.achievement)}%)`;
        }).join('\n')
      : '';
    const unrecorded = Number.isSafeInteger(result.no_productivity) && result.no_productivity > 0
      ? '\nسجلات فيها طريحة من غير إنتاجية مسجلة (مش محسوبة): ' + result.no_productivity : '';
    return heading + '\nإجمالي العجوزات: ' + count + partialNote + unrecorded +
      '\nالتعريف: الإنتاجية أقل من الطريحة × الحضور.' + lines;
  }

  const s = getBotSettings();
  const isMozza = Boolean(s.mozzaModeEnabled);
  const pet = s.mozzaNickname || 'يا محاميحو';
  const addr = isMozza ? pet : 'يا باشمهندس';
  const period = args.date || (args.start_date + ' لحد ' + args.end_date);
  const introLine = isFieldOpsMode
    ? (isMozza ? `💖 عيوني ليك ${pet}! ده كشف العمالة واليوميات اللي طلبته:\n` : `👷 بص ${addr}، ده كشف العمالة واليوميات المتسجلة:\n`)
    : '';
  const heading = introLine + 'يوميات العمالة المتسجلة على السيستم\nالشركة: ' + companyLabel + '\nالفترة: ' + period;
  if (result.partial === true) return heading + '\nالنتيجة جزئية عشان السجلات كتير، جرب فترة أقصر أو افتح شاشة اليوميات.';
  if (!Number.isSafeInteger(result.count_records) || result.count_records < 0) {
    return heading + '\nالمصدر ما رجّعش عدد سجلات صالح.';
  }
  if (result.count_records === 0) {
    let hintText = '';
    if (isFieldOpsMode && result.latest_recorded_hint?.last_work_date) {
      const samples = Array.isArray(result.latest_recorded_hint.recent_samples)
        ? result.latest_recorded_hint.recent_samples.map(item => {
            const wageTxt = canViewWages && item.daily_wage !== undefined ? ` — يوميته: ${item.daily_wage ?? 0} ${cur}` : '';
            return `  - ${item.work_date}: ${item.worker_name} (${item.site_ref || 'مش متحدد'} — شغال في: ${item.work_item || '—'}${wageTxt})`;
          }).join('\n')
        : '';
      hintText = `\n\n💡 بس خلي بالك ${addr}، آخر يوميات اتسجلت على السيستم كانت يوم ${result.latest_recorded_hint.last_work_date}:\n${samples}`;
    }
    return heading + `\nمفيش يوميات عمالة اتسجلت في اليوم ده (لا توجد سجلات مطابقة).` + hintText;
  }

  const wageHeader = canViewWages && result.total_wages !== null && result.total_wages !== undefined
    ? `حساب اليوميات كلها: ${result.total_wages ?? 0} ${cur}`
    : 'إجمالي الأجور اليومية: غير متاح (تتطلب صلاحية laborcost)';
  const summaryStats = isFieldOpsMode && result.count_unique_workers !== undefined
    ? `\nعدد العمال اللي نزلوا: ${result.count_unique_workers ?? result.count_records} عامل | إجمالي أيام الحضور: ${result.total_attendance_days ?? 0} | ${wageHeader} (معتمد: ${result.posted_records ?? 0} / مسودة: ${result.draft_records ?? 0})`
    : '';

  const logLines = Array.isArray(result.logs) && result.logs.length > 0
    ? '\n\nتفاصيل العمال اللي نزلوا:\n' + result.logs.slice(0, isFieldOpsMode ? 15 : 5).map(l => {
        const wagePart = isFieldOpsMode && canViewWages && l.daily_wage !== undefined
          ? ` | يوميته: ${l.daily_wage ?? 0} ${cur}`
          : '';
        const extra = isFieldOpsMode
          ? wagePart +
            (l.tareeha != null ? ` | طريحته: ${l.tareeha} وعمل: ${l.productivity ?? 0} ${l.unit || ''}` : '') +
            (l.is_posted !== undefined ? ` (${l.is_posted ? 'معتمد' : 'مسودة'})` : '')
          : '';
        return `• ${l.work_date} — ${safeText(l.worker_name, 60) || '—'} — ${safeText(l.site_ref, 60) || 'مش متحدد'} — شغال في: ${safeText(l.work_item, 60) || 'مش متحدد'} (حضور: ${l.attendance_value ?? '—'})${extra}`;
      }).join('\n')
    : '';

  return heading + '\nعدد سجلات اليوميات المطابقة: ' + result.count_records + summaryStats + logLines;
}

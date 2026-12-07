// قوالب واقتراحات ذكية لإضافة بنود الميزانية التقديرية (boq_budget) من مشاريع الشركة المشابهة ودليل البنود (boq_items).

function cleanText(v) {
  return typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '';
}

function normKey(v) {
  return cleanText(v)
    .toLowerCase()
    .replace(/[\u064b-\u065f\u0670\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, '');
}

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function fmtNum(n) {
  return Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });
}

export function shortWorkItem(workItem, maxLen = 34) {
  const raw = cleanText(workItem);
  if (!raw) return 'بند غير محدد';
  const arPart = raw.split(/\s+\/\s+/)[0].trim() || raw;
  return arPart.length <= maxLen ? arPart : `${arPart.slice(0, maxLen - 1).trim()}…`;
}

export function projectDisplayLabel(p) {
  const name = cleanText(p?.Property || p?.project_name || p?.project_code);
  const type = cleanText(p?.unit_type);
  return type ? `${name} (${type})` : name;
}

export function findProjectFromChoice(projects = [], input = '') {
  const raw = cleanText(input);
  if (!raw) return null;
  const rawKey = normKey(raw);
  // 1) Exact display label match "فيلا 602 (AM)"
  const byDisplay = (projects || []).find((p) => normKey(projectDisplayLabel(p)) === rawKey);
  if (byDisplay) return byDisplay;
  // 2) Exact Property / project_name / project_code match
  const stripped = raw.replace(/\s*\([^)]*\)\s*$/, '').trim();
  const strippedKey = normKey(stripped);
  return (
    (projects || []).find((p) =>
      [p?.Property, p?.project_name, p?.project_code].some((f) => f && normKey(f) === strippedKey)
    ) ||
    (projects || []).find((p) =>
      [p?.Property, p?.project_name].some((f) => f && normKey(f).includes(strippedKey) && strippedKey.length >= 2)
    ) ||
    null
  );
}

/**
 * استخراج قوالب بنود الميزانية المشابهة للمشروع المختار:
 * 1) حزم كاملة لنسخ كل بنود فيلا مشابهة (نفس النموذج unit_type أولاً) بضغطة واحدة.
 * 2) قوالب بنود فردية مشابهة لنسخ بند واحد وتعديله بحرية.
 */
export function buildBudgetTemplates({
  targetProject = null,
  projects = [],
  boqBudgets = [],
  limitBundles = 3,
  limitItems = 5,
} = {}) {
  const projectById = new Map((projects || []).filter((p) => p?.id).map((p) => [p.id, p]));
  const targetId = targetProject?.id || null;
  const targetModelKey = normKey(targetProject?.unit_type || '');
  const targetArea = num(targetProject?.unit_area);

  // البنود الموجودة بالفعل في المشروع المستهدف عشان ما نكررهاش في حزم النسخ
  const existingTargetWorkKeys = new Set(
    (boqBudgets || [])
      .filter((b) => b?.project_id === targetId && b?.item_type === 'فرعي' && b?.work_item)
      .map((b) => normKey(b.work_item))
  );

  // تجميع البنود الفرعية حسب المشروع المصدر
  const bySourceProject = new Map();
  for (const row of boqBudgets || []) {
    if (row?.item_type !== 'فرعي' || !row?.work_item) continue;
    if (targetId && row.project_id === targetId) continue;
    const srcProj = projectById.get(row.project_id);
    const srcName = cleanText(srcProj?.Property || row.Property || 'مشروع سابق');
    const srcModel = cleanText(srcProj?.unit_type || '');
    const sameModel = Boolean(targetModelKey && srcModel && normKey(srcModel) === targetModelKey);

    let grp = bySourceProject.get(row.project_id);
    if (!grp) {
      grp = {
        projectId: row.project_id,
        sourceName: srcName,
        unitType: srcModel,
        sameModel,
        items: [],
      };
      bySourceProject.set(row.project_id, grp);
    }
    grp.items.push(row);
  }

  const groups = [...bySourceProject.values()].sort((a, b) => {
    if (a.sameModel !== b.sameModel) return a.sameModel ? -1 : 1;
    return b.items.length - a.items.length;
  });

  const toBudgetArgs = (row) => {
    const qty = num(row.contract_quantity) || targetArea || 0;
    const price = num(row.unit_contract_price);
    const labor = num(row.estimated_labor_cost);
    const mat = num(row.estimated_material_cost);
    const sub = num(row.estimated_subcontractor_cost);
    const exp = num(row.estimated_expenses_cost);
    const ret = Number.isFinite(Number(row.retention_percentage)) ? Number(row.retention_percentage) : 10;
    return {
      work_item: cleanText(row.work_item),
      ...(cleanText(row.main_category) ? { main_category: cleanText(row.main_category) } : {}),
      ...(cleanText(row.sub_category) ? { sub_category: cleanText(row.sub_category) } : {}),
      ...(row.boq_item_id ? { boq_item_id: row.boq_item_id } : {}),
      unit: cleanText(row.unit) || 'م2',
      contract_quantity: qty,
      unit_contract_price: price,
      retention_percentage: ret,
      estimated_labor_cost: labor,
      estimated_material_cost: mat,
      estimated_subcontractor_cost: sub,
      estimated_expenses_cost: exp,
      ...(num(row.tech_count) ? { tech_count: num(row.tech_count) } : {}),
      ...(num(row.tech_daily_wage) ? { tech_daily_wage: num(row.tech_daily_wage) } : {}),
      ...(num(row.tech_days) ? { tech_days: num(row.tech_days) } : {}),
      ...(num(row.helper_count) ? { helper_count: num(row.helper_count) } : {}),
      ...(num(row.helper_daily_wage) ? { helper_daily_wage: num(row.helper_daily_wage) } : {}),
      ...(num(row.helper_days) ? { helper_days: num(row.helper_days) } : {}),
    };
  };

  // 1) حزم كاملة من مشاريع مشابهة (خاصة لو نفس النموذج)
  const bundles = [];
  const seenBundleSig = new Set();
  for (const grp of groups) {
    const missingItems = grp.items.filter((r) => !existingTargetWorkKeys.has(normKey(r.work_item)));
    if (missingItems.length === 0) continue;
    const mapped = missingItems.map(toBudgetArgs);
    const totalContract = mapped.reduce((s, x) => s + x.contract_quantity * x.unit_contract_price, 0);
    const totalEst = mapped.reduce(
      (s, x) => s + x.estimated_labor_cost + x.estimated_material_cost + x.estimated_subcontractor_cost + x.estimated_expenses_cost,
      0
    );
    const sig = mapped.map((x) => `${normKey(x.work_item)}:${x.contract_quantity}:${x.unit_contract_price}:${totalEst}`).sort().join('|');
    if (seenBundleSig.has(sig)) continue;
    seenBundleSig.add(sig);

    const modelBadge = grp.unitType ? ` [${grp.unitType}]` : '';
    const label = `📦 نسخ ميزانية ${grp.sourceName}${modelBadge} (${mapped.length} بند · تكلفة ${fmtNum(totalEst)})`.slice(0, 62);
    bundles.push({
      kind: 'bundle',
      sourceName: grp.sourceName,
      unitType: grp.unitType,
      sameModel: grp.sameModel,
      label,
      items: mapped,
      totalContract,
      totalEst,
    });
    if (bundles.length >= limitBundles) break;
  }

  // 2) بنود فردية مشابهة (أحدث / نفس النموذج أولاً)
  const singleItems = [];
  const seenItemSig = new Set();
  for (const grp of groups) {
    for (const row of grp.items) {
      if (existingTargetWorkKeys.has(normKey(row.work_item))) continue;
      const args = toBudgetArgs(row);
      const totalEst =
        args.estimated_labor_cost +
        args.estimated_material_cost +
        args.estimated_subcontractor_cost +
        args.estimated_expenses_cost;
      const sig = `${normKey(args.work_item)}|${args.contract_quantity}|${args.unit_contract_price}|${totalEst}`;
      if (seenItemSig.has(sig)) continue;
      seenItemSig.add(sig);

      const shortName = shortWorkItem(args.work_item, 24);
      const label = `📋 ${shortName} (${fmtNum(args.contract_quantity)}×${fmtNum(args.unit_contract_price)} | ${fmtNum(totalEst)})`.slice(0, 62);
      singleItems.push({
        kind: 'item',
        sourceName: grp.sourceName,
        unitType: grp.unitType,
        sameModel: grp.sameModel,
        label,
        values: args,
        totalContract: args.contract_quantity * args.unit_contract_price,
        totalEst,
      });
      if (singleItems.length >= limitItems) break;
    }
    if (singleItems.length >= limitItems) break;
  }

  return [...bundles, ...singleItems];
}

export function formatBudgetTemplateDetails(tpl, index) {
  if (tpl.kind === 'bundle') {
    const names = tpl.items.map((x) => shortWorkItem(x.work_item, 28)).join(' + ');
    const modelNote = tpl.sameModel && tpl.unitType ? ` — نفس النموذج ${tpl.unitType}` : tpl.unitType ? ` (${tpl.unitType})` : '';
    return `${index}) 📦 كامل ميزانية ${tpl.sourceName}${modelNote} (${tpl.items.length} بند)\n   • البنود: ${names}\n   • تعاقد ${fmtNum(tpl.totalContract)} | تكلفة تقديرية ${fmtNum(tpl.totalEst)}`;
  }
  const v = tpl.values;
  const costBits = [];
  if (v.estimated_labor_cost) costBits.push(`عمالة ${fmtNum(v.estimated_labor_cost)}`);
  if (v.estimated_material_cost) costBits.push(`خامات ${fmtNum(v.estimated_material_cost)}`);
  if (v.estimated_subcontractor_cost) costBits.push(`مقاول ${fmtNum(v.estimated_subcontractor_cost)}`);
  if (v.estimated_expenses_cost) costBits.push(`مصروفات ${fmtNum(v.estimated_expenses_cost)}`);
  return `${index}) 📋 ${shortWorkItem(v.work_item, 36)} (من ${tpl.sourceName})\n   • كمية ${fmtNum(v.contract_quantity)} ${v.unit} × ${fmtNum(v.unit_contract_price)} | ${costBits.join(' + ') || 'تكلفة 0'}`;
}

export function buildBudgetFieldSuggestions({
  fieldKey,
  targetProject = null,
  workItem = '',
  projects = [],
  boqBudgets = [],
  boqItems = [],
  limit = 6,
} = {}) {
  const workKey = normKey(workItem);
  const subRows = (boqBudgets || []).filter((b) => b?.item_type === 'فرعي');
  const matchingWorkRows = workKey ? subRows.filter((b) => normKey(b.work_item) === workKey) : [];
  const orderedRows = [...matchingWorkRows, ...subRows];

  if (fieldKey === 'site_ref') {
    return (projects || [])
      .filter((p) => p?.Property || p?.project_name)
      .slice(0, Math.max(limit, 8))
      .map(projectDisplayLabel);
  }

  if (fieldKey === 'work_item') {
    const seen = new Set();
    const out = [];
    for (const r of subRows) {
      const w = cleanText(r.work_item);
      if (!w || seen.has(normKey(w))) continue;
      seen.add(normKey(w));
      out.push(shortWorkItem(w, 42));
      if (out.length >= limit) return out;
    }
    for (const item of boqItems || []) {
      const w = cleanText(item?.item_name);
      if (!w || seen.has(normKey(w))) continue;
      seen.add(normKey(w));
      out.push(shortWorkItem(w, 42));
      if (out.length >= limit) return out;
    }
    return out;
  }

  if (fieldKey === 'contract_quantity') {
    const out = [];
    const seen = new Set();
    const area = num(targetProject?.unit_area);
    if (area) {
      out.push(String(area));
      seen.add(String(area));
    }
    for (const r of orderedRows) {
      const q = num(r.contract_quantity);
      if (!q || seen.has(String(q))) continue;
      seen.add(String(q));
      out.push(String(q));
      if (out.length >= limit) break;
    }
    return out;
  }

  if (['unit_contract_price', 'estimated_labor_cost', 'estimated_material_cost', 'estimated_subcontractor_cost', 'estimated_expenses_cost'].includes(fieldKey)) {
    const out = [];
    const seen = new Set();
    for (const r of orderedRows) {
      const val = num(r[fieldKey]);
      if (!val || seen.has(String(val))) continue;
      seen.add(String(val));
      out.push(String(val));
      if (out.length >= Math.min(limit, 5)) break;
    }
    if (!seen.has('0')) out.push('0');
    return out;
  }

  return [];
}

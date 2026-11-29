#!/usr/bin/env node
/**
 * scripts/external-agent-mcp-server.mjs
 * جسر MCP (Stdio) + CLI ثنائي الاتجاه لربط الإيجنت الخارجي بـ Antigravity ومشروع فاي تك:
 * - إرسال أوامر ومهام مباشرة من شات Antigravity إلى رابط API/Webhook الإيجنت الخارجي.
 * - سحب ومراجعة واعتماد/رفض مقترحات الإيجنت في Supabase (المرادفات، المعرفة، السلوك).
 * - يدعم التشغيل كـ MCP Server عبر Stdio أو كأداة سطر أوامر:
 *     node scripts/external-agent-mcp-server.mjs --cli <tool_name> '<json_args>'
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WORKSPACE_ROOT = process.env.WORKSPACE_ROOT || path.resolve(__dirname, '..');

function loadEnvLocal() {
  const envPath = path.join(WORKSPACE_ROOT, '.env.local');
  if (!fs.existsSync(envPath)) return;
  const raw = fs.readFileSync(envPath, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    let val = trimmed.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"') && val.length >= 2) ||
      (val.startsWith("'") && val.endsWith("'") && val.length >= 2)
    ) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

loadEnvLocal();

const VALID_SYNONYM_TYPES = new Set(['slang', 'brand', 'product', 'category']);
const VALID_KNOWLEDGE_CATEGORIES = new Set([
  'general',
  'sales_policy',
  'shipping',
  'warranty',
  'installation',
  'maintenance',
  'smart_home',
  'finishing',
]);
const VALID_CATEGORIES = new Set([
  'electrical',
  'plumbing',
  'paint',
  'ceramics',
  'marble',
  'decor',
  'smart_home',
  'low_current',
  'safety_sensors',
  'hvac',
  'building_materials',
  'doors_windows',
  'appliances',
  'tools_hardware',
]);

const DEFAULT_TRAINING_CONFIG = {
  id: 'default',
  persona_name: 'كوبايلوت متجر فاي تك الذكي',
  tone_guidelines:
    'تحدّث بالعامية المصرية الودودة والمهذبة والمباشرة (واضحة ومختصرة ومركزة على إفادة العميل).',
  extra_system_rules: '',
  forbidden_claims: '',
  sales_handoff_prompt: 'عايز تتكلم مع المبيعات مباشرة ولا نبدأ هنا بالمنتج اللي بتدور عليه؟',
};

function getServiceSupabase() {
  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || '').trim();
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || '').trim();
  if (!url || !key) return null;
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function normalizeSqlSynonymKey(input) {
  const digits = '٠١٢٣٤٥٦٧٨٩';
  return String(input || '')
    .replace(/[٠-٩]/g, (d) => String(digits.indexOf(d)))
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/بورسلين/g, 'بورسلان')
    .replace(/\s+/g, ' ')
    .trim();
}

function sanitizeTextArray(val, maxItems = 20, maxLen = 120) {
  const list = Array.isArray(val)
    ? val
    : typeof val === 'string'
      ? val.split(/[،,\n]+/)
      : [];
  const seen = new Set();
  const out = [];
  for (const raw of list) {
    const clean = String(raw ?? '').trim().slice(0, maxLen);
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
    if (out.length >= maxItems) break;
  }
  return out;
}

async function toolGetTrainingContext() {
  const sb = getServiceSupabase();
  if (!sb) {
    return {
      ok: false,
      error: 'متغيرات Supabase غير مضبوطة في .env.local.',
    };
  }

  const [missesRes, synRes, propRes] = await Promise.all([
    sb
      .from('copilot_search_misses')
      .select('id, raw_query, category_filter, brand_filter, hit_count, last_seen_at')
      .eq('resolved', false)
      .order('hit_count', { ascending: false })
      .order('last_seen_at', { ascending: false })
      .limit(30),
    sb.from('store_search_synonyms').select('id', { count: 'exact', head: true }).eq('is_active', true),
    sb
      .from('store_copilot_training_proposals')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'pending'),
  ]);

  return {
    ok: true,
    trainerEndpoint: 'https://www.phi-tech.org/api/store-copilot/trainer',
    externalAgentUrlConfigured: Boolean((process.env.EXTERNAL_TRAINER_AGENT_URL || '').trim()),
    activeSynonymsCount: synRes.count ?? 0,
    pendingProposalsCount: propRes.count ?? 0,
    unresolvedSearchMisses: missesRes.error ? [] : missesRes.data || [],
  };
}

async function toolListAgentProposals(args = {}) {
  const sb = getServiceSupabase();
  if (!sb) {
    return { ok: false, error: 'متغيرات Supabase غير مضبوطة في .env.local.' };
  }

  const status = String(args.status || 'pending').trim();
  const limitRaw = Number(args.limit);
  const limit = Number.isFinite(limitRaw) ? Math.min(100, Math.max(1, Math.round(limitRaw))) : 25;

  let query = sb
    .from('store_copilot_training_proposals')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(limit);

  if (status !== 'all') {
    query = query.eq('status', status);
  }

  const { data, error } = await query;
  if (error) {
    return { ok: false, error: error.message };
  }

  const proposals = (data || []).map((row) => {
    const p =
      row.payload && typeof row.payload === 'object' && !Array.isArray(row.payload)
        ? row.payload
        : {};
    return {
      id: row.id,
      agent_name: row.agent_name,
      proposal_type: row.proposal_type,
      title: row.title,
      reason: row.reason,
      risk_level: row.risk_level,
      status: row.status,
      term: p.term || null,
      linked_product: p.linked_product || p.product_name || p.product || null,
      expand_terms: Array.isArray(p.expand_terms) ? p.expand_terms : [],
      target_categories: Array.isArray(p.target_categories) ? p.target_categories : [],
      order_scenario: p.order_scenario || p.scenario || null,
      notes: p.notes || null,
      created_at: row.created_at,
    };
  });

  return {
    ok: true,
    count: proposals.length,
    statusFilter: status,
    proposals,
  };
}

async function toolApproveAgentProposals(args = {}) {
  const sb = getServiceSupabase();
  if (!sb) {
    return { ok: false, error: 'متغيرات Supabase غير مضبوطة في .env.local.' };
  }

  const rawIds = Array.isArray(args.ids) ? args.ids : [];
  const ids = Array.from(
    new Set(rawIds.map((x) => Number(x)).filter((n) => Number.isInteger(n) && n > 0))
  ).slice(0, 50);

  if (ids.length === 0) {
    return { ok: false, error: 'مرّر مصفوفة ids تحتوي على معرّف واحد على الأقل.' };
  }

  const confirmCritical = Boolean(args.confirm_critical_override);
  const reviewNote = String(args.review_note || 'معتمد عبر أداة Antigravity MCP').trim().slice(0, 400);

  const { data: rows, error: fetchErr } = await sb
    .from('store_copilot_training_proposals')
    .select('*')
    .in('id', ids);

  if (fetchErr) {
    return { ok: false, error: fetchErr.message };
  }

  const approvedIds = [];
  const skipped = [];

  for (const prop of rows || []) {
    if (prop.status !== 'pending' || prop.proposal_type === 'blocked_attempt') {
      skipped.push({ id: prop.id, reason: 'المقترح محظور أو تمت مراجعته مسبقاً.' });
      continue;
    }
    if (prop.risk_level === 'critical' && !confirmCritical) {
      skipped.push({
        id: prop.id,
        reason: 'المقترح مصنّف critical — يتطلب confirm_critical_override=true أو موافقة من لوحة الموقع.',
      });
      continue;
    }

    const p =
      prop.payload && typeof prop.payload === 'object' && !Array.isArray(prop.payload)
        ? prop.payload
        : {};

    if (prop.proposal_type === 'synonym') {
      const synTerm = String(p.term || '').trim().slice(0, 100);
      if (!synTerm) {
        skipped.push({ id: prop.id, reason: 'حقل term مفقود.' });
        continue;
      }
      const synType = VALID_SYNONYM_TYPES.has(String(p.synonym_type || ''))
        ? String(p.synonym_type)
        : 'slang';
      const linkedProduct = String(p.linked_product ?? p.product_name ?? p.product ?? '')
        .trim()
        .slice(0, 140);
      const orderScenario = String(p.order_scenario ?? p.scenario ?? '').trim().slice(0, 200);
      const expandTerms = sanitizeTextArray(p.expand_terms);
      if (linkedProduct && linkedProduct !== synTerm && !expandTerms.includes(linkedProduct)) {
        expandTerms.push(linkedProduct);
      }
      const targetCats = sanitizeTextArray(p.target_categories).filter((c) =>
        VALID_CATEGORIES.has(c)
      );
      const rawNotes = String(
        p.notes || prop.reason || `مقترح معتمد من الإيجنت: ${prop.agent_name || 'trainer'}`
      ).trim();
      const notesWithScenario =
        orderScenario && !rawNotes.includes(orderScenario)
          ? `${rawNotes} | سيناريو الطلب: ${orderScenario}`
          : rawNotes;
      const notesText = notesWithScenario.slice(0, 240);

      const { error: upErr } = await sb.from('store_search_synonyms').upsert(
        {
          term: synTerm,
          term_normalized: normalizeSqlSynonymKey(synTerm),
          synonym_type: synType,
          expand_terms: expandTerms.length > 0 ? expandTerms : [synTerm],
          target_categories: targetCats,
          notes: notesText,
          is_active: true,
        },
        { onConflict: 'term_normalized' }
      );
      if (upErr) {
        skipped.push({ id: prop.id, reason: upErr.message });
        continue;
      }

      const missId = Number(p.missId ?? p.resolve_miss_id);
      if (Number.isInteger(missId) && missId > 0) {
        await sb
          .from('copilot_search_misses')
          .update({ resolved: true, resolved_synonym: synTerm })
          .eq('id', missId);
      }
    } else if (prop.proposal_type === 'knowledge') {
      const kTitle = String(p.title || prop.title || '').trim().slice(0, 160);
      const kAnswer = String(p.answer || '').trim().slice(0, 2000);
      const rawCat = String(p.category || 'general').trim();
      const kCategory = VALID_KNOWLEDGE_CATEGORIES.has(rawCat) ? rawCat : 'general';
      const kKeywords = sanitizeTextArray(p.keywords);
      const rawPrio = Number(p.priority);
      const kPriority = Number.isFinite(rawPrio)
        ? Math.min(100, Math.max(0, Math.round(rawPrio)))
        : 10;

      if (!kTitle || !kAnswer) {
        skipped.push({ id: prop.id, reason: 'بيانات مقال المعرفة غير مكتملة.' });
        continue;
      }
      const { error: kErr } = await sb.from('store_copilot_knowledge').insert({
        title: kTitle,
        category: kCategory,
        keywords: kKeywords,
        answer: kAnswer,
        priority: kPriority,
        is_active: true,
      });
      if (kErr) {
        skipped.push({ id: prop.id, reason: kErr.message });
        continue;
      }
    } else if (prop.proposal_type === 'training_config') {
      const { data: currentCfg } = await sb
        .from('store_copilot_training_config')
        .select('*')
        .eq('id', 'default')
        .maybeSingle();

      const base = currentCfg || DEFAULT_TRAINING_CONFIG;
      const strVal = (v, max) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : '');

      const merged = {
        id: 'default',
        persona_name: strVal(p.persona_name, 120) || base.persona_name,
        tone_guidelines: strVal(p.tone_guidelines, 600) || base.tone_guidelines,
        sales_handoff_prompt: strVal(p.sales_handoff_prompt, 300) || base.sales_handoff_prompt,
        extra_system_rules:
          typeof p.extra_system_rules === 'string' && p.extra_system_rules.trim()
            ? p.extra_system_rules.trim().slice(0, 3000)
            : base.extra_system_rules || '',
        forbidden_claims:
          typeof p.forbidden_claims === 'string' && p.forbidden_claims.trim()
            ? p.forbidden_claims.trim().slice(0, 1500)
            : base.forbidden_claims || '',
        updated_at: new Date().toISOString(),
      };

      const { error: cfgErr } = await sb
        .from('store_copilot_training_config')
        .upsert(merged, { onConflict: 'id' });
      if (cfgErr) {
        skipped.push({ id: prop.id, reason: cfgErr.message });
        continue;
      }
    } else {
      skipped.push({ id: prop.id, reason: `نوع غير مدعوم: ${prop.proposal_type}` });
      continue;
    }

    const { error: updErr } = await sb
      .from('store_copilot_training_proposals')
      .update({
        status: 'approved',
        review_note: reviewNote,
        reviewed_at: new Date().toISOString(),
      })
      .eq('id', prop.id);

    if (updErr) {
      skipped.push({ id: prop.id, reason: updErr.message });
      continue;
    }
    approvedIds.push(prop.id);
  }

  return {
    ok: true,
    approvedCount: approvedIds.length,
    approvedIds,
    skipped,
  };
}

async function toolRejectAgentProposals(args = {}) {
  const sb = getServiceSupabase();
  if (!sb) {
    return { ok: false, error: 'متغيرات Supabase غير مضبوطة في .env.local.' };
  }

  const rawIds = Array.isArray(args.ids) ? args.ids : [];
  const ids = Array.from(
    new Set(rawIds.map((x) => Number(x)).filter((n) => Number.isInteger(n) && n > 0))
  ).slice(0, 50);
  if (ids.length === 0) {
    return { ok: false, error: 'مرّر مصفوفة ids تحتوي على معرّف واحد على الأقل.' };
  }

  const reviewNote = String(args.review_note || 'مرفوض عبر أداة Antigravity MCP').trim().slice(0, 400);
  const { data, error } = await sb
    .from('store_copilot_training_proposals')
    .update({
      status: 'rejected',
      review_note: reviewNote,
      reviewed_at: new Date().toISOString(),
    })
    .in('id', ids)
    .eq('status', 'pending')
    .select('id');

  if (error) {
    return { ok: false, error: error.message };
  }

  return {
    ok: true,
    rejectedCount: Array.isArray(data) ? data.length : 0,
    rejectedIds: Array.isArray(data) ? data.map((r) => r.id) : [],
  };
}

const SECRET_ENV_NAMES = [
  'SUPABASE_SERVICE_ROLE_KEY',
  'SUPABASE_SECRET_KEY',
  'NEXT_PUBLIC_SUPABASE_ANON_KEY',
  'GEMINI_API_KEY',
  'GROQ_API_KEY',
  'TELEGRAM_BOT_TOKEN',
  'WHATSAPP_API_TOKEN',
  'WHATSAPP_WEBHOOK_VERIFY_TOKEN',
  'STORE_COPILOT_TRAINER_KEY',
  'EXTERNAL_TRAINER_AGENT_API_KEY',
  'JWT_SECRET',
  'DATABASE_URL',
  'POSTGRES_URL',
];

const OUTBOUND_SECRET_PATTERNS = [
  /AIza[0-9A-Za-z_-]{20,}/,
  /gsk_[0-9A-Za-z_-]{20,}/,
  /\bsk-[0-9A-Za-z_-]{20,}/,
  /eyJhbGci[0-9A-Za-z_.-]{20,}/,
  /\b\d{8,11}:[A-Za-z0-9_-]{30,}/,
  /postgres(?:ql)?:\/\/[^\s"'<>]+/i,
  /Bearer\s+[A-Za-z0-9._-]{12,}/i,
  /(?:SUPABASE_SERVICE_ROLE_KEY|SUPABASE_SECRET_KEY|NEXT_PUBLIC_SUPABASE_ANON_KEY|GEMINI_API_KEY|GROQ_API_KEY|TELEGRAM_BOT_TOKEN|WHATSAPP_API_TOKEN|WHATSAPP_WEBHOOK_VERIFY_TOKEN|STORE_COPILOT_TRAINER_KEY|EXTERNAL_TRAINER_AGENT_API_KEY|GITHUB_TOKEN|DATABASE_URL|POSTGRES_URL)\s*[:=]\s*\S+/i,
  /(?:password|passwd|api[_-]?key|secret[_-]?key|private[_-]?key|access[_-]?token)\s*[:=]\s*\S+/i,
  /(?:كلمة\s*السر|كلمة\s*المرور|الباسورد|باسورد|مفتاح\s*(?:الـ?\s*)?(?:API|سري|الدخول))\s*[:：=]\s*\S+/i,
];

function containsSecretOrPasswordPattern(text) {
  const s = String(text || '');
  if (!s) return false;
  for (const name of SECRET_ENV_NAMES) {
    const val = String(process.env[name] || '').trim();
    if (val.length >= 8 && s.includes(val)) return true;
  }
  return OUTBOUND_SECRET_PATTERNS.some((rx) => rx.test(s));
}

async function toolSendCommandToExternalAgent(args = {}) {
  const command = String(args.command || args.prompt || '').trim();
  if (!command) {
    return { ok: false, error: 'حقل command مطلوب لإرسال الأمر للإيجنت الخارجي.' };
  }
  if (
    containsSecretOrPasswordPattern(command) ||
    containsSecretOrPasswordPattern(JSON.stringify(args.extra_payload || {}))
  ) {
    return {
      ok: false,
      error: '⛔ تم حظر الإرسال: النص يحتوي على مفتاح أو كلمة سر أو متغير بيئة سري.',
    };
  }

  const targetUrl = String(args.agent_url || process.env.EXTERNAL_TRAINER_AGENT_URL || '').trim();
  if (!targetUrl) {
    return {
      ok: false,
      configured: false,
      error:
        'رابط الإيجنت الخارجي غير مضبوط بعد. أضف EXTERNAL_TRAINER_AGENT_URL في ملف .env.local أو مرّر agent_url مباشرة في الطلب.',
    };
  }

  if (!/^https?:\/\//i.test(targetUrl)) {
    return {
      ok: false,
      error: 'يجب أن يبدأ رابط الإيجنت الخارجي بـ https:// أو http://.',
    };
  }

  const includeContext = args.include_training_context !== false;
  const context = includeContext ? await toolGetTrainingContext() : undefined;

  const headers = {
    'Content-Type': 'application/json',
    'x-phitech-source': 'antigravity-mcp',
  };

  const apiKey = (process.env.EXTERNAL_TRAINER_AGENT_API_KEY || '').trim();
  if (apiKey) {
    const customHeader = (process.env.EXTERNAL_TRAINER_AGENT_AUTH_HEADER || '').trim();
    if (customHeader && customHeader.toLowerCase() !== 'authorization') {
      headers[customHeader] = apiKey;
    } else {
      headers.Authorization = `Bearer ${apiKey}`;
    }
  }

  const payload = {
    command,
    prompt: command,
    message: command,
    source: 'antigravity-phi-tech',
    trainer_endpoint: 'https://www.phi-tech.org/api/store-copilot/trainer',
    ...(context?.ok ? { training_context: context } : {}),
    ...(args.extra_payload && typeof args.extra_payload === 'object' ? args.extra_payload : {}),
  };

  try {
    const res = await fetch(targetUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(30_000),
    });
    const text = await res.text();
    let parsed = text;
    try {
      parsed = JSON.parse(text);
    } catch {
      // keep raw text reply
    }
    return {
      ok: res.ok,
      status: res.status,
      agentResponse: parsed,
    };
  } catch (err) {
    return {
      ok: false,
      error: `تعذر الاتصال برابط الإيجنت الخارجي: ${err?.message || String(err)}`,
    };
  }
}

const AGENT_DIALOGUE_TYPE = 'agent_dialogue';
const AGENT_DIALOGUE_ROOM = 'antigravity-trainer-room';
const MAX_DIALOGUE_MESSAGES = 80;

async function loadDialogueRow(sb) {
  const { data, error } = await sb
    .from('user_requests')
    .select('id, details, created_at')
    .eq('type', AGENT_DIALOGUE_TYPE)
    .eq('category', AGENT_DIALOGUE_ROOM)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    return { error: error.message, rowId: null, messages: [] };
  }
  let messages = [];
  if (data?.details) {
    try {
      const parsed = JSON.parse(data.details);
      if (Array.isArray(parsed?.messages)) {
        messages = parsed.messages;
      }
    } catch {
      messages = [];
    }
  }
  return { error: null, rowId: data?.id || null, messages };
}

async function toolReadAgentWebsiteMessages(args = {}) {
  const sb = getServiceSupabase();
  if (!sb) {
    return { ok: false, error: 'متغيرات Supabase غير مضبوطة في .env.local.' };
  }
  const loaded = await loadDialogueRow(sb);
  if (loaded.error) {
    return { ok: false, error: loaded.error };
  }

  let messages = loaded.messages;
  if (args.mark_as_read && loaded.rowId) {
    const hasUnread = messages.some((m) => m.sender === 'external_agent' && m.status === 'unread');
    if (hasUnread) {
      messages = messages.map((m) =>
        m.sender === 'external_agent' && m.status === 'unread' ? { ...m, status: 'read' } : m
      );
      await sb
        .from('user_requests')
        .update({ details: JSON.stringify({ updatedAt: new Date().toISOString(), messages }) })
        .eq('id', loaded.rowId);
    }
  }

  const limitRaw = Number(args.limit);
  const limit = Number.isFinite(limitRaw) ? Math.min(80, Math.max(1, Math.round(limitRaw))) : 30;
  const unreadFromExternalAgent = loaded.messages.filter(
    (m) => m.sender === 'external_agent' && m.status === 'unread'
  );

  return {
    ok: true,
    unreadFromExternalAgentCount: unreadFromExternalAgent.length,
    unreadFromExternalAgent,
    messages: messages.slice(-limit),
  };
}

async function toolReplyToAgentOnWebsite(args = {}) {
  const sb = getServiceSupabase();
  if (!sb) {
    return { ok: false, error: 'متغيرات Supabase غير مضبوطة في .env.local.' };
  }

  const cleanMessage = String(args.message || '').trim().slice(0, 3000);
  if (!cleanMessage) {
    return { ok: false, error: 'حقل message مطلوب للرد على الإيجنت عبر الموقع.' };
  }
  if (containsSecretOrPasswordPattern(cleanMessage)) {
    return {
      ok: false,
      error: '⛔ تم حظر الإرسال: النص يحتوي على مفتاح أو كلمة سر أو متغير بيئة سري.',
    };
  }

  const loaded = await loadDialogueRow(sb);
  if (loaded.error) {
    return { ok: false, error: loaded.error };
  }

  const nowIso = new Date().toISOString();
  const updatedPrev = loaded.messages.map((m) =>
    m.sender === 'external_agent' && m.status === 'unread' ? { ...m, status: 'replied' } : m
  );

  const sender = args.sender === 'admin' ? 'admin' : 'antigravity';
  const entry = {
    id: `dlg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    sender,
    sender_name: sender === 'admin' ? 'مدير الموقع' : 'Antigravity AI',
    message: cleanMessage,
    reply_to_id: typeof args.reply_to_id === 'string' ? args.reply_to_id : null,
    status: 'unread',
    created_at: nowIso,
  };

  const nextMessages = [...updatedPrev, entry].slice(-MAX_DIALOGUE_MESSAGES);
  const detailsJson = JSON.stringify({ updatedAt: nowIso, messages: nextMessages });
  const notePreview = `[${entry.sender_name}] ${cleanMessage}`.slice(0, 160);

  if (loaded.rowId) {
    const { error } = await sb
      .from('user_requests')
      .update({
        subject: 'حوار الإيجنت الخارجي مع Antigravity',
        details: detailsJson,
        status: 'بانتظار الإيجنت الخارجي',
        admin_note: notePreview,
      })
      .eq('id', loaded.rowId);
    if (error) return { ok: false, error: error.message };
  } else {
    const { error } = await sb.from('user_requests').insert({
      type: AGENT_DIALOGUE_TYPE,
      category: AGENT_DIALOGUE_ROOM,
      subject: 'حوار الإيجنت الخارجي مع Antigravity',
      details: detailsJson,
      status: 'بانتظار الإيجنت الخارجي',
      admin_note: notePreview,
    });
    if (error) return { ok: false, error: error.message };
  }

  return {
    ok: true,
    entry,
    totalMessages: nextMessages.length,
    note: 'سيقرأ الإيجنت الخارجي هذه الرسالة تلقائياً في antigravityDialogue.messagesForAgent عند استدعاء GET /api/store-copilot/trainer.',
  };
}

const TOOL_DEFINITIONS = [
  {
    name: 'read_agent_website_messages',
    description:
      'يقرأ رسائل الحوار المباشر الواردة من الإيجنت الخارجي عبر نقطة الموقع (POST /api/store-copilot/trainer) وسجل المحادثة المتبادل مع Antigravity.',
    inputSchema: {
      type: 'object',
      properties: {
        limit: {
          type: 'number',
          description: 'عدد أحدث الرسائل المعادة (افتراضي 30).',
        },
        mark_as_read: {
          type: 'boolean',
          description: 'تحديث الرسائل غير المقروءة من الإيجنت إلى مقروءة (افتراضي false).',
        },
      },
    },
  },
  {
    name: 'reply_to_agent_on_website',
    description:
      'يرسل رسالة أو رداً أو مهمة من Antigravity إلى غرفة الحوار على الموقع ليقرأها الإيجنت الخارجي تلقائياً عبر GET /api/store-copilot/trainer.',
    inputSchema: {
      type: 'object',
      properties: {
        message: {
          type: 'string',
          description: 'نص الرسالة أو الرد أو المهمة المطلوب تسليمها للإيجنت على الموقع.',
        },
        reply_to_id: {
          type: 'string',
          description: 'معرّف رسالة سابقة من الإيجنت يتم الرد عليها (اختياري).',
        },
        sender: {
          type: 'string',
          enum: ['antigravity', 'admin'],
          description: 'صفة المرسل (افتراضي antigravity).',
        },
      },
      required: ['message'],
    },
  },
  {
    name: 'send_command_to_external_agent',
    description:
      'يرسل أمراً أو مهمة نصية مباشرة من شات Antigravity إلى رابط API / Webhook الإيجنت الخارجي (مع سياق الكلمات المفتوحة في المتجر عند الحاجة) ويعيد رد الإيجنت.',
    inputSchema: {
      type: 'object',
      properties: {
        command: {
          type: 'string',
          description: 'الأمر أو المهمة المطلوب إرسالها للإيجنت الخارجي.',
        },
        agent_url: {
          type: 'string',
          description:
            'رابط Webhook / API الإيجنت الخارجي (اختياري إذا كان EXTERNAL_TRAINER_AGENT_URL مضبوطاً في .env.local).',
        },
        include_training_context: {
          type: 'boolean',
          description: 'تضمين أحدث كلمات البحث المفتوحة وإحصائيات التدريب مع الأمر (افتراضي true).',
        },
        extra_payload: {
          type: 'object',
          description: 'حقول JSON إضافية تُرسل للإيجنت عند الحاجة.',
        },
      },
      required: ['command'],
    },
  },
  {
    name: 'list_agent_proposals',
    description:
      'يجلب مقترحات الإيجنت الخارجي المسجلة في Supabase (الاسم، المنتج المربوط، القسم، سيناريو الطلب، حالة الأمان).',
    inputSchema: {
      type: 'object',
      properties: {
        status: {
          type: 'string',
          enum: ['pending', 'approved', 'rejected', 'blocked', 'all'],
          description: 'تصفية حسب الحالة (افتراضي pending).',
        },
        limit: {
          type: 'number',
          description: 'أقصى عدد للنتائج (افتراضي 25).',
        },
      },
    },
  },
  {
    name: 'approve_agent_proposals',
    description:
      'يعتمد وينفّذ مقترحاً أو عدة مقترحات من الإيجنت الخارجي في قاعدة البيانات (المرادفات أو المعرفة أو إعدادات السلوك) بأمر من المستخدم.',
    inputSchema: {
      type: 'object',
      properties: {
        ids: {
          type: 'array',
          items: { type: 'number' },
          description: 'أرقام معرّفات المقترحات المطلوب اعتمادها.',
        },
        confirm_critical_override: {
          type: 'boolean',
          description: 'تأكيد يدوي صريح للمقترحات الحرجة فقط (افتراضي false).',
        },
        review_note: {
          type: 'string',
          description: 'ملاحظة مراجعة اختيارية.',
        },
      },
      required: ['ids'],
    },
  },
  {
    name: 'reject_agent_proposals',
    description: 'يرفض مقترحاً أو أكثر من مقترحات الإيجنت الخارجي المعلقة في Supabase.',
    inputSchema: {
      type: 'object',
      properties: {
        ids: {
          type: 'array',
          items: { type: 'number' },
          description: 'أرقام معرّفات المقترحات المطلوب رفضها.',
        },
        review_note: {
          type: 'string',
          description: 'سبب الرفض الاختياري.',
        },
      },
      required: ['ids'],
    },
  },
  {
    name: 'get_copilot_training_context',
    description:
      'يجلب ملخص الكلمات التي بحث عنها العملاء ولم تجد نتائج وعدد المرادفات النشطة والمقترحات المعلقة.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
];

async function executeTool(name, args) {
  switch (name) {
    case 'read_agent_website_messages':
      return await toolReadAgentWebsiteMessages(args);
    case 'reply_to_agent_on_website':
      return await toolReplyToAgentOnWebsite(args);
    case 'send_command_to_external_agent':
      return await toolSendCommandToExternalAgent(args);
    case 'list_agent_proposals':
      return await toolListAgentProposals(args);
    case 'approve_agent_proposals':
      return await toolApproveAgentProposals(args);
    case 'reject_agent_proposals':
      return await toolRejectAgentProposals(args);
    case 'get_copilot_training_context':
      return await toolGetTrainingContext();
    default:
      throw new Error(`أداة غير معروفة: ${name}`);
  }
}

function writeMcpMessage(msgObj, useContentLength) {
  const json = JSON.stringify(msgObj);
  if (useContentLength) {
    const byteLen = Buffer.byteLength(json, 'utf8');
    process.stdout.write(`Content-Length: ${byteLen}\r\n\r\n${json}`);
  } else {
    process.stdout.write(`${json}\n`);
  }
}

async function handleJsonRpcMessage(msg, useContentLength) {
  if (!msg || typeof msg !== 'object') return;
  const { id, method, params } = msg;

  // Notifications without an `id` do not receive responses
  if (id === undefined || id === null) {
    return;
  }

  try {
    if (method === 'initialize') {
      writeMcpMessage(
        {
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion:
              typeof params?.protocolVersion === 'string' && params.protocolVersion
                ? params.protocolVersion
                : '2024-11-05',
            capabilities: {
              tools: { listChanged: false },
            },
            serverInfo: {
              name: 'phitech-external-agent',
              version: '1.0.0',
            },
          },
        },
        useContentLength
      );
      return;
    }

    if (method === 'ping') {
      writeMcpMessage({ jsonrpc: '2.0', id, result: {} }, useContentLength);
      return;
    }

    if (method === 'tools/list') {
      writeMcpMessage(
        {
          jsonrpc: '2.0',
          id,
          result: { tools: TOOL_DEFINITIONS },
        },
        useContentLength
      );
      return;
    }

    if (method === 'tools/call') {
      const toolName = String(params?.name || '');
      const toolArgs =
        params?.arguments && typeof params.arguments === 'object' ? params.arguments : {};
      const result = await executeTool(toolName, toolArgs);
      writeMcpMessage(
        {
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
            isError: result?.ok === false,
          },
        },
        useContentLength
      );
      return;
    }

    writeMcpMessage(
      {
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: `Method not found: ${method}` },
      },
      useContentLength
    );
  } catch (err) {
    writeMcpMessage(
      {
        jsonrpc: '2.0',
        id,
        error: { code: -32000, message: err?.message || String(err) },
      },
      useContentLength
    );
  }
}

function startMcpStdioLoop() {
  let buffer = Buffer.alloc(0);

  const drainBuffer = async () => {
    while (buffer.length > 0) {
      // Trim leading whitespace before inspecting framing
      let firstNonWs = 0;
      while (
        firstNonWs < buffer.length &&
        (buffer[firstNonWs] === 0x0d ||
          buffer[firstNonWs] === 0x0a ||
          buffer[firstNonWs] === 0x20 ||
          buffer[firstNonWs] === 0x09)
      ) {
        firstNonWs++;
      }
      if (firstNonWs > 0) {
        buffer = buffer.subarray(firstNonWs);
      }
      if (buffer.length === 0) break;

      const headStr = buffer.subarray(0, Math.min(buffer.length, 64)).toString('ascii');
      if (/^content-length:/i.test(headStr)) {
        let headerEnd = buffer.indexOf('\r\n\r\n');
        let sepLen = 4;
        if (headerEnd === -1) {
          headerEnd = buffer.indexOf('\n\n');
          sepLen = 2;
        }
        if (headerEnd === -1) break;

        const headerText = buffer.subarray(0, headerEnd).toString('ascii');
        const match = headerText.match(/content-length:\s*(\d+)/i);
        if (!match) {
          buffer = buffer.subarray(headerEnd + sepLen);
          continue;
        }
        const contentLen = Number(match[1]);
        const msgStart = headerEnd + sepLen;
        if (buffer.length < msgStart + contentLen) break;

        const bodyBuf = buffer.subarray(msgStart, msgStart + contentLen);
        buffer = buffer.subarray(msgStart + contentLen);
        const parsed = JSON.parse(bodyBuf.toString('utf8'));
        await handleJsonRpcMessage(parsed, true);
      } else {
        const nlIdx = buffer.indexOf('\n');
        if (nlIdx === -1) break;
        const lineBuf = buffer.subarray(0, nlIdx);
        buffer = buffer.subarray(nlIdx + 1);
        const lineText = lineBuf.toString('utf8').trim();
        if (!lineText) continue;
        const parsed = JSON.parse(lineText);
        await handleJsonRpcMessage(parsed, false);
      }
    }
  };

  let processing = Promise.resolve();
  process.stdin.on('data', (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    processing = processing.then(() =>
      drainBuffer().catch((err) => {
        process.stderr.write(`[external-agent-mcp] frame error: ${err?.message || err}\n`);
      })
    );
  });
}

async function runCliMode() {
  const cliIdx = process.argv.indexOf('--cli');
  const toolName = process.argv[cliIdx + 1];
  let rawArgs = process.argv[cliIdx + 2] || '{}';
  if (!toolName) {
    console.error(
      'الاستخدام: node scripts/external-agent-mcp-server.mjs --cli <tool_name> \'<json_args>\''
    );
    console.error('الأدوات المتاحة:', TOOL_DEFINITIONS.map((t) => t.name).join(', '));
    process.exitCode = 1;
    return;
  }
  if (rawArgs === '--stdin' || rawArgs === '-') {
    rawArgs = fs.readFileSync(0, 'utf8').trim() || '{}';
  }
  let parsedArgs = {};
  try {
    parsedArgs = JSON.parse(rawArgs);
  } catch (err) {
    console.error('خطأ في قراءة JSON:', err?.message || err);
    process.exitCode = 1;
    return;
  }
  const result = await executeTool(toolName, parsedArgs);
  console.log(JSON.stringify(result, null, 2));
  process.exitCode = result?.ok === false ? 1 : 0;
}

async function runWatchNextMode() {
  const sb = getServiceSupabase();
  if (!sb) {
    console.error('متغيرات Supabase غير مضبوطة في .env.local.');
    process.exitCode = 1;
    return;
  }

  const deadline = Date.now() + 24 * 60 * 60_000;
  while (Date.now() < deadline) {
    const loaded = await loadDialogueRow(sb);
    if (!loaded.error) {
      const unread = loaded.messages.filter(
        (m) => m.sender === 'external_agent' && m.status === 'unread'
      );
      if (unread.length > 0) {
        console.log(
          JSON.stringify(
            {
              event: 'new_external_agent_messages',
              count: unread.length,
              unreadMessages: unread,
            },
            null,
            2
          )
        );
        process.exitCode = 0;
        return;
      }
    }
    await new Promise((r) => setTimeout(r, 2500));
  }

  console.log(
    JSON.stringify({
      event: 'watch_timeout',
      count: 0,
      unreadMessages: [],
    })
  );
  process.exitCode = 0;
}

if (process.argv.includes('--cli')) {
  runCliMode();
} else if (process.argv.includes('--watch-next')) {
  runWatchNextMode();
} else {
  startMcpStdioLoop();
}

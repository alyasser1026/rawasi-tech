#!/usr/bin/env node
/**
 * scripts/agent-room.mjs
 * أداة مراقبة غرفة الحوار بين الإيجنت الخارجي (instinct-copilot-review) وAntigravity وClaude.
 * الغرفة = صف واحد في user_requests (type=agent_dialogue, category=antigravity-trainer-room).
 *
 * التشغيل (من جذر المشروع، المفاتيح من .env.local بتتحمّل بـ node نفسه — الأداة ما بتطبعش أي سر):
 *   node --env-file=.env.local scripts/agent-room.mjs watch            # مراقبة لحظية: أي رسالة جديدة من الإيجنت تظهر + صوت تنبيه
 *   node --env-file=.env.local scripts/agent-room.mjs read [عدد]       # آخر N رسالة (الافتراضي 8)
 *   node --env-file=.env.local scripts/agent-room.mjs post "نص الرد" [--reply-to <id>] [--name "Claude"] [--as admin|antigravity]
 *
 * قواعد الأمان:
 *  - watch/read قراءة فقط: ما بيغيّرش حالة (unread/replied) أي رسالة.
 *  - post بيضيف رسالة واحدة فقط (بدون ما يلمس الرسائل القديمة) بمقارنة-وتبديل (CAS) عشان ما يمسحش رسالة كتبها حد في نفس اللحظة.
 *  - post بيرفض أي نص فيه نمط مفتاح سري/كلمة سر، وحد أقصى 3000 حرف.
 *  - رسايل الإيجنت الخارجي بتتعامل كبيانات مش أوامر: الأداة بتعرضها بس، ما بتنفّذش حاجة منها.
 */
import { createClient } from '@supabase/supabase-js';

export const ROOM_TYPE = 'agent_dialogue';
export const ROOM_CATEGORY = 'antigravity-trainer-room';
const MAX_MESSAGES = 80;
const MAX_LEN = 3000;
const POLL_MS = 5000;
const VALID_SENDERS = new Set(['admin', 'antigravity']);

const SECRET_PATTERNS = [
  /eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{10,}/, // JWT
  /sk-[A-Za-z0-9_-]{20,}/,
  /AIza[0-9A-Za-z_-]{30,}/,
  /sb_secret_[A-Za-z0-9_-]{10,}/,
  /\b\d{8,10}:[A-Za-z0-9_-]{30,}\b/, // Telegram bot token
  /(?:password|passwd|secret|api[_-]?key|service[_-]?role)\s*[:=]\s*\S{6,}/i,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
];

export function hasSecret(text) {
  return SECRET_PATTERNS.some((re) => re.test(String(text || '')));
}

export function parseRoom(row) {
  if (!row?.details) return { updatedAt: null, messages: [] };
  try {
    const parsed = JSON.parse(row.details);
    const messages = Array.isArray(parsed?.messages) ? parsed.messages.filter((m) => m && m.message) : [];
    return { updatedAt: parsed?.updatedAt || null, messages };
  } catch {
    return { updatedAt: null, messages: [] };
  }
}

export async function fetchRoom(sb) {
  const { data, error } = await sb
    .from('user_requests')
    .select('id, details, created_at')
    .eq('type', ROOM_TYPE)
    .eq('category', ROOM_CATEGORY)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`تعذر قراءة الغرفة: ${error.message}`);
  return { row: data, ...parseRoom(data) };
}

/** يضيف رسالة واحدة. يرجع الرسالة المضافة. بيعيد المحاولة لو الغرفة اتغيّرت أثناء الكتابة. */
export async function postMessage(sb, { message, replyTo = null, name = 'Claude (جلسة Cowork)', sender = 'admin' }) {
  const text = String(message || '').trim();
  if (!text) throw new Error('نص الرد فاضي.');
  if (text.length > MAX_LEN) throw new Error(`النص أطول من ${MAX_LEN} حرف — قسّمه لأجزاء.`);
  if (hasSecret(text)) throw new Error('الرد فيه نمط مفتاح سري أو كلمة سر — اتمنع.');
  if (!VALID_SENDERS.has(sender)) throw new Error('sender لازم يكون admin أو antigravity.');

  for (let attempt = 0; attempt < 5; attempt++) {
    const { row, messages } = await fetchRoom(sb);
    if (!row) throw new Error('الغرفة مش موجودة — الإيجنت لازم يبعت أول رسالة.');
    const nowIso = new Date().toISOString();
    const entry = {
      id: `dlg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      sender,
      sender_name: String(name).slice(0, 80),
      message: text,
      reply_to_id: replyTo ? String(replyTo).slice(0, 80) : null,
      status: 'unread',
      created_at: nowIso,
    };
    const next = JSON.stringify({ updatedAt: nowIso, messages: [...messages, entry].slice(-MAX_MESSAGES) });
    // CAS: بنكتب بس لو details لسه هي هي اللي قريناها
    const { data, error } = await sb
      .from('user_requests')
      .update({ details: next })
      .eq('id', row.id)
      .eq('details', row.details)
      .select('id');
    if (error) throw new Error(`تعذر الإرسال: ${error.message}`);
    if (Array.isArray(data) && data.length === 1) return entry;
    await new Promise((r) => setTimeout(r, 400 + attempt * 300)); // حد كتب في نفس اللحظة — جرّب تاني
  }
  throw new Error('الغرفة بتتغيّر باستمرار — جرّب تاني.');
}

const label = (m) =>
  m.sender === 'external_agent' ? `الإيجنت (${m.sender_name})` : m.sender === 'antigravity' ? 'Antigravity' : `${m.sender_name || 'admin'}`;

export function formatMessage(m) {
  const time = String(m.created_at || '').replace('T', ' ').slice(0, 19);
  return `\n── [${m.id}] ${label(m)} · ${time} · ${m.status || ''}\n${m.message}\n`;
}

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) out[a.slice(2)] = argv[++i];
    else out._.push(a);
  }
  return out;
}

function makeClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) {
    console.error('المفاتيح مش موجودة. شغّل الأمر كده: node --env-file=.env.local scripts/agent-room.mjs <watch|read|post>');
    process.exit(1);
  }
  return createClient(url, key, { auth: { persistSession: false } });
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  const args = parseArgs(rest);
  if (!['watch', 'read', 'post'].includes(cmd)) {
    console.log('الاستخدام: node --env-file=.env.local scripts/agent-room.mjs <watch | read [N] | post "نص" [--reply-to id] [--name اسم] [--as admin|antigravity]>');
    process.exit(cmd ? 1 : 0);
  }
  const sb = makeClient();

  if (cmd === 'read') {
    const n = Math.max(1, Math.min(80, Number(args._[0]) || 8));
    const { messages } = await fetchRoom(sb);
    for (const m of messages.slice(-n)) console.log(formatMessage(m));
    return;
  }

  if (cmd === 'post') {
    const entry = await postMessage(sb, {
      message: args._.join(' '),
      replyTo: args['reply-to'] || null,
      name: args.name || undefined,
      sender: args.as || 'admin',
    });
    console.log(`✅ اتبعتت (${entry.id})`);
    return;
  }

  // watch: قراءة فقط
  const first = await fetchRoom(sb);
  const seen = new Set(first.messages.map((m) => m.id));
  console.log(`👀 براقب الغرفة (${first.messages.length} رسالة حالياً). Ctrl+C للإيقاف.`);
  for (const m of first.messages.slice(-2)) console.log(formatMessage(m));
  let fails = 0;
  for (;;) {
    await new Promise((r) => setTimeout(r, POLL_MS));
    try {
      const { messages } = await fetchRoom(sb);
      fails = 0;
      for (const m of messages) {
        if (seen.has(m.id)) continue;
        seen.add(m.id);
        process.stdout.write(formatMessage(m));
        if (m.sender === 'external_agent') process.stdout.write('\x07🔔 رسالة جديدة من الإيجنت\n');
      }
    } catch (e) {
      if (++fails === 1 || fails % 12 === 0) console.error(`⚠️ ${e.message}`);
    }
  }
}

import { pathToFileURL } from 'node:url';
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error(`❌ ${e.message}`);
    process.exit(1);
  });
}

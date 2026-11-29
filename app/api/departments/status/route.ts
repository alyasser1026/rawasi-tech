import { NextResponse } from 'next/server';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { authorizeAdminRequest } from '@/lib/admin-authorization';
import { evaluateLeadSla, type LeadSlaInput, type LeadSlaSummary } from '@/lib/departments/registry';

export const runtime = 'nodejs';

const PRIVATE_CACHE_CONTROL = 'private, no-store';
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '0.0.0.0', '::1', '[::1]']);

function jsonPrivate(payload: unknown, status = 200) {
  return NextResponse.json(payload, {
    status,
    headers: { 'Cache-Control': PRIVATE_CACHE_CONTROL },
  });
}

function getAdminClient(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) {
    throw new Error('Missing Supabase admin configuration');
  }
  return createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

function escapeHtml(text: unknown): string {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function inspectPublicSiteUrl(): { siteUrlConfigured: boolean; siteOrigin: string | null; siteHost: string | null } {
  const raw = (process.env.NEXT_PUBLIC_SITE_URL || '').trim();
  if (!raw) return { siteUrlConfigured: false, siteOrigin: null, siteHost: null };
  try {
    const parsed = new URL(raw);
    const host = parsed.hostname.toLowerCase();
    const isValidProtocol = parsed.protocol === 'http:' || parsed.protocol === 'https:';
    const isLocal = LOCAL_HOSTS.has(host) || host.endsWith('.localhost');
    if (!isValidProtocol || isLocal) {
      return { siteUrlConfigured: false, siteOrigin: null, siteHost: null };
    }
    return { siteUrlConfigured: true, siteOrigin: parsed.origin, siteHost: parsed.host };
  } catch {
    return { siteUrlConfigured: false, siteOrigin: null, siteHost: null };
  }
}

function formatLeadTypeLabel(type: string): string {
  if (type === 'property_inquiry') return 'استفسار/حجز عقار';
  if (type === 'maintenance_request') return 'طلب صيانة/تنفيذ';
  return 'طلب متجر';
}

async function loadLiveLeadSla(sb: SupabaseClient): Promise<LeadSlaSummary> {
  const { data, error } = await sb
    .from('user_requests')
    .select('id, type, category, subject, details, status, created_at')
    .in('type', ['store_order', 'property_inquiry', 'maintenance_request'])
    .order('created_at', { ascending: false })
    .limit(150);

  if (error || !Array.isArray(data)) {
    return evaluateLeadSla([], Date.now(), 60);
  }

  const mapped: LeadSlaInput[] = data.map((row) => {
    let parsed: Record<string, unknown> = {};
    try {
      parsed = typeof row.details === 'string' && row.details ? JSON.parse(row.details) : {};
    } catch {
      parsed = {};
    }
    const parsedRef = typeof parsed.refCode === 'string' ? parsed.refCode : '';
    const parsedName =
      (typeof parsed.customerName === 'string' && parsed.customerName) ||
      (typeof parsed.name === 'string' && parsed.name) ||
      '';

    return {
      id: row.id,
      type: row.type,
      refCode: row.category || parsedRef || String(row.id || '').slice(0, 8),
      customerName: parsedName || row.subject || 'عميل المتجر',
      status: row.status,
      createdAt: row.created_at,
    };
  });

  const summary = evaluateLeadSla(mapped, Date.now(), 60);
  return {
    ...summary,
    breachedLeads: summary.breachedLeads.slice(0, 20),
  };
}

async function loadPendingTrainerProposalsCount(sb: SupabaseClient): Promise<number> {
  try {
    const { count, error } = await sb
      .from('store_copilot_training_proposals')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'pending');
    if (error) return 0;
    return typeof count === 'number' ? count : 0;
  } catch {
    return 0;
  }
}

export async function GET(request: Request) {
  try {
    const auth = await authorizeAdminRequest(request, getAdminClient);
    if (auth.error || !auth.client) {
      auth.error.headers.set('Cache-Control', PRIVATE_CACHE_CONTROL);
      return auth.error;
    }

    const [leadSla, pendingTrainerProposals] = await Promise.all([
      loadLiveLeadSla(auth.client),
      loadPendingTrainerProposalsCount(auth.client),
    ]);

    const siteInfo = inspectPublicSiteUrl();
    const telegramConfigured = Boolean(
      process.env.TELEGRAM_BOT_TOKEN?.trim() && process.env.TELEGRAM_CHAT_ID?.trim()
    );

    return jsonPrivate({
      ok: true,
      checkedAt: new Date().toISOString(),
      leadSla,
      pendingTrainerProposals,
      checks: {
        siteUrlConfigured: siteInfo.siteUrlConfigured,
        siteHost: siteInfo.siteHost,
        telegramConfigured,
        signupEmailRedirectPatched: true,
      },
    });
  } catch (err) {
    console.error('Departments status GET error:', err);
    return jsonPrivate({ error: 'تعذر تحميل الحالة التشغيلية للإدارات.' }, 500);
  }
}

export async function POST(request: Request) {
  try {
    const auth = await authorizeAdminRequest(request, getAdminClient);
    if (auth.error || !auth.client) {
      auth.error.headers.set('Cache-Control', PRIVATE_CACHE_CONTROL);
      return auth.error;
    }

    const body = await request.json().catch(() => ({}));
    if (body?.action !== 'send_sla_alert') {
      return jsonPrivate({ error: 'إجراء غير معروف.' }, 400);
    }

    const leadSla = await loadLiveLeadSla(auth.client);
    if (leadSla.breachedCount === 0) {
      return jsonPrivate({
        ok: true,
        sent: false,
        breachedCount: 0,
        message: 'لا توجد طلبات متأخرة عن مهلة 60 دقيقة حالياً.',
      });
    }

    const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
    const chatId = process.env.TELEGRAM_CHAT_ID?.trim();
    if (!token || !chatId) {
      return jsonPrivate({ ok: false, error: 'إعدادات بوت تيليجرام غير مضبوطة على الخادم.' }, 503);
    }

    const siteInfo = inspectPublicSiteUrl();
    const adminOrdersUrl = siteInfo.siteOrigin
      ? `${siteInfo.siteOrigin}/website-admin`
      : '/website-admin';

    const topLines = leadSla.breachedLeads.slice(0, 10).map((lead, idx) => {
      const typeLabel = formatLeadTypeLabel(lead.type);
      return `${idx + 1}. <code>${escapeHtml(lead.refCode)}</code> — ${escapeHtml(lead.customerName)} (${escapeHtml(typeLabel)}) — متأخر <b>${lead.ageMinutes}</b> دقيقة`;
    });

    const msg = [
      `⏰ <b>تنبيه SLA الإدارات: طلبات تجاوزت 60 دقيقة بدون متابعة</b>`,
      `━━━━━━━━━━━━━━━━━━━━`,
      `📊 إجمالي الطلبات المفتوحة: <b>${leadSla.totalOpen}</b> | المتأخرة: <b>${leadSla.breachedCount}</b>`,
      '',
      ...topLines,
      ...(leadSla.breachedCount > 10 ? [`... وعدد ${leadSla.breachedCount - 10} طلبات أخرى.`] : []),
      '',
      `🔗 لوحة المتابعة: <code>${escapeHtml(adminOrdersUrl)}</code>`,
    ].join('\n');

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 6000);
    try {
      const tgRes = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: ctrl.signal,
        body: JSON.stringify({
          chat_id: chatId,
          text: msg,
          parse_mode: 'HTML',
          disable_web_page_preview: true,
        }),
      });

      if (!tgRes.ok) {
        return jsonPrivate({ ok: false, error: 'تعذر إرسال تنبيه تيليجرام حالياً.' }, 502);
      }
    } finally {
      clearTimeout(timer);
    }

    return jsonPrivate({
      ok: true,
      sent: true,
      breachedCount: leadSla.breachedCount,
    });
  } catch (err) {
    console.error('Departments status POST error:', err);
    return jsonPrivate({ error: 'تعذر تنفيذ التنبيه على الخادم.' }, 500);
  }
}

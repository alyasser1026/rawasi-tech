/**
 * lib/marketing/server.ts
 * أدوات الخادم لقسم التسويق واستوديو الإنتاج:
 * - التحقق من صلاحية مدير الموقع (website_admin_state)
 * - رفع الملفات إلى ستوريدج تيليجرام (sendDocument) وتسجيلها في marketing_media_files
 */

import crypto from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { getServiceSupabase } from '@/lib/store-copilot-tools';

export const MAX_TELEGRAM_MARKETING_BYTES = 20 * 1024 * 1024; // 20 MB (Telegram Bot API getFile limit)

export const MARKETING_MIGRATION_MISSING_MSG =
  'جداول قسم التسويق غير منشأة في قاعدة البيانات بعد — نفّذ ملف الهجرة supabase/migrations/20261201000000_marketing_studio.sql في Supabase أولاً.';

export interface MarketingAdminContext {
  userId: string;
  email: string;
  sb: SupabaseClient;
}

export function isMissingMarketingTableError(err: unknown): boolean {
  const msg = String((err as { message?: string; code?: string })?.message || '');
  const code = String((err as { code?: string })?.code || '');
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    /marketing_(campaigns|identity_assets|projects|scenes|media_files|generation_runs)/i.test(msg) &&
      /(does not exist|schema cache|not found)/i.test(msg)
  );
}

export async function verifyMarketingAdmin(
  req: Request
): Promise<{ ok: true; ctx: MarketingAdminContext } | { ok: false; status: number; error: string }> {
  const sbUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || '').trim();
  const sbAnon = (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '').trim();
  if (!sbUrl || !sbAnon) {
    return { ok: false, status: 503, error: 'إعدادات Supabase غير مكتملة على الخادم' };
  }

  const authHeader = req.headers.get('authorization')?.trim() || '';
  if (!authHeader.toLowerCase().startsWith('bearer ')) {
    return { ok: false, status: 401, error: 'يلزم تسجيل الدخول كمدير للوصول إلى قسم التسويق' };
  }

  const userClient = createClient(sbUrl, sbAnon, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: authHeader } },
  });

  const {
    data: { user },
    error: authErr,
  } = await userClient.auth.getUser();
  if (authErr || !user?.id) {
    return { ok: false, status: 401, error: 'انتهت صلاحية الجلسة، يرجى إعادة تسجيل الدخول' };
  }

  const { error: adminErr } = await userClient.rpc('website_admin_state');
  if (adminErr) {
    return { ok: false, status: 403, error: 'قسم التسويق متاح لمديري الموقع فقط' };
  }

  const sb = getServiceSupabase();
  if (!sb) {
    return { ok: false, status: 503, error: 'مفتاح الخدمة SUPABASE_SERVICE_ROLE_KEY غير مهيأ على الخادم' };
  }

  return {
    ok: true,
    ctx: {
      userId: user.id,
      email: user.email || '',
      sb,
    },
  };
}

export interface TelegramUploadResult {
  mediaId: string;
  url: string;
  telegramFileId: string;
  telegramMessageId: number | null;
  fileName: string;
  mimeType: string;
  fileSize: number;
  sha256: string;
}

export async function uploadBufferToTelegramStorage(params: {
  sb: SupabaseClient;
  buffer: Buffer;
  fileName: string;
  mimeType: string;
  caption?: string;
  assetRole?: string;
  campaignId?: string | null;
  projectId?: string | null;
  sceneId?: string | null;
  identityAssetId?: string | null;
  userId?: string | null;
}): Promise<TelegramUploadResult> {
  const botToken = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const chatId = (
    process.env.TELEGRAM_MARKETING_STORAGE_CHAT_ID ||
    process.env.TELEGRAM_CHAT_ID ||
    ''
  ).trim();

  if (!botToken || !chatId) {
    throw new Error('ستوريدج تيليجرام غير مهيأ: تأكد من TELEGRAM_BOT_TOKEN و TELEGRAM_CHAT_ID في .env.local');
  }

  if (params.buffer.length <= 0 || params.buffer.length > MAX_TELEGRAM_MARKETING_BYTES) {
    throw new Error('حجم الملف يجب أن يكون أكبر من 0 وأقل من أو يساوي 20 ميجابايت (حد Telegram Bot API)');
  }

  const sha256 = crypto.createHash('sha256').update(params.buffer).digest('hex');
  const mediaId = `mkt_${sha256.slice(0, 16)}_${Date.now().toString(36).slice(-4)}`;
  const safeFileName = (params.fileName || `${mediaId}.bin`)
    .replace(/[^\w.\-\u0600-\u06FF]/g, '_')
    .slice(0, 90);

  const tgForm = new FormData();
  tgForm.append('chat_id', chatId);
  tgForm.append(
    'caption',
    (params.caption || `PHI Marketing · ${params.assetRole || 'media'} · ${safeFileName}`).slice(0, 950)
  );
  tgForm.append(
    'document',
    new Blob([new Uint8Array(params.buffer)], {
      type: params.mimeType || 'application/octet-stream',
    }),
    safeFileName
  );

  const tgRes = await fetch(`https://api.telegram.org/bot${botToken}/sendDocument`, {
    method: 'POST',
    body: tgForm,
  });
  const tgJson = await tgRes.json().catch(() => null);
  const doc = tgJson?.result?.document;
  const telegramFileId: string | undefined = doc?.file_id;
  const telegramMessageId: number | null = tgJson?.result?.message_id ?? null;

  if (!tgRes.ok || !tgJson?.ok || !telegramFileId) {
    throw new Error(
      `فشل رفع الملف إلى ستوريدج تيليجرام: ${tgJson?.description || `HTTP ${tgRes.status}`}`
    );
  }

  const { error: dbErr } = await params.sb.from('marketing_media_files').insert({
    id: mediaId,
    campaign_id: params.campaignId || null,
    project_id: params.projectId || null,
    scene_id: params.sceneId || null,
    identity_asset_id: params.identityAssetId || null,
    asset_role: params.assetRole || 'general',
    telegram_file_id: telegramFileId,
    telegram_message_id: telegramMessageId,
    telegram_chat_id: chatId,
    file_name: safeFileName,
    mime_type: params.mimeType || 'application/octet-stream',
    file_size: params.buffer.length,
    sha256,
    created_by: params.userId || null,
  });

  if (dbErr) {
    throw new Error(
      isMissingMarketingTableError(dbErr)
        ? MARKETING_MIGRATION_MISSING_MSG
        : `تم الرفع لتيليجرام لكن تعذّر حفظ السجل: ${dbErr.message}`
    );
  }

  return {
    mediaId,
    url: `/api/marketing/media/${mediaId}`,
    telegramFileId,
    telegramMessageId,
    fileName: safeFileName,
    mimeType: params.mimeType || 'application/octet-stream',
    fileSize: params.buffer.length,
    sha256,
  };
}

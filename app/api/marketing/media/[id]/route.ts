import { NextResponse } from 'next/server';
import { getServiceSupabase } from '@/lib/store-copilot-tools';

export const runtime = 'nodejs';

const MEDIA_ID_RE = /^[a-zA-Z0-9_-]{6,80}$/;
const FILE_PATH_TTL_MS = 40 * 60 * 1000;

const g = globalThis as typeof globalThis & {
  __phiMktTgPathCache?: Map<string, { filePath: string; expiresAt: number }>;
};

function getPathCache() {
  if (!g.__phiMktTgPathCache) {
    g.__phiMktTgPathCache = new Map();
  }
  return g.__phiMktTgPathCache;
}

async function resolveTelegramFilePath(botToken: string, telegramFileId: string): Promise<string | null> {
  const cache = getPathCache();
  const cached = cache.get(telegramFileId);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.filePath;
  }

  const infoResp = await fetch(
    `https://api.telegram.org/bot${botToken}/getFile?file_id=${encodeURIComponent(telegramFileId)}`,
    { cache: 'no-store' }
  );
  const infoJson = await infoResp.json().catch(() => null);
  const filePath: string | undefined = infoJson?.result?.file_path;
  if (!infoResp.ok || !infoJson?.ok || !filePath) {
    return null;
  }

  if (cache.size > 4000) cache.clear();
  cache.set(telegramFileId, { filePath, expiresAt: Date.now() + FILE_PATH_TTL_MS });
  return filePath;
}

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const botToken = process.env.TELEGRAM_BOT_TOKEN?.trim();
    const sb = getServiceSupabase();
    if (!botToken || !sb) {
      return NextResponse.json({ error: 'ستوريدج تيليجرام غير مهيأ حالياً' }, { status: 503 });
    }

    const { id } = await context.params;
    if (!MEDIA_ID_RE.test(id)) {
      return NextResponse.json({ error: 'معرّف الوسائط غير صالح' }, { status: 400 });
    }

    const { data: entry, error } = await sb
      .from('marketing_media_files')
      .select('telegram_file_id,mime_type,file_name')
      .eq('id', id)
      .maybeSingle();

    if (error || !entry?.telegram_file_id) {
      return NextResponse.json({ error: 'الملف غير موجود في ستوريدج تيليجرام' }, { status: 404 });
    }

    let filePath = await resolveTelegramFilePath(botToken, entry.telegram_file_id);
    if (!filePath) {
      return NextResponse.json({ error: 'تعذّر جلب مسار الملف من تيليجرام' }, { status: 502 });
    }

    const rangeHeader = req.headers.get('range');
    const fetchHeaders: Record<string, string> = {};
    if (rangeHeader) fetchHeaders.Range = rangeHeader;

    let fileResp = await fetch(`https://api.telegram.org/file/bot${botToken}/${filePath}`, {
      headers: fetchHeaders,
      cache: 'no-store',
    });

    if (!fileResp.ok) {
      getPathCache().delete(entry.telegram_file_id);
      filePath = await resolveTelegramFilePath(botToken, entry.telegram_file_id);
      if (!filePath) {
        return NextResponse.json({ error: 'تعذّر تحديث مسار الملف من تيليجرام' }, { status: 502 });
      }
      fileResp = await fetch(`https://api.telegram.org/file/bot${botToken}/${filePath}`, {
        headers: fetchHeaders,
        cache: 'no-store',
      });
    }

    if (!fileResp.ok && fileResp.status !== 206) {
      return NextResponse.json({ error: 'تعذّر تحميل الملف من خادم تيليجرام' }, { status: 502 });
    }

    const outHeaders = new Headers();
    outHeaders.set('Content-Type', entry.mime_type || fileResp.headers.get('content-type') || 'application/octet-stream');
    outHeaders.set('Cache-Control', 'private, max-age=1800');
    outHeaders.set('Accept-Ranges', 'bytes');
    const contentLength = fileResp.headers.get('content-length');
    if (contentLength) outHeaders.set('Content-Length', contentLength);
    const contentRange = fileResp.headers.get('content-range');
    if (contentRange) outHeaders.set('Content-Range', contentRange);

    return new NextResponse(fileResp.body, {
      status: fileResp.status,
      headers: outHeaders,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'خطأ في بث الملف' }, { status: 500 });
  }
}

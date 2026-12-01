import { NextResponse } from 'next/server';
import {
  MAX_TELEGRAM_MARKETING_BYTES,
  uploadBufferToTelegramStorage,
  verifyMarketingAdmin,
} from '@/lib/marketing/server';

export const runtime = 'nodejs';

const ALLOWED_MIME_PREFIXES = ['image/', 'video/', 'audio/'];

export async function POST(req: Request) {
  const auth = await verifyMarketingAdmin(req);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  try {
    const formData = await req.formData();
    const fileEntry = formData.get('file');
    if (!(fileEntry instanceof File)) {
      return NextResponse.json({ error: 'يرجى إرفاق ملف صورة أو فيديو أو صوت' }, { status: 400 });
    }
    if (fileEntry.size <= 0 || fileEntry.size > MAX_TELEGRAM_MARKETING_BYTES) {
      return NextResponse.json(
        {
          error:
            'حجم الملف يجب أن يكون أقل من أو يساوي 20 ميجابايت (حد ستوريدج تيليجرام). للملفات الأكبر استخدم حقل الرابط الخارجي.',
        },
        { status: 413 }
      );
    }
    const mime = fileEntry.type || 'application/octet-stream';
    if (!ALLOWED_MIME_PREFIXES.some((p) => mime.startsWith(p))) {
      return NextResponse.json(
        { error: 'يُسمح فقط برفع ملفات الصور أو الفيديو أو الصوت' },
        { status: 400 }
      );
    }

    const assetRole = String(formData.get('assetRole') || 'general').trim().slice(0, 40);
    const campaignId = String(formData.get('campaignId') || '').trim() || null;
    const projectId = String(formData.get('projectId') || '').trim() || null;
    const sceneId = String(formData.get('sceneId') || '').trim() || null;
    const identityAssetId = String(formData.get('identityAssetId') || '').trim() || null;
    const caption = String(formData.get('caption') || '').trim();

    const buffer = Buffer.from(await fileEntry.arrayBuffer());
    const uploaded = await uploadBufferToTelegramStorage({
      sb: auth.ctx.sb,
      buffer,
      fileName: fileEntry.name || `${assetRole}.bin`,
      mimeType: mime,
      caption: caption || `PHI Marketing Studio · ${assetRole}`,
      assetRole,
      campaignId,
      projectId,
      sceneId,
      identityAssetId,
      userId: auth.ctx.userId,
    });

    return NextResponse.json({ ok: true, ...uploaded }, { status: 201 });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'حدث خطأ أثناء الرفع إلى ستوريدج تيليجرام' },
      { status: 500 }
    );
  }
}

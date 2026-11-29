import { NextRequest, NextResponse } from 'next/server';
import { sendWhatsAppTextMessage } from '@/lib/whatsapp';
import { signaturePolicy, verifyWhatsAppSignature } from '@/lib/whatsapp-signature';

export const runtime = 'nodejs';

/**
 * GET: Webhook verification by Meta
 * Meta sends hub.mode, hub.challenge, and hub.verify_token to verify the webhook endpoint.
 */
export async function GET(req: NextRequest) {
  const searchParams = req.nextUrl.searchParams;
  const mode = searchParams.get('hub.mode');
  const token = searchParams.get('hub.verify_token');
  const challenge = searchParams.get('hub.challenge');

  // فشل مغلق: مفيش قيمة افتراضية. لو المتغير مش مضبوط التحقق بيتعطّل بدل ما يقبل رمزًا معروفًا.
  const myVerifyToken = process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN?.trim();
  if (!myVerifyToken) {
    console.error('WHATSAPP_WEBHOOK_VERIFY_TOKEN is not configured; webhook verification is disabled.');
    return new Response('Webhook verification is not configured', { status: 503 });
  }

  if (mode === 'subscribe' && token === myVerifyToken) {
    console.log('✅ WhatsApp Webhook verified successfully by Meta!');
    return new Response(challenge, { status: 200 });
  }

  return new Response('Verification token mismatch', { status: 403 });
}

/**
 * POST: Incoming WhatsApp messages from users
 */
export async function POST(req: NextRequest) {
  try {
    const policy = signaturePolicy(process.env);
    if (!policy.secret) {
      return NextResponse.json({ error: 'webhook verification is not configured' }, { status: 503 });
    }
    // الجسم الخام لازم يتقرأ كنص عشان توقيع Meta بيتحسب عليه بالظبط
    const rawBody = await req.text();
    if (rawBody.length > 262_144) {
      return NextResponse.json({ error: 'payload too large' }, { status: 413 });
    }

    const ok = verifyWhatsAppSignature(rawBody, req.headers.get('x-hub-signature-256'), policy.secret);
    if (!ok) return NextResponse.json({ error: 'invalid signature' }, { status: 401 });

    let body: any;
    try {
      body = JSON.parse(rawBody);
    } catch {
      return NextResponse.json({ error: 'invalid json' }, { status: 400 });
    }

    // Verify it's a WhatsApp webhook event
    if (body.object !== 'whatsapp_business_account') {
      return NextResponse.json({ status: 'ignored' }, { status: 200 });
    }

    const entry = body.entry?.[0];
    const changes = entry?.changes?.[0];
    const value = changes?.value;
    const messages = value?.messages;

    if (!Array.isArray(messages) || messages.length === 0) {
      // Could be status updates (sent, delivered, read)
      return NextResponse.json({ status: 'no_messages' }, { status: 200 });
    }

    const message = messages[0];
    const fromNumber = message.from; // e.g. 2010... or 9665...
    const messageType = message.type;

    if (messageType === 'text') {
      const incomingText = typeof message.text?.body === 'string' ? message.text.body.trim() : '';
      if (!incomingText || typeof fromNumber !== 'string' || !/^\d{8,15}$/.test(fromNumber)) {
        return NextResponse.json({ error: 'invalid message' }, { status: 400 });
      }

      // Default acknowledgement / automated assistant response
      // (This can be routed into Gemini + Copilot tools)
      let replyText = `أهلاً بك في منظومة فاي تك لإدارة المشروعات والمحاسبة.\nاستلمت رسالتك: "${incomingText}".\nجاري ربط ومعالجة طلبك عبر المساعد الذكي.`;

      // Simple keywords test
      if (incomingText === '1' || incomingText.toLowerCase() === 'help' || incomingText.includes('مساعدة')) {
        replyText = `منظومة فاي تك الذكية:\n1️⃣ للاستعلام عن عمالة اليوم اكتب: «العمالة اللي نزلت النهارده»\n2️⃣ للاستعلام عن المشاريع اكتب: «المشاريع اللي موجودة كلها»\n3️⃣ للحصول على تقرير اليوم اكتب: «اديني سامري عن اللي حصل النهارده»\n4️⃣ لتسجيل يومية أو مصروف اكتب التفاصيل وسيقوم النظام بتسجيلها كمسودة.`;
      }

      await sendWhatsAppTextMessage(fromNumber, replyText);
    }

    return NextResponse.json({ status: 'success' }, { status: 200 });
  } catch (err: any) {
    console.error('Error handling WhatsApp webhook:', err);
    return NextResponse.json({ error: 'internal error' }, { status: 500 });
  }
}

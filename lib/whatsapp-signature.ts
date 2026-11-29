/**
 * lib/whatsapp-signature.ts
 * فحص توقيع Meta (X-Hub-Signature-256) على طلبات webhook واتساب.
 * التوقيع = sha256 HMAC للجسم الخام (raw body) بسر التطبيق (App Secret).
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

export function verifyWhatsAppSignature(rawBody: string, header: string | null, appSecret: string): boolean {
  if (!header || !appSecret) return false;
  const m = /^sha256=([0-9a-f]{64})$/i.exec(header.trim());
  if (!m) return false;
  const expected = createHmac('sha256', appSecret).update(rawBody, 'utf8').digest();
  const given = Buffer.from(m[1], 'hex');
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/**
 * سياسة الفحص:
 *  - لو WHATSAPP_APP_SECRET مضبوط → الفحص إجباري (إلا لو WHATSAPP_VERIFY_SIGNATURE=off صراحة، للطوارئ).
 *  - لو السر غير مضبوط → بيعدّي بتحذير، عشان النشر ما يقطعش الاستقبال قبل ضبط المتغير.
 */
export function signaturePolicy(env: Record<string, string | undefined>): { enforce: boolean; secret: string } {
  const secret = (env.WHATSAPP_APP_SECRET || '').trim();
  const off = (env.WHATSAPP_VERIFY_SIGNATURE || '').trim().toLowerCase() === 'off';
  return { enforce: Boolean(secret) && !off, secret };
}

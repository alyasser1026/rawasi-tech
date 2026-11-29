export const MAX_VISITOR_BODY_BYTES = 16_384;

export class VisitorRequestError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
  }
}

function cookieValue(request: Request, name: string): string | null {
  for (const entry of (request.headers.get('cookie') || '').split(';')) {
    const separator = entry.indexOf('=');
    if (entry.slice(0, separator).trim() !== name) continue;
    try { return decodeURIComponent(entry.slice(separator + 1).trim()); } catch { return null; }
  }
  return null;
}

/** These browser-only analytics routes must not accept cross-site or unconsented events. */
export function assertVisitorOrigin(request: Request): void {
  let sameOrigin = false;
  try {
    sameOrigin = new URL(request.headers.get('origin') || '').origin === new URL(request.url).origin;
  } catch { /* Missing/malformed Origin fails closed. */ }
  if (!sameOrigin || request.headers.get('sec-fetch-site') === 'cross-site') {
    throw new VisitorRequestError(403, 'مصدر الطلب غير مسموح.');
  }
}

export function hasVisitorAnalyticsConsent(request: Request): boolean {
  return cookieValue(request, 'phi_analytics_consent_v1') === 'granted';
}

export function assertVisitorSession(request: Request, body: Record<string, unknown>): string {
  if (body.analyticsConsent !== true || !hasVisitorAnalyticsConsent(request)) {
    throw new VisitorRequestError(403, 'يلزم السماح بإحصاءات الزيارات.');
  }
  const sessionId = typeof body.sessionId === 'string' ? body.sessionId.trim() : '';
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(sessionId) || cookieValue(request, 'phi_store_sid') !== sessionId) {
    throw new VisitorRequestError(400, 'جلسة الزيارة غير صالحة.');
  }
  return sessionId;
}

/** Enforce a byte limit while reading, including chunked bodies without Content-Length. */
export async function readVisitorJson(request: Request): Promise<Record<string, any>> {
  if (!/^application\/json(?:\s*;|\s*$)/i.test(request.headers.get('content-type') || '')) {
    throw new VisitorRequestError(415, 'صيغة الطلب غير مدعومة.');
  }
  const claimedSize = Number(request.headers.get('content-length') || 0);
  if (claimedSize > MAX_VISITOR_BODY_BYTES) throw new VisitorRequestError(413, 'حجم الطلب أكبر من المسموح.');
  const reader = request.body?.getReader();
  if (!reader) throw new VisitorRequestError(400, 'محتوى الطلب غير صالح.');
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_VISITOR_BODY_BYTES) {
        void reader.cancel().catch(() => {});
        throw new VisitorRequestError(413, 'حجم الطلب أكبر من المسموح.');
      }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  try {
    const result: unknown = JSON.parse(new TextDecoder().decode(bytes));
    if (result && typeof result === 'object' && !Array.isArray(result)) return result as Record<string, unknown>;
  } catch { /* Return a safe validation error. */ }
  throw new VisitorRequestError(400, 'محتوى الطلب غير صالح.');
}

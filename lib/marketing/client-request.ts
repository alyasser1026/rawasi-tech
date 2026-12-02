/** Finite waits and explicit confirmation; failed writes are never retried automatically. */
export async function marketingRequest<T>(url: string, init: RequestInit, getSession: () => Promise<{ data: { session: { access_token: string } | null }; error?: unknown }>, timeoutMs = 20_000): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<never>((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(new Error('لم يصل تأكيد الحفظ في الوقت المحدد. راجع الاتصال قبل المحاولة مجددًا.')); }, timeoutMs); });
  try {
    return await Promise.race([expired, (async () => {
      const { data, error } = await getSession();
      if (controller.signal.aborted) throw new Error('انتهت مهلة تأكيد الحفظ.');
      if (error || !data.session?.access_token) throw new Error('انتهت جلسة الدخول. سجّل الدخول مجددًا ثم أعد الحفظ.');
      const headers = new Headers(init.headers);
      headers.set('Authorization', `Bearer ${data.session.access_token}`);
      headers.set('Content-Type', 'application/json');
      const response = await fetch(url, { ...init, headers, signal: controller.signal });
      const json = await response.json().catch(() => null);
      if (!response.ok) throw new Error(response.status === 401 ? 'انتهت جلسة الدخول. سجّل الدخول مجددًا ثم أعد الحفظ.' : json?.error || 'تعذّر حفظ التغييرات؛ لم يصل تأكيد من الخادم.');
      if (!json || typeof json !== 'object') throw new Error('لم يرجع الخادم تأكيدًا صالحًا للحفظ.');
      return json as T;
    })()]);
  } catch (error) {
    if (controller.signal.aborted) throw new Error('لم يصل تأكيد الحفظ في الوقت المحدد. راجع الاتصال قبل المحاولة مجددًا.');
    if (error instanceof TypeError) throw new Error('تعذّر الاتصال بالخادم. راجع الإنترنت ثم أعد الحفظ؛ التعديلات لم تُمسح.');
    throw error;
  } finally { if (timer) clearTimeout(timer); }
}

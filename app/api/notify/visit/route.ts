import { NextRequest, NextResponse } from 'next/server';
import {
  extractClientIp,
  sendVisitorNotification,
  sendLeadActionNotification,
  VisitorAlertInput,
} from '@/lib/telegram-notifier';
import { checkIpRateLimit } from '@/lib/api-rate-limit';
import { assertVisitorOrigin, hasVisitorAnalyticsConsent, readVisitorJson, VisitorRequestError } from '@/lib/visitor-request-guards';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  try {
    assertVisitorOrigin(req);
    const rate = await checkIpRateLimit(req, 'notify-visit', 20, 60_000);
    if (!rate.allowed) {
      return NextResponse.json({ ok: false, error: 'too many requests' }, { status: 429 });
    }

    const body = await readVisitorJson(req);
    const explicitInquiry = body.type === 'lead_action' && body.action === 'inquiry_form';
    if (!explicitInquiry && (body.analyticsConsent !== true || !hasVisitorAnalyticsConsent(req))) {
      return NextResponse.json({ ok: false, error: 'يلزم السماح بإحصاءات الزيارات.' }, { status: 403 });
    }
    if (body.type === 'lead_action' && !['inquiry_form', 'whatsapp_click', 'phone_call'].includes(body.action)) {
      return NextResponse.json({ ok: false, error: 'حدث غير مدعوم.' }, { status: 400 });
    }
    const userAgent = req.headers.get('user-agent') || body.userAgent || '';
    const ip = extractClientIp(req);
    const country =
      req.headers.get('x-vercel-ip-country') ||
      req.headers.get('cf-ipcountry') ||
      undefined;
    const city = req.headers.get('x-vercel-ip-city') || undefined;
    const deviceDetails = body.deviceDetails && typeof body.deviceDetails === 'object' ? {
      screen: typeof body.deviceDetails.screen === 'string' ? body.deviceDetails.screen.slice(0, 40) : undefined,
      language: typeof body.deviceDetails.language === 'string' ? body.deviceDetails.language.slice(0, 40) : undefined,
      timezone: typeof body.deviceDetails.timezone === 'string' ? body.deviceDetails.timezone.slice(0, 80) : undefined,
    } : undefined;

    // Lead action notification (e.g. clicking WhatsApp, submitting phone or inquiry form)
    if (body.type === 'lead_action') {
      const ok = await sendLeadActionNotification({
        action: typeof body.action === 'string' ? body.action : 'whatsapp_click',
        label: typeof body.label === 'string' ? body.label : 'تواصل معنا عبر واتساب',
        phone: explicitInquiry && typeof body.phone === 'string' ? body.phone.trim().slice(0, 40) : undefined,
        name: explicitInquiry && typeof body.name === 'string' ? body.name.trim().slice(0, 100) : undefined,
        email: explicitInquiry && typeof body.email === 'string' ? body.email.trim().slice(0, 200) : undefined,
        projectKind:
          typeof body.projectKind === 'string' ? body.projectKind.trim() : undefined,
        projectLocation:
          typeof body.projectLocation === 'string'
            ? body.projectLocation.trim()
            : undefined,
        notes: typeof body.notes === 'string' ? body.notes.trim() : undefined,
        ip,
        country,
        city,
        userAgent,
        deviceDetails,
      });
      return NextResponse.json({ ok });
    }

    const payload: VisitorAlertInput = {
      path: typeof body.path === 'string' ? body.path : '/',
      referrer:
        typeof body.referrer === 'string'
          ? body.referrer
          : req.headers.get('referer') || '',
      screen: typeof body.screen === 'string' ? body.screen : undefined,
      userAgent,
      ip,
      country,
      city,
      language: typeof body.language === 'string' ? body.language : undefined,
      timezone: typeof body.timezone === 'string' ? body.timezone : undefined,
      utmSource: typeof body.utmSource === 'string' ? body.utmSource : undefined,
      utmMedium: typeof body.utmMedium === 'string' ? body.utmMedium : undefined,
      utmCampaign:
        typeof body.utmCampaign === 'string' ? body.utmCampaign : undefined,
      connection: typeof body.connection === 'string' ? body.connection : undefined,
      deviceDetails,
    };

    const result = await sendVisitorNotification(payload);
    return NextResponse.json(result);
  } catch (err: any) {
    if (err instanceof VisitorRequestError) {
      return NextResponse.json({ ok: false, error: err.message }, { status: err.status });
    }
    console.error('[NotifyVisitRoute] Error:', err);
    return NextResponse.json(
      { ok: false, error: 'Server error' },
      { status: 500 }
    );
  }
}

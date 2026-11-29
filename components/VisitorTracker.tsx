"use client";

import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import {
  ANALYTICS_CONSENT_EVENT,
  getAnalyticsConsent,
  getOrCreateBrowserSessionId,
} from '@/app/site/browser-session';

const HEARTBEAT_INTERVAL_MS = 45_000;

// Optional analytics uses basic display information, never saved contact or hardware fingerprints.
function getAnalyticsDisplayDetails() {
  return {
    screen: window.screen ? window.screen.width + '×' + window.screen.height : undefined,
    language: navigator.language,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  };
}

function getCurrentFullPath(pathname: string | null): string {
  if (typeof window === 'undefined') return pathname || '/';
  const p = pathname || window.location.pathname || '/';
  return p.split(/[?#]/)[0].slice(0, 240);
}

function sendVisitorBeacon(payload: Record<string, unknown>, preferBeacon = false): void {
  try {
    if (getAnalyticsConsent() !== 'granted') return;
    const json = JSON.stringify({ ...payload, analyticsConsent: true });
    if (preferBeacon && typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      const blob = new Blob([json], { type: 'application/json' });
      const sent = navigator.sendBeacon('/api/website-visitors', blob);
      if (sent) return;
    }
    fetch('/api/website-visitors', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: json,
      keepalive: true,
    }).catch(() => {});
  } catch {
    // Fail silently
  }
}

export default function VisitorTracker() {
  const pathname = usePathname();
  const [analyticsAllowed, setAnalyticsAllowed] = useState(false);

  useEffect(() => {
    const syncConsent = () => setAnalyticsAllowed(getAnalyticsConsent() === 'granted');
    syncConsent();
    window.addEventListener(ANALYTICS_CONSENT_EVENT, syncConsent);
    window.addEventListener('storage', syncConsent);
    return () => {
      window.removeEventListener(ANALYTICS_CONSENT_EVENT, syncConsent);
      window.removeEventListener('storage', syncConsent);
    };
  }, []);
  const currentPathRef = useRef<string>('/');
  const leaveSentRef = useRef<boolean>(false);

  const isPublic =
    pathname === '/' ||
    pathname === '/website' ||
    pathname?.startsWith('/website/') ||
    pathname === '/sections' ||
    pathname?.startsWith('/sections/') ||
    pathname === '/login' ||
    pathname === '/store' ||
    pathname?.startsWith('/store/') ||
    pathname === '/real-estate' ||
    pathname?.startsWith('/real-estate/') ||
    pathname?.startsWith('/verify');

  // Effect 1: Opt-in pageview log, first-visit alert and contact-link clicks
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (navigator.webdriver) return;
    if (!isPublic || !analyticsAllowed) return;

    let cancelled = false;
    leaveSentRef.current = false;
    const sessionId = getOrCreateBrowserSessionId();
    const fullPath = getCurrentFullPath(pathname);
    currentPathRef.current = fullPath;

    // 1A. Record every pageview for live admin visitor tracker
    const recordPageview = async () => {
      try {
        const urlParams = new URLSearchParams(window.location.search);
        const utmSource =
          urlParams.get('utm_source') || urlParams.get('source') || undefined;
        const utmCampaign =
          urlParams.get('utm_campaign') || urlParams.get('campaign') || undefined;

        const deviceDetails = getAnalyticsDisplayDetails();
        if (cancelled || getAnalyticsConsent() !== 'granted') return;

        sendVisitorBeacon({
          event: 'pageview',
          sessionId,
          path: getCurrentFullPath(pathname),
          title: document.title || undefined,
          referrer: document.referrer ? new URL(document.referrer).origin : '',
          screen: deviceDetails.screen || `${window.innerWidth}×${window.innerHeight}`,
          utmSource,
          utmCampaign,
          deviceDetails,
        });
      } catch {
        // Fail silently
      }
    };

    // Short delay so Next.js updates document.title on client transitions
    const pvTimer = window.setTimeout(() => {
      if (!cancelled) void recordPageview();
    }, 350);

    // 1B. Telegram first-visit notification once per session
    const trackVisit = async () => {
      let isNewSession = false;
      try {
        const alreadyLogged = sessionStorage.getItem('phi_site_visit_logged');
        if (!alreadyLogged) {
          sessionStorage.setItem('phi_site_visit_logged', String(Date.now()));
          isNewSession = true;
        }
      } catch {
        isNewSession = true;
      }

      if (!isNewSession || cancelled || getAnalyticsConsent() !== 'granted') return;

      try {
        const urlParams = new URLSearchParams(window.location.search);
        const utmSource =
          urlParams.get('utm_source') || urlParams.get('source') || undefined;
        const utmMedium = urlParams.get('utm_medium') || undefined;
        const utmCampaign =
          urlParams.get('utm_campaign') || urlParams.get('campaign') || undefined;

        const deviceDetails = getAnalyticsDisplayDetails();
        if (cancelled || getAnalyticsConsent() !== 'granted') return;

        const payload = {
          analyticsConsent: true,
          path: pathname || window.location.pathname,
          referrer: document.referrer ? new URL(document.referrer).origin : '',
          screen: deviceDetails.screen || `${window.innerWidth}×${window.innerHeight}`,
          language: deviceDetails.language,
          timezone: deviceDetails.timezone,
          utmSource,
          utmMedium,
          utmCampaign,
          deviceDetails,
        };

        fetch('/api/notify/visit', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          keepalive: true,
        }).catch(() => {});
      } catch {
        // Fail silently
      }
    };

    let idleHandle: number | undefined;
    let delayTimer: number | undefined;
    const ric = (window as any).requestIdleCallback as
      | ((cb: () => void, opts?: { timeout: number }) => number)
      | undefined;
    const cic = (window as any).cancelIdleCallback as ((id: number) => void) | undefined;

    if (typeof ric === 'function') {
      idleHandle = ric(() => {
        if (!cancelled && getAnalyticsConsent() === 'granted') void trackVisit();
      }, { timeout: 3500 });
    } else {
      delayTimer = window.setTimeout(() => {
        if (!cancelled) void trackVisit();
      }, 2500);
    }

    // 2. Click tracking for conversion actions (WhatsApp & Phone calls)
    const handleGlobalClick = async (e: MouseEvent) => {
      try {
        if (cancelled || getAnalyticsConsent() !== 'granted') return;
        const target = (e.target as HTMLElement)?.closest('a');
        if (!target) return;

        const href = target.getAttribute('href') || '';
        const isWhatsApp = href.includes('wa.me') || href.includes('whatsapp.com');
        const isPhone = href.startsWith('tel:');

        if (isWhatsApp || isPhone) {
          const actionType = isWhatsApp ? 'whatsapp_click' : 'phone_call';
          const actionLabel = isWhatsApp ? 'تواصل معنا عبر واتساب' : 'اتصال هاتفي مباشر';
          const sessionLeadKey = `lead_click_${isWhatsApp ? 'wa' : 'tel'}`;

          sendVisitorBeacon({
            event: 'action',
            sessionId,
            action: actionType,
            label: actionLabel,
            path: currentPathRef.current,
          });

          try {
            if (sessionStorage.getItem(sessionLeadKey)) return;
            sessionStorage.setItem(sessionLeadKey, String(Date.now()));
          } catch {}

          const deviceDetails = getAnalyticsDisplayDetails();

          fetch('/api/notify/visit', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              type: 'lead_action',
              analyticsConsent: true,
              action: actionType,
              label: actionLabel,
              deviceDetails,
            }),
            keepalive: true,
          }).catch(() => {});
        }
      } catch {}
    };

    document.addEventListener('click', handleGlobalClick, { passive: true });

    return () => {
      cancelled = true;
      window.clearTimeout(pvTimer);
      if (idleHandle !== undefined && typeof cic === 'function') cic(idleHandle);
      if (delayTimer !== undefined) window.clearTimeout(delayTimer);
      document.removeEventListener('click', handleGlobalClick);
    };
  }, [pathname, isPublic, analyticsAllowed]);

  // Effect 2: Presence heartbeat (while visible) & reliable leave beacon on tab close
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (navigator.webdriver) return;
    if (!isPublic || !analyticsAllowed) return;

    const sessionId = getOrCreateBrowserSessionId();

    const heartbeatTimer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      sendVisitorBeacon({
        event: 'heartbeat',
        sessionId,
        path: currentPathRef.current,
        title: document.title || undefined,
      });
    }, HEARTBEAT_INTERVAL_MS);

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        leaveSentRef.current = false;
        sendVisitorBeacon({
          event: 'heartbeat',
          sessionId,
          path: currentPathRef.current,
          title: document.title || undefined,
        });
      } else {
        sendVisitorBeacon(
          {
            event: 'blur',
            sessionId,
            path: currentPathRef.current,
          },
          true
        );
      }
    };

    const handleLeave = () => {
      if (leaveSentRef.current) return;
      leaveSentRef.current = true;
      sendVisitorBeacon(
        {
          event: 'leave',
          sessionId,
          path: currentPathRef.current,
        },
        true
      );
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pagehide', handleLeave);
    window.addEventListener('beforeunload', handleLeave);

    return () => {
      window.clearInterval(heartbeatTimer);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pagehide', handleLeave);
      window.removeEventListener('beforeunload', handleLeave);
    };
  }, [isPublic, analyticsAllowed]);

  return null;
}

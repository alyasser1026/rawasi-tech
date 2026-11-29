"use client";

import React, { useEffect, useState } from 'react';
import {
  getOrCreateBrowserSessionId,
  getAnalyticsConsent,
  setAnalyticsConsent,
} from './browser-session';

export default function SessionPrivacyBanner() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    getOrCreateBrowserSessionId();
    if (getAnalyticsConsent() === null) {
      setVisible(true);
    }
  }, []);

  const handleChoice = (allowed: boolean) => {
    setAnalyticsConsent(allowed);
    setVisible(false);
  };

  return (
    <>
      <style>{`
        .phi-privacy-banner {
          position: fixed;
          bottom: 22px;
          right: 20px;
          z-index: 95;
          max-width: min(370px, calc(100vw - 240px));
          background: var(--surface-card, #fffdf8);
          backdrop-filter: blur(12px);
          color: var(--text-primary, #201913);
          border: none;
          border-radius: 16px;
          padding: 12px 14px;
          box-shadow: var(--shadow-ambient, 0 18px 42px -12px rgba(106, 66, 36, 0.2));
          display: flex;
          flex-direction: column;
          gap: 10px;
          direction: rtl;
          font-family: 'Cairo', -apple-system, sans-serif;
        }
        .phi-privacy-choice {
          min-height: 44px;
          padding: 8px 14px;
          border: none;
          border-radius: var(--phi-radius-control, 12px);
          background: var(--surface-subcard, #f4e5d0);
          color: var(--text-primary, #201913);
          box-shadow: var(--shadow-sunken);
          font: inherit;
          font-size: var(--fs-xs, 12px);
          font-weight: 800;
          cursor: pointer;
        }
        .phi-privacy-choice:focus-visible { outline: 2px solid var(--accent-ink, #9a3412); outline-offset: 3px; }
        .phi-privacy-reopen {
          position: fixed;
          bottom: calc(22px + env(safe-area-inset-bottom, 0px));
          right: 20px;
          z-index: 95;
        }
        @media (max-width: 980px) {
          .phi-privacy-banner {
            bottom: calc(130px + env(safe-area-inset-bottom, 0px));
            right: 12px;
            left: 12px;
            max-width: none;
            padding: 10px 12px;
            gap: 8px;
          }
        }
      `}</style>
      {!visible ? (
        <button type="button" className="phi-privacy-choice phi-privacy-reopen" onClick={() => setVisible(true)} aria-label="تغيير تفضيلات الخصوصية">
          الخصوصية
        </button>
      ) : <div
        className="phi-privacy-banner"
        role="region"
        aria-label="إشعار الخصوصية وحفظ الجلسة"
      >
        <p style={{ margin: 0, fontSize: 'var(--fs-xs, 12px)', lineHeight: 1.7, fontWeight: 700 }}>
          نحفظ جلسة ضرورية للسلة والمحادثة. تتبّع الصفحات وزيارات الموقع وإشعاراتها اختياري، ويبدأ فقط بموافقتك.
          لا نجمع بيانات حقول التواصل قبل إرسال الطلب. تقدر تغيّر اختيارك من زر الخصوصية.
        </p>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
          <button type="button" className="phi-privacy-choice" onClick={() => handleChoice(false)}>
            الضروري فقط
          </button>
          <button
            type="button"
            className="phi-privacy-choice"
            onClick={() => handleChoice(true)}
            style={{
              background: 'linear-gradient(135deg, #f97316 0%, #c75517 100%)',
              color: '#ffffff',
              border: 'none',
              borderRadius: '10px',
              padding: '6px 14px',
              fontSize: 'var(--fs-xs, 12px)',
              fontWeight: 800,
              cursor: 'pointer',
              fontFamily: 'inherit',
            }}
          >
            أوافق على إحصاءات الزيارات
          </button>
        </div>
      </div>}
    </>
  );
}

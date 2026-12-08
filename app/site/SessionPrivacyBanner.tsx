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
          bottom: 20px;
          right: 20px;
          z-index: 95;
          max-width: min(370px, calc(100vw - 240px));
          background: rgba(255, 253, 249, 0.96);
          backdrop-filter: blur(14px);
          -webkit-backdrop-filter: blur(14px);
          color: #1c1917;
          border: none;
          border-radius: 18px;
          padding: 14px 16px;
          box-shadow: 0 22px 48px -18px rgba(20, 24, 27, 0.24), inset 0 1px 0 rgba(255, 255, 255, 0.95);
          display: flex;
          flex-direction: column;
          gap: 10px;
          direction: rtl;
          font-family: 'Cairo', -apple-system, sans-serif;
        }
        .phi-privacy-choice {
          min-height: 40px;
          padding: 8px 14px;
          border: none;
          border-radius: 12px;
          background: #f4efe6;
          color: #1c1917;
          box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.9), 0 6px 16px -10px rgba(20, 24, 27, 0.16);
          font: inherit;
          font-size: 12px;
          font-weight: 800;
          cursor: pointer;
          transition: background 0.16s ease, color 0.16s ease, box-shadow 0.16s ease, opacity 0.16s ease;
        }
        .phi-privacy-choice:hover {
          background: #ebe3d6;
          color: #14181b;
        }
        .phi-privacy-choice:focus-visible { outline: 2px solid #c75517; outline-offset: 3px; }
        .phi-privacy-reopen {
          position: fixed;
          bottom: calc(16px + env(safe-area-inset-bottom, 0px));
          right: 16px;
          z-index: 90;
          min-height: 36px;
          padding: 6px 14px;
          border-radius: 9999px;
          background: rgba(255, 253, 249, 0.9);
          backdrop-filter: blur(12px);
          -webkit-backdrop-filter: blur(12px);
          color: #47525c;
          box-shadow: 0 10px 24px -14px rgba(20, 24, 27, 0.22), inset 0 1px 0 rgba(255, 255, 255, 0.95);
        }
        .phi-privacy-reopen:hover {
          background: #ffffff;
          color: #c75517;
        }
        @media (max-width: 980px) {
          .phi-privacy-banner {
            bottom: calc(130px + env(safe-area-inset-bottom, 0px));
            right: 12px;
            left: 12px;
            max-width: none;
            padding: 12px 14px;
            gap: 8px;
          }
          .phi-privacy-reopen {
            bottom: calc(74px + env(safe-area-inset-bottom, 0px));
            right: 14px;
          }
        }
        @media (max-width: 800px) {
          .phi-privacy-choice,
          .phi-privacy-reopen {
            min-height: 44px;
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

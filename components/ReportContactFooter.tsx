// components/ReportContactFooter.tsx
"use client";

import React, { useMemo } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Globe, Mail, Phone } from 'lucide-react';
import { PHI_COMPANY_CONTACTS, resolveCompanyPrintProfile } from '@/lib/company-contacts';
import { useOptionalCompany } from '@/lib/CompanyContext';
import { THEME } from '@/lib/theme';

interface ReportContactFooterProps {
  /** حجم كود الـ QR بالبكسل (افتراضي 64) */
  qrSize?: number;
  /** نمط التنسيق: صف أفقي كامل (افتراضي) أو مضغوط للسندات الصغيرة */
  layout?: 'row' | 'compact' | 'minimal';
  /** لون الثيم أو التحديد */
  accentColor?: string;
  /** إضافة نص إضافي اختياري مثل العنوان */
  customAddress?: string;
  /** إخفاء أو إظهار الباركود */
  showQr?: boolean;
  /** ستايل مخصص */
  style?: React.CSSProperties;
  /** كلاس مخصص */
  className?: string;
}

export default function ReportContactFooter({
  qrSize = 64,
  layout = 'row',
  accentColor,
  customAddress,
  showQr = true,
  style,
  className = ''
}: ReportContactFooterProps) {
  const companyCtx = useOptionalCompany();
  const activeCompany = companyCtx?.activeCompany ?? null;
  const profile = useMemo(() => resolveCompanyPrintProfile(activeCompany), [activeCompany]);

  const brandColor = accentColor || profile.brandColor || THEME.primary || '#0f172a';
  const companyTitle = profile.invoiceName || PHI_COMPANY_CONTACTS.nameAr;
  const resolvedAddress = customAddress || profile.address;
  const phones = profile.phones;
  const email = profile.email;
  const website = profile.website;
  const websiteUrl = profile.websiteUrl;
  const hasContactInfo = phones.length > 0 || Boolean(email) || Boolean(resolvedAddress) || Boolean(website);

  if (layout === 'minimal') {
    return (
      <div
        className={`report-contact-footer ${className}`}
        style={{
          borderTop: '1px solid #e2e8f0',
          paddingTop: '8px',
          marginTop: '12px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          fontSize: '11px',
          color: '#475569',
          pageBreakInside: 'avoid',
          ...style
        }}
      >
        <div style={{ display: 'flex', gap: '12px', alignItems: 'center', flexWrap: 'wrap' }}>
          <span style={{ fontWeight: 800, color: '#0f172a' }}>{companyTitle}</span>
          {resolvedAddress && (
            <span style={{ fontWeight: 700, color: '#475569' }}>{resolvedAddress}</span>
          )}
          {phones.length > 0 && (
            <span style={{ direction: 'ltr', unicodeBidi: 'embed', fontWeight: 700 }}>
              {phones.join(' | ')}
            </span>
          )}
          {email && <span style={{ fontWeight: 700 }}>{email}</span>}
          {website && (
            <a
              href={websiteUrl || `https://${website}`}
              target="_blank"
              rel="noreferrer"
              style={{ direction: 'ltr', unicodeBidi: 'embed', fontWeight: 800, color: brandColor, textDecoration: 'none' }}
            >
              {website}
            </a>
          )}
        </div>
        {showQr && hasContactInfo && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <span style={{ fontSize: '9px', color: '#94a3b8' }}>جهات الاتصال:</span>
            <QRCodeSVG
              value={profile.vCard}
              size={36}
              level="M"
              fgColor="#0f172a"
              bgColor="#ffffff"
            />
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      className={`report-contact-footer ${className}`}
      style={{
        marginTop: 'auto',
        paddingTop: '14px',
        borderTop: '2px solid #e2e8f0',
        pageBreakInside: 'avoid',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '16px',
        direction: 'rtl',
        WebkitPrintColorAdjust: 'exact',
        printColorAdjust: 'exact',
        ...style
      }}
    >
      {/* 📞 بيانات الاتصال الرسمية للشركة المفتوحة */}
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '4px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <span style={{ fontWeight: 900, color: brandColor, fontSize: '13px' }}>
            {companyTitle}
          </span>
          {resolvedAddress && (
            <span style={{ color: '#64748b', fontSize: '11px' }}>
              &nbsp;|&nbsp; {resolvedAddress}
            </span>
          )}
        </div>

        {(phones.length > 0 || email || website) && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '18px', flexWrap: 'wrap', marginTop: '2px' }}>
            {phones.map((phone, idx) => (
              <div key={`${phone}-${idx}`} style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                <Phone size={13} color={brandColor} style={{ flexShrink: 0 }} />
                <a
                  href={`tel:${phone}`}
                  style={{
                    direction: 'ltr',
                    unicodeBidi: 'embed',
                    fontWeight: 800,
                    fontSize: '12px',
                    color: '#1e293b',
                    textDecoration: 'none'
                  }}
                >
                  {phone}
                </a>
              </div>
            ))}

            {email && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                <Mail size={13} color={brandColor} style={{ flexShrink: 0 }} />
                <a
                  href={`mailto:${email}`}
                  style={{
                    fontWeight: 800,
                    fontSize: '12px',
                    color: '#1e293b',
                    textDecoration: 'none'
                  }}
                >
                  {email}
                </a>
              </div>
            )}

            {website && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                <Globe size={13} color={brandColor} style={{ flexShrink: 0 }} />
                <a
                  href={websiteUrl || `https://${website}`}
                  target="_blank"
                  rel="noreferrer"
                  style={{
                    direction: 'ltr',
                    unicodeBidi: 'embed',
                    fontWeight: 800,
                    fontSize: '12px',
                    color: brandColor,
                    textDecoration: 'none'
                  }}
                >
                  {website}
                </a>
              </div>
            )}
          </div>
        )}
      </div>

      {/* 📱 باركود جهات الاتصال الذكي (vCard Contact QR) */}
      {showQr && hasContactInfo && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            background: '#f8fafc',
            border: '1px solid #e2e8f0',
            padding: '6px 10px',
            borderRadius: '10px',
            flexShrink: 0
          }}
        >
          <div style={{ textAlign: 'center' }}>
            <div style={{ fontSize: '10px', fontWeight: 900, color: '#0f172a', whiteSpace: 'nowrap' }}>
              جهة الاتصال
            </div>
            <div style={{ fontSize: '8px', color: '#64748b', whiteSpace: 'nowrap' }}>
              امسح بالكاميرا
            </div>
          </div>
          <div
            style={{
              padding: '2px',
              background: 'white',
              borderRadius: '6px',
              border: '1px solid #cbd5e1',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center'
            }}
          >
            <QRCodeSVG
              value={profile.vCard}
              size={qrSize}
              level="M"
              fgColor="#0f172a"
              bgColor="#ffffff"
            />
          </div>
        </div>
      )}
    </div>
  );
}

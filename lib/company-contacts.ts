// lib/company-contacts.ts
/**
 * بيانات الاتصال الرسمية الموحدة لشركة Phi Tech
 * تُستخدم في جميع التقارير، السندات المطبوعة، وكشوفات الحسابات
 */
export const PHI_COMPANY_CONTACTS = {
  nameAr: 'فاي تك للمقاولات والتوريدات',
  nameEn: 'Phi Tech',
  email: 'phi.tech.eg@gmail.com',
  website: 'www.phi-tech.org',
  websiteUrl: 'https://www.phi-tech.org',
  phone1: '+201026332733',
  phone2: '+201558888744',
  phones: ['+201026332733', '+201558888744'],
  formattedPhones: '+201026332733  |  +201558888744',
  address: 'مصر / المملكة العربية السعودية',
  // صيغة بطاقة الاتصال القياسية vCard 3.0 التي يتعرف عليها أي هاتف ذكي فور مسح الباركود بالكاميرا
  vCard: [
    'BEGIN:VCARD',
    'VERSION:3.0',
    'N:;Phi Tech;;;',
    'FN:Phi Tech',
    'ORG:Phi Tech',
    'TITLE:Engineering & Tech Solutions',
    'TEL;TYPE=CELL,VOICE:+201026332733',
    'TEL;TYPE=WORK,VOICE:+201558888744',
    'EMAIL;TYPE=INTERNET,PREF:phi.tech.eg@gmail.com',
    'URL:https://www.phi-tech.org',
    'NOTE:Official Contacts - Phi Tech',
    'END:VCARD'
  ].join('\r\n')
};

/** مسار شعار فاي تك الرسمي وقيمة الإخفاء الصريح للشعار في إعدادات الشركة. */
export const PHI_TECH_LOGO_PATH = '/brand/phitech-lockup-color.svg';
export const COMPANY_LOGO_NONE = '__none__';

/** بيانات الكيان القانوني اللي بتظهر في ترويسة المستندات (الاسم والرقم الضريبي والرقم الموحد والعنوان). */
export interface DocumentIssuer {
  nameAr?: string;
  nameEn?: string;
  taxNumber?: string;
  unifiedNumber?: string;
  address?: string;
  phone?: string;
  email?: string;
  website?: string;
  logoUrl?: string;
  hideLogo?: boolean;
  brandColor?: string;
}

/**
 * الرقم الضريبي والرقم الموحد للشركة الافتراضية (السعودية)، كانوا مكتوبين ثابت في الفاتورة الضريبية.
 * بيُستخدموا في الفاتورة الضريبية بس لو خانات «إعدادات الشركات» لسه فاضية.
 */
export const PHI_DEFAULT_TAX_IDS = {
  taxNumber: '312487477800003',
  unifiedNumber: '7051013319',
};

export type IssuerCompany = {
  code?: string | null;
  name?: string | null;
  legal_name?: string | null;
  tax_number?: string | null;
  cr_number?: string | null;
  address?: string | null;
  phone?: string | null;
  email?: string | null;
  website?: string | null;
  settings?: Record<string, unknown> | null;
  logo_url?: string | null;
  brand_color?: string | null;
  is_default?: boolean | null;
} | null | undefined;

export interface CompanyPrintProfile {
  isDefaultCompany: boolean;
  code?: string;
  displayName: string;
  invoiceName: string;
  taxNumber?: string;
  unifiedNumber?: string;
  address?: string;
  phones: string[];
  formattedPhones?: string;
  email?: string;
  website?: string;
  websiteUrl?: string;
  logoUrl?: string;
  showPhiTechLogo: boolean;
  hideLogo: boolean;
  brandColor?: string;
  vCard: string;
}

function cleanText(v?: string | null): string | undefined {
  if (!v) return undefined;
  const trimmed = String(v).trim();
  return trimmed ? trimmed : undefined;
}

function parsePhones(raw?: string | null): string[] {
  const cleaned = cleanText(raw);
  if (!cleaned) return [];
  return cleaned
    .split(/[|،,/]+/)
    .map((part) => part.trim())
    .filter(Boolean);
}

function buildCompanyVCard(params: {
  name: string;
  phones: string[];
  email?: string;
  websiteUrl?: string;
  address?: string;
}): string {
  const safe = (v: string) => v.replace(/[\r\n]+/g, ' ').trim();
  const orgName = safe(params.name);
  const lines = [
    'BEGIN:VCARD',
    'VERSION:3.0',
    `N:;${orgName};;;`,
    `FN:${orgName}`,
    `ORG:${orgName}`,
  ];
  params.phones.forEach((phone, idx) => {
    const cleanPhone = safe(phone);
    if (!cleanPhone) return;
    lines.push(`TEL;TYPE=${idx === 0 ? 'CELL' : 'WORK'},VOICE:${cleanPhone}`);
  });
  if (params.email) {
    lines.push(`EMAIL;TYPE=INTERNET,PREF:${safe(params.email)}`);
  }
  if (params.websiteUrl) {
    lines.push(`URL:${safe(params.websiteUrl)}`);
  }
  if (params.address) {
    lines.push(`ADR;TYPE=WORK:;;${safe(params.address)};;;;`);
  }
  lines.push('END:VCARD');
  return lines.join('\r\n');
}

/**
 * يستخرج هوية الطباعة الكاملة للشركة المفتوحة بشكل مستقل تماماً عن باقي الشركات.
 * - لأي شركة غير افتراضية: لا يتسرب أي اسم أو رقم ضريبي أو هاتف أو بريد أو عنوان افتراضي من شركة أخرى.
 * - للشركة الافتراضية فقط: تُستخدم بياناتها المحفوظة في إعدادات الشركات أولاً، ثم القيم الافتراضية إذا تُركت الخانات فارغة.
 */
export function resolveCompanyPrintProfile(company: IssuerCompany): CompanyPrintProfile {
  const isDefaultCompany = !company || company.is_default !== false;
  const code = cleanText(company?.code);
  const commercialName = cleanText(company?.name);
  const legalName = cleanText(company?.legal_name);
  const invoiceName =
    legalName ||
    commercialName ||
    (isDefaultCompany ? PHI_COMPANY_CONTACTS.nameAr : 'الشركة');
  const displayName =
    commercialName ||
    legalName ||
    (isDefaultCompany ? PHI_COMPANY_CONTACTS.nameAr : 'الشركة');

  const taxNumber =
    cleanText(company?.tax_number) ||
    (isDefaultCompany ? PHI_DEFAULT_TAX_IDS.taxNumber : undefined);
  const unifiedNumber =
    cleanText(company?.cr_number) ||
    (isDefaultCompany ? PHI_DEFAULT_TAX_IDS.unifiedNumber : undefined);
  const address =
    cleanText(company?.address) ||
    (isDefaultCompany ? PHI_COMPANY_CONTACTS.address : undefined);

  const customPhones = parsePhones(company?.phone);
  const phones =
    customPhones.length > 0
      ? customPhones
      : isDefaultCompany
        ? [...PHI_COMPANY_CONTACTS.phones]
        : [];
  const formattedPhones = phones.length > 0 ? phones.join('  |  ') : undefined;
  const email =
    cleanText(company?.email) ||
    (isDefaultCompany ? PHI_COMPANY_CONTACTS.email : undefined);
  const rawLogo = cleanText(company?.logo_url);
  let logoUrl: string | undefined;
  let showPhiTechLogo = false;
  let hideLogo = false;

  if (rawLogo === COMPANY_LOGO_NONE) {
    logoUrl = undefined;
    showPhiTechLogo = false;
    hideLogo = true;
  } else if (rawLogo === PHI_TECH_LOGO_PATH) {
    logoUrl = PHI_TECH_LOGO_PATH;
    showPhiTechLogo = true;
    hideLogo = false;
  } else if (rawLogo) {
    logoUrl = rawLogo;
    showPhiTechLogo = false;
    hideLogo = false;
  } else if (isDefaultCompany) {
    logoUrl = PHI_TECH_LOGO_PATH;
    showPhiTechLogo = true;
    hideLogo = false;
  } else {
    logoUrl = undefined;
    showPhiTechLogo = false;
    hideLogo = true;
  }

  const rawSettingsWebsite =
    typeof company?.settings?.website === 'string' ? company.settings.website : undefined;
  const rawWebsite =
    cleanText(company?.website) ||
    cleanText(rawSettingsWebsite) ||
    (isDefaultCompany || showPhiTechLogo ? PHI_COMPANY_CONTACTS.website : undefined);
  const website = rawWebsite ? rawWebsite.replace(/^https?:\/\//i, '').replace(/\/+$/, '') : undefined;
  const websiteUrl = rawWebsite
    ? /^https?:\/\//i.test(rawWebsite)
      ? rawWebsite
      : `https://${website}`
    : undefined;

  const brandColor = cleanText(company?.brand_color);

  const usesDefaultContactCard =
    isDefaultCompany &&
    !legalName &&
    (!commercialName || commercialName === PHI_COMPANY_CONTACTS.nameAr) &&
    customPhones.length === 0 &&
    !cleanText(company?.email) &&
    !cleanText(company?.website) &&
    !cleanText(rawSettingsWebsite);

  const vCard = usesDefaultContactCard
    ? PHI_COMPANY_CONTACTS.vCard
    : buildCompanyVCard({
        name: invoiceName,
        phones,
        email,
        websiteUrl,
        address,
      });

  return {
    isDefaultCompany,
    code,
    displayName,
    invoiceName,
    taxNumber,
    unifiedNumber,
    address,
    phones,
    formattedPhones,
    email,
    website,
    websiteUrl,
    logoUrl,
    showPhiTechLogo,
    hideLogo,
    brandColor,
    vCard,
  };
}

/** البيانات الضريبية والرسمية للفاتورة حسب الشركة المفتوحة بشكل مستقل لكل شركة. */
export function resolveDocumentIssuer(company: IssuerCompany): DocumentIssuer {
  const profile = resolveCompanyPrintProfile(company);
  return {
    nameAr: profile.invoiceName,
    taxNumber: profile.taxNumber,
    unifiedNumber: profile.unifiedNumber,
    address: profile.address,
    phone: profile.formattedPhones,
    email: profile.email,
    website: profile.website,
    logoUrl: profile.logoUrl,
    hideLogo: profile.hideLogo,
    brandColor: profile.brandColor,
  };
}

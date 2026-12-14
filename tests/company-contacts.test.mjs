import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  COMPANY_LOGO_NONE,
  PHI_TECH_LOGO_PATH,
  resolveCompanyPrintProfile,
  resolveDocumentIssuer,
} from '../lib/company-contacts.ts';

test('Company Contacts: Official Phi Tech contact details are correct and standardized', async () => {
  const filePath = path.resolve('lib/company-contacts.ts');
  const content = fs.readFileSync(filePath, 'utf8');

  assert.ok(content.includes('phi.tech.eg@gmail.com'), 'Must contain phi.tech.eg@gmail.com');
  assert.ok(content.includes('+201026332733'), 'Must contain +201026332733');
  assert.ok(content.includes('+201558888744'), 'Must contain +201558888744');
});

test('Company Contacts: vCard payload adheres to standard vCard 3.0 specification', async () => {
  const filePath = path.resolve('lib/company-contacts.ts');
  const content = fs.readFileSync(filePath, 'utf8');

  assert.ok(content.includes('BEGIN:VCARD'), 'vCard must start with BEGIN:VCARD');
  assert.ok(content.includes('VERSION:3.0'), 'vCard version must be 3.0');
  assert.ok(content.includes('FN:Phi Tech'), 'Display name must be Phi Tech');
  assert.ok(content.includes('TEL;TYPE=CELL,VOICE:+201026332733'), 'Cell phone must be formatted for one-touch dial');
  assert.ok(content.includes('TEL;TYPE=WORK,VOICE:+201558888744'), 'Work phone must be formatted for one-touch dial');
  assert.ok(content.includes('EMAIL;TYPE=INTERNET,PREF:phi.tech.eg@gmail.com'), 'Email must be included with internet type');
  assert.ok(content.includes('END:VCARD'), 'vCard must end with END:VCARD');
});

test('Company Contacts: All 9 report modals import and render ReportContactFooter', async () => {
  const reports = [
    'app/projects/ReportsTab.tsx',
    'app/projects/ProjectReportModal.tsx',
    'app/expenses/ExpensePrintModal.tsx',
    'app/PaymentVouchers/PaymentPrintModal.tsx',
    'app/invoices/InvoicePrintModal.tsx',
    'app/materials/MaterialReceiptPrintModal.tsx',
    'app/statement/StatementPrintModal.tsx',
    'app/PartnerBalances/printstatement.tsx',
    'app/subclaims/PrintClaimModal.tsx'
  ];

  for (const relPath of reports) {
    const fullPath = path.resolve(relPath);
    assert.ok(fs.existsSync(fullPath), `Report file must exist: ${relPath}`);
    const code = fs.readFileSync(fullPath, 'utf8');
    assert.ok(
      code.includes('ReportContactFooter'),
      `${relPath} must integrate ReportContactFooter`
    );
  }
});

test('Company Contacts: No obsolete emails or old phone numbers remain in reporting files', async () => {
  const filesToCheck = [
    'app/expenses/ExpensePrintModal.tsx',
    'app/PaymentVouchers/PaymentPrintModal.tsx',
    'app/invoices/InvoicePrintModal.tsx'
  ];

  for (const relPath of filesToCheck) {
    const code = fs.readFileSync(path.resolve(relPath), 'utf8');
    assert.ok(!code.includes('rawasi.alyusr@gmail.com'), `${relPath} still contains obsolete rawasi email`);
    assert.ok(!code.includes('0547606876'), `${relPath} still contains obsolete phone number`);
    assert.ok(!code.includes('0578018944'), `${relPath} still contains obsolete secondary phone number`);
  }
});

test('Company Print Isolation: each company prints its own invoice name, tax number, and address with zero cross-company leakage', () => {
  const companyB = resolveCompanyPrintProfile({
    code: 'ALNOOR',
    name: 'النور للتجارة',
    legal_name: 'شركة النور للتجارة والمقاولات ذ.م.م',
    tax_number: '399999999900003',
    cr_number: '1010123456',
    address: 'الرياض - طريق الملك فهد - برج النور',
    phone: '+966500000001',
    email: 'billing@alnoor.example',
    is_default: false,
  });

  assert.equal(companyB.isDefaultCompany, false);
  assert.equal(companyB.invoiceName, 'شركة النور للتجارة والمقاولات ذ.م.م');
  assert.equal(companyB.taxNumber, '399999999900003');
  assert.equal(companyB.unifiedNumber, '1010123456');
  assert.equal(companyB.address, 'الرياض - طريق الملك فهد - برج النور');
  assert.deepEqual(companyB.phones, ['+966500000001']);
  assert.equal(companyB.email, 'billing@alnoor.example');
  assert.ok(companyB.vCard.includes('FN:شركة النور للتجارة والمقاولات ذ.م.م'));
  assert.ok(!companyB.vCard.includes('Phi Tech'));
  assert.ok(!companyB.vCard.includes('phi.tech.eg@gmail.com'));

  // Non-default company with blank optional fields must never inherit default Phi Tech tax IDs/phones/email
  const companyMinimal = resolveCompanyPrintProfile({
    code: 'DELTA',
    name: 'شركة دلتا الهندسية',
    is_default: false,
  });
  assert.equal(companyMinimal.invoiceName, 'شركة دلتا الهندسية');
  assert.equal(companyMinimal.taxNumber, undefined);
  assert.equal(companyMinimal.unifiedNumber, undefined);
  assert.equal(companyMinimal.address, undefined);
  assert.deepEqual(companyMinimal.phones, []);
  assert.equal(companyMinimal.email, undefined);

  // Default company overrides default values whenever entered in Settings -> Companies
  const defaultCustomized = resolveDocumentIssuer({
    code: 'PHI',
    name: 'فاي تك',
    legal_name: 'مؤسسة فاي تك للمقاولات العامة',
    tax_number: '311111111100003',
    address: 'جدة - حي الروضة',
    is_default: true,
  });
  assert.equal(defaultCustomized.nameAr, 'مؤسسة فاي تك للمقاولات العامة');
  assert.equal(defaultCustomized.taxNumber, '311111111100003');
  assert.equal(defaultCustomized.address, 'جدة - حي الروضة');

  // Header, footer, invoice print modal, and company settings all wire per-company invoice identity
  for (const rel of [
    'components/ReportOfficialHeader.tsx',
    'components/ReportContactFooter.tsx',
    'app/invoices/InvoicePrintModal.tsx',
    'app/invoices/ZatcaQRCode.tsx',
  ]) {
    const src = fs.readFileSync(path.resolve(rel), 'utf8');
    assert.ok(src.includes('resolveCompanyPrintProfile'), `${rel} must use resolveCompanyPrintProfile`);
  }
  const companiesSettings = fs.readFileSync(path.resolve('app/settings/companies/page.tsx'), 'utf8');
  assert.ok(companiesSettings.includes('اسم الشركة في الفاتورة'));
  assert.ok(companiesSettings.includes('عنوان الشركة في الفاتورة'));
  assert.ok(companiesSettings.includes('معاينة ترويسة الفاتورة لهذه الشركة'));
  assert.ok(companiesSettings.includes('إظهار شعار فاي تك'));

  // Per-company Phi Tech logo toggle works independently on both default and non-default companies
  const defaultNoLogo = resolveCompanyPrintProfile({
    code: 'PHI',
    name: 'فاي تك',
    logo_url: COMPANY_LOGO_NONE,
    is_default: true,
  });
  assert.equal(defaultNoLogo.showPhiTechLogo, false);
  assert.equal(defaultNoLogo.hideLogo, true);
  assert.equal(defaultNoLogo.logoUrl, undefined);

  const secondaryWithPhiLogo = resolveCompanyPrintProfile({
    code: 'ALNOOR',
    name: 'النور',
    logo_url: PHI_TECH_LOGO_PATH,
    is_default: false,
  });
  assert.equal(secondaryWithPhiLogo.showPhiTechLogo, true);
  assert.equal(secondaryWithPhiLogo.hideLogo, false);
  assert.equal(secondaryWithPhiLogo.logoUrl, PHI_TECH_LOGO_PATH);
});

import { PRODUCT_CATEGORIES, type ProductCategoryId } from '../app/site/store-catalog.ts';

const VALID_CATEGORIES = new Set<string>(PRODUCT_CATEGORIES.map((c) => c.id));
const VALID_CURRENCIES = new Set(['ج.م', 'ر.س']);
const MEDIA_API_PREFIX = '/api/store-media/';

export interface AdminCatalogProductInput {
  id?: unknown;
  code?: unknown;
  name?: unknown;
  category?: unknown;
  subCategory?: unknown;
  sub_category?: unknown;
  brand?: unknown;
  unit?: unknown;
  price?: unknown;
  oldPrice?: unknown;
  old_price?: unknown;
  installPrice?: unknown;
  install_price?: unknown;
  currency?: unknown;
  badge?: unknown;
  description?: unknown;
  specs?: unknown;
  imageUrl?: unknown;
  image_url?: unknown;
  mediaId?: unknown;
  media_id?: unknown;
  inStock?: unknown;
  in_stock?: unknown;
  featured?: unknown;
}

/**
 * Mirrors `public.phi_normalize_arabic` in PostgreSQL so client/API search tokens
 * match the GIN trigram `search_text` and `name_normalized` columns consistently.
 */
export function normalizeStoreSearchText(input: unknown): string {
  return String(input ?? '')
    .toLowerCase()
    .replace(/[٠-٩]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0x0660 + 48))
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/بورسلين/g, 'بورسلان')
    .replace(/[,،()%'"\\]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function tokenizeStoreSearchQuery(query: unknown): string[] {
  const norm = normalizeStoreSearchText(query);
  if (!norm) return [];
  return Array.from(new Set(norm.split(' ').filter(Boolean))).slice(0, 6);
}

export function extractMediaIdFromUrl(url: unknown): string | null {
  const raw = String(url ?? '').trim();
  if (!raw.startsWith(MEDIA_API_PREFIX)) return null;
  const tail = raw.slice(MEDIA_API_PREFIX.length).split('?')[0].trim();
  if (!tail) return null;
  try {
    const decoded = decodeURIComponent(tail);
    return /^[a-zA-Z0-9_-]{4,64}$/.test(decoded) ? decoded : null;
  } catch {
    return null;
  }
}

export function sanitizeStoreProductImageUrl(url: unknown): { ok: true; value: string | null } | { ok: false; error: string } {
  if (url === undefined || url === null) {
    return { ok: true, value: null };
  }
  const clean = String(url).trim();
  if (!clean) {
    return { ok: true, value: null };
  }
  if (clean.length > 450_000) {
    return { ok: false, error: 'حجم رابط أو بيانات الصورة كبير جداً، يرجى رفع الصورة عبر خادم الوسائط.' };
  }
  const isSafe =
    clean.startsWith('/products/') ||
    clean.startsWith('/sections/') ||
    clean.startsWith('/api/store-media/') ||
    clean.startsWith('data:image/') ||
    /^https?:\/\/[^\s]+$/i.test(clean);

  if (!isSafe) {
    return {
      ok: false,
      error: 'رابط الصورة يجب أن يبدأ بـ https:// أو /products/ أو /sections/ أو /api/store-media/.',
    };
  }
  return { ok: true, value: clean };
}

function parseOptionalPrice(
  raw: unknown,
  label: string
): { ok: true; value: number | null | undefined } | { ok: false; error: string } {
  if (raw === undefined) return { ok: true, value: undefined };
  if (raw === null || String(raw).trim() === '') return { ok: true, value: null };
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 0) {
    return { ok: false, error: `${label} يجب أن يكون رقماً غير سالب.` };
  }
  return { ok: true, value: Math.round(num * 100) / 100 };
}

function normalizeSpecs(raw: unknown): string[] {
  const arr = Array.isArray(raw)
    ? raw
    : typeof raw === 'string'
      ? raw.split(/[\n,،]+/)
      : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of arr) {
    const clean = String(item ?? '').trim().slice(0, 140);
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
    if (out.length >= 12) break;
  }
  return out;
}

/**
 * Validates and builds a whitelisted `store_catalog_products` insert or partial patch payload.
 */
export function buildAdminCatalogMutationPayload(
  input: AdminCatalogProductInput,
  mode: 'create' | 'patch'
): { ok: true; payload: Record<string, unknown> } | { ok: false; error: string } {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, error: 'بيانات المنتج غير صالحة.' };
  }

  const out: Record<string, unknown> = {};

  if (mode === 'create' || input.name !== undefined) {
    const name = String(input.name ?? '').trim().slice(0, 220);
    if (!name) {
      return { ok: false, error: 'اسم المنتج مطلوب.' };
    }
    out.name = name;
  }

  if (mode === 'create' || input.code !== undefined) {
    const code = String(input.code ?? '').trim().slice(0, 80);
    if (mode === 'create') {
      out.code = code || `PHI-CUSTOM-${Date.now().toString(36).toUpperCase()}`;
    } else if (code) {
      out.code = code;
    }
  }

  if (mode === 'create' || input.category !== undefined) {
    const category = String(input.category ?? '').trim();
    if (!VALID_CATEGORIES.has(category)) {
      return { ok: false, error: 'القسم الهندسي المحدد غير صالح.' };
    }
    out.category = category as ProductCategoryId;
  }

  const rawSubCat = input.subCategory !== undefined ? input.subCategory : input.sub_category;
  if (mode === 'create' || rawSubCat !== undefined) {
    out.sub_category = String(rawSubCat ?? '').trim().slice(0, 120);
  }

  if (mode === 'create' || input.brand !== undefined) {
    const brand = String(input.brand ?? '').trim().slice(0, 100);
    out.brand = brand || 'PhiTech';
  }

  if (mode === 'create' || input.unit !== undefined) {
    const unit = String(input.unit ?? '').trim().slice(0, 40);
    out.unit = unit || 'قطعة';
  }

  if (mode === 'create' || input.price !== undefined) {
    const rawPrice = input.price === '' || input.price === null || input.price === undefined ? 0 : input.price;
    const priceNum = Number(rawPrice);
    if (!Number.isFinite(priceNum) || priceNum < 0) {
      return { ok: false, error: 'السعر الحالي يجب أن يكون رقماً صفرياً أو موجباً.' };
    }
    out.price = Math.round(priceNum * 100) / 100;
  }

  const rawOldPrice = input.oldPrice !== undefined ? input.oldPrice : input.old_price;
  const parsedOldPrice = parseOptionalPrice(rawOldPrice, 'السعر قبل الخصم');
  if (!parsedOldPrice.ok) return parsedOldPrice;
  if (parsedOldPrice.value !== undefined) {
    out.old_price = parsedOldPrice.value && parsedOldPrice.value > 0 ? parsedOldPrice.value : null;
  }

  const rawInstallPrice = input.installPrice !== undefined ? input.installPrice : input.install_price;
  const parsedInstallPrice = parseOptionalPrice(rawInstallPrice, 'تكلفة التركيب');
  if (!parsedInstallPrice.ok) return parsedInstallPrice;
  if (parsedInstallPrice.value !== undefined) {
    out.install_price = parsedInstallPrice.value;
  }

  if (mode === 'create' || input.currency !== undefined) {
    const currency = String(input.currency ?? 'ج.م').trim();
    out.currency = VALID_CURRENCIES.has(currency) ? currency : 'ج.م';
  }

  if (mode === 'create' || input.badge !== undefined) {
    const badge = String(input.badge ?? '').trim().slice(0, 60);
    out.badge = badge || null;
  }

  if (mode === 'create' || input.description !== undefined) {
    out.description = String(input.description ?? '').trim().slice(0, 4000);
  }

  if (mode === 'create' || input.specs !== undefined) {
    out.specs = normalizeSpecs(input.specs);
  }

  const rawInStock = input.inStock !== undefined ? input.inStock : input.in_stock;
  if (mode === 'create' || rawInStock !== undefined) {
    out.in_stock = rawInStock !== false;
  }

  if (mode === 'create' || input.featured !== undefined) {
    out.featured = Boolean(input.featured);
  }

  const rawImageUrl = input.imageUrl !== undefined ? input.imageUrl : input.image_url;
  const rawMediaId = input.mediaId !== undefined ? input.mediaId : input.media_id;
  if (rawImageUrl !== undefined || rawMediaId !== undefined) {
    const safeUrl = sanitizeStoreProductImageUrl(rawImageUrl);
    if (!safeUrl.ok) return safeUrl;

    const explicitMediaId =
      rawMediaId !== undefined && rawMediaId !== null && String(rawMediaId).trim()
        ? String(rawMediaId).trim().slice(0, 64)
        : null;
    const urlMediaId = extractMediaIdFromUrl(safeUrl.value);
    const resolvedMediaId = explicitMediaId || urlMediaId;

    if (rawImageUrl !== undefined) {
      out.image_url = safeUrl.value;
      // Keep media_id aligned so legacy Telegram media_id never shadows a newly edited imageUrl
      out.media_id = resolvedMediaId || null;
    } else if (rawMediaId !== undefined) {
      out.media_id = explicitMediaId;
    }
  }

  if (mode === 'create') {
    const customId = String(input.id ?? '')
      .trim()
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, 80);
    out.id = customId || `cat-custom-${Date.now().toString(36)}`;
  }

  if (mode === 'patch' && Object.keys(out).length === 0) {
    return { ok: false, error: 'لم يتم إرسال أي حقول للتعديل.' };
  }

  return { ok: true, payload: out };
}

export function validateBulkStockAction(body: unknown):
  | { ok: true; inStock: boolean; category: ProductCategoryId | 'all' }
  | { ok: false; error: string } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'بيانات التحديث الجماعي غير صالحة.' };
  }
  const obj = body as Record<string, unknown>;
  if (typeof obj.inStock !== 'boolean') {
    return { ok: false, error: 'يجب تحديد حالة التوفر (متوفر أو نفذت الكمية).' };
  }
  const rawCat = String(obj.category ?? 'all').trim() || 'all';
  if (rawCat !== 'all' && !VALID_CATEGORIES.has(rawCat)) {
    return { ok: false, error: 'القسم الهندسي غير صالح.' };
  }
  return {
    ok: true,
    inStock: obj.inStock,
    category: rawCat === 'all' ? 'all' : (rawCat as ProductCategoryId),
  };
}

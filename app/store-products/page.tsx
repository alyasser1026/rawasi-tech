"use client";

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Check,
  Edit3,
  ExternalLink,
  ImagePlus,
  Package,
  Plus,
  RefreshCw,
  Search,
  Tag,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import MasterPage from '@/components/MasterPage';
import LoadingScreen from '@/components/LoadingScreen';
import { supabase } from '@/lib/supabase';
import { usePermissions } from '@/lib/PermissionsContext';
import { useToast } from '@/lib/toast-context';
import { useConfirm } from '@/components/ConfirmContext';
import {
  getProductImageUrl,
  PRODUCT_CATEGORIES,
  type ProductCategoryId,
} from '@/app/site/store-catalog';
import styles from './store-products.module.css';

interface AdminCatalogProduct {
  id: string;
  code: string;
  name: string;
  category: ProductCategoryId;
  subCategory: string;
  brand: string;
  unit: string;
  price: number;
  oldPrice: number | null;
  installPrice: number | null;
  currency: 'ج.م' | 'ر.س';
  badge: string;
  description: string;
  specs: string[];
  mediaId: string | null;
  imageUrl: string;
  resolvedImageUrl: string;
  hasCustomImage: boolean;
  inStock: boolean;
  featured: boolean;
  updatedAt: string | null;
}

interface CatalogSummary {
  totalCatalog: number;
  pricedCount: number;
  discountedCount: number;
  outOfStockCount: number;
}

type EditorDraft = {
  mode: 'create' | 'edit';
  id: string;
  code: string;
  name: string;
  category: ProductCategoryId;
  subCategory: string;
  brand: string;
  unit: string;
  price: string;
  oldPrice: string;
  installPrice: string;
  currency: 'ج.م' | 'ر.س';
  badge: string;
  description: string;
  specsText: string;
  imageUrl: string;
  mediaId: string | null;
  inStock: boolean;
  featured: boolean;
};

const CATEGORY_TITLES: Record<string, string> = Object.fromEntries(
  PRODUCT_CATEGORIES.map((c) => [c.id, `${c.icon} ${c.shortTitle}`])
);

function calcDiscountPercent(price: number, oldPrice: number | null | undefined): number {
  if (!oldPrice || !price || oldPrice <= price || price <= 0) return 0;
  return Math.min(95, Math.max(0, Math.round(((oldPrice - price) / oldPrice) * 100)));
}

function calcOldPriceFromDiscount(price: number, discountPct: number): number | null {
  if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(discountPct) || discountPct <= 0) {
    return null;
  }
  const clamped = Math.min(95, Math.max(0, discountPct));
  const rawOld = price / (1 - clamped / 100);
  return Number.isInteger(price) ? Math.round(rawOld) : Math.round(rawOld * 100) / 100;
}

function syncDiscountBadge(currentBadge: string, discountPct: number): string {
  const clean = (currentBadge || '').trim();
  const isAutoDiscountBadge = !clean || /^خصم\s*\d+%$/.test(clean);
  if (!isAutoDiscountBadge) return clean;
  return discountPct > 0 ? `خصم ${Math.round(discountPct)}%` : '';
}

function buildDraftFromProduct(p: AdminCatalogProduct): EditorDraft {
  return {
    mode: 'edit',
    id: p.id,
    code: p.code,
    name: p.name,
    category: p.category,
    subCategory: p.subCategory || '',
    brand: p.brand || 'PhiTech',
    unit: p.unit || 'قطعة',
    price: String(p.price ?? 0),
    oldPrice: p.oldPrice !== null && p.oldPrice !== undefined ? String(p.oldPrice) : '',
    installPrice: p.installPrice !== null && p.installPrice !== undefined ? String(p.installPrice) : '',
    currency: p.currency || 'ج.م',
    badge: p.badge || '',
    description: p.description || '',
    specsText: (p.specs || []).join('، '),
    imageUrl: p.imageUrl || (p.mediaId ? `/api/store-media/${encodeURIComponent(p.mediaId)}` : ''),
    mediaId: p.mediaId,
    inStock: p.inStock,
    featured: p.featured,
  };
}

function buildEmptyDraft(defaultCategory: ProductCategoryId = 'smart_home'): EditorDraft {
  return {
    mode: 'create',
    id: '',
    code: '',
    name: '',
    category: defaultCategory,
    subCategory: '',
    brand: 'PhiTech',
    unit: 'قطعة',
    price: '0',
    oldPrice: '',
    installPrice: '',
    currency: 'ج.م',
    badge: '',
    description: '',
    specsText: '',
    imageUrl: '',
    mediaId: null,
    inStock: true,
    featured: false,
  };
}

export default function StoreProductsManagerPage() {
  const { role, profile, can, loading: permsLoading } = usePermissions();
  const { showToast } = useToast();
  const { showConfirm } = useConfirm();

  const canManageProducts =
    ['admin', 'super_admin'].includes(role) ||
    profile?.is_admin === true ||
    can('website-admin', 'view') ||
    can('store-products', 'view');

  const [items, setItems] = useState<AdminCatalogProduct[]>([]);
  const [summary, setSummary] = useState<CatalogSummary>({
    totalCatalog: 0,
    pricedCount: 0,
    discountedCount: 0,
    outOfStockCount: 0,
  });
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');

  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [category, setCategory] = useState('all');
  const [pricedFilter, setPricedFilter] = useState('all');
  const [stockFilter, setStockFilter] = useState('all');
  const [imageFilter, setImageFilter] = useState('all');
  const [sortBy, setSortBy] = useState('featured_desc');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalMatched, setTotalMatched] = useState(0);

  const [quickPrices, setQuickPrices] = useState<Record<string, string>>({});
  const [quickDiscounts, setQuickDiscounts] = useState<Record<string, string>>({});
  const [savingQuickId, setSavingQuickId] = useState<string | null>(null);
  const [togglingStockId, setTogglingStockId] = useState<string | null>(null);
  const [bulkStockBusy, setBulkStockBusy] = useState(false);

  const [editor, setEditor] = useState<EditorDraft | null>(null);
  const [savingEditor, setSavingEditor] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);

  useEffect(() => {
    try {
      const sp = new URLSearchParams(window.location.search);
      const qCat = sp.get('category');
      const qStock = sp.get('stock');
      const qSearch = sp.get('q');
      const qNew = sp.get('new');
      if (qCat && (qCat === 'all' || PRODUCT_CATEGORIES.some((c) => c.id === qCat))) {
        setCategory(qCat);
      }
      if (qStock === 'in' || qStock === 'in_stock') {
        setStockFilter('in');
      } else if (qStock === 'out' || qStock === 'out_of_stock') {
        setStockFilter('out');
      } else if (qStock === 'all') {
        setStockFilter('all');
      }
      if (qSearch) {
        setSearchInput(qSearch);
        setDebouncedQuery(qSearch.trim());
      }
      if (qNew === '1') {
        const defaultCat =
          qCat && PRODUCT_CATEGORIES.some((c) => c.id === qCat)
            ? (qCat as ProductCategoryId)
            : 'plumbing';
        setEditor(buildEmptyDraft(defaultCat));
      }
    } catch {
      // ignore URL parsing errors
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const getAccessToken = useCallback(async () => {
    const { data } = await supabase.auth.getSession();
    return data?.session?.access_token || '';
  }, []);

  const loadProducts = useCallback(async () => {
    if (!canManageProducts) return;
    setLoading(true);
    setErrorMsg('');
    try {
      const token = await getAccessToken();
      if (!token) {
        setErrorMsg('يرجى تسجيل الدخول بحساب مدير نشط لإدارة المنتجات.');
        setLoading(false);
        return;
      }

      const params = new URLSearchParams({
        page: String(page),
        pageSize: '24',
        category,
        priced: pricedFilter,
        stock: stockFilter,
        hasImage: imageFilter,
        sort: sortBy,
      });
      if (debouncedQuery) params.set('q', debouncedQuery);

      const res = await fetch(`/api/store-catalog/admin?${params.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      const json = await res.json();
      if (!res.ok || !json?.ok) {
        setErrorMsg(json?.error || 'تعذر تحميل قائمة المنتجات.');
        setLoading(false);
        return;
      }

      const loaded: AdminCatalogProduct[] = Array.isArray(json.items) ? json.items : [];
      setItems(loaded);
      setTotalPages(Number(json.totalPages || 1));
      setTotalMatched(Number(json.totalMatched || 0));
      if (json.summary) setSummary(json.summary);

      const nextPrices: Record<string, string> = {};
      const nextDiscounts: Record<string, string> = {};
      for (const item of loaded) {
        nextPrices[item.id] = String(item.price ?? 0);
        const pct = calcDiscountPercent(item.price, item.oldPrice);
        nextDiscounts[item.id] = pct > 0 ? String(pct) : '';
      }
      setQuickPrices(nextPrices);
      setQuickDiscounts(nextDiscounts);
    } catch (err: any) {
      setErrorMsg(err?.message || 'حدث خطأ أثناء الاتصال بالخادم.');
    } finally {
      setLoading(false);
    }
  }, [
    canManageProducts,
    getAccessToken,
    page,
    category,
    pricedFilter,
    stockFilter,
    imageFilter,
    sortBy,
    debouncedQuery,
  ]);

  useEffect(() => {
    if (!permsLoading && canManageProducts) {
      void loadProducts();
    } else if (!permsLoading) {
      setLoading(false);
    }
  }, [permsLoading, canManageProducts, loadProducts]);

  const handleQuickSavePrice = async (item: AdminCatalogProduct) => {
    const rawVal = quickPrices[item.id] ?? String(item.price ?? 0);
    const num = Number(rawVal);
    if (!Number.isFinite(num) || num < 0) {
      showToast('أدخل سعراً صحيحاً غير سالب.', 'error');
      return;
    }

    const rawDisc = (quickDiscounts[item.id] ?? '').trim();
    const discPct = rawDisc === '' ? 0 : Number(rawDisc);
    if (!Number.isFinite(discPct) || discPct < 0 || discPct > 95) {
      showToast('نسبة الخصم يجب أن تكون بين 0% و 95%.', 'error');
      return;
    }

    const nextOldPrice = calcOldPriceFromDiscount(num, discPct);
    const nextBadge = syncDiscountBadge(item.badge, discPct);

    setSavingQuickId(item.id);
    try {
      const token = await getAccessToken();
      const res = await fetch('/api/store-catalog/admin', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          id: item.id,
          price: num,
          oldPrice: nextOldPrice,
          badge: nextBadge,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json?.ok) {
        showToast(json?.error || 'تعذر تحديث السعر والخصم.', 'error');
        return;
      }
      setItems((prev) => prev.map((row) => (row.id === item.id ? json.item : row)));
      const savedPct = calcDiscountPercent(json.item.price, json.item.oldPrice);
      setQuickDiscounts((prev) => ({
        ...prev,
        [item.id]: savedPct > 0 ? String(savedPct) : '',
      }));
      showToast(
        savedPct > 0
          ? `تم حفظ سعر "${item.name}" مع خصم ${savedPct}% وتحديث المتجر مباشرة`
          : `تم حفظ سعر "${item.name}" بدون خصم وتحديث المتجر مباشرة`,
        'success'
      );
    } catch (err: any) {
      showToast(err?.message || 'حدث خطأ أثناء حفظ السعر.', 'error');
    } finally {
      setSavingQuickId(null);
    }
  };

  const handleSetItemStock = async (item: AdminCatalogProduct, nextInStock: boolean) => {
    if (item.inStock === nextInStock) return;
    setTogglingStockId(item.id);
    try {
      const token = await getAccessToken();
      const res = await fetch('/api/store-catalog/admin', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ id: item.id, inStock: nextInStock }),
      });
      const json = await res.json();
      if (!res.ok || !json?.ok) {
        showToast(json?.error || 'تعذر تحديث حالة التوفر.', 'error');
        return;
      }
      setItems((prev) => prev.map((row) => (row.id === item.id ? json.item : row)));
      setSummary((prev) => ({
        ...prev,
        outOfStockCount: Math.max(0, prev.outOfStockCount + (nextInStock ? -1 : 1)),
      }));
      showToast(
        nextInStock
          ? `تم تفعيل "${item.name}" (متوفر بالمخزون)`
          : `تم تحويل "${item.name}" إلى نفذت الكمية`,
        'success'
      );
    } catch (err: any) {
      showToast(err?.message || 'حدث خطأ أثناء تحديث التوفر.', 'error');
    } finally {
      setTogglingStockId(null);
    }
  };

  const handleBulkStock = (nextInStock: boolean) => {
    const targetLabel =
      category === 'all'
        ? 'جميع منتجات الكتالوج بالكامل'
        : `منتجات قسم "${CATEGORY_TITLES[category] || category}"`;
    const statusLabel = nextInStock ? 'متوفر بالمخزون' : 'نفذت الكمية';

    showConfirm({
      title: `تحويل جماعي إلى (${statusLabel})`,
      message: `هل أنت متأكد من تحويل ${targetLabel} إلى "${statusLabel}"؟`,
      confirmText: 'نعم، نفّذ الآن',
      cancelText: 'إلغاء',
      type: nextInStock ? 'warning' : 'danger',
      onConfirm: async () => {
        setBulkStockBusy(true);
        try {
          const token = await getAccessToken();
          const res = await fetch('/api/store-catalog/admin', {
            method: 'PATCH',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              action: 'bulk_stock',
              inStock: nextInStock,
              category,
            }),
          });
          const json = await res.json();
          if (!res.ok || !json?.ok) {
            showToast(json?.error || 'تعذر تنفيذ التحديث الجماعي.', 'error');
            return;
          }
          showToast(`تم تحديث ${targetLabel} إلى "${statusLabel}" بنجاح`, 'success');
          await loadProducts();
        } catch (err: any) {
          showToast(err?.message || 'حدث خطأ أثناء التحديث الجماعي.', 'error');
        } finally {
          setBulkStockBusy(false);
        }
      },
    });
  };

  const handleImageFileUpload = async (file: File | null) => {
    if (!file || !editor) return;
    setUploadingImage(true);
    try {
      const token = await getAccessToken();
      if (!token) {
        showToast('يلزم تسجيل الدخول لرفع الصور.', 'error');
        return;
      }

      const form = new FormData();
      form.append('file', file);
      if (editor.id) form.append('productId', editor.id);
      if (editor.name) form.append('caption', `منتج المتجر: ${editor.name}`);

      const res = await fetch('/api/store-media/upload', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: form,
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok || !json?.url) {
        showToast(json?.error || 'تعذر رفع الصورة، يمكنك إدخال رابط الصورة مباشرة.', 'error');
        return;
      }

      setEditor((prev) =>
        prev
          ? {
              ...prev,
              imageUrl: String(json.url),
              mediaId: json.id ? String(json.id) : prev.mediaId,
            }
          : null
      );
      showToast('تم رفع الصورة بنجاح — اضغط «حفظ التعديلات» لتثبيتها على المنتج.', 'success');
    } catch (err: any) {
      showToast(err?.message || 'حدث خطأ أثناء رفع الصورة.', 'error');
    } finally {
      setUploadingImage(false);
    }
  };

  const handleSaveEditor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editor) return;

    setSavingEditor(true);
    try {
      const token = await getAccessToken();
      const method = editor.mode === 'create' ? 'POST' : 'PATCH';
      const payload = {
        ...(editor.mode === 'edit' ? { id: editor.id } : {}),
        code: editor.code,
        name: editor.name,
        category: editor.category,
        subCategory: editor.subCategory,
        brand: editor.brand,
        unit: editor.unit,
        price: editor.price === '' ? 0 : Number(editor.price),
        oldPrice: editor.oldPrice === '' ? null : Number(editor.oldPrice),
        installPrice: editor.installPrice === '' ? null : Number(editor.installPrice),
        currency: editor.currency,
        badge: editor.badge,
        description: editor.description,
        specs: editor.specsText
          .split(/[\n,،]+/)
          .map((s) => s.trim())
          .filter(Boolean),
        imageUrl: editor.imageUrl.trim() || null,
        mediaId: editor.imageUrl.trim().startsWith('/api/store-media/') ? editor.mediaId : null,
        inStock: editor.inStock,
        featured: editor.featured,
      };

      const res = await fetch('/api/store-catalog/admin', {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok || !json?.ok) {
        showToast(json?.error || 'تعذر حفظ بيانات المنتج.', 'error');
        return;
      }

      if (editor.mode === 'create') {
        setEditor(null);
        showToast('تمت إضافة المنتج الجديد ونشره في المتجر بنجاح', 'success');
        await loadProducts();
      } else {
        setItems((prev) => prev.map((row) => (row.id === editor.id ? json.item : row)));
        setQuickPrices((prev) => ({
          ...prev,
          [editor.id]: String(json.item?.price ?? editor.price),
        }));
        setEditor(null);
        showToast('تم حفظ تعديلات المنتج (الصورة، السعر، الوصف) ونشرها فوراً', 'success');
      }
    } catch (err: any) {
      showToast(err?.message || 'حدث خطأ غير متوقع أثناء الحفظ.', 'error');
    } finally {
      setSavingEditor(false);
    }
  };

  const handleDeleteProduct = (item: AdminCatalogProduct) => {
    showConfirm({
      title: 'حذف المنتج من الكتالوج',
      message: `هل أنت متأكد من حذف المنتج "${item.name}" (${item.code}) نهائياً من كتالوج المتجر؟`,
      confirmText: 'حذف المنتج',
      cancelText: 'إلغاء',
      type: 'danger',
      onConfirm: async () => {
        try {
          const token = await getAccessToken();
          const res = await fetch(
            `/api/store-catalog/admin?id=${encodeURIComponent(item.id)}`,
            {
              method: 'DELETE',
              headers: { Authorization: `Bearer ${token}` },
            }
          );
          const json = await res.json();
          if (!res.ok || !json?.ok) {
            showToast(json?.error || 'تعذر حذف المنتج.', 'error');
            return;
          }
          setEditor(null);
          showToast('تم حذف المنتج من الكتالوج', 'success');
          await loadProducts();
        } catch (err: any) {
          showToast(err?.message || 'حدث خطأ أثناء الحذف.', 'error');
        }
      },
    });
  };

  if (permsLoading) {
    return <LoadingScreen message="جاري التحقق من الصلاحيات..." fullScreen={false} />;
  }

  if (!canManageProducts) {
    return (
      <MasterPage title="إدارة المنتجات والأسعار" subtitle="صلاحيات مدير النظام مطلوبة">
        <div className={styles.emptyCard}>
          هذه الصفحة متاحة للمديرين فقط لتعديل منتجات المتجر وأسعارها وصورها ووصفها.
        </div>
      </MasterPage>
    );
  }

  const previewUrl =
    editor?.imageUrl?.trim() ||
    getProductImageUrl({
      id: editor?.id || 'preview',
      category: editor?.category || 'smart_home',
    });

  return (
    <MasterPage
      title="إدارة المنتجات والأسعار"
      subtitle="تحكم مباشر في كتالوج المتجر: تعديل الصور، الأسعار، الخصومات، والوصف الهندسي فوراً"
      icon={<Tag size={22} aria-hidden="true" />}
      headerContent={
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
          <Link href="/store" target="_blank" className={styles.btn}>
            <ExternalLink size={16} aria-hidden="true" />
            معاينة المتجر
          </Link>
          <button
            type="button"
            className={styles.btn}
            onClick={() => void loadProducts()}
            disabled={loading}
          >
            <RefreshCw size={16} aria-hidden="true" />
            تحديث
          </button>
          <button
            type="button"
            className={`${styles.btn} ${styles.btnPrimary}`}
            onClick={() =>
              setEditor(
                buildEmptyDraft(
                  category !== 'all' ? (category as ProductCategoryId) : 'smart_home'
                )
              )
            }
          >
            <Plus size={16} aria-hidden="true" />
            إضافة منتج جديد
          </button>
        </div>
      }
    >
      <div className={styles.page}>
        <section className={styles.kpiGrid} aria-label="ملخص الكتالوج">
          <div className={styles.kpiCard}>
            <span className={styles.kpiLabel}>إجمالي منتجات الكتالوج</span>
            <strong className={styles.kpiValue}>
              {summary.totalCatalog.toLocaleString('en-US')}
            </strong>
          </div>
          <div className={styles.kpiCard}>
            <span className={styles.kpiLabel}>المنتجات المسعّرة</span>
            <strong className={`${styles.kpiValue} ${styles.kpiPositive}`}>
              {summary.pricedCount.toLocaleString('en-US')}
            </strong>
          </div>
          <div className={styles.kpiCard}>
            <span className={styles.kpiLabel}>منتجات عليها خصم</span>
            <strong className={`${styles.kpiValue} ${styles.kpiAccent}`}>
              {summary.discountedCount.toLocaleString('en-US')}
            </strong>
          </div>
          <div className={styles.kpiCard}>
            <span className={styles.kpiLabel}>نفذت الكمية (غير متوفر)</span>
            <strong className={`${styles.kpiValue} ${styles.kpiWarning}`}>
              {summary.outOfStockCount.toLocaleString('en-US')}
            </strong>
          </div>
        </section>

        <section className={styles.controlsPanel} aria-label="بحث وتصفية المنتجات">
          <div className={styles.filtersGrid}>
            <div className={styles.field}>
              <label className={styles.fieldLabel} htmlFor="catalog-admin-search">
                بحث بالاسم أو الكود أو الماركة أو الوصف
              </label>
              <div className={styles.searchWrap}>
                <Search size={16} className={styles.searchIcon} aria-hidden="true" />
                <input
                  id="catalog-admin-search"
                  type="search"
                  className={styles.sunkenControl}
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="ابحث مثل: قفل ذكي، جوتن، كابل، PHI-..."
                />
              </div>
            </div>

            <div className={styles.field}>
              <label className={styles.fieldLabel} htmlFor="catalog-admin-cat">
                القسم الهندسي
              </label>
              <select
                id="catalog-admin-cat"
                className={styles.sunkenControl}
                value={category}
                onChange={(e) => {
                  setCategory(e.target.value);
                  setPage(1);
                }}
              >
                <option value="all">جميع الأقسام</option>
                {PRODUCT_CATEGORIES.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.icon} {cat.shortTitle}
                  </option>
                ))}
              </select>
            </div>

            <div className={styles.field}>
              <label className={styles.fieldLabel} htmlFor="catalog-admin-priced">
                حالة التسعير
              </label>
              <select
                id="catalog-admin-priced"
                className={styles.sunkenControl}
                value={pricedFilter}
                onChange={(e) => {
                  setPricedFilter(e.target.value);
                  setPage(1);
                }}
              >
                <option value="all">الكل</option>
                <option value="priced">مسعّر (أكبر من 0)</option>
                <option value="unpriced">بدون سعر (0)</option>
                <option value="discounted">عليه خصم (سعر قديم)</option>
              </select>
            </div>

            <div className={styles.field}>
              <label className={styles.fieldLabel} htmlFor="catalog-admin-image">
                حالة الصورة
              </label>
              <select
                id="catalog-admin-image"
                className={styles.sunkenControl}
                value={imageFilter}
                onChange={(e) => {
                  setImageFilter(e.target.value);
                  setPage(1);
                }}
              >
                <option value="all">الكل</option>
                <option value="with_image">له صورة مخصصة</option>
                <option value="no_image">صورة افتراضية فقط</option>
              </select>
            </div>

            <div className={styles.field}>
              <label className={styles.fieldLabel} htmlFor="catalog-admin-stock">
                حالة النفاذ / التوفر
              </label>
              <select
                id="catalog-admin-stock"
                className={styles.sunkenControl}
                value={stockFilter}
                onChange={(e) => {
                  setStockFilter(e.target.value);
                  setPage(1);
                }}
              >
                <option value="all">الكل</option>
                <option value="out">نفذت الكمية فقط</option>
                <option value="in">متوفر بالمخزون فقط</option>
              </select>
            </div>

            <div className={styles.field}>
              <label className={styles.fieldLabel} htmlFor="catalog-admin-sort">
                الترتيب
              </label>
              <select
                id="catalog-admin-sort"
                className={styles.sunkenControl}
                value={sortBy}
                onChange={(e) => {
                  setSortBy(e.target.value || 'featured_desc');
                  setPage(1);
                }}
              >
                <option value="featured_desc">المميز والأحدث تعديلاً</option>
                <option value="updated_desc">الأحدث تعديلاً أولاً</option>
                <option value="price_asc">الأقل سعراً أولاً</option>
                <option value="price_desc">الأعلى سعراً أولاً</option>
                <option value="name_asc">أبجدياً بالاسم</option>
                <option value="code_asc">حسب الكود</option>
              </select>
            </div>
          </div>

          <div className={styles.statusBar}>
            <span className={styles.num}>
              النتائج المطابقة: {totalMatched.toLocaleString('en-US')} منتج — صفحة {page} من{' '}
              {totalPages}
            </span>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', alignItems: 'center' }}>
              <button
                type="button"
                className={`${styles.btn} ${styles.btnDanger}`}
                disabled={bulkStockBusy}
                onClick={() => handleBulkStock(false)}
              >
                {category === 'all' ? 'تحويل الكل إلى نفذت الكمية' : 'تحويل القسم إلى نفذت الكمية'}
              </button>
              <button
                type="button"
                className={`${styles.btn} ${styles.btnSuccess}`}
                disabled={bulkStockBusy}
                onClick={() => handleBulkStock(true)}
              >
                {category === 'all' ? 'تحويل الكل إلى متوفر' : 'تحويل القسم إلى متوفر'}
              </button>
            </div>
          </div>
        </section>

        {errorMsg && <div className={styles.emptyCard}>{errorMsg}</div>}

        {loading ? (
          <LoadingScreen message="جاري تحميل منتجات الكتالوج..." fullScreen={false} />
        ) : items.length === 0 ? (
          <div className={styles.emptyCard}>
            <Package size={36} aria-hidden="true" style={{ marginBottom: '0.5rem' }} />
            <div>لا توجد منتجات مطابقة لمعايير البحث الحالية.</div>
          </div>
        ) : (
          <section className={styles.productsGrid} aria-label="بطاقات المنتجات">
            {items.map((item) => {
              const discountPct = calcDiscountPercent(item.price, item.oldPrice);
              const draftPrice = quickPrices[item.id] ?? String(item.price ?? 0);
              const draftDiscount = quickDiscounts[item.id] ?? (discountPct > 0 ? String(discountPct) : '');
              const draftDiscountNum = draftDiscount.trim() === '' ? 0 : Number(draftDiscount);
              const priceChanged =
                Number(draftPrice) !== item.price ||
                (Number.isFinite(draftDiscountNum) && draftDiscountNum !== discountPct);

              return (
                <article key={item.id} className={styles.productCard}>
                  <div className={styles.thumbWrap}>
                    <img
                      src={item.resolvedImageUrl}
                      alt={item.name}
                      className={styles.thumbImg}
                      loading="lazy"
                      onError={(e) => {
                        const fallback = getProductImageUrl({
                          id: item.id,
                          category: item.category,
                        });
                        if (e.currentTarget.src !== fallback) {
                          e.currentTarget.src = fallback;
                        }
                      }}
                    />
                    <div className={styles.badgesRow}>
                      <span
                        className={`${styles.pill} ${
                          item.inStock ? styles.pillPositive : styles.pillNegative
                        }`}
                      >
                        {item.inStock ? 'متوفر بالمخزون' : 'نفذت الكمية'}
                      </span>
                      <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                        {item.hasCustomImage && (
                          <span className={`${styles.pill} ${styles.pillInfo}`}>صورة مخصصة</span>
                        )}
                        {discountPct > 0 && (
                          <span className={`${styles.pill} ${styles.pillWarning} ${styles.num}`}>
                            خصم {discountPct}%
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className={styles.cardBody}>
                    <div className={styles.metaRow}>
                      <span dir="ltr">{item.code}</span>
                      <span>{CATEGORY_TITLES[item.category] || item.category}</span>
                    </div>

                    <h2 className={styles.productTitle} title={item.name}>
                      {item.name}
                    </h2>

                    <p className={styles.productDesc}>
                      {item.description || 'لا يوجد وصف مسجل بعد — اضغط «تعديل كامل» لإضافة الوصف.'}
                    </p>

                    <div
                      className={styles.stockSwitchGroup}
                      role="group"
                      aria-label={`حالة توفر ${item.name}`}
                    >
                      <button
                        type="button"
                        disabled={togglingStockId === item.id}
                        className={`${styles.stockSwitchBtn} ${
                          item.inStock ? styles.stockSwitchActiveIn : ''
                        }`}
                        onClick={() => void handleSetItemStock(item, true)}
                      >
                        متوفر بالمخزون
                      </button>
                      <button
                        type="button"
                        disabled={togglingStockId === item.id}
                        className={`${styles.stockSwitchBtn} ${
                          !item.inStock ? styles.stockSwitchActiveOut : ''
                        }`}
                        onClick={() => void handleSetItemStock(item, false)}
                      >
                        نفذت الكمية
                      </button>
                    </div>

                    <div className={styles.quickPriceBox}>
                      <div className={styles.quickPriceInputWrap}>
                        <div className={styles.quickPriceLabel}>
                          <span>السعر ({item.currency} / {item.unit})</span>
                          {item.oldPrice && item.oldPrice > item.price && (
                            <span className={styles.num} style={{ textDecoration: 'line-through' }}>
                              {item.oldPrice.toLocaleString('en-US')}
                            </span>
                          )}
                        </div>
                        <input
                          type="number"
                          min="0"
                          step="0.5"
                          dir="ltr"
                          aria-label={`سعر ${item.name}`}
                          className={`${styles.sunkenControl} ${styles.num}`}
                          value={draftPrice}
                          onChange={(e) =>
                            setQuickPrices((prev) => ({ ...prev, [item.id]: e.target.value }))
                          }
                        />
                      </div>

                      <div className={styles.quickPriceInputWrap} style={{ maxWidth: '84px', flex: '0 0 84px' }}>
                        <div className={styles.quickPriceLabel}>
                          <span>خصم %</span>
                        </div>
                        <input
                          type="number"
                          min="0"
                          max="95"
                          step="1"
                          dir="ltr"
                          placeholder="0"
                          aria-label={`نسبة خصم ${item.name}`}
                          className={`${styles.sunkenControl} ${styles.num}`}
                          value={draftDiscount}
                          onChange={(e) =>
                            setQuickDiscounts((prev) => ({ ...prev, [item.id]: e.target.value }))
                          }
                        />
                      </div>

                      <button
                        type="button"
                        className={`${styles.btn} ${
                          priceChanged ? styles.btnPrimary : styles.btnSuccess
                        }`}
                        disabled={savingQuickId === item.id}
                        onClick={() => void handleQuickSavePrice(item)}
                        title="حفظ السعر ونسبة الخصم مباشرة"
                      >
                        <Check size={16} aria-hidden="true" />
                        {savingQuickId === item.id ? '...' : 'حفظ'}
                      </button>
                    </div>

                    <div className={styles.cardActions}>
                      <button
                        type="button"
                        className={`${styles.btn} ${styles.btnPrimary} ${styles.btnFull}`}
                        onClick={() => setEditor(buildDraftFromProduct(item))}
                      >
                        <Edit3 size={15} aria-hidden="true" />
                        تعديل الصورة والسعر والوصف
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </section>
        )}

        {totalPages > 1 && (
          <div className={styles.paginationRow}>
            <span className={`${styles.fieldLabel} ${styles.num}`}>
              صفحة {page} من {totalPages} ({totalMatched.toLocaleString('en-US')} منتج)
            </span>
            <div className={styles.paginationButtons}>
              <button
                type="button"
                className={styles.btn}
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                السابق
              </button>
              <button
                type="button"
                className={styles.btn}
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                التالي
              </button>
            </div>
          </div>
        )}
      </div>

      {editor && (
        <div
          className={styles.modalBackdrop}
          role="dialog"
          aria-modal="true"
          aria-label={editor.mode === 'create' ? 'إضافة منتج جديد' : `تعديل ${editor.name}`}
          onClick={() => !savingEditor && setEditor(null)}
        >
          <form
            className={styles.modalPanel}
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSaveEditor}
          >
            <div className={styles.modalHeader}>
              <div>
                <h2 className={styles.modalTitle}>
                  {editor.mode === 'create'
                    ? 'إضافة منتج جديد للكتالوج'
                    : `تعديل المنتج: ${editor.name}`}
                </h2>
                {editor.mode === 'edit' && (
                  <span className={styles.kpiLabel} dir="ltr">
                    {editor.id} · {editor.code}
                  </span>
                )}
              </div>
              <button
                type="button"
                className={styles.btn}
                onClick={() => setEditor(null)}
                aria-label="إغلاق نافذة التعديل"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>

            <div className={styles.modalBody}>
              {/* 1. تعديل الصورة */}
              <div className={styles.imageEditorBox}>
                <div className={styles.imagePreviewFrame}>
                  <img
                    src={previewUrl}
                    alt={editor.name || 'معاينة الصورة'}
                    onError={(e) => {
                      const fallback = getProductImageUrl({
                        id: editor.id || 'preview',
                        category: editor.category,
                      });
                      if (e.currentTarget.src !== fallback) {
                        e.currentTarget.src = fallback;
                      }
                    }}
                  />
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                  <div className={styles.field}>
                    <label className={styles.fieldLabel} htmlFor="edit-product-image-url">
                      رابط الصورة أو مسار الوسائط
                    </label>
                    <input
                      id="edit-product-image-url"
                      type="text"
                      dir="ltr"
                      className={styles.sunkenControl}
                      value={editor.imageUrl}
                      onChange={(e) =>
                        setEditor((prev) =>
                          prev ? { ...prev, imageUrl: e.target.value, mediaId: null } : null
                        )
                      }
                      placeholder="https://... أو ارفع صورة من جهازك بالزر أدناه"
                    />
                  </div>

                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                    <label
                      className={`${styles.btn} ${styles.btnPrimary}`}
                      style={{ cursor: uploadingImage ? 'wait' : 'pointer' }}
                    >
                      {uploadingImage ? (
                        <Upload size={16} aria-hidden="true" />
                      ) : (
                        <ImagePlus size={16} aria-hidden="true" />
                      )}
                      {uploadingImage ? 'جاري رفع الصورة...' : 'رفع صورة من الجهاز'}
                      <input
                        type="file"
                        accept="image/*"
                        style={{ display: 'none' }}
                        disabled={uploadingImage}
                        onChange={(e) => {
                          const file = e.target.files?.[0] || null;
                          e.target.value = '';
                          void handleImageFileUpload(file);
                        }}
                      />
                    </label>

                    {editor.imageUrl && (
                      <button
                        type="button"
                        className={styles.btn}
                        onClick={() =>
                          setEditor((prev) =>
                            prev ? { ...prev, imageUrl: '', mediaId: null } : null
                          )
                        }
                      >
                        العودة لصورة القسم الافتراضية
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* 2. بيانات المنتج الأساسية */}
              <div className={styles.formGrid2}>
                <div className={styles.field}>
                  <label className={styles.fieldLabel} htmlFor="edit-product-name">
                    اسم المنتج *
                  </label>
                  <input
                    id="edit-product-name"
                    type="text"
                    required
                    className={styles.sunkenControl}
                    value={editor.name}
                    onChange={(e) =>
                      setEditor((prev) => (prev ? { ...prev, name: e.target.value } : null))
                    }
                  />
                </div>

                <div className={styles.field}>
                  <label className={styles.fieldLabel} htmlFor="edit-product-cat">
                    القسم الهندسي
                  </label>
                  <select
                    id="edit-product-cat"
                    className={styles.sunkenControl}
                    value={editor.category}
                    onChange={(e) =>
                      setEditor((prev) =>
                        prev ? { ...prev, category: e.target.value as ProductCategoryId } : null
                      )
                    }
                  >
                    {PRODUCT_CATEGORIES.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.icon} {cat.title}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className={styles.formGrid3}>
                <div className={styles.field}>
                  <label className={styles.fieldLabel} htmlFor="edit-product-code">
                    الكود
                  </label>
                  <input
                    id="edit-product-code"
                    type="text"
                    dir="ltr"
                    className={styles.sunkenControl}
                    value={editor.code}
                    onChange={(e) =>
                      setEditor((prev) => (prev ? { ...prev, code: e.target.value } : null))
                    }
                    placeholder="تلقائي إذا تركته فارغاً"
                  />
                </div>

                <div className={styles.field}>
                  <label className={styles.fieldLabel} htmlFor="edit-product-brand">
                    العلامة التجارية (الماركة)
                  </label>
                  <input
                    id="edit-product-brand"
                    type="text"
                    className={styles.sunkenControl}
                    value={editor.brand}
                    onChange={(e) =>
                      setEditor((prev) => (prev ? { ...prev, brand: e.target.value } : null))
                    }
                  />
                </div>

                <div className={styles.field}>
                  <label className={styles.fieldLabel} htmlFor="edit-product-unit">
                    وحدة البيع
                  </label>
                  <input
                    id="edit-product-unit"
                    type="text"
                    className={styles.sunkenControl}
                    value={editor.unit}
                    onChange={(e) =>
                      setEditor((prev) => (prev ? { ...prev, unit: e.target.value } : null))
                    }
                  />
                </div>
              </div>

              {/* 3. التسعير والخصم والتركيب */}
              <div className={styles.formGrid2}>
                <div className={styles.field}>
                  <label className={styles.fieldLabel} htmlFor="edit-product-price">
                    السعر الحالي ({editor.currency}) *
                  </label>
                  <input
                    id="edit-product-price"
                    type="number"
                    min="0"
                    step="0.5"
                    dir="ltr"
                    className={`${styles.sunkenControl} ${styles.num}`}
                    value={editor.price}
                    onChange={(e) =>
                      setEditor((prev) => (prev ? { ...prev, price: e.target.value } : null))
                    }
                  />
                </div>

                <div className={styles.field}>
                  <label className={styles.fieldLabel} htmlFor="edit-product-discount-pct">
                    نسبة الخصم (%) — اختياري
                  </label>
                  <input
                    id="edit-product-discount-pct"
                    type="number"
                    min="0"
                    max="95"
                    step="1"
                    dir="ltr"
                    className={`${styles.sunkenControl} ${styles.num}`}
                    value={(() => {
                      const pct = calcDiscountPercent(
                        Number(editor.price || 0),
                        editor.oldPrice.trim() ? Number(editor.oldPrice) : null
                      );
                      return pct > 0 ? String(pct) : '';
                    })()}
                    onChange={(e) => {
                      const raw = e.target.value.trim();
                      setEditor((prev) => {
                        if (!prev) return null;
                        if (raw === '' || Number(raw) <= 0) {
                          return {
                            ...prev,
                            oldPrice: '',
                            badge: syncDiscountBadge(prev.badge, 0),
                          };
                        }
                        const pct = Math.min(95, Math.max(0, Number(raw)));
                        const curPrice = Number(prev.price || 0);
                        const computedOld = calcOldPriceFromDiscount(curPrice, pct);
                        return {
                          ...prev,
                          oldPrice: computedOld !== null ? String(computedOld) : '',
                          badge: syncDiscountBadge(prev.badge, pct),
                        };
                      });
                    }}
                    placeholder="مثال: 15 (اتركه فارغاً بدون خصم)"
                  />
                </div>

                <div className={styles.field}>
                  <label className={styles.fieldLabel} htmlFor="edit-product-old-price">
                    السعر قبل الخصم (تلقائي أو يدوي)
                  </label>
                  <input
                    id="edit-product-old-price"
                    type="number"
                    min="0"
                    step="0.5"
                    dir="ltr"
                    className={`${styles.sunkenControl} ${styles.num}`}
                    value={editor.oldPrice}
                    onChange={(e) =>
                      setEditor((prev) => (prev ? { ...prev, oldPrice: e.target.value } : null))
                    }
                    placeholder="اتركه فارغاً لإلغاء الخصم"
                  />
                </div>

                <div className={styles.field}>
                  <label className={styles.fieldLabel} htmlFor="edit-product-install-price">
                    سعر التركيب للوحدة (اختياري)
                  </label>
                  <input
                    id="edit-product-install-price"
                    type="number"
                    min="0"
                    step="0.5"
                    dir="ltr"
                    className={`${styles.sunkenControl} ${styles.num}`}
                    value={editor.installPrice}
                    onChange={(e) =>
                      setEditor((prev) =>
                        prev ? { ...prev, installPrice: e.target.value } : null
                      )
                    }
                    placeholder="بدون تركيب"
                  />
                </div>
              </div>

              <div className={styles.formGrid3}>
                <div className={styles.field}>
                  <label className={styles.fieldLabel} htmlFor="edit-product-currency">
                    العملة
                  </label>
                  <select
                    id="edit-product-currency"
                    className={styles.sunkenControl}
                    value={editor.currency}
                    onChange={(e) =>
                      setEditor((prev) =>
                        prev
                          ? { ...prev, currency: e.target.value === 'ر.س' ? 'ر.س' : 'ج.م' }
                          : null
                      )
                    }
                  >
                    <option value="ج.م">ج.م (جنيه مصري)</option>
                    <option value="ر.س">ر.س (ريال سعودي)</option>
                  </select>
                </div>

                <div className={styles.field}>
                  <label className={styles.fieldLabel} htmlFor="edit-product-subcat">
                    التصنيف الفرعي
                  </label>
                  <input
                    id="edit-product-subcat"
                    type="text"
                    className={styles.sunkenControl}
                    value={editor.subCategory}
                    onChange={(e) =>
                      setEditor((prev) => (prev ? { ...prev, subCategory: e.target.value } : null))
                    }
                  />
                </div>

                <div className={styles.field}>
                  <label className={styles.fieldLabel} htmlFor="edit-product-badge">
                    شارة العرض (مثال: الأكثر مبيعاً)
                  </label>
                  <input
                    id="edit-product-badge"
                    type="text"
                    className={styles.sunkenControl}
                    value={editor.badge}
                    onChange={(e) =>
                      setEditor((prev) => (prev ? { ...prev, badge: e.target.value } : null))
                    }
                  />
                </div>
              </div>

              {/* 4. الوصف والمواصفات */}
              <div className={styles.field}>
                <label className={styles.fieldLabel} htmlFor="edit-product-description">
                  الوصف الكامل للمنتج (Description)
                </label>
                <textarea
                  id="edit-product-description"
                  className={`${styles.sunkenControl} ${styles.sunkenTextarea}`}
                  value={editor.description}
                  onChange={(e) =>
                    setEditor((prev) => (prev ? { ...prev, description: e.target.value } : null))
                  }
                  placeholder="اكتب وصف المنتج ومميزاته ومجالات استخدامه..."
                />
              </div>

              <div className={styles.field}>
                <label className={styles.fieldLabel} htmlFor="edit-product-specs">
                  المواصفات الفنية (افصل بينها بفاصلة ، أو سطر جديد)
                </label>
                <input
                  id="edit-product-specs"
                  type="text"
                  className={styles.sunkenControl}
                  value={editor.specsText}
                  onChange={(e) =>
                    setEditor((prev) => (prev ? { ...prev, specsText: e.target.value } : null))
                  }
                  placeholder="ضمان سنتين، مقاوم للرطوبة، مطابق للمواصفات..."
                />
              </div>

              <div className={styles.field}>
                <span className={styles.fieldLabel}>حالة التوفر / النفاذ</span>
                <div className={styles.stockSwitchGroup} role="group" aria-label="حالة توفر المنتج">
                  <button
                    type="button"
                    className={`${styles.stockSwitchBtn} ${
                      editor.inStock ? styles.stockSwitchActiveIn : ''
                    }`}
                    onClick={() => setEditor((prev) => (prev ? { ...prev, inStock: true } : null))}
                  >
                    متوفر بالمخزون (متاح للطلب)
                  </button>
                  <button
                    type="button"
                    className={`${styles.stockSwitchBtn} ${
                      !editor.inStock ? styles.stockSwitchActiveOut : ''
                    }`}
                    onClick={() => setEditor((prev) => (prev ? { ...prev, inStock: false } : null))}
                  >
                    نفذت الكمية (غير متوفر حالياً)
                  </button>
                </div>
              </div>

              <div className={styles.toggleRow}>
                <label className={styles.toggleLabel}>
                  <input
                    type="checkbox"
                    checked={editor.featured}
                    onChange={(e) =>
                      setEditor((prev) => (prev ? { ...prev, featured: e.target.checked } : null))
                    }
                  />
                  <span>منتج مميز (يظهر في الواجهة)</span>
                </label>
              </div>
            </div>

            <div className={styles.modalFooter}>
              <div>
                {editor.mode === 'edit' && (
                  <button
                    type="button"
                    className={`${styles.btn} ${styles.btnDanger}`}
                    onClick={() => {
                      const found = items.find((i) => i.id === editor.id);
                      if (found) handleDeleteProduct(found);
                    }}
                  >
                    <Trash2 size={16} aria-hidden="true" />
                    حذف المنتج
                  </button>
                )}
              </div>

              <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className={styles.btn}
                  onClick={() => setEditor(null)}
                  disabled={savingEditor}
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className={`${styles.btn} ${styles.btnPrimary}`}
                  disabled={savingEditor || uploadingImage}
                >
                  <Check size={16} aria-hidden="true" />
                  {savingEditor ? 'جاري الحفظ...' : 'حفظ التعديلات'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </MasterPage>
  );
}

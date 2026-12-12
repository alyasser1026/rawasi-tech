import { NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { createClient } from '@supabase/supabase-js';
import { authorizeAdminRequest } from '@/lib/admin-authorization';
import {
  buildAdminCatalogMutationPayload,
  tokenizeStoreSearchQuery,
  validateBulkStockAction,
} from '@/lib/store-catalog-admin';
import { invalidatePublishedSiteContentCache } from '@/lib/public-site-content';
import { invalidateStoreCatalogCache } from '@/lib/store-catalog-server';
import { getProductImageUrl, type ProductCategoryId } from '@/app/site/store-catalog';

export const runtime = 'nodejs';

const PRODUCT_COLUMNS =
  'id, code, name, category, sub_category, brand, unit, price, old_price, install_price, currency, badge, description, specs, media_id, image_url, in_stock, featured, updated_at, created_at';

function getSupabaseAdmin() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || 'https://placeholder.supabase.co',
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || 'placeholder',
    { auth: { autoRefreshToken: false, persistSession: false } }
  );
}

function invalidateAndRevalidateStore() {
  invalidatePublishedSiteContentCache();
  invalidateStoreCatalogCache();
  try {
    revalidatePath('/', 'layout');
    revalidatePath('/');
    revalidatePath('/store');
    revalidatePath('/sections/[slug]', 'page');
    revalidatePath('/real-estate');
    revalidatePath('/website');
    revalidatePath('/store-products');
  } catch {
    // Revalidation is best-effort outside static request contexts.
  }
}

function resolveDisplayImage(row: any): string {
  const imageUrl = typeof row?.image_url === 'string' ? row.image_url.trim() : '';
  const mediaId = typeof row?.media_id === 'string' ? row.media_id.trim() : '';
  if (imageUrl) return imageUrl;
  if (mediaId) return `/api/store-media/${encodeURIComponent(mediaId)}`;
  return getProductImageUrl({
    id: String(row?.id || ''),
    category: (row?.category || 'building_materials') as ProductCategoryId,
  });
}

function formatAdminProductRow(row: any) {
  return {
    id: String(row.id),
    code: String(row.code || ''),
    name: String(row.name || ''),
    category: String(row.category || 'building_materials') as ProductCategoryId,
    subCategory: String(row.sub_category || ''),
    brand: String(row.brand || 'PhiTech'),
    unit: String(row.unit || 'قطعة'),
    price: Number(row.price || 0),
    oldPrice: row.old_price !== null && row.old_price !== undefined ? Number(row.old_price) : null,
    installPrice:
      row.install_price !== null && row.install_price !== undefined ? Number(row.install_price) : null,
    currency: row.currency === 'ر.س' ? 'ر.س' : 'ج.م',
    badge: row.badge ? String(row.badge) : '',
    description: String(row.description || ''),
    specs: Array.isArray(row.specs) ? row.specs.map((s: unknown) => String(s)) : [],
    mediaId: row.media_id ? String(row.media_id) : null,
    imageUrl: row.image_url ? String(row.image_url) : '',
    resolvedImageUrl: resolveDisplayImage(row),
    hasCustomImage: Boolean(
      (row.image_url && String(row.image_url).trim()) || (row.media_id && String(row.media_id).trim())
    ),
    inStock: row.in_stock !== false,
    featured: Boolean(row.featured),
    updatedAt: row.updated_at || null,
  };
}

export async function GET(req: Request) {
  const access = await authorizeAdminRequest(req, getSupabaseAdmin);
  if (access.error) return access.error;

  const sb = access.client;
  try {
    const { searchParams } = new URL(req.url);
    const q = (searchParams.get('q') || '').trim();
    const category = (searchParams.get('category') || 'all').trim();
    const stock = (searchParams.get('stock') || 'all').trim();
    const priced = (searchParams.get('priced') || 'all').trim();
    const hasImage = (searchParams.get('hasImage') || 'all').trim();
    const sort = (searchParams.get('sort') || 'featured_desc').trim();
    const page = Math.max(1, Number(searchParams.get('page') || 1) || 1);
    const pageSize = Math.min(60, Math.max(6, Number(searchParams.get('pageSize') || 24) || 24));

    let query = sb
      .from('store_catalog_products')
      .select(PRODUCT_COLUMNS, { count: 'exact' });

    if (category && category !== 'all') {
      query = query.eq('category', category);
    }
    if (stock === 'in') {
      query = query.eq('in_stock', true);
    } else if (stock === 'out') {
      query = query.eq('in_stock', false);
    }
    if (priced === 'priced') {
      query = query.gt('price', 0);
    } else if (priced === 'unpriced') {
      query = query.lte('price', 0);
    } else if (priced === 'discounted') {
      query = query.not('old_price', 'is', null);
    }
    if (hasImage === 'with_image') {
      query = query.or('image_url.not.is.null,media_id.not.is.null');
    } else if (hasImage === 'no_image') {
      query = query.is('image_url', null).is('media_id', null);
    }

    const tokens = tokenizeStoreSearchQuery(q);
    for (const tok of tokens) {
      query = query.ilike('search_text', `%${tok}%`);
    }

    if (sort === 'updated_desc') {
      query = query.order('updated_at', { ascending: false }).order('id', { ascending: true });
    } else if (sort === 'price_asc') {
      query = query.order('price', { ascending: true }).order('id', { ascending: true });
    } else if (sort === 'price_desc') {
      query = query.order('price', { ascending: false }).order('id', { ascending: true });
    } else if (sort === 'name_asc') {
      query = query.order('name', { ascending: true }).order('id', { ascending: true });
    } else if (sort === 'code_asc') {
      query = query.order('code', { ascending: true });
    } else {
      query = query
        .order('featured', { ascending: false })
        .order('updated_at', { ascending: false })
        .order('id', { ascending: true });
    }

    const from = (page - 1) * pageSize;
    const to = from + pageSize - 1;
    query = query.range(from, to);

    const [
      rowsRes,
      totalAllRes,
      pricedCountRes,
      discountedCountRes,
      outOfStockRes,
    ] = await Promise.all([
      query,
      sb.from('store_catalog_products').select('id', { count: 'exact', head: true }),
      sb.from('store_catalog_products').select('id', { count: 'exact', head: true }).gt('price', 0),
      sb.from('store_catalog_products').select('id', { count: 'exact', head: true }).not('old_price', 'is', null),
      sb.from('store_catalog_products').select('id', { count: 'exact', head: true }).eq('in_stock', false),
    ]);

    if (rowsRes.error) {
      return NextResponse.json(
        { error: rowsRes.error.message || 'تعذر قراءة قائمة المنتجات' },
        { status: 500 }
      );
    }

    const totalMatched = rowsRes.count ?? 0;
    const totalPages = Math.max(1, Math.ceil(totalMatched / pageSize));

    return NextResponse.json({
      ok: true,
      items: (rowsRes.data || []).map(formatAdminProductRow),
      totalMatched,
      page,
      pageSize,
      totalPages,
      summary: {
        totalCatalog: totalAllRes.count ?? totalMatched,
        pricedCount: pricedCountRes.count ?? 0,
        discountedCount: discountedCountRes.count ?? 0,
        outOfStockCount: outOfStockRes.count ?? 0,
      },
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'حدث خطأ أثناء تحميل المنتجات' },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  const access = await authorizeAdminRequest(req, getSupabaseAdmin);
  if (access.error) return access.error;

  try {
    const body = await req.json();
    const built = buildAdminCatalogMutationPayload(body, 'create');
    if (!built.ok) {
      return NextResponse.json({ error: built.error }, { status: 400 });
    }

    const { data, error } = await access.client
      .from('store_catalog_products')
      .insert([built.payload])
      .select(PRODUCT_COLUMNS)
      .single();

    if (error) {
      return NextResponse.json(
        { error: error.message || 'تعذر إضافة المنتج الجديد' },
        { status: 400 }
      );
    }

    invalidateAndRevalidateStore();
    return NextResponse.json({ ok: true, item: formatAdminProductRow(data) }, { status: 201 });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'تعذر حفظ المنتج الجديد' },
      { status: 500 }
    );
  }
}

export async function PATCH(req: Request) {
  const access = await authorizeAdminRequest(req, getSupabaseAdmin);
  if (access.error) return access.error;

  try {
    const body = await req.json();

    if (body?.action === 'bulk_stock') {
      const bulk = validateBulkStockAction(body);
      if (!bulk.ok) {
        return NextResponse.json({ error: bulk.error }, { status: 400 });
      }

      let updatedCount = 0;
      const chunkSize = 400;
      // Batch updates in chunks of 400 IDs to avoid PostgREST statement timeout on GIN search triggers
      for (let guard = 0; guard < 60; guard++) {
        let selQuery = access.client
          .from('store_catalog_products')
          .select('id')
          .neq('in_stock', bulk.inStock)
          .limit(chunkSize);

        if (bulk.category !== 'all') {
          selQuery = selQuery.eq('category', bulk.category);
        }

        const { data: batch, error: selErr } = await selQuery;
        if (selErr) {
          return NextResponse.json(
            { error: selErr.message || 'تعذر قراءة المنتجات للتحديث الجماعي' },
            { status: 400 }
          );
        }
        if (!batch || batch.length === 0) break;

        const ids = batch.map((r: any) => String(r.id));
        const { error: bulkErr } = await access.client
          .from('store_catalog_products')
          .update({ in_stock: bulk.inStock })
          .in('id', ids);

        if (bulkErr) {
          return NextResponse.json(
            { error: bulkErr.message || 'تعذر تنفيذ تحديث التوفر الجماعي' },
            { status: 400 }
          );
        }
        updatedCount += ids.length;
        if (ids.length < chunkSize) break;
      }

      invalidateAndRevalidateStore();
      return NextResponse.json({
        ok: true,
        inStock: bulk.inStock,
        category: bulk.category,
        updatedCount,
      });
    }

    const id = String(body?.id ?? '').trim();
    if (!id) {
      return NextResponse.json({ error: 'معرّف المنتج مطلوب للتحديث.' }, { status: 400 });
    }

    const built = buildAdminCatalogMutationPayload(body, 'patch');
    if (!built.ok) {
      return NextResponse.json({ error: built.error }, { status: 400 });
    }

    const { data, error } = await access.client
      .from('store_catalog_products')
      .update(built.payload)
      .eq('id', id)
      .select(PRODUCT_COLUMNS)
      .maybeSingle();

    if (error) {
      return NextResponse.json(
        { error: error.message || 'تعذر تحديث بيانات المنتج' },
        { status: 400 }
      );
    }
    if (!data) {
      return NextResponse.json({ error: 'المنتج غير موجود في الكتالوج.' }, { status: 404 });
    }

    invalidateAndRevalidateStore();
    return NextResponse.json({ ok: true, item: formatAdminProductRow(data) });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'تعذر حفظ التعديلات' },
      { status: 500 }
    );
  }
}

export async function DELETE(req: Request) {
  const access = await authorizeAdminRequest(req, getSupabaseAdmin);
  if (access.error) return access.error;

  try {
    const { searchParams } = new URL(req.url);
    const id = (searchParams.get('id') || '').trim();
    if (!id) {
      return NextResponse.json({ error: 'معرّف المنتج مطلوب للحذف.' }, { status: 400 });
    }

    const { error } = await access.client
      .from('store_catalog_products')
      .delete()
      .eq('id', id);

    if (error) {
      return NextResponse.json(
        { error: error.message || 'تعذر حذف المنتج' },
        { status: 400 }
      );
    }

    invalidateAndRevalidateStore();
    return NextResponse.json({ ok: true, deletedId: id });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'حدث خطأ أثناء حذف المنتج' },
      { status: 500 }
    );
  }
}

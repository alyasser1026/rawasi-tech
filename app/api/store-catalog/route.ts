import { NextResponse } from 'next/server';
import { getPublishedSiteContent } from '@/lib/public-site-content';
import { queryStoreCatalog } from '@/lib/store-catalog-server';

export const runtime = 'nodejs';

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const category = searchParams.get('category') || 'all';
    const q = searchParams.get('q') || '';
    const brandsRaw = searchParams.get('brands') || '';
    const brands = brandsRaw
      ? brandsRaw
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : [];
    const onlyFeatured = searchParams.get('onlyFeatured') === '1';
    const onlyInStock = searchParams.get('onlyInStock') === '1';
    const onlyDiscounted = searchParams.get('onlyDiscounted') === '1';
    const minRaw = searchParams.get('minPrice');
    const maxRaw = searchParams.get('maxPrice');
    const minPrice = minRaw !== null && minRaw !== '' && Number.isFinite(Number(minRaw)) ? Number(minRaw) : null;
    const maxPrice = maxRaw !== null && maxRaw !== '' && Number.isFinite(Number(maxRaw)) ? Number(maxRaw) : null;

    const sortParam = searchParams.get('sort') || 'featured';
    const sort =
      sortParam === 'default' ||
      sortParam === 'name_asc' ||
      sortParam === 'price_asc' ||
      sortParam === 'price_desc'
        ? sortParam
        : 'featured';

    const page = Number(searchParams.get('page') || 1) || 1;
    const pageSize = Number(searchParams.get('pageSize') || 24) || 24;

    const { products: cmsProducts } = await getPublishedSiteContent();
    const result = await queryStoreCatalog(
      {
        category,
        q,
        brands,
        onlyFeatured,
        onlyInStock,
        onlyDiscounted,
        minPrice,
        maxPrice,
        sort,
        page,
        pageSize,
      },
      cmsProducts
    );

    return NextResponse.json(result, {
      status: 200,
      headers: {
        'Cache-Control':
          result.totalCatalog > 100
            ? 'public, max-age=0, s-maxage=20, stale-while-revalidate=60'
            : 'no-store, no-cache, must-revalidate',
      },
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'تعذر تحميل كتالوج المتجر' },
      { status: 500 }
    );
  }
}

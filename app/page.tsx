import type { Metadata } from 'next';
import PhiSite from './site/PhiSite';
import { getPublishedSiteContent } from '@/lib/public-site-content';
import { getStoreCatalogShowcase } from '@/lib/store-catalog-server';

// الموقع العام يقرأ فقط النسخة «المنشورة» من إدارة الموقع (دالة عامة)، ولا يلمس بيانات النظام الداخلية.
export const revalidate = 60;

export async function generateMetadata(): Promise<Metadata> {
  const c = await getPublishedSiteContent();
  return {
    title: c.seo?.title || 'فاي تك | مقاولات عامة وتشطيبات فاخرة',
    description:
      c.seo?.description ||
      'فاي تك للمقاولات العامة والتشطيبات الفاخرة: إنشاءات وعظم، تشطيبات معمارية، وكهروميكانيك وتكييف مخفي بإشراف هندسي متكامل.',
  };
}

export default async function HomePage() {
  const content = await getPublishedSiteContent();
  const showcase = await getStoreCatalogShowcase(36, content.products);
  return (
    <PhiSite
      content={content}
      catalogProducts={showcase.items}
      catalogTotalCount={showcase.totalCatalog}
    />
  );
}

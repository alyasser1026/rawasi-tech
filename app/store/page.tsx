import type { Metadata } from 'next';
import StoreClient from '../site/StoreClient';
import { getPublishedSiteContent } from '@/lib/public-site-content';
import { queryStoreCatalog } from '@/lib/store-catalog-server';

export const revalidate = 60;

export const metadata: Metadata = {
  title: 'متجر المنتجات والأنظمة الذكية | فاي تك للمقاولات والتشطيبات',
  description:
    'متجر فاي تك لتوريد وتركيب أدوات الكهرباء والسباكة والدهانات والسيراميك والرخام والديكورات والتكييف ومواد البناء وأجهزة السمارت هوم والتيار الخفيف بأقل سعر موثق.',
};

export default async function StorePage() {
  const content = await getPublishedSiteContent();
  const initialCatalog = await queryStoreCatalog(
    { page: 1, pageSize: 24, sort: 'featured' },
    content.products
  );
  return <StoreClient content={content} initialCatalog={initialCatalog} />;
}

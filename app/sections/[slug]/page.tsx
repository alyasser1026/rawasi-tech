import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import SectionDetailClient from '../../site/SectionDetailClient';
import { getPublishedSiteContent } from '@/lib/public-site-content';
import { getPortalSectionMeta, resolveCanonicalSectionSlug, VALID_SECTION_SLUGS, type SectionSlug } from '../../site/section-defs';
import { getStoreCatalogShowcase } from '@/lib/store-catalog-server';

export const revalidate = 60;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  if (!VALID_SECTION_SLUGS.has(slug)) {
    return { title: 'القسم غير موجود | فاي تك' };
  }
  const meta = getPortalSectionMeta(slug as SectionSlug);
  return {
    title: `${meta.title} | فاي تك للمقاولات والتشطيبات`,
    description: meta.guideHint,
  };
}

export default async function SectionPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  if (!VALID_SECTION_SLUGS.has(slug)) {
    notFound();
  }
  const content = await getPublishedSiteContent();
  const isMaterials = resolveCanonicalSectionSlug(slug as SectionSlug) === 'materials';
  const showcase = isMaterials ? await getStoreCatalogShowcase(48, content.products) : null;
  return (
    <SectionDetailClient
      slug={slug as SectionSlug}
      content={content}
      catalogProducts={showcase?.items}
      catalogSmartProducts={showcase?.smartItems}
      catalogTotalCount={showcase?.totalCatalog}
    />
  );
}

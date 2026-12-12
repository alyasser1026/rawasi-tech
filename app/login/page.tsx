import type { Metadata } from 'next';
import PhiSite from '../site/PhiSite';
import { getPublishedSiteContent } from '@/lib/public-site-content';

export const revalidate = 300;

export async function generateMetadata(): Promise<Metadata> {
  const c = await getPublishedSiteContent();
  return {
    title: `تسجيل الدخول | ${c.seo?.title || 'فاي تك للمقاولات العامة والتشطيبات'}`,
    description:
      c.seo?.description ||
      'بوابة تسجيل الدخول الموحدة لمنظومة فاي تك لإدارة المشاريع والمقاولات.',
  };
}

export default async function LoginPage() {
  const content = await getPublishedSiteContent();
  return <PhiSite content={content} initialLoginOpen={true} />;
}

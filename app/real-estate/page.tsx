import type { Metadata } from 'next';
import RealEstateClient from '../site/RealEstateClient';
import { getPublishedSiteContent } from '@/lib/public-site-content';

export const revalidate = 60;

export const metadata: Metadata = {
  title: 'عروض العقارات والوحدات السكنية والتجارية | فاي تك',
  description:
    'استعرض أحدث عروض الشقق السكنية والدوبلكس والوحدات التجارية من فاي تك للمقاولات العامة والتشطيبات الفاخرة مع أنظمة سداد مرنة.',
};

export default async function RealEstatePage() {
  const content = await getPublishedSiteContent();
  return <RealEstateClient content={content} />;
}

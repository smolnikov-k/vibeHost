import type { Metadata } from 'next';
import GalleryClient from './GalleryClient';

export const metadata: Metadata = {
  title: 'Галерея сайтов — VibeHosting',
  description: 'Реальные сайты, опубликованные на VibeHosting. Лендинги, портфолио, конструкторские проекты, AI-эксперименты.',
  alternates: { canonical: 'https://hostingvibe.ru/gallery' },
  openGraph: {
    title: 'Галерея сайтов — VibeHosting',
    description: 'Реальные сайты, опубликованные на VibeHosting.',
    url: 'https://hostingvibe.ru/gallery',
    type: 'website',
  },
};

export const revalidate = 600;

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://hostingvibe.ru/api';

async function getInitialData() {
  try {
    const [listRes, tagsRes] = await Promise.all([
      fetch(`${API_URL}/gallery?page=1&limit=24&sort=newest`, { next: { revalidate: 600 } }),
      fetch(`${API_URL}/gallery/tags`, { next: { revalidate: 600 } }).catch(() => null),
    ]);
    if (!listRes?.ok) return { projects: [], tags: [], total: 0, totalPages: 1 };
    const data = await listRes.json();
    const tags = tagsRes && tagsRes.ok ? await tagsRes.json() : (data.tags || []);
    return {
      projects: data.projects || [],
      tags: Array.isArray(tags) ? tags : [],
      total: data.pagination?.total ?? data.projects?.length ?? 0,
      totalPages: data.pagination?.totalPages ?? 1,
    };
  } catch {
    return { projects: [], tags: [], total: 0, totalPages: 1 };
  }
}

export default async function GalleryPage() {
  const initial = await getInitialData();
  const itemListLd = {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    itemListElement: initial.projects.slice(0, 24).map((p: { slug: string; title?: string }, i: number) => ({
      '@type': 'ListItem',
      position: i + 1,
      url: `https://${p.slug}.hostingvibe.ru`,
      name: p.title || p.slug,
    })),
  };
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(itemListLd) }}
      />
      <GalleryClient initial={initial} />
    </>
  );
}

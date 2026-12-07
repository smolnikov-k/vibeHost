import type { Metadata } from 'next';
import BlogClient from './BlogClient';
import type { BlogListResponse, BlogTag } from '@/lib/api';

export const metadata: Metadata = {
  title: 'Блог VibeHosting — как создавать и публиковать сайты',
  description: 'Гайды по веб-разработке, хостингу, конструкторам сайтов, публикации статичных сайтов и кастомным доменам. Без воды.',
  alternates: { canonical: 'https://hostingvibe.ru/blog' },
  openGraph: {
    title: 'Блог VibeHosting',
    description: 'Гайды по веб-разработке и публикации сайтов.',
    url: 'https://hostingvibe.ru/blog',
    type: 'website',
  },
};

export const revalidate = 600;

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://hostingvibe.ru/api';
const BASE = 'https://hostingvibe.ru';

async function getInitialData(): Promise<{
  articles: BlogListResponse['articles'];
  tags: BlogTag[];
  total: number;
  totalPages: number;
}> {
  try {
    const [listRes, tagsRes] = await Promise.all([
      fetch(`${API_URL}/blog?page=1&limit=12`, { next: { revalidate: 600 } }),
      fetch(`${API_URL}/blog/tags`, { next: { revalidate: 600 } }).catch(() => null),
    ]);
    if (!listRes?.ok) return { articles: [], tags: [], total: 0, totalPages: 1 };
    const data = await listRes.json();
    const tags = tagsRes && tagsRes.ok ? await tagsRes.json() : (data.tags || []);
    return {
      articles: data.articles || [],
      tags: Array.isArray(tags) ? tags : [],
      total: data.pagination?.total ?? data.articles?.length ?? 0,
      totalPages: data.pagination?.totalPages ?? 1,
    };
  } catch {
    return { articles: [], tags: [], total: 0, totalPages: 1 };
  }
}

export default async function BlogPage() {
  const initial = await getInitialData();

  // ItemList JSON-LD для краулеров (Google и Yandex понимают)
  const itemListLd = {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    itemListElement: initial.articles.map((a, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      url: `${BASE}/blog/${a.slug}`,
      name: a.title,
    })),
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(itemListLd) }}
      />
      <BlogClient initial={initial} />
    </>
  );
}

import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ArticleContent } from './ArticleContent';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://hostingvibe.ru/api';

interface BlogArticle {
  id: string;
  slug: string;
  title: string;
  excerpt: string | null;
  content: string | null;
  coverImage: string | null;
  author: { displayName: string | null };
  status: string;
  publishedAt: string | null;
  viewCount: number;
  readTime: number;
  metaTitle: string | null;
  metaDesc: string | null;
  ogImage: string | null;
  tags: string[];
  createdAt: string;
}

async function getArticle(slug: string): Promise<BlogArticle | null> {
  try {
    const res = await fetch(`${API_URL}/blog/${encodeURIComponent(slug)}`, {
      next: { revalidate: 60 },
    });
    if (!res.ok) return null;
    return res.json();
  } catch {
    return null;
  }
}

export async function generateMetadata(
  { params }: { params: Promise<{ slug: string }> }
): Promise<Metadata> {
  const { slug } = await params;
  const article = await getArticle(slug);
  if (!article) return { title: 'Статья не найдена' };

  return {
    title: article.metaTitle || article.title,
    description: article.metaDesc || article.excerpt || undefined,
    alternates: { canonical: `/blog/${article.slug}` },
    openGraph: {
      title: article.metaTitle || article.title,
      description: article.metaDesc || article.excerpt || undefined,
      type: 'article',
      url: `https://hostingvibe.ru/blog/${article.slug}`,
      images: article.ogImage || article.coverImage ? [{ url: (article.ogImage || article.coverImage)! }] : undefined,
      publishedTime: article.publishedAt || undefined,
      authors: article.author.displayName ? [article.author.displayName] : undefined,
      tags: article.tags,
    },
  };
}

export default async function BlogArticlePage(
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const article = await getArticle(slug);
  if (!article) notFound();

  const articleUrl = `https://hostingvibe.ru/blog/${article.slug}`;
  const articleLd = {
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    mainEntityOfPage: { '@type': 'WebPage', '@id': articleUrl },
    headline: article.title,
    description: article.excerpt || article.metaDesc || article.title,
    image: article.coverImage || article.ogImage || undefined,
    datePublished: article.publishedAt || article.createdAt,
    dateModified: article.publishedAt || article.createdAt,
    author: {
      '@type': 'Person',
      name: article.author?.displayName || 'VibeHosting',
    },
    publisher: {
      '@type': 'Organization',
      name: 'VibeHosting',
      url: 'https://hostingvibe.ru',
      logo: { '@type': 'ImageObject', url: 'https://hostingvibe.ru/logo.png' },
    },
    keywords: (article.tags || []).join(', '),
  };
  const breadcrumbLd = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'VibeHosting', item: 'https://hostingvibe.ru/' },
      { '@type': 'ListItem', position: 2, name: 'Блог', item: 'https://hostingvibe.ru/blog' },
      { '@type': 'ListItem', position: 3, name: article.title, item: articleUrl },
    ],
  };

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(articleLd) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbLd) }} />
      <ArticleContent article={article} />
    </>
  );
}

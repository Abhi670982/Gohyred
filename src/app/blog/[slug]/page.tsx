import { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getBlogPost, BLOG_POSTS, DELHI_STARTUP_MAP_FAQS } from '@/lib/blog-data';
import BlogClient from '../blog-client';

interface BlogSlugPageProps {
  params: Promise<{ slug: string }>;
}

const SITE_URL = 'https://www.gohyred.com';

export async function generateMetadata({ params }: BlogSlugPageProps): Promise<Metadata> {
  const { slug } = await params;
  const post = getBlogPost(slug);
  if (!post) {
    return {
      title: 'Post Not Found | Gohyred Blog',
    };
  }

  const publishedTimeIso = new Date(post.date).toISOString();

  return {
    title: `${post.metaTitle} | Gohyred`,
    description: post.metaDescription,
    alternates: {
      canonical: `/blog/${post.slug}`,
    },
    openGraph: {
      title: `${post.metaTitle} | Gohyred`,
      description: post.metaDescription,
      url: `${SITE_URL}/blog/${post.slug}`,
      siteName: 'Gohyred',
      type: 'article',
      publishedTime: publishedTimeIso,
      authors: [post.author.name],
      images: [
        {
          url: '/gohyred-icon.png',
          width: 512,
          height: 512,
          alt: `${post.title} — Gohyred`,
        },
      ],
    },
    twitter: {
      card: 'summary',
      site: '@Gohyred',
      title: `${post.metaTitle} | Gohyred`,
      description: post.metaDescription,
      images: ['/gohyred-icon.png'],
    },
  };
}

export async function generateStaticParams() {
  return BLOG_POSTS.map((post) => ({
    slug: post.slug,
  }));
}

export default async function BlogSlugPage({ params }: BlogSlugPageProps) {
  const { slug } = await params;
  const post = getBlogPost(slug);

  if (!post) {
    notFound();
  }

  const isRadarPost = post.slug === 'delhi-startup-map';
  const canonicalUrl = `${SITE_URL}/blog/${post.slug}`;
  const publishedTimeIso = new Date(post.date).toISOString();

  // Structured data: BlogPosting for every article; FAQPage only for the post
  // that actually renders a visible FAQ section (matches on-page content).
  const jsonLd: Record<string, unknown>[] = [
    {
      '@context': 'https://schema.org',
      '@type': 'BlogPosting',
      '@id': `${canonicalUrl}#article`,
      headline: post.title,
      description: post.metaDescription,
      url: canonicalUrl,
      mainEntityOfPage: { '@type': 'WebPage', '@id': canonicalUrl },
      inLanguage: 'en',
      image: [`${SITE_URL}/gohyred-icon.png`],
      datePublished: publishedTimeIso,
      dateModified: publishedTimeIso,
      author: {
        '@type': 'Organization',
        name: post.author.name,
        url: SITE_URL,
      },
      publisher: {
        '@type': 'Organization',
        name: 'Gohyred',
        url: SITE_URL,
        logo: {
          '@type': 'ImageObject',
          url: `${SITE_URL}/gohyred-icon.png`,
          width: 512,
          height: 512,
        },
      },
    },
  ];

  if (isRadarPost) {
    jsonLd.push({
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      '@id': `${canonicalUrl}#faq`,
      mainEntity: DELHI_STARTUP_MAP_FAQS.map((faq) => ({
        '@type': 'Question',
        name: faq.question,
        acceptedAnswer: {
          '@type': 'Answer',
          text: faq.answer,
        },
      })),
    });
  }

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c'),
        }}
      />
      <BlogClient initialPostId={post.id} />
    </>
  );
}

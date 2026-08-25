import { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getBlogPost, BLOG_POSTS } from '@/lib/blog-data';
import BlogClient from '../blog-client';

interface BlogSlugPageProps {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: BlogSlugPageProps): Promise<Metadata> {
  const { slug } = await params;
  const post = getBlogPost(slug);
  if (!post) {
    return {
      title: 'Post Not Found | Gohyred Blog',
    };
  }

  return {
    title: `${post.metaTitle} | Gohyred`,
    description: post.metaDescription,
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

  return <BlogClient initialPostId={post.id} />;
}

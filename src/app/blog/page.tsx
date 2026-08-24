import { Metadata } from 'next';
import BlogClient from './blog-client';

export const metadata: Metadata = {
  title: 'Blog | Gohyred',
  description: 'Gohyred Blog: Career Insights, resume optimization guides, and AI strategies for modern job seekers.',
};

export default function BlogPage() {
  return <BlogClient />;
}

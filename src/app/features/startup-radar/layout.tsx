import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Startup Radar – Explore Fast-Growing Tech Startups & Regional Hubs | Gohyred',
  description:
    'Discover fast-growing startups, explore regional tech corridors across Delhi NCR, filter by funding stage and sector, and apply directly to hiring companies.',
  keywords: [
    'startup radar',
    'delhi ncr startups',
    'startups hiring in gurugram',
    'noida tech companies',
    'delhi startup map',
    'startup jobs india',
    'venture-backed startups',
  ],
  alternates: {
    canonical: '/features/startup-radar',
  },
  openGraph: {
    title: 'Startup Radar – Explore Fast-Growing Tech Startups | Gohyred',
    description:
      'Interactive geospatial directory and map of fast-growing startups, funding stages, and direct hiring opportunities.',
    url: 'https://www.gohyred.com/features/startup-radar',
  },
};

export default function StartupRadarFeatureLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}

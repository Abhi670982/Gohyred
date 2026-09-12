import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Delhi NCR Startup Radar & Map | Discover Fast-Growing Startups – Gohyred',
  description:
    'Explore fast-growing tech startups across Delhi NCR on an interactive map. Track funding stages, tech hubs across Gurgaon, Noida & Delhi, hiring signals, and live job openings.',
  keywords: [
    'Delhi NCR Startup Radar',
    'Delhi NCR Startup Map',
    'Startup Radar',
    'Startup Map',
    'Startups in Delhi NCR',
    'Gurgaon tech startups',
    'Noida startups hiring',
    'Delhi NCR tech companies',
    'Indian startups hiring',
    'Gohyred Startup Radar',
  ],
  alternates: {
    canonical: 'https://www.gohyred.com/startup-radar',
  },
  openGraph: {
    title: 'Delhi NCR Startup Radar & Map | Discover Fast-Growing Startups – Gohyred',
    description:
      'Explore fast-growing tech startups across Delhi NCR on an interactive map. Track funding stages, tech hubs across Gurgaon, Noida & Delhi, and live job openings.',
    url: 'https://www.gohyred.com/startup-radar',
    siteName: 'Gohyred',
    type: 'website',
    images: [
      {
        url: '/gohyred-icon.png',
        width: 512,
        height: 512,
        alt: 'Delhi NCR Startup Radar & Map – Gohyred',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Delhi NCR Startup Radar & Map | Gohyred',
    description:
      'Explore fast-growing startups across Delhi, Gurgaon, and Noida on an interactive map. Track funding and live hiring on Gohyred.',
    images: ['/gohyred-icon.png'],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      'max-video-preview': -1,
      'max-image-preview': 'large',
      'max-snippet': -1,
    },
  },
};

const startupRadarJsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'WebApplication',
      '@id': 'https://www.gohyred.com/startup-radar#webapp',
      url: 'https://www.gohyred.com/startup-radar',
      name: 'Delhi NCR Startup Radar & Map',
      applicationCategory: 'BusinessApplication',
      operatingSystem: 'All',
      description:
        'Interactive geospatial intelligence and directory platform mapping fast-growing startups, funding stages, tech hubs, and direct job opportunities in Delhi NCR.',
      browserRequirements: 'Requires JavaScript. Requires HTML5.',
      provider: {
        '@type': 'Organization',
        name: 'Gohyred',
        url: 'https://www.gohyred.com',
        logo: 'https://www.gohyred.com/gohyred-icon.png',
      },
    },
    {
      '@type': 'BreadcrumbList',
      '@id': 'https://www.gohyred.com/startup-radar#breadcrumb',
      itemListElement: [
        {
          '@type': 'ListItem',
          position: 1,
          name: 'Home',
          item: 'https://www.gohyred.com',
        },
        {
          '@type': 'ListItem',
          position: 2,
          name: 'Delhi NCR Startup Radar & Map',
          item: 'https://www.gohyred.com/startup-radar',
        },
      ],
    },
  ],
};

export default function StartupRadarLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(startupRadarJsonLd) }}
      />
      {children}
    </>
  );
}

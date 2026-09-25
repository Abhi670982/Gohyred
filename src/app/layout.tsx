import { ClerkProvider } from '@clerk/nextjs';
import { GoogleAnalytics } from '@next/third-parties/google'
import type { Metadata, Viewport } from 'next';
import { Inter, Plus_Jakarta_Sans } from 'next/font/google';
import './globals.css';
import dynamic from 'next/dynamic';
import { ThemeProvider } from '@/components/theme-provider';
import { TooltipProvider } from '@/components/ui/tooltip';
import LayoutWrapper from '@/components/layout-wrapper';
import { Toaster } from 'sonner';

const GlobalParticles = dynamic(() => import('@/components/global-particles'));

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-inter',
  display: 'swap',
  preload: false,
});

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  variable: '--font-jakarta',
  display: 'swap',
  preload: false,
});

const websiteAndOrgJsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'WebSite',
      '@id': 'https://www.gohyred.com/#website',
      url: 'https://www.gohyred.com',
      name: 'Gohyred',
      description:
        'Gohyred is an AI-powered job aggregation platform that helps you find your next career opportunity by searching job openings from across the web.',
    },
    {
      '@type': 'Organization',
      '@id': 'https://www.gohyred.com/#organization',
      name: 'Gohyred',
      url: 'https://www.gohyred.com',
      logo: {
        '@type': 'ImageObject',
        url: 'https://www.gohyred.com/gohyred-icon.png',
        width: 512,
        height: 512,
      },
      sameAs: [
        'https://x.com/Gohyred',
        'https://www.linkedin.com/company/gohyred',
        'https://www.instagram.com/gohyred/',
      ],
    },
  ],
};

export const metadata: Metadata = {
  metadataBase: new URL('https://www.gohyred.com'),
  title: 'Gohyred – One Search. Every Opportunity.',
  description:
    'Gohyred is an AI-powered job aggregation and startup discovery platform. Explore thousands of job openings and discover fast-growing startups on the interactive Startup Radar map.',
  keywords: ['jobs', 'AI job search', 'job aggregator', 'career', 'employment', 'remote jobs', 'startup radar', 'startups hiring in delhi ncr', 'startup ecosystem map', 'indian startups hiring'],
  alternates: {
    canonical: '/',
  },
  openGraph: {
    title: 'Gohyred – One Search. Every Opportunity.',
    description:
      'Gohyred is an AI-powered job aggregation platform that helps you find your next career opportunity by searching job openings from across the web.',
    url: 'https://www.gohyred.com',
    siteName: 'Gohyred',
    type: 'website',
    images: [
      {
        url: '/gohyred-icon.png',
        width: 512,
        height: 512,
        alt: 'Gohyred',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    site: '@Gohyred',
    creator: '@Gohyred',
    title: 'Gohyred – One Search. Every Opportunity.',
    description:
      'Gohyred is an AI-powered job aggregation platform that helps you find your next career opportunity by searching job openings from across the web.',
  },
  icons: {
    icon: [
      { url: '/gohyred-icon.png', sizes: '512x512', type: 'image/png' },
      { url: '/favicon.png', sizes: '512x512', type: 'image/png' },
    ],
    shortcut: '/gohyred-icon.png',
    apple: [
      { url: '/apple-touch-icon.png', sizes: '512x512', type: 'image/png' },
    ],
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
  userScalable: true,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-scroll-behavior="smooth" suppressHydrationWarning>
      <head suppressHydrationWarning>
        {/* Google favicon API is lazy-loaded so only dns-prefetch needed. */}
        <link rel="dns-prefetch" href="https://www.google.com" />
        {/* Google AdSense publisher script — native <script> in <head> is required
            for crawler verification. next/script with beforeInteractive in the App Router
            only emits a preload link + __next_s queue entry, NOT an actual <script src>
            in the initial HTML. Google's AdSense crawler cannot execute JS, so it must
            see the real <script> tag in the server-rendered HTML. */}
        <script
          id="google-adsense"
          async
          src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-9271137770748399"
          crossOrigin="anonymous"
          suppressHydrationWarning
        />
      </head>
      <body className={`${inter.variable} ${plusJakarta.variable} font-sans antialiased overflow-x-hidden`} suppressHydrationWarning>
        {/* Schema.org WebSite & Organization structured data — placed in <body> to prevent third-party AdSense head script injections from conflicting with React hydration */}
        <script
          id="schema-org-structured-data"
          type="application/ld+json"
          suppressHydrationWarning
          dangerouslySetInnerHTML={{
            __html: JSON.stringify(websiteAndOrgJsonLd).replace(/</g, '\\u003c'),
          }}
        />
        {/* Global Dark Mode Background */}
        <div className="fixed inset-0 z-[-50] pointer-events-none hidden dark:block" style={{
          backgroundColor: '#000000'
        }} />
        <GlobalParticles />

        <ClerkProvider>
          <ThemeProvider
            attribute="class"
            defaultTheme="light"
            enableSystem={false}
            disableTransitionOnChange
          >
            <TooltipProvider delayDuration={0}>
              <LayoutWrapper>
                {children}
              </LayoutWrapper>
            </TooltipProvider>
          </ThemeProvider>
          <Toaster position="bottom-right" richColors className="max-lg:mb-20" />
        </ClerkProvider>
        <GoogleAnalytics gaId="G-06453CV8BB" />
      </body>
    </html>
  );
}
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
const AnnouncementBanner = dynamic(() => import('@/components/announcement-banner'));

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

export const metadata: Metadata = {
  title: 'Gohyred – One Search. Every Opportunity.',
  description: 'AI-powered job aggregation platform that finds your perfect role by parsing your resume and searching unified job openings.',
  keywords: ['jobs', 'AI job search', 'job aggregator', 'career', 'employment', 'remote jobs'],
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
      <head>
        {/* Google favicon API is lazy-loaded so only dns-prefetch needed. */}
        <link rel="dns-prefetch" href="https://www.google.com" />
      </head>
      <body className={`${inter.variable} ${plusJakarta.variable} font-sans antialiased overflow-x-hidden`} suppressHydrationWarning>
        {/* Global Dark Mode Background */}
        <div className="fixed inset-0 z-[-50] pointer-events-none hidden dark:block" style={{
          backgroundColor: '#000000'
        }} />
        <GlobalParticles />

        <ClerkProvider>
          <ThemeProvider
            attribute="class"
            defaultTheme="dark"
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
          <AnnouncementBanner />
        </ClerkProvider>
        <GoogleAnalytics gaId="G-06453CV8BB" />
      </body>
    </html>
  );
}
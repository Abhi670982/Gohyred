'use client';

import { usePathname } from 'next/navigation';
import { useUser } from '@clerk/nextjs';
import dynamic from 'next/dynamic';
import Navbar from '@/components/navbar';
import { useEffect } from 'react';
import { trackGAEvent } from '@/lib/analytics';
import { cn } from '@/lib/utils';

const Sidebar = dynamic(() => import('@/components/sidebar'), { ssr: false });
const MobileBottomNav = dynamic(() => import('@/components/mobile-nav'), { ssr: false });
const Footer = dynamic(() => import('@/components/footer'), { ssr: true });

export default function LayoutWrapper({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { isSignedIn, isLoaded } = useUser();

  useEffect(() => {
    if (isLoaded && isSignedIn) {
      const action = sessionStorage.getItem('auth_action');
      const method = sessionStorage.getItem('auth_method') || 'email';
      if (action === 'login' || action === 'sign_up') {
        trackGAEvent(action, { method });
        sessionStorage.removeItem('auth_action');
        sessionStorage.removeItem('auth_method');
      }
    }
  }, [isLoaded, isSignedIn]);

  // Check if current route is a landing/auth page (no sidebar/navbar wrapper)
  // /sso-callback is a transient Clerk redirect page — exclude it from the shell wrapper.
  // /j/* is the short shared-job URL — treated the same as /shared-job/* (public, no sidebar).
  const isPortalRoute = !['/sign-in', '/sign-up', '/onboarding', '/auth', '/sso-callback', '/test-upload', '/', '/admin', '/pricing'].some(
    (path) => pathname === path || (path !== '/' && pathname.startsWith(path + '/'))
  );

  // Check if current route is a public content page (about, blog, legal, contact, company, shared-job, short /j URLs)
  // These should render a normal navbar without the dashboard sidebar, even if logged in.
  const isPublicContentRoute = ['/about', '/features', '/blog', '/privacy-policy', '/terms-of-service', '/cookie-policy', '/gdpr-compliance', '/refund-policy', '/contact', '/company', '/shared-job', '/j'].some(
    (path) => pathname === path || pathname.startsWith(path + '/')
  );

  if (!isPortalRoute) {
    return <>{children}</>;
  }

  // ── PREVENT CLERK AUTH LAYOUT FLICKER / CLS ──────────────────────────────
  // If authentication state is still loading (!isLoaded) OR user is NOT signed in,
  // OR if this is a public content route, render the stable public standalone shell.
  // This eliminates layout flipping where an unauthenticated visitor temporarily
  // flashes the dashboard sidebar before Clerk initializes.
  if (!isLoaded || !isSignedIn || isPublicContentRoute) {
    return (
      <div className="flex flex-col min-h-screen bg-background">
        <Navbar />
        <main className={`flex-1 w-full ${isPublicContentRoute ? '' : 'max-w-7xl mx-auto px-4 sm:px-6 py-6'}`}>
          {children}
        </main>
        <Footer />
      </div>
    );
  }

  // Authenticated Dashboard Layout (only rendered once auth is confirmed loaded and signed in)
  // Check if current route is startup radar map (NOT company profile pages)
  const isStartupRadarMap = pathname === '/startup-radar';

  return (
    <div className="flex h-screen w-full overflow-hidden bg-background">
      <Sidebar />
      <div className="flex-1 flex flex-col min-w-0 h-screen relative">
        <Navbar hideLogoOnDesktop={true} />
        <main className={cn("flex-1 flex flex-col min-h-0 pb-16 lg:pb-0", isStartupRadarMap ? "overflow-hidden" : "overflow-y-auto")}>
          {children}
        </main>
        <MobileBottomNav />
      </div>
    </div>
  );
}

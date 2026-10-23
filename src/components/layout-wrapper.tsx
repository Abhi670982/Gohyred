'use client';

import { usePathname } from 'next/navigation';
import { useUser } from '@clerk/nextjs';
import dynamic from 'next/dynamic';
import Navbar from '@/components/navbar';
import { useEffect } from 'react';
import { trackGAEvent } from '@/lib/analytics';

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
  // /admin-console/* is the admin dashboard; /admin-mfa/* is the admin MFA challenge —
  // both render their own standalone shell (no user sidebar/navbar/footer).
  // /services is the standalone Gohyred Services page — own header/footer,
  // direct-visit only (never linked from the site navigation).
  const isPortalRoute = !['/sign-in', '/sign-up', '/onboarding', '/auth', '/sso-callback', '/test-upload', '/', '/admin-console', '/admin-mfa', '/pricing', '/services', '/govt-jobs/preview'].some(
    (path) => pathname === path || (path !== '/' && pathname.startsWith(path + '/'))
  );

  // Check if current route is startup radar map (NOT company profile pages)
  const isStartupRadarMap = pathname === '/startup-radar';

  // Check if current route is a public content page (about, blog, legal, contact, company, shared-job, short /j URLs, startup detail)
  // These should render a normal navbar without the dashboard sidebar, even if logged in.
  const normalizedPath = pathname.endsWith('/') && pathname.length > 1 ? pathname.slice(0, -1) : pathname;

  const isPublicContentRoute =
    normalizedPath.startsWith('/startup-radar/') ||
    ['/govt-jobs', '/admin-gov', '/about', '/features', '/blog', '/privacy-policy', '/terms-of-service', '/cookie-policy', '/gdpr-compliance', '/refund-policy', '/contact', '/company', '/shared-job', '/j'].some(
      (path) => normalizedPath === path || normalizedPath.startsWith(path + '/')
    );

  if (!isPortalRoute) {
    return <>{children}</>;
  }

  // ── STARTUP RADAR FULL-SCREEN MAP LAYOUT ─────────────────────────────────
  // Startup Radar requires a strict full-height, overflow-hidden viewport so that
  // the Leaflet map container does not stretch to the height of the entire startup list (~32,000px).
  if (isStartupRadarMap) {
    if (isSignedIn && isLoaded) {
      return (
        <div className="flex h-screen w-full overflow-hidden bg-background">
          <Sidebar />
          <div className="flex-1 flex flex-col min-w-0 h-screen relative">
            <Navbar hideLogoOnDesktop={true} />
            <main className="flex-1 flex flex-col min-h-0 pb-[calc(4rem+env(safe-area-inset-bottom,0px))] lg:pb-0 overflow-hidden">
              {children}
            </main>
            <MobileBottomNav />
          </div>
        </div>
      );
    }

    // Public / Non-logged in visitors on Startup Radar map:
    return (
      <div className="flex flex-col h-screen w-full overflow-hidden bg-background">
        <Navbar />
        <main className="flex-1 flex flex-col min-h-0 w-full overflow-hidden">
          {children}
        </main>
      </div>
    );
  }

  // ── PREVENT CLERK AUTH LAYOUT FLICKER / CLS ──────────────────────────────
  // If authentication state is still loading (!isLoaded) OR this is a public
  // content route, render the stable public standalone shell. This eliminates
  // layout flipping where an unauthenticated visitor temporarily flashes the
  // dashboard sidebar before Clerk initializes.
  if (!isLoaded || isPublicContentRoute) {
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

  // ── ANONYMOUS APP SHELL ──────────────────────────────────────────────────
  // Signed-out visitors on app routes (jobs, dashboard, resume, saved, etc.)
  // still get the polished app shell — the Sidebar renders a compact account
  // icon + Sign In slot, and protected destinations stay gated by the existing
  // Clerk flow.
  if (!isSignedIn) {
    return (
      <div className="flex h-screen w-full overflow-hidden bg-background">
        <Sidebar />
        <div className="flex-1 flex flex-col min-w-0 h-screen relative">
          <Navbar hideLogoOnDesktop={true} />
          <main className="flex-1 flex flex-col min-h-0 pb-[calc(4rem+env(safe-area-inset-bottom,0px))] lg:pb-0 overflow-y-auto">
            {children}
          </main>
          <MobileBottomNav />
        </div>
      </div>
    );
  }

  // Authenticated Dashboard Layout (only rendered once auth is confirmed loaded and signed in)
  return (
    <div className="flex h-screen w-full overflow-hidden bg-background">
      <Sidebar />
      <div className="flex-1 flex flex-col min-w-0 h-screen relative">
        <Navbar hideLogoOnDesktop={true} />
        <main className="flex-1 flex flex-col min-h-0 pb-[calc(4rem+env(safe-area-inset-bottom,0px))] lg:pb-0 overflow-y-auto">
          {children}
        </main>
        <MobileBottomNav />
      </div>
    </div>
  );
}

'use client';

import { usePathname } from 'next/navigation';
import { GoogleAnalytics } from '@next/third-parties/google';

export default function ConditionalGoogleAnalytics() {
  const pathname = usePathname();
  
  // Do not load Google Analytics on admin routes
  const isAdminRoute = pathname?.startsWith('/admin-console') || pathname?.startsWith('/admin-mfa') || pathname?.startsWith('/api/admin');
  
  if (isAdminRoute) {
    return null;
  }

  return <GoogleAnalytics gaId="G-06453CV8BB" />;
}

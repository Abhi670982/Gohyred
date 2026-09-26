import type { MetadataRoute } from 'next';

export default function robots(): MetadataRoute.Robots {
  const baseUrl = 'https://www.gohyred.com';

  return {
    rules: [
      {
        userAgent: '*',
        allow: '/',
        disallow: [
          '/admin-console/',
          '/admin-mfa/',
          '/admin/',
          '/api/',
          '/dashboard/',
          '/settings/',
          '/onboarding/',
          '/saved-jobs/',
          '/applications/',
          '/sso-callback/',
          '/test-upload/',
        ],
      },
    ],
    sitemap: `${baseUrl}/sitemap.xml`,
  };
}

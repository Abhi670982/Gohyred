import type { MetadataRoute } from "next";
import { prisma } from "@/lib/prisma";

// EGRESS GUARD (2026-09-29 storage/egress audit, finding H-2.2):
// Without this, every bot hit regenerated the sitemap and re-ran BOTH database
// queries below — 242 executions in the 91-day pg_stat_statements window,
// 242,000 `jobs` rows + 121,000 `startups` rows returned, 157 s of DB time.
// Sitemap content changes at most once per crawl cycle, so an hourly
// incremental regeneration is more than sufficient. If the DB is unreachable
// the route already falls back to the static route list (see catch block).
export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = "https://www.gohyred.com";

  // Static public pages
  const staticRoutes: MetadataRoute.Sitemap = [
    { url: `${baseUrl}`, lastModified: new Date(), changeFrequency: "daily", priority: 1.0 },
    { url: `${baseUrl}/about`, lastModified: new Date(), changeFrequency: "weekly", priority: 0.8 },
    { url: `${baseUrl}/company`, lastModified: new Date(), changeFrequency: "weekly", priority: 0.8 },
    { url: `${baseUrl}/contact`, lastModified: new Date(), changeFrequency: "monthly", priority: 0.7 },
    { url: `${baseUrl}/blog`, lastModified: new Date(), changeFrequency: "weekly", priority: 0.8 },
    { url: `${baseUrl}/blog/free-vs-pro-pricing-guide`, lastModified: new Date(), changeFrequency: "weekly", priority: 0.8 },
    { url: `${baseUrl}/blog/one-search-every-opportunity`, lastModified: new Date(), changeFrequency: "weekly", priority: 0.8 },
    { url: `${baseUrl}/blog/gohyred-vs-linkedin-naukri-indeed-internshala`, lastModified: new Date(), changeFrequency: "weekly", priority: 0.8 },
    { url: `${baseUrl}/blog/delhi-startup-map`, lastModified: new Date(), changeFrequency: "weekly", priority: 0.8 },
    { url: `${baseUrl}/startup-radar`, lastModified: new Date(), changeFrequency: "daily", priority: 0.9 },
    { url: `${baseUrl}/pricing`, lastModified: new Date(), changeFrequency: "weekly", priority: 0.8 },
    { url: `${baseUrl}/jobs`, lastModified: new Date(), changeFrequency: "daily", priority: 0.9 },
    { url: `${baseUrl}/features/startup-radar`, lastModified: new Date(), changeFrequency: "weekly", priority: 0.8 },
    { url: `${baseUrl}/features/dashboard-analytics`, lastModified: new Date(), changeFrequency: "weekly", priority: 0.8 },
    { url: `${baseUrl}/features/ai-resume-optimization`, lastModified: new Date(), changeFrequency: "weekly", priority: 0.8 },
    { url: `${baseUrl}/privacy-policy`, lastModified: new Date(), changeFrequency: "monthly", priority: 0.5 },
    { url: `${baseUrl}/terms-of-service`, lastModified: new Date(), changeFrequency: "monthly", priority: 0.5 },
    { url: `${baseUrl}/cookie-policy`, lastModified: new Date(), changeFrequency: "monthly", priority: 0.5 },
    { url: `${baseUrl}/refund-policy`, lastModified: new Date(), changeFrequency: "monthly", priority: 0.5 },
    { url: `${baseUrl}/gdpr-compliance`, lastModified: new Date(), changeFrequency: "monthly", priority: 0.5 },
  ];

  try {
    // Safely query the database for the recent active job listings (limit to 1000 to keep it performant)
    const activeJobs = await prisma.job.findMany({
      where: { isActive: true },
      select: { id: true, updatedAt: true },
      orderBy: { updatedAt: "desc" },
      take: 1000,
    });

    const dynamicRoutes: MetadataRoute.Sitemap = activeJobs.map((job) => ({
      url: `${baseUrl}/jobs/${job.id}`,
      lastModified: job.updatedAt,
      changeFrequency: "weekly",
      priority: 0.6,
    }));

    // Safely query active startups for Startup Radar directory pages.
    // `isDeleted: false` — soft-deleted startups must never be published.
    const activeStartups = await prisma.startup.findMany({
      where: { isDeleted: false },
      select: { slug: true, updatedAt: true },
      orderBy: { updatedAt: "desc" },
      take: 500,
    });

    const startupRoutes: MetadataRoute.Sitemap = activeStartups
      .filter((s) => Boolean(s.slug))
      .map((s) => ({
        url: `${baseUrl}/startup-radar/${s.slug}`,
        lastModified: s.updatedAt,
        changeFrequency: "weekly",
        priority: 0.7,
      }));

    return [...staticRoutes, ...dynamicRoutes, ...startupRoutes];
  } catch (error) {
    console.error("Error generating dynamic sitemap routes:", error);
    // Graceful fallback to static routes if database or Prisma fails
    return staticRoutes;
  }
}

import type { MetadataRoute } from "next";
import { prisma } from "@/lib/prisma";
import { getOrRebuildGovtJobsDataset } from "@/lib/govt-jobs-cache";
import { extractGovtJobDates, isGovtJobExpired } from "@/lib/govt-jobs-utils";

export const revalidate = 3600;

const GOVT_JOBS_PER_SITEMAP = 4000;
const GOVT_CATEGORIES = ['ssc', 'upsc', 'railway', 'bank', 'state-psc', 'defence', 'teaching', 'admit-card', 'admission'];
const GOVT_STATES = ['uttar-pradesh', 'up', 'delhi', 'bihar', 'rajasthan', 'madhya-pradesh', 'mp', 'haryana', 'maharashtra', 'uttarakhand', 'jharkhand', 'punjab', 'gujarat'];

function isExpiredOlderThan90Days(job: any): boolean {
  if (!isGovtJobExpired(job)) return false;
  const dates = extractGovtJobDates(job);
  const rawEnd = dates.lastDate || job.application_end;
  if (!rawEnd) return false;
  
  try {
    const d = new Date(rawEnd);
    if (!isNaN(d.getTime())) {
      const diffDays = (Date.now() - d.getTime()) / (1000 * 60 * 60 * 24);
      return diffDays > 90;
    }
  } catch (e) {}
  
  return false;
}

export async function generateSitemaps() {
  const sitemaps = [{ id: 0 }];
  
  try {
    const govtDataset = await getOrRebuildGovtJobsDataset();
    if (govtDataset?.allJobs) {
       const validGovtJobs = govtDataset.allJobs.filter(j => Boolean(j.slug) && !isExpiredOlderThan90Days(j));
       const chunks = Math.ceil(validGovtJobs.length / GOVT_JOBS_PER_SITEMAP);
       for (let i = 0; i < chunks; i++) {
         sitemaps.push({ id: i + 1 });
       }
    }
  } catch (e) {}
  
  return sitemaps;
}

export default async function sitemap({ id }: { id: number }): Promise<MetadataRoute.Sitemap> {
  const baseUrl = "https://www.gohyred.com";

  if (id === 0) {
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
      { url: `${baseUrl}/govt-jobs`, lastModified: new Date(), changeFrequency: "hourly", priority: 0.9 },
      { url: `${baseUrl}/govt-jobs/admissions`, lastModified: new Date(), changeFrequency: "hourly", priority: 0.8 },
      { url: `${baseUrl}/govt-jobs/admit-cards`, lastModified: new Date(), changeFrequency: "hourly", priority: 0.8 },
      { url: `${baseUrl}/govt-jobs/results`, lastModified: new Date(), changeFrequency: "hourly", priority: 0.8 },
      { url: `${baseUrl}/govt-jobs/latest`, lastModified: new Date(), changeFrequency: "hourly", priority: 0.8 },
      { url: `${baseUrl}/features/startup-radar`, lastModified: new Date(), changeFrequency: "weekly", priority: 0.8 },
      { url: `${baseUrl}/features/dashboard-analytics`, lastModified: new Date(), changeFrequency: "weekly", priority: 0.8 },
      { url: `${baseUrl}/features/ai-resume-optimization`, lastModified: new Date(), changeFrequency: "weekly", priority: 0.8 },
      { url: `${baseUrl}/privacy-policy`, lastModified: new Date(), changeFrequency: "monthly", priority: 0.5 },
      { url: `${baseUrl}/terms-of-service`, lastModified: new Date(), changeFrequency: "monthly", priority: 0.5 },
      { url: `${baseUrl}/cookie-policy`, lastModified: new Date(), changeFrequency: "monthly", priority: 0.5 },
      { url: `${baseUrl}/refund-policy`, lastModified: new Date(), changeFrequency: "monthly", priority: 0.5 },
      { url: `${baseUrl}/gdpr-compliance`, lastModified: new Date(), changeFrequency: "monthly", priority: 0.5 },
      
      // Programmatic SEO Hub Pages (Private Jobs)
      ...['software-engineer', 'data-science', 'video-editor', 'product-manager', 'marketing', 'hr'].map(cat => ({
        url: `${baseUrl}/jobs/category/${cat}`, lastModified: new Date(), changeFrequency: "daily" as const, priority: 0.8
      })),

      // Programmatic SEO Hub Pages (Govt Job Categories)
      ...GOVT_CATEGORIES.map(cat => ({
        url: `${baseUrl}/govt-jobs/category/${cat}`, lastModified: new Date(), changeFrequency: "daily" as const, priority: 0.8
      })),

      // Programmatic SEO Hub Pages (Govt Job States)
      ...GOVT_STATES.map(state => ({
        url: `${baseUrl}/govt-jobs/state/${state}`, lastModified: new Date(), changeFrequency: "daily" as const, priority: 0.8
      })),
    ];

    try {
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
      return staticRoutes;
    }
  }

  // Handle chunked Govt Jobs (id > 0)
  try {
    const govtDataset = await getOrRebuildGovtJobsDataset();
    if (govtDataset?.allJobs) {
      const validGovtJobs = govtDataset.allJobs.filter(j => Boolean(j.slug) && !isExpiredOlderThan90Days(j));
      
      const chunkIndex = id - 1;
      const chunk = validGovtJobs.slice(chunkIndex * GOVT_JOBS_PER_SITEMAP, (chunkIndex + 1) * GOVT_JOBS_PER_SITEMAP);
      
      return chunk.map((job) => ({
        url: `${baseUrl}/govt-jobs/${job.slug}`,
        lastModified: job.created_at ? new Date(job.created_at) : new Date(),
        changeFrequency: "weekly",
        priority: 0.7,
      }));
    }
  } catch (e) {
    console.error(`Error generating govt job sitemap chunk ${id}:`, e);
  }

  return [];
}

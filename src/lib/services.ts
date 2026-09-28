/**
 * Services CMS data access (public /services page).
 *
 * Database-safety contract:
 *   - Every query here is BOUNDED (fixed `take`) and column-projected (`select`).
 *   - No COUNT(*) / aggregation runs on page render: the "Team Members" stat is
 *     derived inside the existing cached team query (about-team.ts) via
 *     members.length, and the other two stats come from a single-row
 *     ServicesSettings lookup.
 *   - Results are cached with unstable_cache and invalidated with TARGETED
 *     revalidateTag("services-cms") calls from admin mutations — never a
 *     global cache flush, never revalidatePath on unrelated routes.
 */

import { prisma } from "@/lib/prisma";
import { unstable_cache } from "next/cache";
import type { Prisma } from "@prisma/client";
import { getPublicTeamMembers } from "@/lib/about-team";

/** Fixed public display bounds — the approved design shows a fixed card count. */
export const SERVICES_PUBLIC_PROJECT_LIMIT = 6;
export const SERVICES_PUBLIC_TESTIMONIAL_LIMIT = 6;

export interface ServicesStats {
  /** Admin-controlled (Admin → Services → Statistics). */
  projectsDelivered: number;
  /** Admin-controlled metric; semantics defined by the admin (NOT the testimonial count). */
  clientFeedback: number;
  /** DERIVED from the existing AboutTeamMember table (single source of truth). */
  teamMembers: number;
}

export interface PublicServicesProject {
  id: string;
  title: string;
  description: string;
  imageUrl: string | null;
  projectUrl: string | null;
  technologies: string[];
}

export interface PublicServicesTestimonial {
  id: string;
  quote: string;
  clientName: string;
  clientRole: string;
  company: string;
  avatarUrl: string | null;
}

const SETTINGS_SELECT: Prisma.ServicesSettingsSelect = {
  projectsDelivered: true,
  clientFeedback: true,
};

const PROJECT_SELECT: Prisma.ServicesProjectSelect = {
  id: true,
  title: true,
  description: true,
  imageUrl: true,
  projectUrl: true,
  technologies: true,
};

const TESTIMONIAL_SELECT: Prisma.ServicesTestimonialSelect = {
  id: true,
  quote: true,
  clientName: true,
  clientRole: true,
  company: true,
  avatarUrl: true,
};

/**
 * Cached Services stats. Only THREE small column reads:
 *   1. single Settings-style row (services_settings, one row),
 *   2. cached public team list (about-team.ts — already cached & bounded),
 *      from which the Team Members stat is derived (members.length).
 */
export const getServicesStats = unstable_cache(
  async (): Promise<ServicesStats> => {
    let projectsDelivered = 0;
    let clientFeedback = 0;

    try {
      const settings = await prisma.servicesSettings.findUnique({
        where: { servicesId: "global" },
        select: SETTINGS_SELECT,
      });
      projectsDelivered = settings?.projectsDelivered ?? 0;
      clientFeedback = settings?.clientFeedback ?? 0;
    } catch (error) {
      // Never break the public page over a settings lookup failure.
      console.error("[Services] Failed to load settings:", error);
    }

    // DERIVED stat — reuses the existing cached AboutTeamMember query.
    // No COUNT(*) against team data, no second team source.
    const teamMembers = (await getPublicTeamMembers()).length;

    return { projectsDelivered, clientFeedback, teamMembers };
  },
  ["services-stats"],
  { tags: ["services-cms", "about-team"], revalidate: 60 }
);

/**
 * Cached published projects, bounded by SERVICES_PUBLIC_PROJECT_LIMIT,
 * ordered by sortOrder (then createdAt as tiebreaker).
 */
export const getPublicServicesProjects = unstable_cache(
  async (): Promise<PublicServicesProject[]> => {
    try {
      return await prisma.servicesProject.findMany({
        where: { isPublished: true },
        orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
        select: PROJECT_SELECT,
        take: SERVICES_PUBLIC_PROJECT_LIMIT,
      });
    } catch (error) {
      console.error("[Services] Failed to load projects:", error);
      return [];
    }
  },
  ["services-projects-public"],
  { tags: ["services-cms"], revalidate: 60 }
);

/**
 * Cached published testimonials, bounded by SERVICES_PUBLIC_TESTIMONIAL_LIMIT.
 */
export const getPublicServicesTestimonials = unstable_cache(
  async (): Promise<PublicServicesTestimonial[]> => {
    try {
      return await prisma.servicesTestimonial.findMany({
        where: { isPublished: true },
        orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
        select: TESTIMONIAL_SELECT,
        take: SERVICES_PUBLIC_TESTIMONIAL_LIMIT,
      });
    } catch (error) {
      console.error("[Services] Failed to load testimonials:", error);
      return [];
    }
  },
  ["services-testimonials-public"],
  { tags: ["services-cms"], revalidate: 60 }
);

/**
 * TARGETED invalidation after any admin Services mutation.
 * Affects ONLY Services page data (tag "services-cms") — no global cache
 * flush, no revalidation of unrelated routes. Uses profile="max"
 * (stale-while-revalidate) per the Next 16 revalidateTag API.
 */
export async function revalidateServicesCache(): Promise<void> {
  const { revalidateTag } = await import("next/cache");
  revalidateTag("services-cms", "max");
}

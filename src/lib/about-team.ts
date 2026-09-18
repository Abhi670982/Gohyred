import { prisma } from "@/lib/prisma";
import { unstable_cache } from "next/cache";
import type { Prisma } from "@prisma/client";

/**
 * Team CMS data access.
 *
 * The public About page must NEVER receive admin-internal metadata
 * (timestamps, isActive flag, sortOrder are irrelevant to visitors).
 * Everything below a strict public field allowlist.
 */

export interface PublicTeamMember {
  id: string;
  name: string;
  role: string;
  description: string;
  badge: string;
  photoUrl: string | null;
  linkedinUrl: string | null;
  twitterUrl: string | null;
  githubUrl: string | null;
  email: string | null;
  otherUrl: string | null;
}

const PUBLIC_SELECT: Prisma.AboutTeamMemberSelect = {
  id: true,
  name: true,
  role: true,
  description: true,
  badge: true,
  photoUrl: true,
  linkedinUrl: true,
  twitterUrl: true,
  githubUrl: true,
  email: true,
  otherUrl: true,
};

/**
 * Cached public team listing. Cached across requests so the About page
 * does not issue a DB query on every render. Admin mutations call
 * revalidateTeamCache() so updates appear within 60s at the latest.
 */
export const getPublicTeamMembers = unstable_cache(
  async (): Promise<PublicTeamMember[]> => {
    try {
      const members = await prisma.aboutTeamMember.findMany({
        where: { isActive: true },
        orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
        select: PUBLIC_SELECT,
      });
      return members;
    } catch (error) {
      // Never break the public About page over a team-listing failure —
      // the section simply renders without cards.
      console.error("[About Team] Failed to load public team members:", error);
      return [];
    }
  },
  ["about-team-public"],
  { tags: ["about-team"], revalidate: 60 }
);

/** Invalidate the cached public team listing after any admin mutation.
 *  Uses profile="max" (stale-while-revalidate) per the Next 16 revalidateTag API. */
export async function revalidateTeamCache(): Promise<void> {
  const { revalidateTag } = await import("next/cache");
  revalidateTag("about-team", "max");
}

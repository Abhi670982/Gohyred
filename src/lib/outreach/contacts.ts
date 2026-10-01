/**
 * Read-side access to a company's outreach contact.
 *
 * This is the ONLY place an e-mail address leaves the database, and it is
 * server-only. Two rules make that safe to expose:
 *
 *  1. Eligibility is re-evaluated here from stored columns. The endpoint does not
 *     trust `is_outreach_eligible` blindly — it re-asserts VERIFIED + unexpired +
 *     unsuppressed + non-generic, so a stale or hand-edited flag cannot leak an
 *     address that the pipeline would refuse to use.
 *  2. One contact per request. There is no bulk export, no pagination cursor, and
 *     no listing of every address we hold for a company.
 */

import { prisma } from "@/lib/prisma";
import { ROLE_CATEGORY_WEIGHT, type RoleCategory } from "./constants";
import { isOutreachEnabled } from "./config";
import { normalizeOutreachCompanyName } from "./domain";

export interface OutreachContactView {
  email: string;
  contactName: string | null;
  contactTitle: string | null;
  roleCategory: RoleCategory;
  source: string;
  verifiedAt: string | null;
  /** Pre-built mailto: target for a Gmail compose window. */
  mailtoHref: string;
}

const ELIGIBLE_WHERE = {
  isOutreachEligible: true,
  isSuppressed: false,
  isGenericInbox: false,
  verificationStatus: "VERIFIED" as const,
  OR: [{ verificationExpiresAt: null }, { verificationExpiresAt: { gt: new Date() } }],
};

function buildMailto(email: string): string {
  const subject = encodeURIComponent("Job application — Gohyred");
  return `mailto:${email}?subject=${subject}`;
}

type EligibleRow = {
  email: string;
  source: string;
  verifiedAt: Date | null;
  isPrimary: boolean;
  contact: { name: string | null; title: string | null; roleCategory: RoleCategory } | null;
};

function toView(row: EligibleRow): OutreachContactView {
  return {
    email: row.email,
    contactName: row.contact?.name ?? null,
    contactTitle: row.contact?.title ?? null,
    roleCategory: row.contact?.roleCategory ?? "UNKNOWN",
    source: row.source,
    verifiedAt: row.verifiedAt ? row.verifiedAt.toISOString() : null,
    mailtoHref: buildMailto(row.email),
  };
}

/**
 * Pick the single best contact: primary first, then role tier (founder before
 * careers inbox before unknown), then most recently verified.
 */
export function selectBestContact(rows: EligibleRow[]): OutreachContactView | null {
  if (rows.length === 0) return null;

  const sorted = [...rows].sort((a, b) => {
    if (a.isPrimary !== b.isPrimary) return a.isPrimary ? -1 : 1;
    const weightA = ROLE_CATEGORY_WEIGHT[a.contact?.roleCategory ?? "UNKNOWN"] ?? 4;
    const weightB = ROLE_CATEGORY_WEIGHT[b.contact?.roleCategory ?? "UNKNOWN"] ?? 4;
    if (weightA !== weightB) return weightA - weightB;
    const timeA = a.verifiedAt ? a.verifiedAt.getTime() : 0;
    const timeB = b.verifiedAt ? b.verifiedAt.getTime() : 0;
    return timeB - timeA;
  });

  return toView(sorted[0]);
}

const SELECT = {
  email: true,
  source: true,
  verifiedAt: true,
  isPrimary: true,
  contact: { select: { name: true, title: true, roleCategory: true } },
} as const;

/** Bounded fetch: only a handful of eligible rows can ever exist per company. */
async function loadEligible(startupId: string): Promise<EligibleRow[]> {
  return prisma.contactEmail.findMany({
    where: { ...ELIGIBLE_WHERE, startupId },
    select: SELECT,
    orderBy: [{ isPrimary: "desc" }, { verifiedAt: "desc" }],
    take: 5,
  }) as unknown as Promise<EligibleRow[]>;
}

export async function getOutreachContactForStartup(startupId: string): Promise<OutreachContactView | null> {
  if (!isOutreachEnabled()) return null;
  try {
    return selectBestContact(await loadEligible(startupId));
  } catch {
    return null;
  }
}

/**
 * Resolve by company name — the path a job card uses, since a card knows only
 * the company string. Uses the same exact normalized join key as the listing
 * read model, so a visible icon always has a resolvable contact.
 */
export async function getOutreachContactForCompanyName(
  rawName: string | null | undefined,
): Promise<OutreachContactView | null> {
  if (!isOutreachEnabled()) return null;
  const outreachName = normalizeOutreachCompanyName(rawName);
  if (!outreachName) return null;

  try {
    const startup = await prisma.startup.findFirst({
      where: { outreachName, isDeleted: false },
      select: { id: true },
    });
    if (!startup) return null;
    return selectBestContact(await loadEligible(startup.id));
  } catch {
    return null;
  }
}

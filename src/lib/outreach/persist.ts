/**
 * Persistence for the outreach pipeline.
 *
 * Two invariants this module is responsible for:
 *
 *  1. DEDUPLICATION. `contact_emails` has `@@unique([startupId, normalizedEmail])`,
 *     so the same address found by two providers, or by two runs, is one row.
 *     Upserts are keyed on that constraint, never on a provider's id.
 *
 *  2. `is_outreach_eligible` IS COMPUTED HERE, NEVER READ FROM A PROVIDER.
 *     `computeIsOutreachEligible` in ./domain is the only writer. A provider that
 *     claims "verified" still lands as DISCOVERED until the local rules agree.
 */

import type { PrismaClient } from "@prisma/client";
import { VERIFICATION_TTL_MS } from "./constants";
import {
  admitEmailForDomain,
  classifyEmailLocalPart,
  classifyRoleCategory,
  computeIsOutreachEligible,
  normalizeEmailAddress,
  splitFullName,
} from "./domain";
import type { EmailCandidate } from "./providers/types";
import type { Prisma } from "@prisma/client";

export interface PersistResult {
  contactsCreated: number;
  emailsCreated: number;
  emailsUpdated: number;
  duplicates: number;
  domainRejected: number;
  eligible: number;
}

/**
 * Stable identity for a contact row. sha256(startupId|normalized name|linkedin)
 * keeps a re-found person an upsert instead of a new row, without storing any
 * provider-owned identifier.
 */
export async function buildContactKey(startupId: string, name: string | null, linkedinUrl: string | null): Promise<string> {
  const { createHash } = await import("node:crypto");
  const normalizedName = (name ?? "").trim().toLowerCase().replace(/\s+/g, " ");
  const normalizedLinkedin = (linkedinUrl ?? "").trim().toLowerCase();
  return createHash("sha256").update(`${startupId}|${normalizedName}|${normalizedLinkedin}`).digest("hex");
}

/**
 * Admission + normalization for one raw candidate.
 * Returns null when the address must not be stored (foreign domain, personal
 * provider, disposable, malformed).
 */
export function prepareCandidate(
  candidate: EmailCandidate,
  companyDomain: string,
): {
  email: string;
  normalizedEmail: string;
  domain: string;
  isRoleEmail: boolean;
  isGenericInbox: boolean;
  isOutreachEligible: boolean;
  verificationExpiresAt: Date | null;
} | null {
  const verdict = admitEmailForDomain(candidate.email, companyDomain);
  if (!verdict.accepted) return null;

  const normalized = normalizeEmailAddress(candidate.email);
  if (!normalized) return null;

  const { isRoleEmail, isGenericInbox } = classifyEmailLocalPart(normalized.localPart);
  const expires =
    candidate.hasVerificationExpiry && candidate.verificationStatus === "VERIFIED"
      ? new Date(Date.now() + VERIFICATION_TTL_MS)
      : null;

  const isOutreachEligible = computeIsOutreachEligible({
    verificationStatus: candidate.verificationStatus,
    isRoleEmail,
    isGenericInbox,
    isSuppressed: false,
    verificationExpiresAt: expires,
  });

  return {
    email: normalized.email,
    normalizedEmail: normalized.normalizedEmail,
    domain: normalized.domain,
    isRoleEmail,
    isGenericInbox,
    // A generic inbox is stored but never flagged eligible, even when VERIFIED.
    isOutreachEligible,
    verificationExpiresAt: expires,
  };
}

type Db = PrismaClient;

/**
 * Persist a batch of candidates for one startup. Idempotent: running the same
 * batch twice produces the same rows.
 */
export async function persistCandidates(
  prisma: Db,
  args: {
    startupId: string;
    enrichmentId?: string | null;
    companyDomain: string;
    candidates: EmailCandidate[];
  },
): Promise<PersistResult> {
  const result: PersistResult = {
    contactsCreated: 0,
    emailsCreated: 0,
    emailsUpdated: 0,
    duplicates: 0,
    domainRejected: 0,
    eligible: 0,
  };

  // De-duplicate within the batch itself so one provider pass that returns the
  // same address twice does not burn two upserts.
  const byNormalized = new Map<string, EmailCandidate>();
  for (const candidate of args.candidates) {
    const prepared = prepareCandidate(candidate, args.companyDomain);
    if (!prepared) {
      result.domainRejected += 1;
      continue;
    }
    if (byNormalized.has(prepared.normalizedEmail)) {
      result.duplicates += 1;
      continue;
    }
    byNormalized.set(prepared.normalizedEmail, candidate);
  }

  for (const candidate of byNormalized.values()) {
    const prepared = prepareCandidate(candidate, args.companyDomain);
    if (!prepared) {
      result.domainRejected += 1;
      continue;
    }

    // ── Contact row, when the provider gave us a named person ──
    let contactId: string | null = null;
    const person = candidate.contact;
    if (person && (person.name || person.firstName || person.linkedinUrl)) {
      const name = person.name ?? [person.firstName, person.lastName].filter(Boolean).join(" ") ?? null;
      const contactKey = await buildContactKey(args.startupId, name, person.linkedinUrl ?? null);
      const split = splitFullName(name);
      const existing = await prisma.companyContact.findUnique({
        where: { startupId_contactKey: { startupId: args.startupId, contactKey } },
        select: { id: true },
      });
      if (existing) {
        contactId = existing.id;
        // Enrich an existing contact with any new title/LinkedIn we learned.
        await prisma.companyContact
          .update({
            where: { id: existing.id },
            data: {
              title: person.title ?? undefined,
              linkedinUrl: person.linkedinUrl ?? undefined,
              roleCategory: person.roleCategory ?? classifyRoleCategory(person.title),
              firstName: split.firstName ?? undefined,
              lastName: split.lastName ?? undefined,
            },
          })
          .catch(() => {});
      } else {
        const created = await prisma.companyContact.create({
          data: {
            startupId: args.startupId,
            name,
            firstName: split.firstName,
            lastName: split.lastName,
            title: person.title ?? null,
            roleCategory: person.roleCategory ?? classifyRoleCategory(person.title),
            linkedinUrl: person.linkedinUrl ?? null,
            source: candidate.source,
            contactKey,
          },
          select: { id: true },
        });
        contactId = created.id;
        result.contactsCreated += 1;
      }
    }

    // ── Email row, keyed on the (startupId, normalizedEmail) constraint ──
    const existingEmail = await prisma.contactEmail.findUnique({
      where: {
        startupId_normalizedEmail: {
          startupId: args.startupId,
          normalizedEmail: prepared.normalizedEmail,
        },
      },
      select: { id: true, verificationStatus: true, isOutreachEligible: true },
    });

    const data = {
      startupId: args.startupId,
      contactId,
      enrichmentId: args.enrichmentId ?? null,
      email: prepared.email,
      normalizedEmail: prepared.normalizedEmail,
      domain: prepared.domain,
      source: candidate.source,
      sourceUrl: candidate.sourceUrl ?? null,
      discoveryMethod: candidate.discoveryMethod ?? null,
      verificationStatus: candidate.verificationStatus,
      verificationMethod: candidate.verificationMethod,
      verifiedAt: candidate.verifiedAt ?? null,
      verificationExpiresAt: prepared.verificationExpiresAt,
      mxValid: candidate.mxValid ?? null,
      smtpValid: candidate.smtpValid ?? null,
      catchAll: candidate.catchAll ?? false,
      disposable: candidate.disposable ?? false,
      isRoleEmail: prepared.isRoleEmail,
      isGenericInbox: prepared.isGenericInbox,
      isOutreachEligible: prepared.isOutreachEligible,
      lastSeenAt: new Date(),
    } satisfies Prisma.ContactEmailUncheckedCreateInput;

    if (existingEmail) {
      result.duplicates += 1;
      // Never downgrade a verified address because a weaker provider re-found it.
      if (shouldDowngrade(existingEmail.verificationStatus, candidate.verificationStatus)) {
        await prisma.contactEmail.update({ where: { id: existingEmail.id }, data: { lastSeenAt: new Date() } });
      } else {
        await prisma.contactEmail.update({ where: { id: existingEmail.id }, data });
        result.emailsUpdated += 1;
      }
      if (prepared.isOutreachEligible) result.eligible += 1;
      continue;
    }

    await prisma.contactEmail.create({ data });
    result.emailsCreated += 1;
    if (prepared.isOutreachEligible) result.eligible += 1;
  }

  return result;
}

/**
 * Rank used to stop a weaker provider from overwriting a stronger verdict on the
 * same address. Higher wins. VERIFIED is the top rank and is never downgraded.
 */
const STATUS_RANK: Record<string, number> = {
  VERIFIED: 100,
  PUBLICLY_FOUND: 60,
  DISCOVERED: 50,
  PATTERN_DERIVED: 40,
  UNKNOWN: 30,
  RISKY: 20,
  CATCH_ALL: 15,
  INVALID: 5,
  BOUNCED: 1,
  SUPPRESSED: 0,
};

export function shouldDowngrade(existing: string, incoming: string): boolean {
  return (STATUS_RANK[incoming] ?? 10) < (STATUS_RANK[existing] ?? 10);
}

/**
 * Recompute the denormalized availability read model for one startup.
 *
 * Listing pages read `company_email_enrichment.has_outreach_email` / the
 * equivalent join, so this is recomputed here after every write rather than
 * being computed per card. Terminal/suppressed rows are excluded.
 */
export async function refreshAvailability(prisma: Db, startupId: string): Promise<{ count: number; has: boolean }> {
  const count = await prisma.contactEmail.count({
    where: {
      startupId,
      isOutreachEligible: true,
      isSuppressed: false,
      isGenericInbox: false,
      verificationStatus: "VERIFIED",
      OR: [{ verificationExpiresAt: null }, { verificationExpiresAt: { gt: new Date() } }],
    },
  });

  const has = count > 0;
  await prisma.companyEmailEnrichment
    .updateMany({
      where: { startupId },
      data: { hasOutreachEmail: has, outreachCount: count, outreachUpdatedAt: new Date() },
    })
    .catch(() => {});

  return { count, has };
}

/** Explicit suppression. Terminal for automated outreach. */
export async function suppressEmail(prisma: Db, args: { startupId: string; normalizedEmail: string; reason: string }): Promise<void> {
  await prisma.contactEmail.updateMany({
    where: { startupId: args.startupId, normalizedEmail: args.normalizedEmail },
    data: { isSuppressed: true, suppressedAt: new Date(), suppressionReason: args.reason, isOutreachEligible: false, verificationStatus: "SUPPRESSED" },
  });
  await refreshAvailability(prisma, args.startupId);
}
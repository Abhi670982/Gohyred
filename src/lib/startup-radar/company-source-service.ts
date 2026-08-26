import { prisma } from "@/lib/prisma";
import { MapHiringStatus, MapSourceHealth, MapSourceType, CompanyMapSource } from "@prisma/client";

export interface SourceVerificationInput {
  sourceId: string;
  hiringStatus: MapHiringStatus;
  sourceHealth: MapSourceHealth;
  activeJobCount?: number | null;
  errorMessage?: string | null;
}

/**
 * Updates the verification state of a CompanyMapSource record in PostgreSQL.
 * Strictly manages CompanyMapSource verification metadata without modifying Job records or Find Jobs logic.
 */
export async function recordSourceVerification(input: SourceVerificationInput): Promise<CompanyMapSource> {
  const now = new Date();

  const currentSource = await prisma.companyMapSource.findUnique({
    where: { id: input.sourceId },
  });

  if (!currentSource) {
    throw new Error(`CompanyMapSource with ID ${input.sourceId} not found.`);
  }

  const isSuccess = input.sourceHealth === MapSourceHealth.HEALTHY;
  const isHiring = input.hiringStatus === MapHiringStatus.HIRING;

  const updatedSource = await prisma.companyMapSource.update({
    where: { id: input.sourceId },
    data: {
      hiringStatus: input.hiringStatus,
      sourceHealth: input.sourceHealth,
      lastCheckedAt: now,
      lastSuccessfulCheckAt: isSuccess ? now : currentSource.lastSuccessfulCheckAt,
      lastHiringEvidenceAt: isHiring ? now : currentSource.lastHiringEvidenceAt,
      activeJobCount: input.activeJobCount !== undefined ? input.activeJobCount : currentSource.activeJobCount,
      consecutiveFailures: isSuccess ? 0 : currentSource.consecutiveFailures + 1,
      lastErrorMessage: input.errorMessage !== undefined ? input.errorMessage : currentSource.lastErrorMessage,
    },
  });

  return updatedSource;
}

/**
 * Performs a non-invasive HTTP verification check for an OFFICIAL_CAREERS_VERIFIED source portal.
 * Handles timeouts, 404s, and errors by setting appropriate sourceHealth without claiming NOT_HIRING on error.
 */
export async function verifyOfficialCareersSource(sourceId: string): Promise<CompanyMapSource> {
  const source = await prisma.companyMapSource.findUnique({
    where: { id: sourceId },
  });

  if (!source || !source.sourceUrl) {
    throw new Error(`Valid CompanyMapSource with sourceUrl required for verification.`);
  }

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000);

    const response = await fetch(source.sourceUrl, {
      method: "GET",
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
      },
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    if (response.ok) {
      // Portal reachable - register as HEALTHY and HIRING
      return await recordSourceVerification({
        sourceId,
        hiringStatus: MapHiringStatus.HIRING,
        sourceHealth: MapSourceHealth.HEALTHY,
        activeJobCount: null, // Unmeasured for portal checks
        errorMessage: null,
      });
    } else if (response.status === 404) {
      // Endpoint 404 - Mark HTTP_ERROR & UNKNOWN (Correction 1: HTTP 404 != NOT_HIRING)
      return await recordSourceVerification({
        sourceId,
        hiringStatus: MapHiringStatus.UNKNOWN,
        sourceHealth: MapSourceHealth.HTTP_ERROR,
        errorMessage: `HTTP 404: Career portal endpoint returned Not Found`,
      });
    } else {
      // Other HTTP errors (500, 502, etc.)
      return await recordSourceVerification({
        sourceId,
        hiringStatus: MapHiringStatus.UNKNOWN,
        sourceHealth: MapSourceHealth.HTTP_ERROR,
        errorMessage: `HTTP ${response.status}: Career portal check failed`,
      });
    }
  } catch (err: any) {
    const isTimeout = err.name === "AbortError" || err.message?.includes("timeout");
    return await recordSourceVerification({
      sourceId,
      hiringStatus: MapHiringStatus.UNKNOWN,
      sourceHealth: isTimeout ? MapSourceHealth.TIMEOUT : MapSourceHealth.HTTP_ERROR,
      errorMessage: err.message || "Network request failed",
    });
  }
}

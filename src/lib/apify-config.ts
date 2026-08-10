import dotenv from "dotenv";
dotenv.config();
dotenv.config({ path: ".env.local" });

export interface ApifyActorConfig {
  linkedin: string;
  wellfound: string;
  indeed: string;
  naukri: string;
  foundit: string;
}

/**
 * Centralized Apify Actor Configuration
 * Configured with verified Apify Store actors.
 * Overridable via environment variables.
 */
export const apifyActors: ApifyActorConfig = {
  linkedin: process.env.APIFY_LINKEDIN_ACTOR || "valig/linkedin-jobs-scraper",
  wellfound: process.env.APIFY_WELLFOUND_ACTOR || "orgupdate/wellfound-jobs-scraper",
  indeed: process.env.APIFY_INDEED_ACTOR || "valig/indeed-jobs-scraper",
  naukri: process.env.APIFY_NAUKRI_ACTOR || "valig/naukri-jobs-scraper",
  foundit: process.env.APIFY_FOUNDIT_ACTOR || "easyapi/foundit-jobs-scraper",
};

/**
 * Secondary backup Apify actors when primary actor fails or hits limits.
 */
export const backupApifyActors: ApifyActorConfig = {
  linkedin: "cheap_scraper/linkedin-job-scraper",
  wellfound: "crawlerbros/wellfound-scraper",
  indeed: "misceres/indeed-scraper",
  naukri: "easyapi/naukri-jobs-scraper",
  foundit: "themineworks/foundit-jobs-scraper",
};

/**
 * Cache for actor verification statuses to avoid redundant HTTP calls.
 */
const actorVerificationCache = new Map<string, { valid: boolean; title?: string; error?: string }>();

/**
 * Verifies that a target Apify actor exists and the token has access.
 * Fails loudly with clear diagnostic message if actor ID is invalid or returns HTTP 404.
 */
export async function verifyApifyActor(
  actorId: string,
  token: string
): Promise<{ valid: boolean; title?: string; error?: string }> {
  if (!actorId) {
    return { valid: false, error: "Actor ID is empty in configuration." };
  }
  if (!token) {
    return { valid: false, error: "APIFY_TOKEN environment variable is missing." };
  }

  const cacheKey = `${actorId}:${token}`;
  if (actorVerificationCache.has(cacheKey)) {
    return actorVerificationCache.get(cacheKey)!;
  }

  const encodedActorId = encodeURIComponent(actorId);
  const url = `https://api.apify.com/v2/acts/${encodedActorId}?token=${token}`;

  try {
    const res = await fetch(url, { method: "GET" });
    if (res.ok) {
      const data = await res.json();
      const title = data.data?.title || data.data?.name || actorId;
      const result = { valid: true, title };
      actorVerificationCache.set(cacheKey, result);
      return result;
    }

    if (res.status === 404) {
      const result = {
        valid: false,
        error: `INVALID_ACTOR_ID: Apify actor "${actorId}" does not exist or was deleted/misspelled (HTTP 404).`,
      };
      actorVerificationCache.set(cacheKey, result);
      return result;
    }

    if (res.status === 401 || res.status === 403) {
      const result = {
        valid: false,
        error: `APIFY_AUTH_FAILED: Token unauthorized to access actor "${actorId}" (HTTP ${res.status}).`,
      };
      actorVerificationCache.set(cacheKey, result);
      return result;
    }

    const result = {
      valid: false,
      error: `APIFY_ACTOR_ERROR: Verification returned HTTP ${res.status}`,
    };
    actorVerificationCache.set(cacheKey, result);
    return result;
  } catch (err: any) {
    return { valid: false, error: `NETWORK_ERROR: Failed verifying Apify actor "${actorId}": ${err.message}` };
  }
}

export interface ApifyPreflightResult {
  valid: boolean;
  errorCategory?: "ACCOUNT_LIMIT" | "AUTH_ERROR" | "FORBIDDEN" | "NOT_FOUND" | "NETWORK_ERROR";
  error?: string;
  monthlyUsageUsd?: number;
  maxMonthlyUsageUsd?: number;
}

const quotaCache = new Map<string, { timestamp: number; result: ApifyPreflightResult }>();

/**
 * Lightweight, 0-compute-cost preflight check to verify if Apify account has remaining monthly credit/quota.
 * Performs a fast GET request to Apify's management API `/v2/users/me/limits`.
 */
export async function checkApifyAccountQuota(token: string): Promise<ApifyPreflightResult> {
  if (!token) {
    return {
      valid: false,
      errorCategory: "AUTH_ERROR",
      error: "APIFY_TOKEN environment variable is missing.",
    };
  }

  const cached = quotaCache.get(token);
  if (cached && Date.now() - cached.timestamp < 5 * 60 * 1000) {
    return cached.result;
  }

  try {
    const url = `https://api.apify.com/v2/users/me/limits?token=${token}`;
    const res = await fetch(url, { method: "GET" });

    if (res.status === 401) {
      const result: ApifyPreflightResult = {
        valid: false,
        errorCategory: "AUTH_ERROR",
        error: "APIFY_AUTH_FAILED: Apify token is invalid or unauthorized (HTTP 401).",
      };
      quotaCache.set(token, { timestamp: Date.now(), result });
      return result;
    }

    if (res.status === 403) {
      const result: ApifyPreflightResult = {
        valid: false,
        errorCategory: "FORBIDDEN",
        error: "APIFY_FORBIDDEN: Access forbidden or account disabled (HTTP 403).",
      };
      quotaCache.set(token, { timestamp: Date.now(), result });
      return result;
    }

    if (res.status === 402) {
      const result: ApifyPreflightResult = {
        valid: false,
        errorCategory: "ACCOUNT_LIMIT",
        error: "APIFY_QUOTA_EXCEEDED: Apify monthly compute credit exhausted (HTTP 402 Payment Required).",
      };
      quotaCache.set(token, { timestamp: Date.now(), result });
      return result;
    }

    if (!res.ok) {
      const result: ApifyPreflightResult = {
        valid: true,
      };
      quotaCache.set(token, { timestamp: Date.now(), result });
      return result;
    }

    const data = await res.json();
    const limits = data?.data?.limits || {};
    const current = data?.data?.current || {};

    const maxMonthlyUsageUsd = typeof limits.maxMonthlyUsageUsd === "number" ? limits.maxMonthlyUsageUsd : null;
    const monthlyUsageUsd = typeof current.monthlyUsageUsd === "number" ? current.monthlyUsageUsd : null;

    if (maxMonthlyUsageUsd !== null && monthlyUsageUsd !== null && monthlyUsageUsd >= maxMonthlyUsageUsd) {
      const result: ApifyPreflightResult = {
        valid: false,
        errorCategory: "ACCOUNT_LIMIT",
        error: `APIFY_QUOTA_EXCEEDED: Monthly compute usage limit reached ($${monthlyUsageUsd.toFixed(2)} / $${maxMonthlyUsageUsd.toFixed(2)} USD).`,
        monthlyUsageUsd,
        maxMonthlyUsageUsd,
      };
      quotaCache.set(token, { timestamp: Date.now(), result });
      return result;
    }

    const result: ApifyPreflightResult = {
      valid: true,
      monthlyUsageUsd: monthlyUsageUsd ?? undefined,
      maxMonthlyUsageUsd: maxMonthlyUsageUsd ?? undefined,
    };
    quotaCache.set(token, { timestamp: Date.now(), result });
    return result;
  } catch (err: any) {
    return {
      valid: false,
      errorCategory: "NETWORK_ERROR",
      error: `NETWORK_ERROR: Preflight check failed: ${err.message}`,
    };
  }
}

export function clearApifyQuotaCache() {
  quotaCache.clear();
}


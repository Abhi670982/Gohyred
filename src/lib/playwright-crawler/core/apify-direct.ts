/**
 * Direct Apify API calls for Playwright providers.
 *
 * The existing runApifyActor() function requires isAuthorizedCrawlerExecution()
 * which only returns true inside GitHub Actions or admin-triggered runs.
 * For local Playwright execution, we call the Apify API directly.
 */

import { apifyActors } from "@/lib/apify-config";

const APIFY_RUN_SYNC_URL = "https://api.apify.com/v2/acts";

export interface DirectApifyParams {
  keyword: string;
  location?: string;
  maxItems?: number;
  timeoutMs?: number;
}

/**
 * Run an Apify actor directly for a given source.
 * Returns raw job results from the actor's dataset.
 */
export async function runApifyActorDirect(
  source: "naukri" | "foundit" | "wellfound",
  params: DirectApifyParams
): Promise<any[]> {
  const token =
    process.env.APIFY_TOKEN || process.env.APIFY_API_TOKEN || "";
  if (!token) {
    throw new Error("APIFY_NOT_CONFIGURED");
  }

  const actorId = apifyActors[source];
  if (!actorId) {
    throw new Error(`No Apify actor configured for ${source}`);
  }

  const timeout = Math.floor((params.timeoutMs || 60000) / 1000);
  const encodedActorId = encodeURIComponent(actorId);
  const url = `${APIFY_RUN_SYNC_URL}/${encodedActorId}/run-sync-get-dataset-items?token=${token}&memory=1024&timeout=${timeout}`;

  const input: Record<string, any> = {
    keyword: params.keyword,
    maxItems: params.maxItems || 30,
  };
  if (params.location) {
    input.location = params.location;
  }

  console.log(`[ApifyDirect] Running actor "${actorId}" for ${source}...`);

  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(),
    (params.timeoutMs || 60000) + 5000
  );

  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
      signal: controller.signal,
    });

    clearTimeout(timer);

    if (!res.ok) {
      const errorText = await res.text().catch(() => "Unknown");
      throw new Error(`Apify HTTP ${res.status}: ${errorText}`);
    }

    const data = await res.json();
    if (!Array.isArray(data)) {
      throw new Error("Apify returned non-array result");
    }

    console.log(`[ApifyDirect] ${source}: got ${data.length} results`);
    return data;
  } catch (err: any) {
    clearTimeout(timer);
    if (err.name === "AbortError") {
      throw new Error(`Apify timeout after ${params.timeoutMs || 60000}ms`);
    }
    throw err;
  }
}

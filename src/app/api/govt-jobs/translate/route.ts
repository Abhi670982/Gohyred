import { NextRequest, NextResponse } from "next/server";
import { getRedisClient } from "@/lib/redis";
import { fastTranslateTitle } from "@/lib/govt-jobs-i18n";
import crypto from "crypto";

export const dynamic = "force-dynamic";

function getHashKey(title: string): string {
  return crypto.createHash("md5").update(title.trim().toLowerCase()).digest("hex");
}

async function translateSingleTitle(title: string): Promise<string> {
  const trimmed = title.trim();
  if (!trimmed) return "";

  try {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=hi&dt=t&q=${encodeURIComponent(trimmed)}`;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 3500);

    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
      },
    });
    clearTimeout(timeoutId);

    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data) && Array.isArray(data[0])) {
        const fullTranslation = data[0].map((item: any) => item[0]).filter(Boolean).join("");
        if (fullTranslation && fullTranslation.trim().length > 0) {
          return fullTranslation.trim();
        }
      }
    }
  } catch (err) {
    // Network or timeout, fallback gracefully
  }

  // Graceful high-speed fallback
  return fastTranslateTitle(trimmed);
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const titles = Array.isArray(body?.titles) ? body.titles.slice(0, 50) : [];

    if (!titles.length) {
      return NextResponse.json({ translations: {} });
    }

    const redis = getRedisClient();
    const translations: Record<string, string> = {};
    const uncachedTitles: string[] = [];

    // 1. Check Redis for each title first
    if (redis) {
      try {
        const pipeline = redis.pipeline();
        const hashKeys = titles.map((t: string) => `govt_job:hi_title:${getHashKey(t)}`);
        hashKeys.forEach((key: string) => pipeline.get(key));
        const results = await pipeline.exec();

        if (results) {
          results.forEach(([err, cachedVal], idx) => {
            if (!err && typeof cachedVal === "string" && cachedVal.trim().length > 0) {
              translations[titles[idx]] = cachedVal;
            } else {
              uncachedTitles.push(titles[idx]);
            }
          });
        } else {
          uncachedTitles.push(...titles);
        }
      } catch (redisErr) {
        console.warn("[Translate API] Redis read error:", redisErr);
        uncachedTitles.push(...titles);
      }
    } else {
      uncachedTitles.push(...titles);
    }

    // 2. Translate any uncached titles concurrently (batch max 10 at a time to be polite)
    if (uncachedTitles.length > 0) {
      const BATCH_SIZE = 10;
      const newlyTranslated: Record<string, string> = {};

      for (let i = 0; i < uncachedTitles.length; i += BATCH_SIZE) {
        const slice = uncachedTitles.slice(i, i + BATCH_SIZE);
        const batchResults = await Promise.all(
          slice.map(async (title) => {
            const translated = await translateSingleTitle(title);
            return { title, translated };
          })
        );

        for (const item of batchResults) {
          translations[item.title] = item.translated;
          newlyTranslated[item.title] = item.translated;
        }
      }

      // 3. Save new translations in Redis with 30-day TTL (2592000 seconds)
      if (redis && Object.keys(newlyTranslated).length > 0) {
        try {
          const pipeline = redis.pipeline();
          for (const [orig, translated] of Object.entries(newlyTranslated)) {
            const key = `govt_job:hi_title:${getHashKey(orig)}`;
            pipeline.set(key, translated, "EX", 2592000);
          }
          await pipeline.exec();
        } catch (redisSaveErr) {
          console.warn("[Translate API] Redis save error:", redisSaveErr);
        }
      }
    }

    return NextResponse.json({ translations });
  } catch (error: any) {
    console.error("[Translate API] Unexpected error:", error);
    return NextResponse.json(
      { error: "Failed to translate", translations: {} },
      { status: 500 }
    );
  }
}

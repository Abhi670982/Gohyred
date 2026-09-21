/**
 * ad-tracker.ts
 *
 * Client-side lightweight Ad Click tracking utility.
 * Attributes ad clicks to exact adId, placement, and slot without delaying
 * or blocking the user's destination navigation.
 */

// In-memory click deduplication timestamp map (key: `${adId}:${slot}`)
const recentClicks = new Map<string, number>();
const CLICK_COOLDOWN_MS = 1500; // 1.5s cooldown to prevent accidental double-clicks

export interface TrackAdClickOptions {
  adId?: string | null;
  placement: string;
  slot: string;
}

/**
 * Tracks an ad click event asynchronously and in a non-blocking manner.
 * Safe to call in any click handler before or alongside navigation.
 */
export function trackAdClick({ adId, placement, slot }: TrackAdClickOptions): void {
  if (typeof window === 'undefined' || !adId || !placement || !slot) {
    return;
  }

  try {
    const dedupeKey = `${adId}:${slot}`;
    const now = Date.now();
    const lastClickTime = recentClicks.get(dedupeKey);

    if (lastClickTime && now - lastClickTime < CLICK_COOLDOWN_MS) {
      // Deduplicated (double-click prevention)
      return;
    }

    recentClicks.set(dedupeKey, now);

    // Clean up old dedupe keys periodically
    if (recentClicks.size > 100) {
      for (const [key, timestamp] of recentClicks.entries()) {
        if (now - timestamp > 60000) {
          recentClicks.delete(key);
        }
      }
    }

    const payload = JSON.stringify({ adId, placement, slot });

    let beaconQueued = false;
    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      try {
        const blob = new Blob([payload], { type: 'application/json' });
        beaconQueued = navigator.sendBeacon('/api/advertising/click', blob);
      } catch {
        beaconQueued = false;
      }
    }

    // Fallback: non-blocking fetch with keepalive: true if sendBeacon was not accepted or is unsupported
    if (!beaconQueued) {
      fetch('/api/advertising/click', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: payload,
        keepalive: true,
      }).catch(() => {
        // Fail silently to never impact user navigation
      });
    }
  } catch {
    // Fail silently to never impact user navigation
  }
}

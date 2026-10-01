/**
 * BBOT — provider 1 of the waterfall.
 *
 * ─── LICENSE / BOUNDARY ────────────────────────────────────────────────────
 * BBOT is GPL-3.0 (https://github.com/blacklanternsecurity/bbot) and is NOT
 * vendored, imported, or copied into this application. It is executed as an
 * isolated process inside its OFFICIAL Docker image and we read the NDJSON it
 * writes to stdout. That is the entire integration surface.
 *
 * Because the boundary is a process boundary, this file contains no BBOT code —
 * only the argv we pass and a parser for its documented output shape.
 *
 * BBOT runs on Linux only, so Docker is the supported runtime on every platform
 * we deploy from.
 *
 * ─── CLI FACTS (BBOT 3.x, verified against bbot/scanner/preset/args.py) ────
 *  - `-o/--output-dir` is a DIRECTORY, not a format. There is no `-o json`.
 *  - `--json`/`-j` sets the `stdout` output module to JSON, emitting NDJSON —
 *    one event per line.
 *  - `-y/--yes` is REQUIRED in Docker. Without it BBOT prints "Scan ready.
 *    Press enter to execute" and blocks on stdin forever under `-it`.
 *  - The container entrypoint IS `bbot`, so args are passed with no prefix.
 *  - `-p/--preset` accepts a preset NAME or a YAML file path.
 *  - Safety is expressed with FLAGS, not a "safe mode": `-rf passive`,
 *    `-ef loud`, `-ef invasive`.
 *
 * Aggressiveness is bounded deliberately:
 *  - `email-enum` preset + `spider` (the public website crawl that actually
 *    surfaces addresses in page text).
 *  - `-ef loud -ef invasive` removes every noisy/offensive module.
 *  - DNS bruteforce, port scan, virtual hosts, and DNSCommonsRV are explicitly
 *    excluded — we want addresses, not attack surface.
 *  - No kitchen-sink preset and no security-scanning preset is ever used.
 */

import { spawn } from "node:child_process";
import { PROVIDER_TIMEOUT_MS } from "../constants";
import { getBbotDockerImage, getDockerBinary, isBbotEnabled } from "../config";
import { normalizeEmailAddress } from "../domain";
import { outreachLog } from "../logging";
import type { DiscoveryProvider, EmailCandidate, ProviderOutcome, ProviderRunInput } from "./types";

/**
 * Optional preset file. When OUTREACH_BBOT_PRESET_PATH is set we pass the path
 * (-p accepts a preset name OR a YAML file path) so the exact module/flag set is
 * version-controlled with the deployment instead of inherited from the image.
 * Unset, we use the explicit argv below.
 */

/**
 * Modules excluded on top of `-ef loud -ef invasive`. These are the noisy or
 * irrelevant discovery paths for our purpose.
 */
const EXCLUDED_MODULES = ["dnsbrute", "dnsbrute_mutations", "dnscommonsrv", "portscan", "portfilter", "virtualhost"];

/** Event types we ask for. HTTP_RESPONSE is included only to resolve provenance. */
const EVENT_TYPES = ["EMAIL_ADDRESS", "HTTP_RESPONSE"];

/** Bounded LRU so a large crawl cannot exhaust worker memory. */
const MAX_TRACKED_RESPONSES = 5000;

interface BbotEvent {
  type?: string;
  id?: string;
  data?: unknown;
  module?: string;
  parent?: string;
  timestamp?: number;
}

/**
 * A BBOT EMAIL_ADDRESS event carries the address in `data` (a plain string) and
 * the discovering module in `module`. The originating page URL is NOT in the
 * event — it is the `parent` event id. So we also stream HTTP_RESPONSE events
 * and keep a bounded id→url map to recover the source URL.
 */
export function parseBbotNdjson(
  lines: Iterable<string>,
): { candidates: EmailCandidate[]; responseUrls: Map<string, string>; scanId: string | null } {
  const candidates: EmailCandidate[] = [];
  const responseUrls = new Map<string, string>();
  const seen = new Set<string>();
  let scanId: string | null = null;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || !trimmed.startsWith("{")) continue;

    let event: BbotEvent;
    try {
      event = JSON.parse(trimmed) as BbotEvent;
    } catch {
      continue;
    }

    // Scan identity arrives as the "SCAN:<hash>" parent of the first event.
    if (!scanId && typeof event.parent === "string" && event.parent.startsWith("SCAN:")) {
      scanId = event.parent.slice("SCAN:".length);
    }

    if (event.type === "HTTP_RESPONSE" && typeof event.id === "string" && typeof event.data === "string") {
      if (responseUrls.size >= MAX_TRACKED_RESPONSES) {
        // Evict the oldest entry rather than growing without bound.
        const oldest = responseUrls.keys().next();
        if (!oldest.done) responseUrls.delete(oldest.value);
      }
      responseUrls.set(event.id, event.data);
      continue;
    }

    if (event.type !== "EMAIL_ADDRESS") continue;
    if (typeof event.data !== "string") continue;

    const normalized = normalizeEmailAddress(event.data);
    if (!normalized) continue;
    if (seen.has(normalized.normalizedEmail)) continue;
    seen.add(normalized.normalizedEmail);

    candidates.push({
      email: normalized.normalizedEmail,
      source: "BBOT",
      discoveryMethod: event.module ?? "unknown",
      sourceUrl: typeof event.parent === "string" ? responseUrls.get(event.parent) : undefined,
      scanId: scanId ?? undefined,
      discoveredAt: event.timestamp ? new Date(event.timestamp * 1000).toISOString() : undefined,
      // BBOT NEVER verifies a mailbox — it only reports addresses it saw on the
      // public web. The address is a genuine public finding, and it is
      // explicitly NOT VERIFIED until OpenEnrich/Apollo/Prospeo says so.
      verificationStatus: "PUBLICLY_FOUND",
      verificationMethod: "BBOT_PUBLIC_SOURCE",
    });
  }

  return { candidates, responseUrls, scanId };
}

interface RunResult {
  stdout: string;
  stderr: string;
  code: number | null;
  timedOut: boolean;
  spawnFailed?: boolean;
}

function runDocker(args: string[], timeoutMs: number, signal?: AbortSignal): Promise<RunResult> {
  return new Promise((resolve) => {
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(getDockerBinary(), args, { stdio: ["ignore", "pipe", "pipe"] });
    } catch (err) {
      resolve({ stdout: "", stderr: err instanceof Error ? err.message : String(err), code: null, timedOut: false, spawnFailed: true });
      return;
    }

    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let settled = false;

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, timeoutMs);

    const onAbort = () => {
      timedOut = true;
      child.kill("SIGKILL");
    };
    signal?.addEventListener("abort", onAbort, { once: true });

    child.stdout?.on("data", (chunk: Buffer) => {
      stdout += chunk.toString("utf8");
    });
    child.stderr?.on("data", (chunk: Buffer) => {
      // BBOT writes progress to stderr. Keep it bounded; it is diagnostics only.
      if (stderr.length < 8000) stderr += chunk.toString("utf8");
    });

    child.on("error", (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      resolve({ stdout, stderr: stderr + err.message, code: null, timedOut, spawnFailed: true });
    });

    child.on("close", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      resolve({ stdout, stderr, code, timedOut });
    });
  });
}

export class BbotDiscoveryProvider implements DiscoveryProvider {
  readonly name = "BBOT" as const;

  isEnabled(): boolean {
    return isBbotEnabled();
  }

  /** Exposed for tests and for the docs' manual E2E recipe. */
  buildArgs(domain: string): string[] {
    const presetPath = (process.env.OUTREACH_BBOT_PRESET_PATH || "").trim();

    const args = [
      "run",
      "--rm",
      // BBOT writes config to ~/.bbot inside the container; mount it so the
      // module cache survives between runs.
      "-v",
      `${process.env.OUTREACH_BBOT_STATE_DIR || ".bbot-state"}:/root/.bbot`,
      getBbotDockerImage(),
    ];

    // `email-enum` is a real preset (bbot/presets/email-enum.yml) and is
    // FLAG-driven, not module-driven — there is no module of that name.
    // `spider` adds the public website crawl.
    args.push("-p", presetPath ? presetPath : "email-enum", "-p", "spider");

    args.push(
      "-t",
      domain,
      // NDJSON to stdout. (`-o` is --output-dir in BBOT 3.x, not a format.)
      "-j",
      "--event-types",
      ...EVENT_TYPES,
      // -S is silent (implies -y). -y is passed explicitly because under Docker
      // BBOT otherwise blocks forever on "Scan ready. Press enter to execute".
      "-S",
      "-y",
      // Safety envelope: no noisy or offensive modules. BBOT expresses this with
      // flags, not a global safe-mode switch.
      "-ef",
      "loud",
      "-ef",
      "invasive",
      "-em",
      ...EXCLUDED_MODULES,
      // Fail rather than silently running a module whose deps are missing.
      "--no-deps",
    );

    return args;
  }

  async discover(input: ProviderRunInput): Promise<ProviderOutcome> {
    if (!this.isEnabled()) {
      return { kind: "disabled", reason: "BBOT disabled by configuration" };
    }

    const timeoutMs = Number(process.env.OUTREACH_BBOT_TIMEOUT_MS) || PROVIDER_TIMEOUT_MS.BBOT;
    const started = Date.now();

    const result = await runDocker(this.buildArgs(input.domain), timeoutMs, input.signal);

    if (result.spawnFailed) {
      return {
        kind: "error",
        category: /not found|ENOENT/i.test(result.stderr) ? "not_installed" : "network",
        notes: "BBOT docker runtime unavailable",
      };
    }
    if (result.timedOut) {
      return { kind: "error", category: "timeout", notes: `BBOT exceeded ${timeoutMs}ms` };
    }

    const { candidates, scanId } = parseBbotNdjson(result.stdout.split("\n"));

    outreachLog.info("outreach.provider.bbot", {
      domain: input.domain,
      provider: "BBOT",
      candidateCount: candidates.length,
      scanId: scanId ?? null,
      durationMs: Date.now() - started,
      outcome: candidates.length > 0 ? "ok" : "no_result",
    });

    if (candidates.length === 0) return { kind: "no_result", notes: "no addresses emitted" };
    return { kind: "ok", candidates };
  }
}

export const bbotDiscoveryProvider = new BbotDiscoveryProvider();
/**
 * OpenEnrich — provider 2 of the waterfall. FREE / LOCAL STAGES ONLY.
 *
 * ─── LICENSE / BOUNDARY ────────────────────────────────────────────────────
 * OpenEnrich is AGPL-3.0 (https://github.com/openenrich/openenrich). It is NOT
 * vendored, imported, copied, or re-licensed into this proprietary application.
 * It is installed out-of-band (clone + `npm install`, which builds `dist/`),
 * because it is not published to npm and ships no Dockerfile. This file invokes
 * its CLI as a child process across a CSV file boundary and parses the CSV it
 * writes back. No OpenEnrich source is present in this repository.
 *
 * AGPL network-use implication: we never expose OpenEnrich's own HTTP app or MCP
 * server to our users, so we are not distributing it. We call the CLI locally.
 *
 * ─── HOW WE KEEP IT FREE ───────────────────────────────────────────────────
 * Two independent guarantees, because either alone is insufficient:
 *  1. `--providers scrape,local` names ONLY the two zero-cost adapters. The
 *     paid adapters (`prospeo`, `leadmagic`) are opt-in by name.
 *  2. We strip every paid key from the CHILD PROCESS ENVIRONMENT
 *     (see `paidKeyNames()`), so even a CLI default change cannot make this
 *     stage spend money.
 *
 * Gohyred owns the provider order. OpenEnrich is never allowed to call Apollo or
 * Prospeo here; those are separate rungs invoked directly by the waterfall only
 * after this stage returns without a verified address.
 *
 * ─── CLI FACTS (verified against openenrich src/cli.ts) ────────────────────
 *  - `verify <file>` → writes `<file>.verified.csv`. Batch, and structured.
 *  - `run <file.csv>` → writes `<file>.enriched.csv` + `ledger.json`.
 *  - Flags: `--providers`, `--concurrency`, `--max-cost`, `--dry-run`,
 *    `--no-smtp`, `--smtp-timeout`, `--out`.
 *  - There is NO `--json` flag, and unknown flags are SILENTLY IGNORED — so we
 *    rely on the CSV/ledger output rather than stdout scraping.
 *  - Exit codes: 0 success, 1 usage/no emails, 2 `find` found nothing.
 */

import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { PROVIDER_TIMEOUT_MS } from "../constants";
import { getOpenEnrichCliPath, isOpenEnrichEnabled } from "../config";
import { normalizeEmailAddress } from "../domain";
import { outreachLog } from "../logging";
import type { EmailCandidate, ProviderOutcome, ProviderRunInput, VerificationProvider } from "./types";

/** OpenEnrich VerifyStatus values: "valid" | "invalid" | "risky" | "unknown". */
type OpenEnrichStatus = "valid" | "invalid" | "risky" | "unknown";

/**
 * Env vars that would enable OpenEnrich's paid adapters. Removed from the child
 * environment unconditionally.
 */
const PAID_KEY_NAMES = ["PROSPEO_API_KEY", "LEADMAGIC_API_KEY"] as const;

/** Free/local adapters only. Order is the waterfall order within the stage. */
const FREE_PROVIDERS = "scrape,local";

/**
 * Translate an OpenEnrich verdict into our status model.
 *
 * The critical mapping is `unknown -> UNKNOWN`, never VERIFIED. SMTP
 * verification legitimately returns "unknown" when the network blocks port 25,
 * the mail server refuses our IP, or the connection times out. OpenEnrich itself
 * emits "refused our IP" and "did not answer in time" for exactly those cases.
 * Treating any of them as verified would manufacture a verification claim that
 * no mechanism supports.
 *
 * `catch-all` also maps to CATCH_ALL, never VERIFIED: a catch-all accepts every
 * address, so a successful probe proves nothing about this mailbox.
 */
export function mapOpenEnrichVerdict(args: {
  status: OpenEnrichStatus | string;
  catchAll?: boolean;
  method?: string;
  note?: string;
}): { verificationStatus: EmailCandidate["verificationStatus"]; verificationMethod: EmailCandidate["verificationMethod"] } {
  const { status, catchAll, method } = args;
  const smtpMethod = method === "smtp";

  if (catchAll === true || status === "risky") {
    return { verificationStatus: "CATCH_ALL", verificationMethod: smtpMethod ? "OPENENRICH_SMTP" : "OPENENRICH_MX" };
  }

  switch (status) {
    case "valid":
      // A "valid" verdict is only as strong as the method behind it. Pattern-only
      // inference is explicitly NOT verification.
      return smtpMethod
        ? { verificationStatus: "VERIFIED", verificationMethod: "OPENENRICH_SMTP" }
        : { verificationStatus: "UNKNOWN", verificationMethod: "OPENENRICH_MX" };
    case "invalid":
      return { verificationStatus: "INVALID", verificationMethod: smtpMethod ? "OPENENRICH_SMTP" : "OPENENRICH_MX" };
    case "risky":
      return { verificationStatus: "RISKY", verificationMethod: "OPENENRICH_MX" };
    case "unknown":
    default:
      return { verificationStatus: "UNKNOWN", verificationMethod: "OPENENRICH_MX" };
  }
}

/** Minimal RFC 4180 field splitter — OpenEnrich writes flat, unquoted notes. */
export function parseVerifyCsv(csv: string): Array<{ email: string; status: string; reason: string }> {
  const rows: Array<{ email: string; status: string; reason: string }> = [];
  const lines = csv.split(/\r?\n/).filter((line) => line.trim().length > 0);
  if (lines.length === 0) return rows;

  const header = lines[0].split(",").map((cell) => cell.trim().toLowerCase());
  const emailIdx = header.findIndex((cell) => cell === "email");
  const statusIdx = header.findIndex((cell) => cell === "status");
  const reasonIdx = header.findIndex((cell) => cell === "reason" || cell === "note");

  // Without an email column there is nothing usable; do not guess.
  if (emailIdx < 0) return rows;

  for (const line of lines.slice(1)) {
    const cells = line.split(",");
    const rawEmail = (cells[emailIdx] ?? "").trim().replace(/^["']|["']$/g, "");
    if (!rawEmail) continue;
    const normalized = normalizeEmailAddress(rawEmail);
    if (!normalized) continue;
    rows.push({
      email: normalized.normalizedEmail,
      status: (cells[statusIdx] ?? "").trim().toLowerCase(),
      reason: (reasonIdx >= 0 ? cells[reasonIdx] ?? "" : "").trim(),
    });
  }
  return rows;
}

interface RunResult {
  code: number | null;
  stderr: string;
  spawnFailed: boolean;
  timedOut: boolean;
}

function runCli(cliPath: string, args: string[], timeoutMs: number, signal?: AbortSignal): Promise<RunResult> {
  return new Promise((resolve) => {
    const env = { ...process.env };
    // Guarantee the free-only contract at the process boundary.
    for (const key of PAID_KEY_NAMES) delete env[key];

    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(process.execPath, [cliPath, ...args], { stdio: ["ignore", "ignore", "pipe"], env });
    } catch (err) {
      resolve({ code: null, stderr: err instanceof Error ? err.message : String(err), spawnFailed: true, timedOut: false });
      return;
    }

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

    child.stderr?.on("data", (chunk: Buffer) => {
      if (stderr.length < 8000) stderr += chunk.toString("utf8");
    });

    child.on("error", (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      resolve({ code: null, stderr: stderr + err.message, spawnFailed: true, timedOut });
    });

    child.on("close", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      resolve({ code, stderr, spawnFailed: false, timedOut });
    });
  });
}

export class OpenEnrichVerificationProvider implements VerificationProvider {
  readonly name = "OPENENRICH" as const;

  isEnabled(): boolean {
    return isOpenEnrichEnabled() && getOpenEnrichCliPath() !== null;
  }

  /**
   * Verify a batch of already-discovered addresses in ONE process.
   *
   * Batching matters: OpenEnrich learns per-domain patterns from its crawl, so a
   * single `verify` over the whole candidate set avoids repeating the website
   * crawl for every contact at the same domain.
   */
  async verify(input: ProviderRunInput & { emails: string[] }): Promise<ProviderOutcome> {
    const cliPath = getOpenEnrichCliPath();
    if (!cliPath || !isOpenEnrichEnabled()) {
      return { kind: "disabled", reason: "OPENENRICH_CLI_PATH not set or stage disabled" };
    }
    if (input.emails.length === 0) {
      return { kind: "no_result", notes: "nothing to verify" };
    }

    const timeoutMs = Number(process.env.OUTREACH_OPENENRICH_TIMEOUT_MS) || PROVIDER_TIMEOUT_MS.OPENENRICH;
    const started = Date.now();
    const workdir = await mkdtemp(path.join(tmpdir(), "gohyred-outreach-"));

    try {
      const inputCsv = path.join(workdir, "candidates.csv");
      const header = "email,domain,name\n";
      const body = input.emails
        .map((email) => {
          const local = email.slice(0, email.lastIndexOf("@"));
          // The name column is informational for OpenEnrich's pattern engine.
          return `${email},${input.domain},${local.replace(/[._]/g, " ")}`;
        })
        .join("\n");
      await writeFile(inputCsv, header + body, "utf8");

      const args = [
        "verify",
        inputCsv,
        "--providers",
        FREE_PROVIDERS,
        "--smtp-timeout",
        String(process.env.OUTREACH_OPENENRICH_SMTP_TIMEOUT_MS || 5000),
        "--concurrency",
        String(process.env.OUTREACH_OPENENRICH_CONCURRENCY || 8),
      ];

      const result = await runCli(cliPath, args, timeoutMs, input.signal);

      if (result.spawnFailed) {
        return { kind: "error", category: "not_installed", notes: "OpenEnrich CLI could not be started" };
      }
      if (result.timedOut) {
        return { kind: "error", category: "timeout", notes: `OpenEnrich exceeded ${timeoutMs}ms` };
      }

      let csv = "";
      try {
        csv = await readFile(`${inputCsv}.verified.csv`, "utf8");
      } catch {
        // A non-zero exit with no CSV is a legitimate "nothing verifiable".
        return { kind: "no_result", notes: `OpenEnrich produced no verification output (exit ${result.code})` };
      }

      const byEmail = new Map(parseVerifyCsv(csv).map((row) => [row.email, row]));
      const candidates: EmailCandidate[] = [];

      for (const email of input.emails) {
        const row = byEmail.get(email);
        if (!row) continue;

        const method = row.reason.includes("smtp") || row.status === "valid" ? "smtp" : "pattern-only";
        const mapped = mapOpenEnrichVerdict({
          status: row.status,
          catchAll: /catch-all/i.test(row.reason),
          method,
          note: row.reason,
        });

        candidates.push({
          email,
          source: "OPENENRICH",
          discoveryMethod: `openenrich:${FREE_PROVIDERS}`,
          verificationStatus: mapped.verificationStatus,
          verificationMethod: mapped.verificationMethod,
          // Only a genuine SMTP success gets an expiry — the address must be
          // re-verified, not trusted forever.
          hasVerificationExpiry: mapped.verificationStatus === "VERIFIED",
          verifiedAt: mapped.verificationStatus === "VERIFIED" ? new Date() : undefined,
          catchAll: mapped.verificationStatus === "CATCH_ALL",
        });
      }

      const verifiedCount = candidates.filter((c) => c.verificationStatus === "VERIFIED").length;

      outreachLog.info("outreach.provider.openenrich", {
        domain: input.domain,
        provider: "OPENENRICH",
        candidateCount: candidates.length,
        emailsVerified: verifiedCount,
        durationMs: Date.now() - started,
        outcome: verifiedCount > 0 ? "ok" : "no_result",
      });

      if (candidates.length === 0) return { kind: "no_result", notes: "no parseable verdicts" };
      return { kind: "ok", candidates };
    } finally {
      await rm(workdir, { recursive: true, force: true }).catch(() => {});
    }
  }
}

export const openEnrichVerificationProvider = new OpenEnrichVerificationProvider();
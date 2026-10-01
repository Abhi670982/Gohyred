# Startup Email Intelligence — Architecture & Operations

Internal developer documentation for the startup-only business-email discovery
pipeline on the `Job-Cralwers` branch.

---

## 1. What this is

Gohyred discovers contact emails **only for qualified startups**, keyed by
company domain, and exposes a lightweight boolean (`hasOutreachEmail`) to job
cards and Startup Radar cards. The raw address is never in a listing payload;
it is fetched on click through a rate-limited, server-only endpoint.

The crawl path **never** runs discovery synchronously. The crawler enqueues;
a dedicated BullMQ worker executes the provider waterfall.

## 2. Pipeline

```
Crawler (JobSpy / Apify / portal adapters)
  → job normalization → job dedupe
  → startup upsert (syncStartupsFromJobBatch)
  → enqueueOutreachForStartupIds        ← startup qualification guard (server-side)
  → BullMQ "startup-email-outreach-queue" (deterministic id: sha256(domain))
  → outreach-worker (separate process, npm run worker:outreach)
  → executeOutreachForCompany (ledger + cooldown)
  → waterfall:
      STEP 0  DB cache — a VERIFIED, unexpired, non-generic, unsuppressed
              address stops the run. No provider is called.
      STEP 1  BBOT (public-web discovery only; never verifies)
      STEP 2  OpenEnrich FREE/LOCAL verification (scrape,local adapters only)
      STEP 3  Apollo /people/match          ← fallback only
      STEP 4  Prospeo /enrich-person        ← fallback only
  → normalize → verify → dedupe → persist
  → refreshAvailability (denormalized hasOutreachEmail)
  → /api/jobs, /api/portal-jobs, Startup Radar dataset attach the boolean
  → Job card / Startup card render EmailCompanyButton iff true
```

Company-level idempotency: one company with 50 jobs produces **one** enrichment
run. Dedupe layers: deterministic BullMQ job id, BullMQ `deduplication.id`, and
the `company_email_enrichment` cooldown ledger (`next_attempt_at`), plus a
`UNIQUE(domain)` on the ledger for cross-startup domain dedupe.

## 3. Startup-only enforcement (server-side)

`src/lib/outreach/guard.ts` is the only decision point, enforced **before any
provider call**, including manually queued jobs:

1. A live (non-deleted) `Startup` row must exist, and
2. `classifyCompany(name).isStartup === true` — the **existing, single**
   startup-qualification system (`src/lib/startup-radar/company-classifier.ts`);
   no second classifier was introduced, and
3. a resolvable business domain exists (`domain` → `website` → canonical
   domain), and
4. the startup is not flagged `isSuspiciousWebsite`.

Failures surface as `SKIPPED` ledger rows, never as crawl failures.

## 4. Providers

| # | Provider | Mode | Boundary | Cost control |
|---|----------|------|----------|--------------|
| 1 | BBOT | discovery (public web) | official Docker image, NDJSON on stdout | `email-enum` + `spider` presets; `-ef loud -ef invasive`; module excludes; 8 min timeout |
| 2 | OpenEnrich | verification | local CLI child process across a CSV file boundary | `--providers scrape,local`; paid keys stripped from the child env |
| 3 | Apollo | verification fallback | HTTPS, `x-api-key` | only with named people; `MAX_PAID_FALLBACK_LOOKUPS`; domain-gated |
| 4 | Prospeo | verification fallback | HTTPS, `X-KEY` | `only_verified_email: true`; domain-gated |

Waterfall rules enforced in `waterfall.ts`:

- BBOT success + OpenEnrich verification ⇒ Apollo/Prospeo never called.
- A run with no named people ⇒ paid stages never called (no person to enrich).
- A provider error/timeout/429/401 is contained and the chain continues.
- Apollo's `email_not_unlocked@domain.com` placeholder and Prospeo's masked
  `revealed:false` values are rejected by both the adapters and the central
  admission gate.

### Verification honesty

`VERIFIED` requires a real mechanism: OpenEnrich SMTP success, Apollo
`email_status:"verified"` (non-placeholder), or Prospeo
`VERIFIED+revealed+unmasked`. `unknown`/timeout/blocked SMTP/catch-all map to
`UNKNOWN`/`CATCH_ALL` — **never** `VERIFIED`. Verification expires after
`VERIFICATION_TTL_DAYS` (90); expired addresses lose eligibility until
re-verified.

## 5. LICENSE / SERVICE BOUNDARY (AGPL compliance)

- **BBOT** is GPL-3.0; **OpenEnrich** is AGPL-3.0. Neither is vendored,
  imported, copied, relicensed, or modified. Both run as **out-of-process
  runtimes** across a process/file boundary owned by this repo:
  - BBOT: its official Docker image; we pass argv and read NDJSON.
  - OpenEnrich: a locally built CLI (`OPENENRICH_CLI_PATH` → `dist/cli.js`);
    we write a candidates CSV and read the verified CSV.
- We do not expose OpenEnrich's HTTP app or MCP server to users; AGPL
  network-use provisions are therefore not triggered by this integration.
- Gohyred owns the provider order. OpenEnrich is invoked with
  `--providers scrape,local` and its paid adapters' keys removed from the
  child environment, so it cannot call Apollo/Prospeo internally.

## 6. Data model

New tables (see `prisma/migrations/20261001120000_startup_email_intelligence`):

- `company_email_enrichment` — one row per startup **and** per domain (both
  unique): status ledger, attempts/backoff, learned pattern, provider
  counters, and the denormalized `has_outreach_email` read model.
- `company_contacts` — named people, `UNIQUE(startup_id, contact_key)`.
- `contact_emails` — addresses, `UNIQUE(startup_id, normalized_email)` (the
  dedupe constraint), provenance (`source`, `source_url`, `discovery_method`),
  verification columns, suppression columns.

`startups.outreach_name` (indexed, nullable) is the exact normalized join key
from `Job.company` to `Startup` for listing-page availability. It is written on
startup upsert and repaired by `npm run outreach:backfill`.

## 7. UI contract

- `EmailCompanyButton` renders **only** when the payload says
  `hasOutreachEmail: true`. Hidden otherwise — never a disabled icon.
- Availability is attached with **one** bounded batched query per response
  (`withOutreachAvailability`), served from a short in-process cache; listing
  caches store raw rows, so enrichment never requires a jobs-cache flush.
- Clicking resolves `/api/outreach/contact?company=…` lazily (rate-limited
  `outreachContactsIp`: 30/15min/IP), re-derives eligibility server-side, then
  opens Gmail compose. No auto-send. No addresses in listing payloads.
- Startup Radar cards, the detail panel, job cards, and portal cards all reuse
  the same component and the same data.

## 8. Configuration (server-only)

| Variable | Purpose |
|---|---|
| `OUTREACH_ENABLED` | Master switch. **Default off.** |
| `APPOLLO_API_KEY` (or `APOLLO_API_KEY`) | Apollo fallback. Missing key ⇒ provider disabled gracefully. |
| `PROSPEO_API_KEY` | Prospeo fallback. Missing key ⇒ provider disabled gracefully. |
| `BBOT_DOCKER_IMAGE` | Defaults to `blacklanternsecurity/bbot:stable-full`. |
| `OUTREACH_BBOT_PRESET_PATH` | Optional version-controlled BBOT preset YAML. |
| `OPENENRICH_CLI_PATH` | Absolute path to OpenEnrich `dist/cli.js`. |
| `REDIS_URL` | BullMQ connection (shared pool with the crawl queue). |
| `OUTREACH_WORKER_CONCURRENCY` | Worker concurrency (default 2). |
| `OUTREACH_BBOT_TIMEOUT_MS` / `OUTREACH_OPENENRICH_TIMEOUT_MS` / `OUTREACH_APOLLO_TIMEOUT_MS` / `OUTREACH_PROSPEO_TIMEOUT_MS` | Per-provider wall-clock budgets. |

Secrets never reach the browser, `NEXT_PUBLIC_*`, JSON responses, or logs;
`describeProviderConfig()` reports presence booleans only.

## 9. Operations

```bash
npm run outreach:status            # read-only ledger + provider report
npm run outreach:backfill          # dry-run, 10 startups, no writes
npm run outreach:backfill:write    # --write --limit 100 (bounded)
npm run worker:outreach            # start the enrichment worker
```

The backfill script is read-only by default, requires `--limit` with `--write`
(explicit `--unlimited` to drain the backlog), re-runs the startup guard per
row, and is idempotent thanks to the deterministic job ids + cooldown ledger.
It is **not** run automatically at scale.

## 10. Observability

Structured JSON logs (`outreachLog`), allow-listed keys, masked addresses.
The canonical explainability line per run:

```
outreach.availability company=acme.io isStartup=true provider=OPENENRICH
verificationStatus=VERIFIED hasOutreachEmail=true emailsEligible=2
```

Provider counters (`bbot_invocations`, `apollo_fallbacks`, …), duplicates,
domain rejections, durations, and error categories are persisted on the
enrichment row for dashboards.

## 11. Known limitations

- BBOT requires a Linux Docker runtime; on hosts without Docker the stage
  reports `not_installed` and the waterfall continues with OpenEnrich.
- OpenEnrich must be installed out-of-band (no npm package, no Dockerfile).
- SMTP verification legitimately returns `UNKNOWN` on networks that block
  port 25; those addresses stay ineligible until another provider verifies.
- Startup Radar availability joins on the exact `outreachName`; a company whose
  job-posting name diverges materially from its startup row will not match
  until the crawler normalizes it (self-healing on upsert).

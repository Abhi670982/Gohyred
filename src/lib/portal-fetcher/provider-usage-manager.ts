import crypto from "crypto";
import { CrawlerErrorCategory } from "./error-classifier";

export type ProviderCanonicalStatus =
  | "HEALTHY"
  | "DEGRADED"
  | "QUOTA_EXHAUSTED"
  | "RATE_LIMITED"
  | "AUTH_ERROR"
  | "UNAVAILABLE"
  | "DISABLED"
  | "NOT_USED";

export interface ProviderUsageMetric {
  provider: string;
  status: ProviderCanonicalStatus;
  attempts: number;
  successes: number;
  failures: number;
  skipped: number;
  retries: number;
  rateLimits: number;
  accountLimits: number;
  jobsFetched: number;
  lastErrorReason?: string;
}

export interface CostSavingMetrics {
  duplicateRequestsPrevented: number;
  unnecessaryRetriesPrevented: number;
  providersSkipped: number;
  emptyPagesStopped: number;
}

export class ProviderUsageManager {
  private static instance: ProviderUsageManager;

  private requestedFingerprints = new Set<string>();
  private runDisabledProviders = new Map<string, { category: CrawlerErrorCategory; reason: string }>();

  private costSavings: CostSavingMetrics = {
    duplicateRequestsPrevented: 0,
    unnecessaryRetriesPrevented: 0,
    providersSkipped: 0,
    emptyPagesStopped: 0,
  };

  private providerMetrics = new Map<string, ProviderUsageMetric>();

  constructor() {
    this.initProvider("Apify");
    this.initProvider("BrightData");
    this.initProvider("SerpAPI");
    this.initProvider("Direct");
  }

  public static getInstance(): ProviderUsageManager {
    if (!ProviderUsageManager.instance) {
      ProviderUsageManager.instance = new ProviderUsageManager();
    }
    return ProviderUsageManager.instance;
  }

  private initProvider(name: string) {
    if (!this.providerMetrics.has(name)) {
      this.providerMetrics.set(name, {
        provider: name,
        status: "HEALTHY",
        attempts: 0,
        successes: 0,
        failures: 0,
        skipped: 0,
        retries: 0,
        rateLimits: 0,
        accountLimits: 0,
        jobsFetched: 0,
      });
    }
  }

  /**
   * Resets all run-level circuit breakers, request fingerprint caches, and run metrics.
   * Called at the start of every new crawler run.
   */
  public resetRunState() {
    this.requestedFingerprints.clear();
    this.runDisabledProviders.clear();
    this.costSavings = {
      duplicateRequestsPrevented: 0,
      unnecessaryRetriesPrevented: 0,
      providersSkipped: 0,
      emptyPagesStopped: 0,
    };

    for (const [name, metric] of this.providerMetrics.entries()) {
      this.providerMetrics.set(name, {
        ...metric,
        status: "HEALTHY",
        attempts: 0,
        successes: 0,
        failures: 0,
        skipped: 0,
        retries: 0,
        rateLimits: 0,
        accountLimits: 0,
        jobsFetched: 0,
        lastErrorReason: undefined,
      });
    }
  }

  /**
   * Computes a universal SHA256 request fingerprint.
   */
  public getFingerprint(provider: string, source: string, keyword: string, location: string = "India", page: number = 1): string {
    const raw = `${provider.toLowerCase()}:${source.toLowerCase()}:${keyword.toLowerCase().trim()}:${location.toLowerCase().trim()}:${page}`;
    return crypto.createHash("sha256").update(raw).digest("hex");
  }

  /**
   * Evaluates if a provider request can proceed for the specified tuple.
   */
  public canUseProvider(
    provider: string,
    source: string,
    keyword: string,
    location: string = "India",
    page: number = 1
  ): { allowed: boolean; reason?: string } {
    this.initProvider(provider);

    // 1. Circuit Breaker Check
    if (this.runDisabledProviders.has(provider)) {
      const info = this.runDisabledProviders.get(provider)!;
      this.recordSkipped(provider, info.reason);
      return { allowed: false, reason: info.reason };
    }

    // 2. Duplicate Fingerprint Check
    const fp = this.getFingerprint(provider, source, keyword, location, page);
    if (this.requestedFingerprints.has(fp)) {
      this.costSavings.duplicateRequestsPrevented++;
      this.recordSkipped(provider, "DUPLICATE_REQUEST");
      return { allowed: false, reason: "DUPLICATE_REQUEST" };
    }

    return { allowed: true };
  }

  /**
   * Registers a fingerprint as requested during the current run.
   */
  public markFingerprintRequested(provider: string, source: string, keyword: string, location: string = "India", page: number = 1) {
    const fp = this.getFingerprint(provider, source, keyword, location, page);
    this.requestedFingerprints.add(fp);
  }

  public recordAttempt(provider: string, retriesUsed: number = 0) {
    this.initProvider(provider);
    const m = this.providerMetrics.get(provider)!;
    m.attempts++;
    m.retries += retriesUsed;
  }

  public setProviderCanonicalStatus(provider: string, status: ProviderCanonicalStatus, reason?: string) {
    this.initProvider(provider);
    const m = this.providerMetrics.get(provider)!;
    m.status = status;
    if (reason) m.lastErrorReason = reason;
  }

  public recordSuccess(provider: string, jobCount: number) {
    this.initProvider(provider);
    const m = this.providerMetrics.get(provider)!;
    m.successes++;
    m.jobsFetched += jobCount;
    if (m.status !== "DISABLED" && m.status !== "QUOTA_EXHAUSTED" && m.status !== "AUTH_ERROR") {
      m.status = "HEALTHY";
    }
  }

  public recordFailure(provider: string, category: CrawlerErrorCategory, errorMessage: string) {
    this.initProvider(provider);
    const m = this.providerMetrics.get(provider)!;
    m.failures++;
    m.lastErrorReason = errorMessage;

    if (category === "ACCOUNT_LIMIT") {
      m.accountLimits++;
      m.status = "QUOTA_EXHAUSTED";
      this.disableForRun(provider, category, errorMessage);
    } else if (category === "AUTH_ERROR" || category === "FORBIDDEN") {
      m.status = category === "AUTH_ERROR" ? "AUTH_ERROR" : "DISABLED";
      this.disableForRun(provider, category, errorMessage);
    } else if (category === "RATE_LIMITED") {
      m.rateLimits++;
      m.status = "RATE_LIMITED";
    }
  }

  public recordSkipped(provider: string, reason: string) {
    this.initProvider(provider);
    const m = this.providerMetrics.get(provider)!;
    m.skipped++;
    this.costSavings.providersSkipped++;
  }

  public recordUnnecessaryRetriesPrevented(count: number = 1) {
    this.costSavings.unnecessaryRetriesPrevented += count;
  }

  public recordEmptyPageStopped() {
    this.costSavings.emptyPagesStopped++;
  }

  /**
   * Disables a provider globally for the remainder of the current crawl run.
   */
  public disableForRun(provider: string, category: CrawlerErrorCategory, reason: string) {
    this.initProvider(provider);
    this.runDisabledProviders.set(provider, { category, reason });
    const m = this.providerMetrics.get(provider)!;
    if (category === "ACCOUNT_LIMIT") {
      m.status = "QUOTA_EXHAUSTED";
    } else if (category === "AUTH_ERROR") {
      m.status = "AUTH_ERROR";
    } else {
      m.status = "DISABLED";
    }
    m.lastErrorReason = reason;
  }

  public isProviderDisabled(provider: string): boolean {
    return this.runDisabledProviders.has(provider);
  }

  public getDisabledReason(provider: string): string | undefined {
    return this.runDisabledProviders.get(provider)?.reason;
  }

  public getMetrics(): {
    providers: Record<string, ProviderUsageMetric>;
    costSavings: CostSavingMetrics;
  } {
    const providersObj: Record<string, ProviderUsageMetric> = {};
    for (const [name, metric] of this.providerMetrics.entries()) {
      providersObj[name] = { ...metric };
    }
    return {
      providers: providersObj,
      costSavings: { ...this.costSavings },
    };
  }
}

export const providerUsageManager = ProviderUsageManager.getInstance();

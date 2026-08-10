import { JobPortalSource, PortalUnifiedJob } from "../adapters/base-adapter";
import { CrawlerErrorCategory } from "../error-classifier";

export interface JobProviderFetchParams {
  source: JobPortalSource;
  keywords: string[];
  location?: string;
  page: number;
}

export interface JobProviderResult {
  status: "SUCCESS" | "NO_DATA" | "FAILED";
  jobs: any[]; // Raw jobs fetched
  unifiedJobs?: PortalUnifiedJob[]; // Mapped unified jobs
  provider: string;
  source: JobPortalSource;
  error?: string;
  errorCategory?: CrawlerErrorCategory;
  retryCount: number;
  requestCount: number;
  skipped?: boolean;
  skipReason?: string;
}

export interface JobProvider {
  readonly name: string;
  supportsSource(source: JobPortalSource): boolean;
  fetchJobs(params: JobProviderFetchParams): Promise<JobProviderResult>;
}

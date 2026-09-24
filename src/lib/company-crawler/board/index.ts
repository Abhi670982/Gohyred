/**
 * Company Careers Crawler V2 — board-mode public surface.
 *
 * Export list is intentionally small: the feature-flag decision, the
 * orchestrator, and the board ingest/discovery entry points plus all pure
 * helpers used by the offline test suite.
 */

export type * from "./types";
export {
  isBoardCrawlerEnabled,
  getCareersCrawlerMode,
  CAREERS_BOARD_CRAWLER_ENABLED,
  LEGACY_COMPANY_MODE,
  DISCOVERY_BOARD_MODE,
  parseRetryAfterSeconds,
  boundedBackoffMs,
} from "./constants";
export type { CareersCrawlerMode } from "./constants";
export { runBoardCrawl, crawlOneBoard, selectDueBoards, computeNextEligibleCrawlAt, shouldRetireBoard, isPermanentBoardNotFoundErrorMessage } from "./crawler";
export {
  addCareerBoard,
  discoverCareerBoards,
  isSupportedBoardProvider,
  planRegistrySeed,
  planUrlDiscovery,
  SUPPORTED_BOARD_PROVIDERS,
} from "./discovery";
export {
  planBatchPersist,
  planBoardClosures,
  withConcurrentLimit,
  prismaTypeFor,
} from "./persist";
export {
  normalizeGreenhouseBoardJob,
  fetchGreenhouseBoardJobs,
  deriveBoardContentSignal,
  fetchGreenhouseBoardMeta,
} from "./greenhouse-v2";
export {
  humanizeBoardId,
  deriveExperienceLevel,
  buildBoardJobWrite,
  deriveContentSignalFrom,
} from "./providers/identity";
export { detectBoardFromUrl } from "./providers/detect";
export {
  getBoardProviderDriver,
  isRegisteredBoardProvider,
  isBoardAttemptable,
  fetchBoardJobsForProvider,
  normalizeBoardJobForProvider,
  contentSignalDateKeysFor,
} from "./providers/registry";
export { UnsupportedProviderError } from "./providers/registry-types";
export type { BoardProviderDriver, BoardProviderContext, BoardRowLike, BoardForNormalize } from "./providers/registry-types";
export type { BoardJobWrite, BoardRunMetrics, CareerBoardRow, BoardCrawlOutcome } from "./types";
/**
 * Company Careers Crawler V2 — Greenhouse board driver.
 *
 * Thin re-export shim: the implementation lives in ./providers/greenhouse.
 * Kept so the original public surface (and existing tests) keeps importing
 * from this stable path: RawGreenhouseJob, GreenhouseBoardMeta,
 * humanizeBoardId, deriveExperienceLevel, fetchGreenhouseBoardJobs,
 * fetchGreenhouseBoardMeta, normalizeGreenhouseBoardJob,
 * deriveBoardContentSignal.
 */

export { greenhouseDriver } from "./providers/greenhouse";
export {
  fetchGreenhouseBoardJobs,
  fetchGreenhouseBoardMeta,
  normalizeGreenhouseBoardJob,
  deriveBoardContentSignal,
} from "./providers/greenhouse";
export { humanizeBoardId, deriveExperienceLevel } from "./providers/identity";
export type { RawGreenhouseJob, GreenhouseBoardMeta } from "./providers/greenhouse";
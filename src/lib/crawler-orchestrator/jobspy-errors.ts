/**
 * JobSpy — Error Taxonomy
 *
 * The JobSpy pipeline spans five failure domains (Node, filesystem, Python
 * runtime, Python worker, Postgres). Collapsing all of them into
 * "Crawler failed" left operators unable to tell an un-provisioned virtualenv
 * apart from a blocked job board, so every failure now carries a stable code.
 *
 * Codes are part of the operator contract: logs, the CLI summary and the
 * unified orchestrator all surface the same string, and the message tells the
 * operator exactly what to fix.
 */

export const JOBSPY_ERROR_CODES = [
  /** The venv directory, its Python binary, or the worker script is missing. */
  "ENVIRONMENT_NOT_READY",
  /** No Python interpreter could be located on this platform. */
  "PYTHON_NOT_FOUND",
  /** Python runs, but the `jobspy` package is not importable inside the venv. */
  "JOBSPY_NOT_INSTALLED",
  /** The Python worker was launched but exited non-zero or produced no output. */
  "JOBSPY_EXECUTION_FAILED",
  /** One requested job board could not be scraped. Isolated per site. */
  "SITE_FAILED",
  /** The worker's JSON payload was missing or structurally invalid. */
  "PARSE_FAILED",
  /** A job failed a business validation rule (title/company/date/site). */
  "VALIDATION_FAILED",
  /** Prisma read/write failed while deduplicating or persisting. */
  "DATABASE_FAILED",
] as const;

export type JobSpyErrorCode = (typeof JOBSPY_ERROR_CODES)[number];

export interface JobSpyErrorInit {
  /** Actionable remediation shown verbatim to the operator. */
  remedy?: string;
  /** Site this error is scoped to, when applicable. */
  site?: string;
  cause?: unknown;
}

/**
 * A JobSpy pipeline failure with a machine-readable code.
 *
 * `message` describes what broke; `remedy` describes what to run. Both are
 * logged. Serialization intentionally drops `cause` and any attached payload
 * so stack traces or env values can never leak into crawler-run records.
 */
export class JobSpyError extends Error {
  readonly code: JobSpyErrorCode;
  readonly remedy?: string;
  readonly site?: string;

  constructor(code: JobSpyErrorCode, message: string, init: JobSpyErrorInit = {}) {
    super(message);
    this.name = "JobSpyError";
    this.code = code;
    this.remedy = init.remedy;
    this.site = init.site;
    if (init.cause !== undefined) {
      (this as { cause?: unknown }).cause = init.cause;
    }
  }

  /** Single-line operator-facing form: `CODE: message | Fix: remedy`. */
  toOperatorString(): string {
    const site = this.site ? ` [site=${this.site}]` : "";
    const remedy = this.remedy ? ` | Fix: ${this.remedy}` : "";
    return `${this.code}${site}: ${this.message}${remedy}`;
  }
}

export function isJobSpyError(value: unknown): value is JobSpyError {
  return value instanceof JobSpyError;
}

/** Normalize any thrown value into a `JobSpyError` with the given fallback code. */
export function toJobSpyError(
  value: unknown,
  fallbackCode: JobSpyErrorCode = "JOBSPY_EXECUTION_FAILED"
): JobSpyError {
  if (isJobSpyError(value)) return value;
  const message = value instanceof Error ? value.message : String(value);
  return new JobSpyError(fallbackCode, message, { cause: value });
}

/** SkillCheck shared domain types. Client-safe — contains no answer keys. */

export type Difficulty = "Beginner" | "Intermediate" | "Advanced";
export type TestStatus = "draft" | "published" | "archived";

export interface SkillDTO {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  category: string;
  icon: string | null;
  status: "active" | "inactive";
  sort_order: number;
}

export interface TestSummaryDTO {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  difficulty: Difficulty;
  question_count: number;
  duration_seconds: number;
  skill: { name: string; slug: string; icon: string | null; category: string };
}

export interface TestDetailDTO extends TestSummaryDTO {
  passing_score: number;
  max_attempts: number;
  retake_cooldown_hours: number;
  instructions: string | null;
  topics: string[];
  leaderboard_enabled: boolean;
  certificate_enabled: boolean;
  /** Real aggregates only; null means "hide the metric". */
  stats: { attempt_count: number | null; avg_percentage: number | null };
  /** Server-computed effective policy for the requesting user (null if unavailable). */
  policy?: EffectivePolicyDTO | null;
}

export interface AttemptQuestionDTO {
  question_id: string;
  order: number;
  text: string;
  /** Options with keys, option ORDER as stored for this attempt. */
  options: { key: string; text: string }[];
  topic: string | null;
}

export interface AttemptStateDTO {
  attempt_id: string;
  test: { slug: string; title: string; difficulty: Difficulty; duration_seconds: number };
  questions: AttemptQuestionDTO[];
  answers: Record<string, string>; // questionId -> selectedKey
  remaining_seconds: number;
  expires_at: string;
  submitted: boolean;
}

/**
 * Effective, user-specific test policy computed SERVER-SIDE.
 * The single source of truth is getEffectiveTestPolicy() in policy.ts —
 * the UI renders these fields but never derives them.
 */
export interface EffectivePolicyDTO {
  /** Test is published and its skill is active. */
  test_available: boolean;
  /** Configured maximum qualifying attempts (submitted + expired). */
  attempts_allowed: number;
  /** Qualifying attempts already used by this user on this test. */
  attempts_used: number;
  attempts_remaining: number;
  /** User has an in-progress attempt (resume, never duplicate). */
  has_active_attempt: boolean;
  active_attempt_id: string | null;
  /** Cooldown currently blocks a new attempt. */
  cooldown_active: boolean;
  /** ISO timestamp when the next attempt becomes allowed (cooldown active). */
  cooldown_ends_at: string | null;
  cooldown_remaining_seconds: number;
  /** Server verdict: may a start/retake proceed right now? */
  retake_allowed: boolean;
  /** Machine-readable block reason when retake_allowed is false. */
  blocked_reason:
    | "ATTEMPT_LIMIT_REACHED"
    | "COOLDOWN_ACTIVE"
    | "TEST_UNAVAILABLE"
    | null;
  certificate_eligible: boolean;
  leaderboard_eligible: boolean;
  /** Configured cooldown for display ("24h"), never hardcoded client-side. */
  retake_cooldown_hours: number;
}

export interface ResultDTO {
  attempt_id: string;
  test_slug: string;
  test_title: string;
  skill_name: string;
  skill_slug: string;
  score: number;
  total: number;
  percentage: number;
  passed: boolean;
  level: string;
  time_taken_seconds: number;
  correct_count: number;
  incorrect_count: number;
  accuracy: number;
  strengths: string[];
  improvements: string[];
  next_test: { slug: string; title: string; difficulty: Difficulty } | null;
  certificate: {
    id: string;
    number: string;
    verification_token: string;
    status: "active" | "revoked";
  } | null;
  /** Effective policy for THIS user on THIS test at result time. */
  policy: EffectivePolicyDTO | null;
}

export interface LeaderboardEntryDTO {
  rank: number;
  user_id: string;
  display_name: string;
  avatar_url: string | null;
  percentage: number;
  time_taken_seconds: number;
  completed_at: string;
  test_slug: string;
  test_title: string;
}

export type LeaderboardScope = "all" | "weekly" | "monthly";

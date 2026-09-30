import type { Difficulty } from "./types";

/** Gohyred's own assessment labels — no external accreditation implied. */
export const LEVELS: { min: number; label: string }[] = [
  { min: 95, label: "Expert" },
  { min: 85, label: "Advanced" },
  { min: 70, label: "Proficient" },
  { min: 50, label: "Foundation" },
  { min: 0, label: "Attempted" },
];

export function levelForPercentage(pct: number): string {
  return LEVELS.find((l) => pct >= l.min)?.label ?? "Attempted";
}

export const DIFFICULTY_ORDER: Record<Difficulty, number> = {
  Beginner: 0,
  Intermediate: 1,
  Advanced: 2,
};

export function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  if (m === 0) return `${s}s`;
  return `${m}m ${s.toString().padStart(2, "0")}s`;
}

export function formatClock(seconds: number): string {
  const clamped = Math.max(0, seconds);
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  return `${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
}

/**
 * Fixed display labels for MCQ options. Labels NEVER change order —
 * only the content mapped to each label is randomized per attempt.
 */
export const OPTION_KEYS = ["A", "B", "C", "D"] as const;

/**
 * Randomize option CONTENT while keeping display labels fixed A→B→C→D.
 *
 * Input : original options [{key:'A',text:'WHERE'},...] + original correct key.
 * Output: display options in fixed label order with shuffled content, plus the
 *         NEW key whose content is the correct answer (for server scoring).
 *
 * Example:
 *   original  A=WHERE B=GROUP BY C=HAVING D=ORDER BY, correct=C
 *   display   A=ORDER BY B=HAVING C=WHERE D=GROUP BY, answerKey='B'
 */
export function assignOptionKeys(
  options: { key: string; text: string }[],
  correctKey: string | null
): { options: { key: string; text: string }[]; answerKey: string | null } {
  const texts = options.map((o) => o.text);
  const correctText = options.find((o) => o.key === correctKey)?.text ?? null;
  const shuffled = shuffle(texts);
  return {
    options: shuffled.map((text, i) => ({ key: OPTION_KEYS[i], text })),
    answerKey: correctText !== null ? OPTION_KEYS[shuffled.indexOf(correctText)] : null,
  };
}

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** "GH-SC-4F9K2Q"-style short human-readable certificate number. */
export function certificateNumber(): string {
  const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  let n = "";
  for (let i = 0; i < 6; i++) {
    n += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return `GH-SC-${n}`;
}

/** URL-safe opaque verification token. */
export function verificationToken(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

import { cn } from "@/lib/utils";

/**
 * SkillLogo — recognizable technology marks for SkillCheck cards.
 * Local inline SVGs only: no external URLs, no network requests, no emoji.
 * sizing is controlled by the caller; marks keep a 1:1 ratio and never stretch.
 */

type MarkProps = { className?: string };
type MarkComponent = (p: MarkProps) => React.ReactElement;

function JavaScriptMark({ className }: MarkProps) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <rect width="32" height="32" rx="6" fill="#F7DF1E" />
      <path
        d="M21.4 25c.6 1 1.7 1.8 3.5 1.8 1.5 0 2.6-.7 2.6-1.9 0-1.3-.9-1.8-2.6-2.6l-.9-.4c-2.6-1.1-4.3-2.5-4.3-5.4 0-2.7 2-4.7 5.2-4.7 2.3 0 3.9.8 5 2.9l-2.7 1.8c-.6-1-1.2-1.5-2.3-1.5s-1.8.7-1.8 1.5c0 1.1.7 1.5 2.2 2.2l.9.4c3 1.3 4.7 2.6 4.7 5.6 0 3.2-2.5 5-5.9 5-3.3 0-5.4-1.6-6.5-3.6L21.4 25z"
        fill="#111"
        transform="translate(-3.5 -1.5) scale(0.92)"
      />
      <path
        d="M8.6 12.2h3.4v10.2c0 1.6.8 2.2 2 2.2.6 0 1.2-.1 1.7-.3l.4 2.6c-.8.3-1.8.5-2.9.5-2.9 0-4.6-1.5-4.6-4.9V12.2z"
        fill="#111"
      />
    </svg>
  );
}

function TypeScriptMark({ className }: MarkProps) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <rect width="32" height="32" rx="6" fill="#3178C6" />
      <path
        d="M18.6 16.9h-4.2v13h-2.9v-13H7.3v-2.4h11.3v2.4z"
        fill="#fff"
        transform="translate(2.5 0) scale(0.78) translate(4 5)"
      />
      <path
        d="M9.2 14.5h3.1v9.2c0 1.4.6 2 1.8 2 .5 0 1-.1 1.5-.3l.4 2.3c-.7.3-1.6.5-2.6.5-2.6 0-4.2-1.4-4.2-4.4v-9.3z"
        fill="#fff"
      />
      <path
        d="M19.8 23.9c.6.9 1.5 1.6 3 1.6 1.3 0 2.2-.6 2.2-1.6 0-1.1-.8-1.6-2.3-2.2l-.8-.3c-2.2-.9-3.7-2.1-3.7-4.6 0-2.3 1.8-4 4.4-4 1.9 0 3.3.7 4.3 2.4l-2.3 1.5c-.5-.8-1-1.2-1.9-1.2s-1.5.5-1.5 1.3c0 .9.6 1.3 1.9 1.8l.8.3c2.6 1.1 4 2.2 4 4.7 0 2.7-2.1 4.2-5 4.2-2.8 0-4.6-1.3-5.5-3l2.4-1.9z"
        fill="#fff"
      />
    </svg>
  );
}

function ReactMark({ className }: MarkProps) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <ellipse cx="16" cy="16" rx="13" ry="5.2" fill="none" stroke="#61DAFB" strokeWidth="1.8" />
      <ellipse cx="16" cy="16" rx="13" ry="5.2" fill="none" stroke="#61DAFB" strokeWidth="1.8" transform="rotate(60 16 16)" />
      <ellipse cx="16" cy="16" rx="13" ry="5.2" fill="none" stroke="#61DAFB" strokeWidth="1.8" transform="rotate(120 16 16)" />
      <circle cx="16" cy="16" r="2.8" fill="#61DAFB" />
    </svg>
  );
}

function Html5Mark({ className }: MarkProps) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <path d="M5 3h22l-2 22.5L16 29l-9-3.5L5 3z" fill="#E34F26" />
      <path d="M16 5.5v21.4l7.3-2.8L25 5.5H16z" fill="#EF652A" />
      <path
        d="M10.2 9.5h11.6l-.3 2.8H13.5l.2 2.8h7.6l-.7 8.2-4.6 1.5-4.6-1.5-.3-3.5h2.8l.2 1.7 1.9.6 1.9-.6.2-2.4h-7.4l-.6-9.6z"
        fill="#fff"
      />
    </svg>
  );
}

function Css3Mark({ className }: MarkProps) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <path d="M5 3h22l-2 22.5L16 29l-9-3.5L5 3z" fill="#1572B6" />
      <path d="M16 5.5v21.4l7.3-2.8L25 5.5H16z" fill="#33A9DC" />
      <path
        d="M10.2 9.5h11.6l-.3 2.8H13.4l.2 2.8h7.7l-.7 8.2-4.6 1.5-4.6-1.5-.3-3.5h2.8l.2 1.7 1.9.6 1.9-.6.2-2.4h-7.4l-.6-9.6z"
        fill="#fff"
      />
    </svg>
  );
}

function SqlMark({ className }: MarkProps) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <ellipse cx="16" cy="7.5" rx="10" ry="4" fill="#38BDF8" />
      <path d="M6 7.5v8.5c0 2.2 4.5 4 10 4s10-1.8 10-4V7.5c0 2.2-4.5 4-10 4S6 9.7 6 7.5z" fill="#0EA5E9" />
      <path d="M6 16v8.5c0 2.2 4.5 4 10 4s10-1.8 10-4V16c0 2.2-4.5 4-10 4S6 18.2 6 16z" fill="#0369A1" />
    </svg>
  );
}

function DsaMark({ className }: MarkProps) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <circle cx="8" cy="8" r="3" fill="#8B5CF6" />
      <circle cx="24" cy="8" r="3" fill="#8B5CF6" />
      <circle cx="8" cy="24" r="3" fill="#8B5CF6" />
      <circle cx="24" cy="24" r="3" fill="#8B5CF6" />
      <circle cx="16" cy="16" r="3.2" fill="#6D28D9" />
      <path
        d="M10 10l4 4M22 10l-4 4M10 22l4-4M22 22l-4-4"
        stroke="#A78BFA"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
}

function PythonMark({ className }: MarkProps) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <path
        d="M16 3c-3.6 0-5.8 1.6-5.8 4v3h6v1H7.5C4.9 11 3 13 3 16s1.9 5 4.5 5H10v-3.4c0-2.4 2.1-4.6 4.6-4.6h5.9c2.1 0 3.5-1.5 3.5-3.6V7c0-2.5-2.3-4-8-4zm-2.2 2.4a1.2 1.2 0 110 2.4 1.2 1.2 0 010-2.4z"
        fill="#3776AB"
      />
      <path
        d="M16 29c3.6 0 5.8-1.6 5.8-4v-3h-6v-1h8.7c2.6 0 4.5-2 4.5-5s-1.9-5-4.5-5H22v3.4c0 2.4-2.1 4.6-4.6 4.6h-5.9c-2.1 0-3.5 1.5-3.5 3.6V25c0 2.5 2.3 4 8 4zm2.2-2.4a1.2 1.2 0 110-2.4 1.2 1.2 0 010 2.4z"
        fill="#FFD43B"
      />
    </svg>
  );
}

function NodeMark({ className }: MarkProps) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <path
        d="M16 2.8L4.5 9.4v13.2L16 29.2l11.5-6.6V9.4L16 2.8z"
        fill="#539E43"
      />
      <path d="M16 2.8v26.4l11.5-6.6V9.4L16 2.8z" fill="#2F7B2C" opacity="0.55" />
    </svg>
  );
}

const MARKS: Record<string, MarkComponent> = {
  sql: SqlMark,
  javascript: JavaScriptMark,
  js: JavaScriptMark,
  typescript: TypeScriptMark,
  ts: TypeScriptMark,
  react: ReactMark,
  html: Html5Mark,
  html5: Html5Mark,
  css: Css3Mark,
  css3: Css3Mark,
  python: PythonMark,
  node: NodeMark,
  nodejs: NodeMark,
  dsa: DsaMark,
};

/** Deterministic fallback mark: monogram on a muted brand-tinted tile. */
const FALLBACK_TINTS = [
  "bg-blue-500/10 text-blue-600 dark:text-blue-400",
  "bg-violet-500/10 text-violet-600 dark:text-violet-400",
  "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
  "bg-amber-500/15 text-amber-600 dark:text-amber-400",
];

function fallbackTint(seed: string) {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return FALLBACK_TINTS[h % FALLBACK_TINTS.length];
}

export function SkillLogo({
  name,
  slug,
  className,
}: {
  name: string;
  slug?: string | null;
  className?: string;
}) {
  const markKey =
    (slug ?? "").toLowerCase().replace(/[^a-z]/g, "") ||
    name.toLowerCase().replace(/[^a-z]/g, "");
  const Mark = MARKS[markKey];

  if (Mark) {
    return <Mark className={cn("shrink-0", className ?? "h-10 w-10")} />;
  }
  const initials = name
    .split(/[\s&-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("");
  return (
    <span
      aria-hidden="true"
      className={cn(
        "flex shrink-0 items-center justify-center rounded-lg font-semibold",
        fallbackTint(markKey || name),
        className ?? "h-10 w-10 text-sm"
      )}
    >
      {initials || name.slice(0, 2).toUpperCase()}
    </span>
  );
}

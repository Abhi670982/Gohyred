/**
 * certificate-fields.ts — SINGLE AUTHORITATIVE FIELD MAP for the universal
 * Gohyred SkillCheck certificate overlay.
 *
 * Every coordinate is expressed in PIXELS OF THE MASTER TEMPLATE CANVAS
 * (1491 × 1055 — the active uploaded artwork's intrinsic size). The PDF
 * renderer and the browser preview BOTH position fields from this map, so
 * they can never drift apart.
 *
 * Anchors were MEASURED from the active template (v3) via luminance band
 * analysis (scripts/skillcheck/analyze-template.mjs) — not guessed:
 *
 *   static bands (y px):  brand 68–130 · title 177–288 · "PRESENTED TO"
 *   355–367 · [NAME BLANK 367–486] · "completing the" 486–499 ·
 *   [SKILL BLANK 499–588] · proficiency 588–601 · panel labels 648–668
 *   (SCORE x≈401 · LEVEL x≈723 · DATE x≈1050) · [PANEL VALUES 668–767] ·
 *   lower band 767–905 (ID label 788–802, URL label 840–854, x 189–568 ·
 *   QR box x 683–805, y 760–873 · signature/seal static right) · footer 943–990
 *
 * If a NEW template with different geometry is uploaded, re-run the analyzer
 * and update this map — the only place coordinates live.
 */

export const TEMPLATE_CANVAS = {
  width: 1491,
  height: 1055,
} as const;

/** Uniform PDF scale: canvas px → A4 landscape (297mm wide). 297mm @96dpi = 1122.52px. */
export const PDF_SCALE = 1122.52 / TEMPLATE_CANVAS.width; // ≈ 0.75302
/** Resulting PDF page height in mm (preserves the template ratio exactly). */
export const PDF_HEIGHT_MM = +((TEMPLATE_CANVAS.height * PDF_SCALE * 25.4) / 96).toFixed(2); // ≈ 210.15

export type FieldAlign = "left" | "center";

export interface FieldAnchor {
  /** Horizontal anchor px. For center-aligned fields this is the CENTER x. */
  x: number;
  /** Vertical anchor px: the vertical CENTER of the text line/region. */
  y: number;
  /** Max render width px (text is shrunk/wrapped to fit inside). */
  width: number;
  /** Region height px (informational; bounds wrapping). */
  height: number;
  align: FieldAlign;
  maxFont: number;
  minFont: number;
  weight: 400 | 600 | 700;
  serif: boolean;
  color: string;
}

const NAVY = "#13233F";
const BLUE = "#1D4ED8";
const MUTED = "#4A5568";

export const FIELD_ANCHORS: {
  candidateName: FieldAnchor;
  skillName: FieldAnchor;
  score: FieldAnchor;
  level: FieldAnchor;
  assessmentDate: FieldAnchor;
  certificateId: FieldAnchor;
  verificationUrl: FieldAnchor;
  footerVerificationUrl: FieldAnchor;
  qrCode: { x: number; y: number; size: number };
} = {
  // Name band: 367–486 → vertical center 426.
  candidateName: {
    x: 745, y: 426, width: 980, height: 112,
    align: "center", maxFont: 58, minFont: 30, weight: 700, serif: true, color: NAVY,
  },
  // Skill band: 499–588 → center 543.
  skillName: {
    x: 745, y: 543, width: 900, height: 84,
    align: "center", maxFont: 36, minFont: 20, weight: 700, serif: true, color: BLUE,
  },
  // Result panel: borders y=634…730; labels 648–668; VALUE ZONE 668–730 →
  // values vertically centered at y=699 (not near the bottom border).
  score: {
    x: 401, y: 699, width: 300, height: 58,
    align: "center", maxFont: 30, minFont: 16, weight: 700, serif: true, color: NAVY,
  },
  level: {
    x: 723, y: 699, width: 300, height: 58,
    align: "center", maxFont: 30, minFont: 16, weight: 700, serif: true, color: NAVY,
  },
  assessmentDate: {
    x: 1050, y: 699, width: 360, height: 58,
    align: "center", maxFont: 26, minFont: 13, weight: 700, serif: true, color: NAVY,
  },
  // Lower-left rows: labels occupy x 190–296 (ID) / 189–322 (URL) on rows
  // 788–802 and 840–854. Values go in the blank area RIGHT of each label,
  // on the SAME row (measured blank runs 296–619 and 322–620).
  certificateId: {
    x: 310, y: 795, width: 300, height: 30,
    align: "left", maxFont: 20, minFont: 12, weight: 700, serif: false, color: NAVY,
  },
  verificationUrl: {
    x: 328, y: 847, width: 284, height: 40,
    align: "left", maxFont: 12, minFont: 8, weight: 400, serif: false, color: MUTED,
  },
  // Footer: static label "Verify this certificate at:" band 977–993; its
  // dedicated blank line is 995–1030 → centered at y=1012.
  footerVerificationUrl: {
    x: 745, y: 1012, width: 800, height: 30,
    align: "center", maxFont: 14, minFont: 8, weight: 400, serif: false, color: MUTED,
  },
  // QR box measured on the artwork: 683–805 × 760–873. Unchanged (correct).
  qrCode: { x: 688, y: 760, size: 114 },
};

const SERIF_STACK = `'Playfair Display', Georgia, 'Times New Roman', serif`;
const SANS_STACK = `Arial, Helvetica, sans-serif`;

export function fontFamilyFor(f: FieldAnchor): string {
  return f.serif ? SERIF_STACK : SANS_STACK;
}

/**
 * Bounded font fitting: start at maxFont and shrink until the text fits the
 * anchor width (approximate advance-width model), never below minFont.
 * Deterministic — same input, same size, on every render surface.
 */
export function fitFontSize(text: string, f: FieldAnchor): number {
  const chars = [...text];
  // Rough advance width factors relative to font size.
  const avg = f.serif ? 0.52 : 0.54;
  let size = f.maxFont;
  while (size > f.minFont && chars.length * size * avg > f.width) {
    size -= 0.5;
  }
  return Math.max(f.minFont, size);
}

/** Short human date used on certificates, e.g. "30 September 2026". */
export function certificateDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

/**
 * Canonical public verification URL. Uses the human-readable certificate
 * NUMBER (GH-SC-XXXXXX) — short enough to fit the lower-left value region on
 * one line, and matches the spec format /verify/GH-SC-GA8SCY. The verify
 * route resolves BOTH certificate_number and verification_token.
 */
export function certificateVerificationUrl(certificateNumber: string): string {
  const base = publicSiteUrl();
  return `${base}/verify/${encodeURIComponent(certificateNumber)}`;
}

/** Public base URL with a production safety guard against localhost. */
export function publicSiteUrl(): string {
  const raw = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "") ?? "https://www.gohyred.com";
  const isLocal = /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0)/.test(raw);
  if (isLocal && process.env.NODE_ENV === "production") {
    return "https://www.gohyred.com"; // never persist localhost into real certs
  }
  return raw;
}

/** Legacy alias — token-based URL still resolves (kept for old links). */
export function verificationUrlFor(token: string): string {
  return `${publicSiteUrl()}/verify/${token}`;
}

/**
 * Candidate identity validation (§11): reject missing/placeholder names.
 * "Candidate" is only acceptable if it is genuinely the user's display name
 * (checked by the caller via exact DB value, not by this guard).
 */
const PLACEHOLDER_NAMES =
  /^(candidate|gohyred candidate|\[candidate name\]|unnamed|unknown|n\/a|test user)$/i;

export function isTrustedCandidateName(name: unknown): name is string {
  return (
    typeof name === "string" &&
    name.trim().length >= 2 &&
    name.trim().length <= 80 &&
    !PLACEHOLDER_NAMES.test(name.trim())
  );
}

/**
 * Pre-render validation (§12): every dynamic value must be real — no
 * placeholder text, no debug strings — before the PDF is finalized.
 */
export function validateCertificateData(d: {
  candidateName: string;
  skillName: string;
  testTitle: string;
  percentage: number;
  level: string;
  certificateNumber: string;
  verificationUrl: string;
}): void {
  if (!isTrustedCandidateName(d.candidateName))
    throw new Error(`Untrusted candidate name: "${d.candidateName}" — refusing to issue certificate`);
  if (!d.skillName?.trim()) throw new Error("Missing skill name");
  if (!Number.isFinite(d.percentage) || d.percentage < 0 || d.percentage > 100)
    throw new Error(`Invalid percentage: ${d.percentage}`);
  if (!d.level?.trim()) throw new Error("Missing level");
  if (!/^GH-SC-[A-Z0-9]{6}$/.test(d.certificateNumber))
    throw new Error(`Invalid certificate number: "${d.certificateNumber}"`);
  if (!/^https:\/\//.test(d.verificationUrl))
    throw new Error(`Verification URL must be https: "${d.verificationUrl}"`);
  if (/localhost|127\.0\.0\.1/.test(d.verificationUrl) && process.env.NODE_ENV === "production")
    throw new Error("Refusing to issue a production certificate with a localhost URL");
  const placeholders = /\[(candidate name|skill name|score|level|date|certificate id|verification url|qr code)\]/i;
  const combined = `${d.candidateName} ${d.skillName} ${d.testTitle} ${d.level}`;
  if (placeholders.test(combined))
    throw new Error("Placeholder text detected in certificate data");
}

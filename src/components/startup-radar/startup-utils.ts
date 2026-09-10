/**
 * Format a Prisma FundingStage enum value into a human-readable label.
 * e.g. "series_a" → "Series A", "bootstrapped" → "Bootstrapped"
 */
export function formatFundingStage(stage: string): string {
  return stage
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

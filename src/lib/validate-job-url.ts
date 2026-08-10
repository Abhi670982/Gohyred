import { PORTAL_CANONICAL_DOMAINS, getDomainFromUrl, validateJobSourceIntegrity, isValidJobUrl } from "./job-url-integrity";

export const CANONICAL_DOMAINS = PORTAL_CANONICAL_DOMAINS;

export { getDomainFromUrl };

export function validateJobSourceUrl(source: string, url?: string | null): boolean {
  if (!url) return false;
  if (!isValidJobUrl(url)) return false;
  const result = validateJobSourceIntegrity(source, url);
  return result.isValid;
}


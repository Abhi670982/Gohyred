import { JobLocation } from "../types/normalizedJob";

export interface ParsedIndiaLocationResult {
  location: JobLocation;
  isIndiaMatch: boolean;
}



function extractCity(locLower: string): string | undefined {
  if (locLower.includes("bengaluru") || locLower.includes("bangalore")) return "Bengaluru";
  if (locLower.includes("hyderabad")) return "Hyderabad";
  if (locLower.includes("gurgaon") || locLower.includes("gurugram")) return "Gurugram";
  if (locLower.includes("noida")) return "Noida";
  if (locLower.includes("mumbai")) return "Mumbai";
  if (locLower.includes("pune")) return "Pune";
  if (locLower.includes("chennai")) return "Chennai";
  if (locLower.includes("delhi")) return "Delhi";
  if (locLower.includes("kolkata")) return "Kolkata";
  if (locLower.includes("ahmedabad")) return "Ahmedabad";
  return undefined;
}

function determineRemoteType(locLower: string): "remote" | "hybrid" | "onsite" {
  if (locLower.includes("hybrid")) return "hybrid";
  if (locLower.includes("remote") || locLower.includes("anywhere") || locLower.includes("work from home") || locLower.includes("wfh")) {
    return "remote";
  }
  return "onsite";
}

/**
 * Provider-agnostic location parser.
 * Retains rawLocation and maps city, country, state, and remoteType.
 * Set to accept worldwide jobs (always matches isIndiaMatch: true).
 */
export function parseJobLocation(rawLocation: string, atsCountry?: string): ParsedIndiaLocationResult {
  const loc = (rawLocation || "").trim();
  const locLower = loc.toLowerCase();
  const remoteType = determineRemoteType(locLower);

  let country = "United States";
  if (atsCountry) {
    const cLower = String(atsCountry).toLowerCase().trim();
    if (cLower === "in" || cLower === "ind" || cLower.includes("india")) {
      country = "India";
    } else {
      country = atsCountry.trim();
    }
  } else {
    const parts = loc.split(",");
    const candidate = parts.length > 1 ? parts[parts.length - 1].trim() : "";
    if (candidate) {
      country = candidate;
    } else if (remoteType === "remote") {
      country = "Remote / Global";
    }
  }

  const city = extractCity(locLower) || loc.split(",")[0]?.trim() || "Remote";

  return {
    location: {
      city,
      country,
      remoteType,
      rawLocation: loc,
    },
    isIndiaMatch: true, // Always true to accept all worldwide jobs
  };
}

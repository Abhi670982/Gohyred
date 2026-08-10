export interface PriorityCompanyConfig {
  rank: number;
  companyName: string;
  aliases: string[];
  careersUrl: string;
  enabled: boolean;
  crawlerProvider: string;
  atsType?: string;
  atsSlug?: string;
}

export const PRIORITY_COMPANIES: PriorityCompanyConfig[] = [
  // ── FAANG / Big Tech (Proprietary ATS — not crawlable via public API) ──────
  { rank: 1,  companyName: "Google",         aliases: ["Google", "Google LLC", "Alphabet", "Google India", "Google Operations Center"],             careersUrl: "https://www.google.com/about/careers/applications/", enabled: true, crawlerProvider: "Portal/Aggregator", atsType: "unknown" },
  { rank: 2,  companyName: "Microsoft",      aliases: ["Microsoft", "Microsoft Corporation", "Microsoft India"],                                    careersUrl: "https://careers.microsoft.com/",                    enabled: true, crawlerProvider: "Portal/Aggregator", atsType: "unknown" },
  { rank: 3,  companyName: "Amazon",         aliases: ["Amazon", "Amazon.com", "AWS", "Amazon Development Centre", "Amazon India"],                 careersUrl: "https://www.amazon.jobs/",                          enabled: true, crawlerProvider: "Amazon Jobs official API", atsType: "custom" },
  { rank: 4,  companyName: "Apple",          aliases: ["Apple", "Apple Inc", "Apple India"],                                                        careersUrl: "https://jobs.apple.com/",                           enabled: true, crawlerProvider: "Portal/Aggregator", atsType: "unknown" },
  { rank: 5,  companyName: "Meta",           aliases: ["Meta", "Facebook", "Meta Platforms"],                                                       careersUrl: "https://www.metacareers.com/",                      enabled: true, crawlerProvider: "Portal/Aggregator", atsType: "unknown" },

  // ── Enterprise MNCs (Workday / Avature / Eightfold — not crawlable) ────────
  { rank: 6,  companyName: "Adobe",          aliases: ["Adobe", "Adobe Systems", "Adobe India"],                                                    careersUrl: "https://www.adobe.com/careers.html",               enabled: true, crawlerProvider: "Portal/Aggregator", atsType: "unknown", atsSlug: "workday:adobe" },
  { rank: 7,  companyName: "Salesforce",     aliases: ["Salesforce", "Salesforce.com", "Salesforce India"],                                         careersUrl: "https://www.salesforce.com/company/careers/",      enabled: true, crawlerProvider: "Portal/Aggregator", atsType: "unknown" },
  { rank: 8,  companyName: "Oracle",         aliases: ["Oracle", "Oracle Corporation", "Oracle India"],                                             careersUrl: "https://www.oracle.com/corporate/careers/",        enabled: true, crawlerProvider: "Portal/Aggregator", atsType: "unknown", atsSlug: "taleo:oracle" },
  { rank: 9,  companyName: "IBM",            aliases: ["IBM", "IBM India", "International Business Machines"],                                      careersUrl: "https://www.ibm.com/careers",                     enabled: true, crawlerProvider: "Portal/Aggregator", atsType: "unknown" },
  { rank: 10, companyName: "NVIDIA",         aliases: ["NVIDIA", "Nvidia Corporation", "NVIDIA India"],                                             careersUrl: "https://www.nvidia.com/en-us/about-nvidia/careers/", enabled: true, crawlerProvider: "Portal/Aggregator", atsType: "unknown", atsSlug: "workday:nvidia" },
  { rank: 11, companyName: "SAP",            aliases: ["SAP", "SAP Labs", "SAP SE", "SAP India"],                                                   careersUrl: "https://jobs.sap.com/",                            enabled: true, crawlerProvider: "Portal/Aggregator", atsType: "unknown" },
  { rank: 12, companyName: "Cisco",          aliases: ["Cisco", "Cisco Systems", "Cisco India"],                                                    careersUrl: "https://jobs.cisco.com/",                          enabled: true, crawlerProvider: "Portal/Aggregator", atsType: "unknown", atsSlug: "avature:cisco" },
  { rank: 13, companyName: "Intel",          aliases: ["Intel", "Intel Corporation", "Intel India"],                                                careersUrl: "https://jobs.intel.com/",                          enabled: true, crawlerProvider: "Portal/Aggregator", atsType: "unknown" },
  { rank: 14, companyName: "Qualcomm",       aliases: ["Qualcomm", "Qualcomm India"],                                                               careersUrl: "https://www.qualcomm.com/company/careers",         enabled: true, crawlerProvider: "Portal/Aggregator", atsType: "unknown", atsSlug: "workday:qualcomm" },

  // ── Global Financial Services (Proprietary ATS) ────────────────────────────
  { rank: 15, companyName: "JPMorgan Chase", aliases: ["JPMorgan Chase", "JPMorgan", "J.P. Morgan", "JP Morgan", "JPMorganChase"],                  careersUrl: "https://careers.jpmorganchase.com/",               enabled: true, crawlerProvider: "Portal/Aggregator", atsType: "unknown" },
  { rank: 16, companyName: "Goldman Sachs",  aliases: ["Goldman Sachs", "Goldman Sachs India"],                                                     careersUrl: "https://www.goldmansachs.com/careers/",            enabled: true, crawlerProvider: "Portal/Aggregator", atsType: "unknown" },

  // ── Big Four / Global Consulting (SAP SuccessFactors / Proprietary) ────────
  { rank: 17, companyName: "Accenture",      aliases: ["Accenture", "Accenture India", "Accenture in India"],                                       careersUrl: "https://www.accenture.com/in-en/careers",          enabled: true, crawlerProvider: "Portal/Aggregator", atsType: "unknown" },
  { rank: 18, companyName: "Deloitte",       aliases: ["Deloitte", "Deloitte USI", "Deloitte India"],                                               careersUrl: "https://www.deloitte.com/in/en/careers.html",     enabled: true, crawlerProvider: "Portal/Aggregator", atsType: "unknown" },
  { rank: 19, companyName: "EY",             aliases: ["EY", "Ernst & Young", "EY GDS", "EY India"],                                               careersUrl: "https://www.ey.com/en_in/careers",                enabled: true, crawlerProvider: "Portal/Aggregator", atsType: "unknown" },
  { rank: 20, companyName: "PwC",            aliases: ["PwC", "PricewaterhouseCoopers", "PwC India"],                                               careersUrl: "https://www.pwc.in/careers.html",                 enabled: true, crawlerProvider: "Portal/Aggregator", atsType: "unknown" },
  { rank: 21, companyName: "KPMG",           aliases: ["KPMG", "KPMG India"],                                                                       careersUrl: "https://kpmg.com/in/en/home/careers.html",        enabled: true, crawlerProvider: "Portal/Aggregator", atsType: "unknown" },

  // ── Indian IT Services / Tech Giants (Proprietary / RippleHire / Workday) ──
  { rank: 22, companyName: "Tata Consultancy Services", aliases: ["Tata Consultancy Services", "TCS"],                                              careersUrl: "https://www.tcs.com/careers",                     enabled: true, crawlerProvider: "Portal/Aggregator", atsType: "unknown" },
  { rank: 23, companyName: "Infosys",        aliases: ["Infosys", "Infosys Limited"],                                                               careersUrl: "https://www.infosys.com/careers/",                enabled: true, crawlerProvider: "Portal/Aggregator", atsType: "unknown" },
  { rank: 24, companyName: "Wipro",          aliases: ["Wipro", "Wipro Limited"],                                                                   careersUrl: "https://careers.wipro.com/",                      enabled: true, crawlerProvider: "Portal/Aggregator", atsType: "unknown" },
  { rank: 25, companyName: "HCLTech",        aliases: ["HCLTech", "HCL Technologies", "HCL"],                                                       careersUrl: "https://www.hcltech.com/careers",                 enabled: true, crawlerProvider: "Portal/Aggregator", atsType: "unknown" },
  { rank: 26, companyName: "Tech Mahindra",  aliases: ["Tech Mahindra", "TechMahindra"],                                                            careersUrl: "https://www.techmahindra.com/en-in/careers/",     enabled: true, crawlerProvider: "Portal/Aggregator", atsType: "unknown", atsSlug: "workday:techmahindra" },
  { rank: 27, companyName: "Cognizant",      aliases: ["Cognizant", "Cognizant Technology Solutions", "CTS"],                                       careersUrl: "https://careers.cognizant.com/in/en",             enabled: true, crawlerProvider: "Portal/Aggregator", atsType: "unknown" },
  { rank: 28, companyName: "Capgemini",      aliases: ["Capgemini", "Capgemini India"],                                                             careersUrl: "https://www.capgemini.com/in-en/careers/",        enabled: true, crawlerProvider: "Portal/Aggregator", atsType: "unknown" },
  { rank: 29, companyName: "LTIMindtree",    aliases: ["LTIMindtree", "LTI", "Mindtree"],                                                          careersUrl: "https://www.ltimindtree.com/careers/",            enabled: true, crawlerProvider: "Portal/Aggregator", atsType: "unknown", atsSlug: "ripplehire:ltimindtree" },
  { rank: 30, companyName: "Flipkart",       aliases: ["Flipkart", "Flipkart Internet"],                                                            careersUrl: "https://www.flipkartcareers.com/",                enabled: true, crawlerProvider: "Portal/Aggregator", atsType: "unknown" },
];

/**
 * Returns the priority rank (1..30) for a company if matched by name or alias,
 * or 999 if non-priority.
 */
export function getPriorityRankForCompany(companyName: string | null | undefined): number {
  if (!companyName) return 999;
  const cleaned = companyName.toLowerCase().trim();

  for (const config of PRIORITY_COMPANIES) {
    if (!config.enabled) continue;
    if (config.companyName.toLowerCase() === cleaned) {
      return config.rank;
    }
    for (const alias of config.aliases) {
      if (alias.toLowerCase() === cleaned) {
        return config.rank;
      }
    }
  }

  // Word-boundary fallback for company names like "Accenture in India" or "Microsoft Corporation Ltd".
  // Uses \b boundaries (never substring-contains) so "Intellect Design Arena" is NOT matched by
  // "Intel", and "GreyOrange" is NOT matched by "EY".
  for (const config of PRIORITY_COMPANIES) {
    if (!config.enabled) continue;
    for (const alias of config.aliases) {
      const aliasLower = alias.toLowerCase().trim();
      if (!aliasLower) continue;
      // Match either direction: the alias appears as a whole phrase in the company
      // name, or the company name appears as a whole phrase in the alias (only for
      // substantive names — guards against generic words like "Systems" or "India").
      if (matchesAsWholePhrase(cleaned, aliasLower) || (cleaned.length >= 4 && matchesAsWholePhrase(aliasLower, cleaned))) {
        return config.rank;
      }
    }
  }

  return 999;
}

/**
 * True when `phrase` appears inside `text` delimited by word boundaries
 * (e.g. "ey" in "ey gds india", but NOT in "greyorange").
 */
function matchesAsWholePhrase(text: string, phrase: string): boolean {
  const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`\\b${escaped}\\b`).test(text);
}

/**
 * Builds a Prisma company filter for a priority alias.
 * Short aliases (<= 3 chars, e.g. "EY", "AWS", "HCL", "TCS") use exact `equals` matching to
 * avoid substring false positives like "GreyOrange" matching "EY".
 */
export function companyAliasMatch(alias: string) {
  const trimmed = alias.trim();
  if (!trimmed) return null;
  if (trimmed.length <= 3) {
    return { company: { equals: trimmed, mode: "insensitive" as const } };
  }
  return { company: { contains: trimmed, mode: "insensitive" as const } };
}

/**
 * Normalizes a company name variation to its canonical name if it is a priority company.
 */
export function normalizeCompanyName(companyName: string | null | undefined): string {
  if (!companyName) return "Unknown Company";
  const cleaned = companyName.trim();
  const lower = cleaned.toLowerCase();

  for (const config of PRIORITY_COMPANIES) {
    if (config.companyName.toLowerCase() === lower) return config.companyName;
    for (const alias of config.aliases) {
      if (alias.toLowerCase() === lower) {
        return config.companyName;
      }
    }
  }

  return cleaned;
}

/**
 * Checks if a company is one of the 30 priority companies.
 */
export function isPriorityCompany(companyName: string | null | undefined): boolean {
  return getPriorityRankForCompany(companyName) <= 30;
}

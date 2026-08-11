const PRIORITY_COMPANIES = [
  "Google",
  "Microsoft",
  "Amazon",
  "Apple",
  "Meta",
  "Adobe",
  "Salesforce",
  "Oracle",
  "IBM",
  "NVIDIA",
  "SAP",
  "Cisco",
  "Accenture",
  "Deloitte",
  "JPMorgan Chase",
  "Goldman Sachs",
  "Morgan Stanley",
  "Walmart",
  "Uber",
  "Visa",
  "Mastercard",
  "PayPal",
  "Intuit",
  "ServiceNow",
  "Dell Technologies",
  "Hewlett Packard Enterprise (HPE)",
  "Qualcomm",
  "AMD",
  "Intel",
  "Samsung"
];

const LOWERCASE_TARGETS = PRIORITY_COMPANIES.map(c => c.toLowerCase());

const ALIASES: Record<string, string[]> = {
  "hewlett packard enterprise (hpe)": ["hpe", "hewlett packard", "hewlett-packard"]
};

export function isPriorityCompany(companyName: string | null | undefined): boolean {
  if (!companyName) return false;
  const nameLower = companyName.toLowerCase().trim();

  // 1. Direct contains check
  for (const target of LOWERCASE_TARGETS) {
    if (nameLower.includes(target) || target.includes(nameLower)) {
      return true;
    }
  }

  // 2. Alias checks
  for (const aliasesList of Object.values(ALIASES)) {
    for (const alias of aliasesList) {
      if (nameLower.includes(alias)) {
        return true;
      }
    }
  }

  return false;
}

export function comparePriority(
  a: { company?: string | null },
  b: { company?: string | null }
): number {
  const aPri = isPriorityCompany(a?.company);
  const bPri = isPriorityCompany(b?.company);
  if (aPri && !bPri) return -1;
  if (!aPri && bPri) return 1;
  return 0;
}

export { PRIORITY_COMPANIES };

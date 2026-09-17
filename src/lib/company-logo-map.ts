const COMPANY_LOGO_MAP: Record<string, string> = {
  accenture: '/logos/accenture.com.png',
  accenturecom: '/logos/accenture.com.png',
  adobe: '/logos/adobe.com.png',
  adobecom: '/logos/adobe.com.png',
  amazon: '/logos/amazon.com.png',
  amazoncom: '/logos/amazon.com.png',
  apple: '/logos/apple.com.png',
  applecom: '/logos/apple.com.png',
  capgemini: '/logos/capgemini.com.png',
  capgeminicom: '/logos/capgemini.com.png',
  cisco: '/logos/cisco.com.png',
  ciscocom: '/logos/cisco.com.png',
  cognizant: '/logos/cognizant.com.png',
  cognizantcom: '/logos/cognizant.com.png',
  deloitte: '/logos/deloitte.com.png',
  deloittecom: '/logos/deloitte.com.png',
  google: '/logos/google.com.png',
  googlecom: '/logos/google.com.png',
  hcl: '/logos/hcltech.com.png',
  hcltech: '/logos/hcltech.com.png',
  hcltechcom: '/logos/hcltech.com.png',
  hcltechnologies: '/logos/hcltech.com.png',
  ibm: '/logos/ibm.com.png',
  ibmcom: '/logos/ibm.com.png',
  internationalbusinessmachines: '/logos/ibm.com.png',
  infosys: '/logos/infosys.com.png',
  infosyscom: '/logos/infosys.com.png',
  meta: '/logos/meta.com.png',
  metacom: '/logos/meta.com.png',
  facebook: '/logos/meta.com.png',
  facebookcom: '/logos/meta.com.png',
  microsoft: '/logos/microsoft.com.png',
  microsoftcom: '/logos/microsoft.com.png',
  nvidia: '/logos/nvidia.com.png',
  nvidiacom: '/logos/nvidia.com.png',
  oracle: '/logos/oracle.com.png',
  oraclecom: '/logos/oracle.com.png',
  samsung: '/logos/samsung.com.png',
  samsungcom: '/logos/samsung.com.png',
  tcs: '/logos/tcs.com.png',
  tcscom: '/logos/tcs.com.png',
  tata: '/logos/tcs.com.png',
  tataconsultancy: '/logos/tcs.com.png',
  tataconsultancyservices: '/logos/tcs.com.png',
  techmahindra: '/logos/techmahindra.com.png',
  techmahindracom: '/logos/techmahindra.com.png',
  mahindra: '/logos/techmahindra.com.png',
  wipro: '/logos/wipro.com.png',
  wiproom: '/logos/wipro.com.png',
};

function normalizeKey(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '').trim();
}

function firstToken(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ')[0] || '';
}

export function getCompanyLogoLocal(company?: string | null): string | null {
  if (!company) return null;

  const key = normalizeKey(company);
  if (COMPANY_LOGO_MAP[key]) return COMPANY_LOGO_MAP[key];

  const token = firstToken(company);
  if (token.length >= 3 && COMPANY_LOGO_MAP[token]) return COMPANY_LOGO_MAP[token];

  return null;
}
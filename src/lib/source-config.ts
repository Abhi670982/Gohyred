export const ALL_SOURCES_KEY = 'all';

export type SourceLogoRender = 'fill' | 'chip' | 'natural';

export interface SourceConfig {
  id: string;
  label: string;
  logo?: string;
  logoRender?: SourceLogoRender;
  tintBg?: string;
  tintText?: string;
}

export const SOURCE_CONFIG: Record<string, SourceConfig> = {
  linkedin: {
    id: 'linkedin',
    label: 'LinkedIn',
    logo: '/logos/linkedin.svg',
    logoRender: 'fill',
    tintBg: 'bg-blue-500/10',
    tintText: 'text-blue-600 dark:text-blue-400',
  },
  indeed: {
    id: 'indeed',
    label: 'Indeed',
    logo: '/logos/indeed.svg',
    logoRender: 'fill',
    tintBg: 'bg-violet-500/10',
    tintText: 'text-violet-600 dark:text-violet-400',
  },
  internshala: {
    id: 'internshala',
    label: 'Internshala',
    logo: '/logos/internshala%20logo.png',
    logoRender: 'fill',
    tintBg: 'bg-orange-500/10',
    tintText: 'text-orange-600 dark:text-orange-400',
  },
  wellfound: {
    id: 'wellfound',
    label: 'Wellfound',
    logo: '/logos/Wellfound%20logo.png',
    logoRender: 'chip',
    tintBg: 'bg-teal-500/10',
    tintText: 'text-teal-600 dark:text-teal-400',
  },
  naukri: {
    id: 'naukri',
    label: 'Naukri',
    logo: '/logos/naukri%20logo.png',
    logoRender: 'fill',
    tintBg: 'bg-emerald-500/10',
    tintText: 'text-emerald-600 dark:text-emerald-400',
  },
  foundit: {
    id: 'foundit',
    label: 'Foundit',
    logo: '/logos/foundit%20logo.png',
    logoRender: 'chip',
    tintBg: 'bg-rose-500/10',
    tintText: 'text-rose-600 dark:text-rose-400',
  },
  glassdoor: {
    id: 'glassdoor',
    label: 'Glassdoor',
    logo: '/logos/Glassdoor%20logo.png',
    logoRender: 'chip',
    tintBg: 'bg-green-500/10',
    tintText: 'text-green-600 dark:text-green-400',
  },
  himalayas: {
    id: 'himalayas',
    label: 'Himalayas',
    logo: '/logos/himalayas%20logo.png',
    logoRender: 'chip',
  },
  careers: {
    id: 'careers',
    label: 'Careers',
    tintBg: 'bg-gray-500/10',
    tintText: 'text-gray-600 dark:text-gray-400',
  },
  aggregator: { id: 'aggregator', label: 'Aggregator' },
  adzuna: {
    id: 'adzuna',
    label: 'Adzuna',
    logo: '/logos/adzunalogo.png',
    logoRender: 'chip',
  },
  jooble: {
    id: 'jooble',
    label: 'Jooble',
    logo: '/logos/jooble.svg',
    logoRender: 'fill',
    tintBg: 'bg-blue-600/10',
    tintText: 'text-blue-700 dark:text-blue-400',
  },
};

const SOURCE_ALIASES: Record<string, string> = {
  company_career: 'careers',
};

export const DEFAULT_SOURCE_CONFIG: SourceConfig = { id: 'unknown', label: 'Job source' };

export function normalizeSourceKey(source?: string | null): string {
  const key = String(source ?? '').trim().toLowerCase();
  if (!key) return '';
  return SOURCE_ALIASES[key] ?? key;
}

export function getSourceConfig(source?: string | null): SourceConfig {
  const key = normalizeSourceKey(source);
  if (!key || key === ALL_SOURCES_KEY) return DEFAULT_SOURCE_CONFIG;
  return SOURCE_CONFIG[key] ?? { id: key, label: titleCase(key) };
}

export function getSourceLabel(source?: string | null): string {
  return getSourceConfig(source).label;
}

export function hasSourceLogo(source?: string | null): boolean {
  return Boolean(getSourceConfig(source).logo);
}

function titleCase(value: string): string {
  return value.replace(/[-_]+/g, ' ').replace(/\b\w/g, (char) => char.toUpperCase());
}
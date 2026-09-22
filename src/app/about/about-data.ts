/**
 * about-data.ts
 * All static content for the About page lives here.
 * Update these values without touching any component or layout code.
 */

import {
  Search, Clock, MonitorSmartphone, GraduationCap, ShieldCheck,
  BarChart3, FileSearch, Radar, RefreshCw, Briefcase,
  UserCircle, Home,
} from 'lucide-react';
import type { ElementType } from 'react';

export interface StatItem { value: string; label: string; }
export interface CardItem { icon: ElementType; title: string; description: string; href?: string; }

export const ABOUT_STATS: StatItem[] = [
  { value: '8K+',  label: 'Companies' },
  { value: '20K+', label: 'Jobs' },
  { value: '10+',  label: 'Job Sources' },
  { value: '1K+',  label: 'Startups' },
];

/**
 * Job sources shown in "Jobs from everywhere, in one place".
 * Keys map to SOURCE_CONFIG (src/lib/source-config.ts) so the ORIGINAL
 * project logos from /public/logos are reused — no fake logos.
 */
export const JOB_SOURCES: { key: string; label: string }[] = [
  { key: 'careers',    label: 'Company Careers' },
  { key: 'linkedin',   label: 'LinkedIn' },
  { key: 'naukri',     label: 'Naukri' },
  { key: 'indeed',     label: 'Indeed' },
  { key: 'foundit',    label: 'Foundit' },
  { key: 'internshala', label: 'Internshala' },
  { key: 'wellfound',  label: 'Wellfound' },
  { key: 'glassdoor',  label: 'Glassdoor' },
  { key: 'himalayas',  label: 'Himalayas' },
  { key: 'adzuna',     label: 'Adzuna' },
  { key: 'jooble',     label: 'Jooble' },
  { key: 'aggregator', label: 'And more' },
];

export const BEYOND_SEARCH: CardItem[] = [
  { icon: Radar, title: 'Startup Radar',              description: 'Discover promising startups, explore regional tech corridors, and apply directly to hiring companies.', href: '/features/startup-radar' },
  { icon: BarChart3, title: 'Dashboard Analytics',     description: 'Track your plan usage, monitor job view activity, and gain insights with AI resume intelligence.', href: '/features/dashboard-analytics' },
  { icon: FileSearch, title: 'AI Resume Optimization',  description: 'Improve your resume with AI-powered recommendations and ATS-focused guidance.', href: '/features/ai-resume-optimization' },
];

export const WHO_ITS_FOR: CardItem[] = [
  { icon: GraduationCap, title: 'Students',                  description: 'Find internships and early-career opportunities that fit around your studies.' },
  { icon: UserCircle,    title: 'Recent Graduates',           description: 'Discover roles aligned with your skills, coursework, and ambitions.' },
  { icon: Briefcase,     title: 'Experienced Professionals',  description: 'Explore better opportunities and accelerate your career forward.' },
  { icon: RefreshCw,     title: 'Career Switchers',           description: 'Find relevant roles and transition confidently into new domains.' },
];

export const WHY_CHOOSE_US: CardItem[] = [
  { icon: Search,           title: 'Unified Search',     description: 'Search opportunities across multiple sources in one place.' },
  { icon: Radar,            title: 'Startup Radar',      description: 'Interactive map and directory to explore tech hubs and hiring startups.' },
  { icon: Clock,            title: 'Time Saving',        description: 'Spend less time searching and more time applying.' },
  { icon: Home,             title: 'Vast Opportunities', description: 'Discover more relevant opportunities from one platform.' },
  { icon: MonitorSmartphone, title: 'Modern Interface',  description: 'Fast, clean, intuitive job-search experience.' },
  { icon: ShieldCheck,      title: 'Trusted Platform',   description: 'Secure, reliable, and designed around job seekers.' },
];

export const DIAGRAM_STATS = {
  aiResumeScore: 92,
  matchingJobs: '1,248',
  skillsMatch: '98%',
  applications: 24,
};

export const DIAGRAM_SEARCH = {
  query: 'Product designer, remote',
  filters: ['Full-time', 'Remote', 'Internship', 'Design'] as const,
};

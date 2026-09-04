import { StandardEmploymentType } from "@/lib/utils/classifyEmploymentType";
import { CareerStage } from "@/lib/career-stage";

export type ProfessionId =
  | "software-engineering"
  | "infrastructure-cloud-devops"
  | "data-ai"
  | "cybersecurity"
  | "product-project-management"
  | "design-creative"
  | "sales-solutions"
  | "human-resources"
  | "finance-accounting"
  | "operations-marketing-support";

export interface Profession {
  id: ProfessionId;
  name: string;
  description: string;
  departmentCode: string; // Maps to existing departments.ts code (e.g. "TECH", "DATA", "HR")
}

export type OccupationId =
  // Software Engineering
  | "software-engineer"
  | "frontend-engineer"
  | "backend-engineer"
  | "fullstack-engineer"
  | "mobile-engineer"
  | "qa-engineer"
  // Infrastructure, Cloud & DevOps
  | "devops-engineer"
  | "sre"
  | "cloud-engineer"
  // Data & AI
  | "data-engineer"
  | "data-analyst"
  | "data-scientist"
  | "machine-learning-engineer"
  // Cybersecurity
  | "security-engineer"
  | "security-analyst"
  // Product & Project Management
  | "product-manager"
  | "project-manager"
  | "engineering-manager"
  // Design & Creative
  | "product-ui-ux-designer"
  | "graphic-designer"
  // Sales, Solutions & Account Management
  | "account-executive"
  | "account-manager"
  | "bdr-sdr"
  | "sales-solutions-engineer"
  // Human Resources & Talent
  | "recruiter"
  | "hr-generalist"
  // Finance & Accounting
  | "financial-analyst"
  | "accountant"
  // Operations, Marketing & Support
  | "business-analyst"
  | "marketing-manager";

export interface Specialization {
  id: string;
  name: string;
  occupationId: OccupationId;
  triggerKeywords: string[];
  associatedSkills: string[];
}

export interface Occupation {
  id: OccupationId;
  name: string;
  professionId: ProfessionId;
  description: string;
  canonicalTitle: string;
  specializations?: Specialization[];
  associatedSkills?: string[];
}

export interface OccupationAlias {
  alias: string;
  occupationId: OccupationId;
  impliedSpecialization?: string;
  impliedSkills?: string[];
  isExactRoleOnly?: boolean;
}

export interface ParsedQueryIntent {
  rawQuery: string;
  normalizedQuery: string;
  profession: Profession | null;
  professions: Profession[];
  occupation: Occupation | null;
  occupations: Occupation[];
  specialization: string | null;
  skills: string[];
  seniority: CareerStage | null;
  employmentType: StandardEmploymentType | null;
  location: string | null;
  workMode: "remote" | "hybrid" | "onsite" | null;
  residualTerms: string[];
}

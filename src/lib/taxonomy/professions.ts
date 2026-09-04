import { Profession, ProfessionId } from "./types";

export const PROFESSIONS: Record<ProfessionId, Profession> = {
  "software-engineering": {
    id: "software-engineering",
    name: "Software Engineering",
    description: "Core software development, web engineering, mobile apps, and quality engineering.",
    departmentCode: "TECH",
  },
  "infrastructure-cloud-devops": {
    id: "infrastructure-cloud-devops",
    name: "Infrastructure, Cloud & DevOps",
    description: "Cloud computing, site reliability, infrastructure automation, CI/CD, and system administration.",
    departmentCode: "TECH",
  },
  "data-ai": {
    id: "data-ai",
    name: "Data & Artificial Intelligence",
    description: "Data pipelines, business intelligence analytics, machine learning, and AI research.",
    departmentCode: "DATA",
  },
  "cybersecurity": {
    id: "cybersecurity",
    name: "Cybersecurity",
    description: "Information security, threat detection, penetration testing, and compliance.",
    departmentCode: "CYBERSECURITY",
  },
  "product-project-management": {
    id: "product-project-management",
    name: "Product & Project Management",
    description: "Product strategy, roadmap execution, agile project delivery, and engineering management.",
    departmentCode: "OPERATIONS",
  },
  "design-creative": {
    id: "design-creative",
    name: "Design & Creative",
    description: "Product design, user experience (UI/UX) research, design systems, and graphic design.",
    departmentCode: "DESIGN",
  },
  "sales-solutions": {
    id: "sales-solutions",
    name: "Sales, Solutions & Account Management",
    description: "B2B enterprise sales, account management, sales prospecting, and pre-sales technical solutions.",
    departmentCode: "SALES",
  },
  "human-resources": {
    id: "human-resources",
    name: "Human Resources & Talent",
    description: "Talent acquisition, technical recruiting, people operations, and HR management.",
    departmentCode: "HR",
  },
  "finance-accounting": {
    id: "finance-accounting",
    name: "Finance & Accounting",
    description: "Corporate financial planning, FP&A, accounting, taxation, and statutory audit.",
    departmentCode: "FINANCE",
  },
  "operations-marketing-support": {
    id: "operations-marketing-support",
    name: "Operations, Marketing & Support",
    description: "Business analysis, digital marketing, supply chain operations, and technical customer support.",
    departmentCode: "OPERATIONS",
  },
};

export const PROFESSIONS_LIST: Profession[] = Object.values(PROFESSIONS);

export function getProfessionById(id: ProfessionId): Profession | undefined {
  return PROFESSIONS[id];
}

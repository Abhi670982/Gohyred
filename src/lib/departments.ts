/**
 * Department Classification System
 *
 * Centralized, rule-based department classification for GoHyred.
 * Maps existing job categories, titles, skills, and user profiles
 * to normalized department values.
 *
 * Department is stored as a plain String field (not Prisma enum)
 * so new departments can be added without schema migrations.
 */

// ─── Department Constants ─────────────────────────────────────────────────────

export const DEPARTMENTS = [
  "TECH",
  "HR",
  "FINANCE",
  "MARKETING",
  "SALES",
  "DESIGN",
  "OPERATIONS",
  "CUSTOMER_SUPPORT",
  "LEGAL",
  "HEALTHCARE",
  "EDUCATION",
  "DATA",
  "CYBERSECURITY",
  "OTHER",
] as const;

export type Department = (typeof DEPARTMENTS)[number];

export const DEPARTMENT_LABELS: Record<Department, string> = {
  TECH: "Technology",
  HR: "Human Resources",
  FINANCE: "Finance",
  MARKETING: "Marketing",
  SALES: "Sales",
  DESIGN: "Design",
  OPERATIONS: "Operations",
  CUSTOMER_SUPPORT: "Customer Support",
  LEGAL: "Legal",
  HEALTHCARE: "Healthcare",
  EDUCATION: "Education",
  DATA: "Data & Analytics",
  CYBERSECURITY: "Cybersecurity",
  OTHER: "Other",
};

// ─── Category → Department Mapping ────────────────────────────────────────────
// Maps existing Job.category / Profile.resumeCategory values to departments.

const CATEGORY_TO_DEPARTMENT: Record<string, Department> = {
  // Resume Intelligence categories (from resume-intelligence.ts)
  "software development": "TECH",
  "data science & analytics": "DATA",
  "data science": "DATA",
  "ui/ux design": "DESIGN",
  "marketing": "MARKETING",
  "finance & accounting": "FINANCE",
  "finance": "FINANCE",
  "human resources": "HR",
  "operations & supply chain": "OPERATIONS",
  "operations": "OPERATIONS",
  "sales & business development": "SALES",
  "business management": "OPERATIONS",
  "general professional": "OTHER",

  // Pipeline / crawled job categories
  engineering: "TECH",
  technology: "TECH",
  software: "TECH",
  it: "TECH",
  "web development": "TECH",
  "mobile development": "TECH",
  devops: "TECH",
  "cloud computing": "TECH",
  ai: "DATA",
  "machine learning": "DATA",
  "artificial intelligence": "DATA",
  analytics: "DATA",
  design: "DESIGN",
  "product design": "DESIGN",
  accounting: "FINANCE",
  banking: "FINANCE",
  legal: "LEGAL",
  healthcare: "HEALTHCARE",
  education: "EDUCATION",
  "customer support": "CUSTOMER_SUPPORT",
  "customer service": "CUSTOMER_SUPPORT",
  cybersecurity: "CYBERSECURITY",
  "infosec": "CYBERSECURITY",
};

// ─── Title Keyword → Department Mapping ───────────────────────────────────────
// Keyword-based classification from job titles. More specific than category mapping.

interface TitleRule {
  keywords: string[];
  department: Department;
}

const TITLE_RULES: TitleRule[] = [
  // TECH
  {
    department: "TECH",
    keywords: [
      "developer", "engineer", "programmer", "architect", "sre",
      "devops", "fullstack", "full stack", "frontend", "backend",
      "mobile", "ios", "android", "react", "node", "java",
      "python", "golang", "rust", "kotlin", "swift", "flutter",
      "typescript", "javascript", "php", "ruby", "rails",
      "software", "web", "api", "infrastructure", "platform",
      "site reliability", "cloud", "aws", "gcp", "azure",
      "machine learning", "ml engineer", "ai engineer",
      "data engineer", "mlops", "blockchain", "web3",
    ],
  },
  // DATA
  {
    department: "DATA",
    keywords: [
      "data scientist", "data analyst", "data engineer",
      "machine learning", "ml ", "ai ", "artificial intelligence",
      "nlp", "deep learning", "analytics", "business intelligence",
      "bi analyst", "research scientist", "quantitative",
      "statistician", "etl", "data platform",
    ],
  },
  // DESIGN
  {
    department: "DESIGN",
    keywords: [
      "designer", "ui ", "ux ", "ui/ux", "graphic design",
      "visual design", "interaction design", "product design",
      "brand design", "motion design", "creative",
      "figma", "sketch", "adobe", "canva",
    ],
  },
  // HR
  {
    department: "HR",
    keywords: [
      "recruiter", "recruitment", "talent acquisition",
      "hr executive", "hr manager", "hr analyst",
      "human resource", "people operations", "people ops",
      "compensation", "benefits", "l&d", "learning & development",
      "training manager", "campus hiring", "sourcing",
      "hrbp", "hr business partner",
    ],
  },
  // FINANCE
  {
    department: "FINANCE",
    keywords: [
      "accountant", "accounting", "financial analyst",
      "finance manager", "ca ", "cma", "cfa", "cfo",
      "auditor", "tax", "payroll", "treasury",
      "investment", "equity", "valuation", "fp&a",
      "budget", "controller",
    ],
  },
  // MARKETING
  {
    department: "MARKETING",
    keywords: [
      "marketing", "seo", "sem", "ppc", "content",
      "social media", "brand", "growth", "campaign",
      "digital marketing", "email marketing", "copywriter",
      "copywriting", "public relations", "pr manager",
      "communications", "affiliate", "influencer",
    ],
  },
  // SALES
  {
    department: "SALES",
    keywords: [
      "sales", "business development", "account executive",
      "account manager", "bd executive", "bd manager",
      "revenue", "partnerships", "channel", "enterprise sales",
      "inside sales", "field sales", "key account",
      "presales", "pre-sales", "solution consultant",
    ],
  },
  // OPERATIONS
  {
    department: "OPERATIONS",
    keywords: [
      "operations", "supply chain", "logistics", "procurement",
      "warehouse", "inventory", "quality", "process",
      "project manager", "program manager", "scrum master",
      "agile", "lean", "six sigma", "erp", "business analyst",
      "vendor", "compliance",
    ],
  },
  // CUSTOMER_SUPPORT
  {
    department: "CUSTOMER_SUPPORT",
    keywords: [
      "customer support", "customer success", "customer service",
      "tech support", "helpdesk", "help desk", "support engineer",
      "client success", "account support",
    ],
  },
  // LEGAL
  {
    department: "LEGAL",
    keywords: [
      "legal", "lawyer", "advocate", "counsel", "paralegal",
      "compliance officer", "regulatory", "intellectual property",
      "contract", "litigation",
    ],
  },
  // HEALTHCARE
  {
    department: "HEALTHCARE",
    keywords: [
      "healthcare", "medical", "nurse", "doctor", "pharma",
      "clinical", "biotech", "life sciences", "hospital",
      "health", "wellness",
    ],
  },
  // EDUCATION
  {
    department: "EDUCATION",
    keywords: [
      "teacher", "educator", "professor", "instructor",
      "training", "curriculum", "e-learning", "edtech",
      "academic", "student", "tutor",
    ],
  },
  // CYBERSECURITY
  {
    department: "CYBERSECURITY",
    keywords: [
      "cybersecurity", "security engineer", "infosec",
      "information security", "penetration", "vulnerability",
      "soc analyst", "siem", "threat", "incident response",
      "security operations", "ciso", "appsec", "application security",
    ],
  },
];

// ─── Skills → Department Mapping ──────────────────────────────────────────────
// For user profile classification based on skills.

interface SkillRule {
  skills: string[];
  department: Department;
}

const SKILL_RULES: SkillRule[] = [
  {
    department: "TECH",
    skills: [
      "javascript", "typescript", "python", "java", "react", "reactjs",
      "nextjs", "next.js", "node", "nodejs", "node.js", "angular", "vue",
      "html", "css", "sass", "tailwind", "graphql", "rest api", "api",
      "docker", "kubernetes", "k8s", "aws", "gcp", "azure", "terraform",
      "ansible", "jenkins", "ci/cd", "git", "github", "gitlab",
      "postgresql", "mysql", "mongodb", "redis", "elasticsearch",
      "c++", "c#", "golang", "go", "rust", "kotlin", "swift", "flutter",
      "php", "ruby", "rails", "laravel", "django", "flask", "spring",
      "microservices", "linux", "nginx", "apache", "tomcat",
    ],
  },
  {
    department: "DATA",
    skills: [
      "machine learning", "deep learning", "tensorflow", "pytorch",
      "scikit-learn", "pandas", "numpy", "data science", "data analysis",
      "tableau", "power bi", "sql", "big data", "hadoop", "spark",
      "nlp", "computer vision", "r", "sas", "jupyter", "colab",
      "etl", "airflow", "dbt", "snowflake", "databricks",
    ],
  },
  {
    department: "DESIGN",
    skills: [
      "figma", "sketch", "adobe xd", "photoshop", "illustrator",
      "indesign", "canva", "after effects", "premiere pro",
      "ui design", "ux design", "wireframing", "prototyping",
      "design system", "user research", "usability testing",
      "visual design", "interaction design", "motion design",
      "blender", "3d modeling", "autoCAD",
    ],
  },
  {
    department: "HR",
    skills: [
      "recruitment", "talent acquisition", "hrms", "workday",
      "bamboohr", "keka", "darwinbox", "performance management",
      "onboarding", "payroll", "employee relations", "labour law",
      "compensation", "hr analytics", "campus hiring", "sourcing",
      "jd writing", "exit interview", "engagement",
    ],
  },
  {
    department: "FINANCE",
    skills: [
      "accounting", "tally", "gst", "taxation", "audit",
      "financial analysis", "budgeting", "ms excel", "pivot table",
      "bookkeeping", "ifrs", "gaap", "investment", "banking",
      "equity", "ca", "cma", "cfa", "cost accounting",
      "financial modeling", "valuation", "fp&a",
    ],
  },
  {
    department: "MARKETING",
    skills: [
      "digital marketing", "seo", "sem", "google analytics",
      "social media marketing", "content marketing", "email marketing",
      "hubspot", "salesforce", "mailchimp", "google ads",
      "facebook ads", "ppc", "brand management", "copywriting",
      "content strategy", "influencer marketing", "affiliate marketing",
    ],
  },
  {
    department: "SALES",
    skills: [
      "sales", "crm", "salesforce", "lead generation",
      "cold calling", "b2b sales", "b2c sales", "negotiation",
      "account management", "pipeline management", "forecasting",
      "hubspot", "zoho crm", "channel sales", "enterprise sales",
    ],
  },
  {
    department: "OPERATIONS",
    skills: [
      "supply chain", "logistics", "procurement", "inventory",
      "warehouse", "erp", "sap", "lean", "six sigma", "kaizen",
      "project management", "pmp", "scrum", "agile",
      "jira", "asana", "trello", "business analysis", "process improvement",
    ],
  },
  {
    department: "CYBERSECURITY",
    skills: [
      "cybersecurity", "penetration testing", "vulnerability assessment",
      "siem", "splunk", "wireshark", "nmap", "metasploit",
      "owasp", "iso 27001", "nist", "firewall", "ids", "ips",
      "incident response", "forensics", "cissp", "ceh", "comptia security+",
    ],
  },
  {
    department: "LEGAL",
    skills: [
      "legal research", "contract drafting", "compliance",
      "intellectual property", "litigation", "arbitration",
      "corporate law", "regulatory", "data privacy", "gdpr",
    ],
  },
  {
    department: "HEALTHCARE",
    skills: [
      "clinical", "medical", "nursing", "pharmacy",
      "biotech", "epidemiology", "public health",
      "health informatics", "ehr", "hipaa",
    ],
  },
  {
    department: "EDUCATION",
    skills: [
      "teaching", "curriculum design", "instructional design",
      "e-learning", "lms", "moodle", "canvas lms",
      "student assessment", "lesson planning",
    ],
  },
  {
    department: "CUSTOMER_SUPPORT",
    skills: [
      "zendesk", "freshdesk", "intercom", "jira service desk",
      "customer support", "customer success", "ticketing",
      "helpdesk", "sla management", "escalation",
    ],
  },
];

// ─── Classification Functions ─────────────────────────────────────────────────

/**
 * Map a job category string to a normalized department.
 * Returns null if no confident mapping exists.
 */
export function categoryToDepartment(category: string | null | undefined): Department | null {
  if (!category) return null;
  const normalized = category.toLowerCase().trim();
  return CATEGORY_TO_DEPARTMENT[normalized] || null;
}

/**
 * Classify a job's department based on title + skills + existing category.
 * This is the primary classification function used in the pipeline.
 *
 * Priority order:
 * 1. Existing category mapping (cheapest, most reliable)
 * 2. Title keyword matching (fast string search)
 * 3. Skill keyword matching (fallback)
 * 4. null (cannot determine)
 */
export function classifyJobDepartment(
  title: string,
  skills: string[],
  category: string | null | undefined,
): Department | null {
  // 1. Try existing category mapping first
  const fromCategory = categoryToDepartment(category);
  if (fromCategory) return fromCategory;

  // 2. Title keyword matching
  const titleLower = (title || "").toLowerCase();
  let bestTitleDept: Department | null = null;
  let bestTitleScore = 0;

  for (const rule of TITLE_RULES) {
    let score = 0;
    for (const kw of rule.keywords) {
      if (titleLower.includes(kw)) score++;
    }
    if (score > bestTitleScore) {
      bestTitleScore = score;
      bestTitleDept = rule.department;
    }
  }

  if (bestTitleScore > 0) return bestTitleDept;

  // 3. Skill keyword matching
  const skillsLower = skills.map((s) => (s || "").toLowerCase());
  let bestSkillDept: Department | null = null;
  let bestSkillScore = 0;

  for (const rule of SKILL_RULES) {
    let score = 0;
    for (const skill of skillsLower) {
      if (rule.skills.some((rs) => skill.includes(rs) || rs.includes(skill))) {
        score++;
      }
    }
    if (score > bestSkillScore) {
      bestSkillScore = score;
      bestSkillDept = rule.department;
    }
  }

  if (bestSkillScore > 0) return bestSkillDept;

  // 4. Cannot determine
  return null;
}

/**
 * Classify a user's department based on their resume category and skills.
 * Used for Profile.department assignment.
 */
export function classifyUserDepartment(
  resumeCategory: string | null | undefined,
  skillNames: string[],
): Department | null {
  // 1. Resume category mapping
  const fromCategory = categoryToDepartment(resumeCategory);
  if (fromCategory) return fromCategory;

  // 2. Skill-based classification
  let bestDept: Department | null = null;
  let bestScore = 0;

  for (const rule of SKILL_RULES) {
    let score = 0;
    for (const skill of skillNames) {
      const skillLower = (skill || "").toLowerCase();
      if (rule.skills.some((rs) => skillLower.includes(rs) || rs.includes(skillLower))) {
        score++;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestDept = rule.department;
    }
  }

  if (bestScore > 0) return bestDept;

  return null;
}

/**
 * Get all valid department values (useful for API validation).
 */
export function getAllDepartments(): readonly Department[] {
  return DEPARTMENTS;
}

/**
 * Check if a string is a valid department value.
 */
export function isValidDepartment(value: string): value is Department {
  return DEPARTMENTS.includes(value as Department);
}

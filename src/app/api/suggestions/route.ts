import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

// Local predefined list maps for fallback or supplementation
const SUGGESTIONS_MAP: Record<string, string[]> = {
  skills: [
    "React", "React Native", "JavaScript", "TypeScript", "Node.js", "Python",
    "Java", "C++", "C#", "SQL", "Docker", "AWS", "Git", "HTML", "CSS", "HTML5", "CSS3",
    "Next.js", "Tailwind CSS", "MongoDB", "PostgreSQL", "MySQL", "Express.js",
    "Django", "GraphQL", "Figma", "Machine Learning", "Data Analysis", "REST APIs",
    "CI/CD", "Kubernetes", "Redux", "Prisma", "Go", "Rust", "Swift", "Kotlin",
    "Flutter", "Vue.js", "Angular", "Ruby on Rails", "PHP", "Scala", "Linux"
  ],
  locations: [
    "Bengaluru, Karnataka, India", "New Delhi, Delhi, India", "Mumbai, Maharashtra, India", 
    "Hyderabad, Telangana, India", "Pune, Maharashtra, India", "Chennai, Tamil Nadu, India", 
    "San Francisco, California, United States", "New York, New York, United States", "London, England, United Kingdom", 
    "Berlin, Germany", "Singapore", "Toronto, Ontario, Canada", "Sydney, New South Wales, Australia"
  ],
  roles: [
    "Frontend Developer",
    "Frontend Engineer",
    "Senior Frontend Developer",
    "Frontend Software Engineer",
    "Backend Developer",
    "Backend Engineer",
    "Senior Backend Engineer",
    "Full Stack Developer",
    "Full Stack Engineer",
    "Software Engineer",
    "Senior Software Engineer",
    "React Developer",
    "Node.js Developer",
    "Java Developer",
    "Python Developer",
    "DevOps Engineer",
    "Cloud Architect",
    "Data Analyst",
    "Data Scientist",
    "Data Engineer",
    "AI / ML Engineer",
    "UI/UX Designer",
    "Product Manager",
    "Technical Lead",
    "Solutions Architect",
    "QA Engineer",
    "Mobile Developer",
    "iOS Developer",
    "Android Developer",
    "Cybersecurity Engineer",
    "System Administrator",
    "Penetration Tester",
    "Penetration Testing Engineer",
    "Penetration Testing Specialist",
    "Pentester"
  ],
  companies: [
    "google", "microsoft", "razorpay", "stripe", "amazon",
    "meta", "netflix", "cred", "flipkart", "zomato", "tcs",
    "infosys", "wipro", "cognizant", "accenture", "uber"
  ],
  categories: [
    "engineering", "design", "product", "marketing", "sales", "finance", "hr", "operations"
  ],
  salaries: [
    "₹6l – ₹12l", "₹12l – ₹20l", "₹20l – ₹35l", "₹35l – ₹50l", "₹50l+"
  ],
  notice: [
    "immediate", "15 days", "30 days", "60 days", "90 days"
  ],
  experience: [
    "entry level", "1 year", "2 years", "3 years", "5+ years", "senior level"
  ],
  degrees: [
    "b.tech in computer science", "m.tech in computer science",
    "b.s. in computer science", "m.s. in computer science",
    "mca", "mba", "b.com", "b.sc", "phd"
  ]
};

// In-memory cache for fast lookups
const cache = new Map<string, string[]>();

// Case-insensitive deduplication with canonical casing preservation
function deduplicateSuggestions(items: string[], canonicalList: string[] = []): string[] {
  const canonicalMap = new Map<string, string>();
  canonicalList.forEach(item => {
    const trimmed = item.trim();
    if (trimmed) {
      const key = trimmed.toLowerCase();
      if (!canonicalMap.has(key)) {
        canonicalMap.set(key, trimmed);
      }
    }
  });

  const resultMap = new Map<string, string>();
  for (const item of items) {
    const trimmed = item ? item.trim() : '';
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();

    if (canonicalMap.has(key)) {
      resultMap.set(key, canonicalMap.get(key)!);
    } else if (!resultMap.has(key)) {
      resultMap.set(key, trimmed);
    } else {
      const existing = resultMap.get(key)!;
      if (existing === existing.toLowerCase() && trimmed !== trimmed.toLowerCase()) {
        resultMap.set(key, trimmed);
      }
    }
  }
  return Array.from(resultMap.values());
}

// Levenshtein edit distance for fuzzy matching
function getEditDistance(a: string, b: string): number {
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  const matrix = [];
  for (let i = 0; i <= b.length; i++) matrix[i] = [i];
  for (let j = 0; j <= a.length; j++) matrix[0][j] = j;
  for (let i = 1; i <= b.length; i++) {
    for (let j = 1; j <= a.length; j++) {
      if (b.charAt(i - 1) === a.charAt(j - 1)) {
        matrix[i][j] = matrix[i - 1][j - 1];
      } else {
        matrix[i][j] = Math.min(
          matrix[i - 1][j - 1] + 1, // substitution
          matrix[i][j - 1] + 1,     // insertion
          matrix[i - 1][j] + 1      // deletion
        );
      }
    }
  }
  return matrix[b.length][a.length];
}

// 5-Tier Sorting & Ranking Algorithm
function rankSuggestions(suggestions: string[], query: string, isPrefixOnly = false): string[] {
  const q = query.trim().toLowerCase();
  if (!q) return suggestions.sort((a, b) => a.localeCompare(b));

  const exactMatches: string[] = [];
  const startsWithQuery: string[] = [];
  const startsWithWord: string[] = [];
  const containsQuery: string[] = [];
  const fuzzyMatches: { item: string; distance: number }[] = [];

  for (const s of suggestions) {
    const sLower = s.toLowerCase();

    if (sLower === q) {
      exactMatches.push(s);
    } else if (sLower.startsWith(q)) {
      startsWithQuery.push(s);
    } else if (!isPrefixOnly) {
      if (sLower.split(/[\s,./\-\(\)]+/).some(word => word.startsWith(q))) {
        startsWithWord.push(s);
      } else if (sLower.includes(q)) {
        containsQuery.push(s);
      } else {
        const distance = getEditDistance(sLower, q);
        // Allow fuzzy match for similar words (max distance depends on length)
        const maxDistance = q.length <= 4 ? 1 : 2;
        if (distance <= maxDistance) {
          fuzzyMatches.push({ item: s, distance });
        }
      }
    }
  }

  // Sort each category alphabetically
  const sortFn = (a: string, b: string) => a.localeCompare(b);
  exactMatches.sort(sortFn);
  startsWithQuery.sort(sortFn);

  if (isPrefixOnly) {
    return [...exactMatches, ...startsWithQuery];
  }

  startsWithWord.sort(sortFn);
  containsQuery.sort(sortFn);
  fuzzyMatches.sort((a, b) => a.distance - b.distance || a.item.localeCompare(b.item));

  return [
    ...exactMatches,
    ...startsWithQuery,
    ...startsWithWord,
    ...containsQuery,
    ...fuzzyMatches.map(f => f.item)
  ];
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const category = searchParams.get("category") || "";
    const q = (searchParams.get("q") || "").trim();
    const limit = Math.min(30, Math.max(1, parseInt(searchParams.get("limit") || "15", 10)));

    if (!category || !SUGGESTIONS_MAP[category]) {
      return NextResponse.json({ success: true, suggestions: [] });
    }

    const cacheKey = `${category}:${q.toLowerCase()}:${limit}`;
    if (cache.has(cacheKey)) {
      return NextResponse.json({ success: true, suggestions: cache.get(cacheKey) });
    }

    const localList = SUGGESTIONS_MAP[category];

    // For empty inputs, return top local entries
    if (q.length === 0) {
      const defaultSuggestions = localList.slice(0, limit);
      cache.set(cacheKey, defaultSuggestions);
      return NextResponse.json({ success: true, suggestions: defaultSuggestions });
    }

    let dbSuggestions: string[] = [];

    try {
      if (category === "roles") {
        const titles = await prisma.job.findMany({
          select: { title: true },
          where: { title: { startsWith: q, mode: "insensitive" } },
          distinct: ["title"],
          take: 100
        });
        
        const cleanTitle = (title: string) => {
          let cleaned = title.split(/\||\(|\[| - | – | — |,/)[0].trim();
          cleaned = cleaned.replace(/\s+(job vacancy|vacancy|in|at|for|with)\s+.*$/i, '').trim();
          
          // Discard single bare terms or informal plurals ("Frontend", "Frontend Developers")
          const lower = cleaned.toLowerCase();
          const BARE_TERMS = new Set(['frontend', 'backend', 'fullstack', 'full-stack', 'software', 'web', 'mobile', 'dev', 'qa', 'data', 'ui', 'ux', 'cloud', 'ai', 'ml', 'developer', 'engineer', 'developers', 'engineers']);
          if (BARE_TERMS.has(lower) || cleaned.length < 3) return '';

          // Replace informal plural "Developers" -> "Developer", "Engineers" -> "Engineer" at end of title
          cleaned = cleaned.replace(/\bDevelopers\b/gi, 'Developer').replace(/\bEngineers\b/gi, 'Engineer');

          // Title Case formatting helper
          return cleaned.split(/\s+/).map(word => 
            word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()
          ).join(' ');
        };
        
        dbSuggestions = Array.from(new Set(titles.map(t => cleanTitle(t.title)).filter(Boolean)))
          .filter(item => item.toLowerCase().startsWith(q.toLowerCase()));
      } else if (category === "locations") {
        try {
          const res = await fetch(`https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q)}&format=json&addressdetails=1&limit=15`, {
            headers: { 'User-Agent': 'JobFusion App' }
          });
          if (res.ok) {
            const data = await res.json();
            const validLocations: string[] = [];

            data.forEach((item: any) => {
              const address = item.address || {};
              const addresstype = (item.addresstype || '').toLowerCase();
              const type = (item.type || '').toLowerCase();
              const cls = (item.class || '').toLowerCase();
              const name = (item.name || '').trim();

              const isCityType = ['city', 'town', 'municipality'].includes(addresstype) || 
                                 (cls === 'place' && ['city', 'town', 'municipality'].includes(type));
              const isStateType = ['state', 'province', 'region'].includes(addresstype) || 
                                  (cls === 'boundary' && type === 'administrative' && address.state && address.state.toLowerCase() === name.toLowerCase());
              const isCountryType = ['country'].includes(addresstype) || 
                                    (cls === 'boundary' && type === 'administrative' && address.country && address.country.toLowerCase() === name.toLowerCase());

              let primaryName = '';
              let stateName: string | undefined = undefined;
              let countryName: string | undefined = undefined;

              if (isCityType) {
                primaryName = address.city || address.town || name;
                stateName = address.state;
                countryName = address.country;
              } else if (isStateType) {
                primaryName = address.state || name;
                countryName = address.country;
              } else if (isCountryType) {
                primaryName = address.country || name;
              } else if (addresstype === 'administrative' || type === 'administrative') {
                if (address.city && address.city.toLowerCase() === name.toLowerCase()) {
                  primaryName = address.city;
                  stateName = address.state;
                  countryName = address.country;
                } else if (address.town && address.town.toLowerCase() === name.toLowerCase()) {
                  primaryName = address.town;
                  stateName = address.state;
                  countryName = address.country;
                } else if (address.state && address.state.toLowerCase() === name.toLowerCase()) {
                  primaryName = address.state;
                  countryName = address.country;
                } else if (address.country && address.country.toLowerCase() === name.toLowerCase()) {
                  primaryName = address.country;
                }
              }

              if (primaryName) {
                const parts = [primaryName, stateName, countryName].filter(Boolean);
                const uniqueParts = parts.filter((val, idx, arr) => arr.indexOf(val) === idx);
                const formatted = uniqueParts.join(', ');
                if (formatted.toLowerCase().startsWith(q.toLowerCase())) {
                  validLocations.push(formatted);
                }
              }
            });

            dbSuggestions = Array.from(new Set(validLocations));
          }
        } catch (e) {
          console.warn("Nominatim fetch failed", e);
        }
      } else if (category === "skills") {
        const matchedSkills: { skill: string }[] = await prisma.$queryRaw`
          SELECT DISTINCT skill FROM (
            SELECT unnest(skills) as skill FROM jobs
          ) s 
          WHERE skill ILIKE ${q + '%'}
          LIMIT 100
        `;
        const ROLE_KEYWORDS = ["developer", "engineer", "manager", "architect", "designer", "tester", "lead", "specialist", "administrator"];
        dbSuggestions = matchedSkills
          .map(r => r.skill)
          .filter(s => s && !ROLE_KEYWORDS.some(kw => s.toLowerCase().includes(kw)));
      } else if (category === "companies") {
        const companies = await prisma.job.findMany({
          select: { company: true },
          where: { company: { contains: q, mode: "insensitive" } },
          distinct: ["company"],
          take: 100
        });
        dbSuggestions = companies.map(c => c.company);
      } else if (category === "categories") {
        const categories = await prisma.job.findMany({
          select: { category: true },
          where: { category: { contains: q, mode: "insensitive" } },
          distinct: ["category"],
          take: 100
        });
        dbSuggestions = categories.map(c => c.category);
      }
    } catch (dbErr: any) {
      console.warn("[Suggestions API] Database query failed — falling back to local:", dbErr.message);
    }

    // Merge database results with local predefined templates
    const combinedSet = new Set<string>();

    // Add DB results normalized to match original casing if possible
    dbSuggestions.forEach(item => {
      if (item && item.trim()) combinedSet.add(item.trim());
    });

    // Supplement with local suggestions matching the query
    const isPrefixOnlyCategory = category === "roles" || category === "skills";
    const localMatches = localList.filter(item => {
      const itemLower = item.toLowerCase();
      const qLower = q.toLowerCase();
      if (isPrefixOnlyCategory) {
        return itemLower.startsWith(qLower);
      }
      return itemLower.includes(qLower) || getEditDistance(itemLower, qLower) <= (qLower.length <= 4 ? 1 : 2);
    });

    localMatches.forEach(item => combinedSet.add(item));

    // Convert Set back to Array, deduplicate case-insensitively using local canonical list, and rank
    const rawList = Array.from(combinedSet);
    const deduplicated = deduplicateSuggestions(rawList, localList);
    const ranked = rankSuggestions(deduplicated, q, isPrefixOnlyCategory);

    // Slice to the requested limit
    const suggestions = ranked.slice(0, limit);

    cache.set(cacheKey, suggestions);
    return NextResponse.json({ success: true, suggestions });
  } catch (err: any) {
    console.error("[Suggestions API] Failed to fetch suggestions:", err.message);

    // Fallback dictionary match
    const { searchParams } = new URL(req.url);
    const category = searchParams.get("category") || "";
    const q = (searchParams.get("q") || "").trim().toLowerCase();
    const limit = Math.min(30, Math.max(1, parseInt(searchParams.get("limit") || "15", 10)));
    const isPrefixOnlyCategory = category === "roles";

    const localList = SUGGESTIONS_MAP[category] || [];
    const localMatches = localList.filter(item => 
      isPrefixOnlyCategory ? item.toLowerCase().startsWith(q) : item.toLowerCase().includes(q)
    );
    const ranked = rankSuggestions(localMatches, q, isPrefixOnlyCategory);

    return NextResponse.json({ success: true, suggestions: ranked.slice(0, limit) });
  }
}

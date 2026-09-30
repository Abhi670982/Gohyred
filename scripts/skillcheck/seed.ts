/**
 * SkillCheck seed script — applies ONLY to the SECONDARY Supabase project.
 *
 * Seeds: 4 skills, 1 published test per skill, and the starter question bank
 * (real assessment content from seed-data.ts). Idempotent: re-running never
 * duplicates skills/tests/questions. Also creates the certificates storage
 * bucket via the Storage API.
 *
 * Run:  npm run skillcheck:seed   (requires GOV_* env vars)
 */

import { getGovServiceClient, GOV_CERT_BUCKET } from "../../src/lib/gov-supabase";
import {
  SQL_QUESTIONS,
  JS_QUESTIONS,
  REACT_QUESTIONS,
  DSA_QUESTIONS,
  type SeedQuestion,
} from "./seed-data";

interface SeedSkill {
  name: string;
  slug: string;
  description: string;
  category: string;
  icon: string;
  test: {
    title: string;
    slug: string;
    description: string;
    difficulty: "Beginner" | "Intermediate" | "Advanced";
    durationSeconds: number;
    questionCount: number;
    passingScore: number;
    instructions: string;
    topics: string[];
  };
  questions: SeedQuestion[];
}

const SEEDS: SeedSkill[] = [
  {
    name: "SQL",
    slug: "sql",
    description: "Queries, joins, aggregation, indexing and transaction behavior.",
    category: "Data & ML",
    icon: "Database",
    test: {
      title: "SQL SkillCheck",
      slug: "sql-skillcheck",
      description:
        "Validate your ability to read and write SQL: joins, grouping, subqueries, indexing and isolation behavior.",
      difficulty: "Intermediate",
      durationSeconds: 1200,
      questionCount: 10,
      passingScore: 70,
      instructions:
        "Answer all questions. Each question has exactly one correct option. The timer starts when the test begins and the attempt auto-submits when time expires. You can revisit questions until you submit.",
      topics: ["Aggregate Functions", "Joins", "GROUP BY / HAVING", "Subqueries", "Indexing", "Transactions"],
    },
    questions: SQL_QUESTIONS,
  },
  {
    name: "JavaScript",
    slug: "javascript",
    description: "Language semantics, closures, coercion, async behavior and array methods.",
    category: "Programming",
    icon: "Code2",
    test: {
      title: "JavaScript SkillCheck",
      slug: "javascript-skillcheck",
      description:
        "Prove working command of JavaScript fundamentals: types, scope, closures, coercion and asynchronous behavior.",
      difficulty: "Intermediate",
      durationSeconds: 1200,
      questionCount: 10,
      passingScore: 70,
      instructions:
        "Answer all questions. Each question has exactly one correct option. The timer starts when the test begins and the attempt auto-submits when time expires. You can revisit questions until you submit.",
      topics: ["Types", "Scope & Closures", "Async", "Array Methods", "Operators", "Destructuring"],
    },
    questions: JS_QUESTIONS,
  },
  {
    name: "React",
    slug: "react",
    description: "Component behavior, hooks rules, rendering model and performance.",
    category: "Frontend",
    icon: "Atom",
    test: {
      title: "React SkillCheck",
      slug: "react-skillcheck",
      description:
        "Demonstrate practical React knowledge: state and effects, rules of hooks, list rendering and performance basics.",
      difficulty: "Intermediate",
      durationSeconds: 1200,
      questionCount: 10,
      passingScore: 70,
      instructions:
        "Answer all questions. Each question has exactly one correct option. The timer starts when the test begins and the attempt auto-submits when time expires. You can revisit questions until you submit.",
      topics: ["State", "Hooks", "Effects", "Performance", "Rendering", "Rules of Hooks"],
    },
    questions: REACT_QUESTIONS,
  },
  {
    name: "DSA",
    slug: "dsa",
    description: "Complexity analysis, core data structures, and algorithm selection.",
    category: "Core CS",
    icon: "GitBranch",
    test: {
      title: "DSA SkillCheck",
      slug: "dsa-skillcheck",
      description:
        "Assess core data structures and algorithms: complexity, trees, heaps, graphs and dynamic programming.",
      difficulty: "Intermediate",
      durationSeconds: 1200,
      questionCount: 10,
      passingScore: 70,
      instructions:
        "Answer all questions. Each question has exactly one correct option. The timer starts when the test begins and the attempt auto-submits when time expires. You can revisit questions until you submit.",
      topics: ["Complexity", "Arrays", "Trees", "Heaps", "Graphs", "Dynamic Programming"],
    },
    questions: DSA_QUESTIONS,
  },
];

async function seed() {
  const sb = getGovServiceClient();
  console.log("[seed] Target (secondary) project:", process.env.NEXT_PUBLIC_GOV_SUPABASE_URL);

  // Storage bucket (idempotent)
  const { data: buckets } = await sb.storage.listBuckets();
  if (!buckets?.some((b) => b.name === GOV_CERT_BUCKET)) {
    const { error } = await sb.storage.createBucket(GOV_CERT_BUCKET, { public: false });
    if (error && !error.message.includes("exists")) throw error;
    console.log(`[seed] Created storage bucket: ${GOV_CERT_BUCKET}`);
  } else {
    console.log(`[seed] Storage bucket exists: ${GOV_CERT_BUCKET}`);
  }

  for (const s of SEEDS) {
    // Skill (upsert by slug)
    const { data: skill, error: skillErr } = await sb
      .from("skillcheck_skills")
      .upsert(
        {
          name: s.name,
          slug: s.slug,
          description: s.description,
          category: s.category,
          icon: s.icon,
          status: "active",
          sort_order: SEEDS.findIndex((x) => x.slug === s.slug),
        },
        { onConflict: "slug" }
      )
      .select("id")
      .single();
    if (skillErr) throw skillErr;

    // Test (upsert by slug)
    const { data: test, error: testErr } = await sb
      .from("skillcheck_tests")
      .upsert(
        {
          skill_id: skill.id,
          title: s.test.title,
          slug: s.test.slug,
          description: s.test.description,
          difficulty: s.test.difficulty,
          duration_seconds: s.test.durationSeconds,
          question_count: s.test.questionCount,
          passing_score: s.test.passingScore,
          instructions: s.test.instructions,
          topics: s.test.topics,
          status: "published",
        },
        { onConflict: "slug" }
      )
      .select("id")
      .single();
    if (testErr) throw testErr;

    // Questions: insert only if this test has none yet (idempotent)
    const { count } = await sb
      .from("skillcheck_questions")
      .select("id", { count: "exact", head: true })
      .eq("test_id", test.id);
    if ((count ?? 0) > 0) {
      console.log(`[seed] ${s.name}: test ok, ${count} questions already present — skipped`);
      continue;
    }

    const rows = s.questions.map((q) => ({
      test_id: test.id,
      question_text: q.text,
      question_type: "mcq_single",
      difficulty: q.difficulty,
      topic: q.topic,
      options: q.options.map((text, i) => ({
        key: ["A", "B", "C", "D"][i],
        text,
      })),
      correct_key: ["A", "B", "C", "D"][q.correct],
      explanation: q.explanation,
      status: "active",
    }));
    const { error: qErr } = await sb.from("skillcheck_questions").insert(rows);
    if (qErr) throw qErr;
    console.log(`[seed] ${s.name}: test ok, ${rows.length} questions inserted`);
  }

  console.log("[seed] Done. Schema + RLS still require the SQL file:");
  console.log("       prisma/skillcheck/skillcheck-schema.sql (Supabase SQL editor)");
}

seed().catch((err) => {
  console.error("[seed] Failed:", err?.message ?? err);
  process.exit(1);
});

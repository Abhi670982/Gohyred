import assert from "assert";
import {
  assignOptionKeys,
  OPTION_KEYS,
  levelForPercentage,
  formatClock,
} from "@/lib/skillcheck/domain";

console.log("------------------------------------------------------------");
console.log("Running Unit Tests: SkillCheck option labels + scoring keys");
console.log("------------------------------------------------------------");

const original = [
  { key: "A", text: "WHERE" },
  { key: "B", text: "GROUP BY" },
  { key: "C", text: "HAVING" },
  { key: "D", text: "ORDER BY" },
];

// ── 1. Labels remain fixed in order A→B→C→D across many randomizations ──
for (let i = 0; i < 50; i++) {
  const { options } = assignOptionKeys(original, "C");
  assert.strictEqual(
    options.map((o) => o.key).join(","),
    "A,B,C,D",
    `Attempt ${i}: display labels must always be A,B,C,D`
  );
}

// ── 2. Content is a permutation of the original texts (no loss/duplication) ──
{
  const { options } = assignOptionKeys(original, "C");
  const texts = options.map((o) => o.text).sort();
  assert.deepStrictEqual(
    texts,
    ["GROUP BY", "HAVING", "ORDER BY", "WHERE"],
    "Randomized content must be a permutation of the original option texts"
  );
}

// ── 3. Scoring key points at the correct CONTENT under the new label ──
{
  const { options, answerKey } = assignOptionKeys(original, "C");
  const correctOption = options.find((o) => o.key === answerKey);
  assert.strictEqual(
    correctOption?.text,
    "HAVING",
    "answerKey must identify the option whose content is the original correct answer"
  );
}

// ── 4. Multiple randomized attempts produce content in varying order ──
{
  const seen = new Set<string>();
  for (let i = 0; i < 30; i++) {
    seen.add(assignOptionKeys(original, "C").options.map((o) => o.text).join("|"));
  }
  assert.ok(
    seen.size > 1,
    "Content ordering should vary between attempts (randomization active)"
  );
}

// ── 5. Scoring invariant on a re-randomized (snapshot-shaped) set: the
// answerKey returned always points at the correct CONTENT in the OUTPUT options.
// This is the exact contract the server relies on at submit time.
{
  const display = [
    { key: "A", text: "ORDER BY" },
    { key: "B", text: "HAVING" },
    { key: "C", text: "WHERE" },
    { key: "D", text: "GROUP BY" },
  ];
  for (let i = 0; i < 50; i++) {
    const { options, answerKey } = assignOptionKeys(display, "B");
    const correctOption = options.find((o) => o.key === answerKey);
    assert.strictEqual(
      correctOption?.text,
      "HAVING",
      `Iteration ${i}: answerKey must map to the correct content in the output options`
    );
  }
}

// ── 6. OPTION_KEYS constant is the fixed sequence ──
assert.deepStrictEqual([...OPTION_KEYS], ["A", "B", "C", "D"]);

// ── 7. Level + clock helpers (regression) ──
assert.strictEqual(levelForPercentage(50), "Foundation");
assert.strictEqual(levelForPercentage(70), "Proficient");
assert.strictEqual(levelForPercentage(85), "Advanced");
assert.strictEqual(levelForPercentage(95), "Expert");
assert.strictEqual(levelForPercentage(10), "Attempted");
assert.strictEqual(formatClock(125), "02:05");
assert.strictEqual(formatClock(0), "00:00");

console.log("✅ All SkillCheck option-label and scoring-key tests passed");

import { isDelhiNcrRelevantJob } from "../lib/startup-radar/job-location";

interface TestCase {
  name: string;
  job: {
    location?: string | null;
    city?: string | null;
    country?: string | null;
    isRemote?: boolean | null;
    locationType?: string | null;
  };
  expected: boolean;
}

const TEST_CASES: TestCase[] = [
  // ── Positive NCR Cases ──────────────────────────────────────────
  { name: "Delhi", job: { location: "Delhi" }, expected: true },
  { name: "New Delhi, India", job: { location: "New Delhi, India" }, expected: true },
  { name: "Gurugram, Haryana, India", job: { location: "Gurugram, Haryana, India" }, expected: true },
  { name: "Gurgaon, Haryana, India", job: { location: "Gurgaon, Haryana, India" }, expected: true },
  { name: "Noida, Uttar Pradesh, India", job: { location: "Noida, Uttar Pradesh, India" }, expected: true },
  { name: "Greater Noida, Uttar Pradesh, India", job: { location: "Greater Noida, Uttar Pradesh, India" }, expected: true },
  { name: "Faridabad, Haryana, India", job: { location: "Faridabad, Haryana, India" }, expected: true },
  { name: "Ghaziabad, Uttar Pradesh, India", job: { location: "Ghaziabad, Uttar Pradesh, India" }, expected: true },
  { name: "Okhla, Delhi", job: { location: "Okhla, Delhi" }, expected: true },
  { name: "Cyber City, Gurugram", job: { location: "Cyber City, Gurugram" }, expected: true },
  { name: "DL, IN", job: { location: "DL, IN" }, expected: true },
  { name: "DL,IN", job: { location: "DL,IN" }, expected: true },
  { name: "Delhi, IN", job: { location: "Delhi, IN" }, expected: true },
  { name: "HR, IN", job: { location: "HR, IN" }, expected: true },
  { name: "UP, IN", job: { location: "UP, IN" }, expected: true },
  { name: "Remote, IN", job: { location: "Remote, IN", isRemote: true }, expected: true },
  { name: "Remote - India", job: { location: "Remote - India", isRemote: true }, expected: true },
  { name: "India (Remote)", job: { location: "India (Remote)", locationType: "remote" }, expected: true },
  { name: "Work from home", job: { location: "Work from home", locationType: "remote", isRemote: false }, expected: true },
  { name: "WFH", job: { location: "WFH" }, expected: true },
  { name: "India + remote", job: { location: "India + remote", isRemote: true }, expected: true },
  { name: "Delhi / Bengaluru", job: { location: "Delhi / Bengaluru" }, expected: true },
  { name: "Gurugram, Haryana; Bengaluru, Karnataka", job: { location: "Gurugram, Haryana; Bengaluru, Karnataka" }, expected: true },
  { name: "Plain Remote (NCR startup context)", job: { location: "Remote", isRemote: true }, expected: true },
  { name: "City field contains Noida", job: { location: null, city: "Noida" }, expected: true },
  { name: "NCR + foreign location segment", job: { location: "Gurugram, India; New York, USA" }, expected: true },

  // ── Negative Cases (Non-NCR / Foreign) ─────────────────────────
  { name: "Bengaluru", job: { location: "Bengaluru" }, expected: false },
  { name: "Bengaluru, Karnataka, India", job: { location: "Bengaluru, Karnataka, India" }, expected: false },
  { name: "KA, IN", job: { location: "KA, IN" }, expected: false },
  { name: "Mumbai", job: { location: "Mumbai" }, expected: false },
  { name: "MH, IN", job: { location: "MH, IN" }, expected: false },
  { name: "Hyderabad", job: { location: "Hyderabad" }, expected: false },
  { name: "TS, IN", job: { location: "TS, IN" }, expected: false },
  { name: "Chennai", job: { location: "Chennai" }, expected: false },
  { name: "TN, IN", job: { location: "TN, IN" }, expected: false },
  { name: "Pune", job: { location: "Pune" }, expected: false },
  { name: "Kolkata", job: { location: "Kolkata" }, expected: false },
  { name: "Richmond, IN, US", job: { location: "Richmond, IN, US", isRemote: true }, expected: false },
  { name: "Carmel, IN, US", job: { location: "Carmel, IN, US", isRemote: true }, expected: false },
  { name: "Remote - California", job: { location: "Remote - California", isRemote: true }, expected: false },
  { name: "Remote - Texas", job: { location: "Remote - Texas", isRemote: true }, expected: false },
  { name: "Remote - Cyprus", job: { location: "Remote - Cyprus", isRemote: true }, expected: false },
  { name: "Remote - Saudi Arabia", job: { location: "Remote - Saudi Arabia", isRemote: true }, expected: false },
  { name: "Remote - United Arab Emirates", job: { location: "Remote - United Arab Emirates", isRemote: true }, expected: false },
  { name: "Remote, Austria", job: { location: "Remote, Austria", isRemote: true }, expected: false },
  { name: "Remote - Florida", job: { location: "Remote - Florida", isRemote: true }, expected: false },
  { name: "Remote - Germany", job: { location: "Remote - Germany", isRemote: true }, expected: false },
  { name: "Remote - Australia", job: { location: "Remote - Australia", isRemote: true }, expected: false },
  { name: "Remote - Japan", job: { location: "Remote - Japan", isRemote: true }, expected: false },
  { name: "Remote - Singapore", job: { location: "Remote - Singapore", isRemote: true }, expected: false },
  { name: "Remote - UK", job: { location: "Remote - UK", isRemote: true }, expected: false },
  { name: "Remote, UK", job: { location: "Remote, UK", isRemote: true }, expected: false },
  { name: "Remote, US", job: { location: "Remote, US", isRemote: true }, expected: false },
  { name: "London, UK", job: { location: "London, UK" }, expected: false },
  { name: "Cincinnati, OH", job: { location: "Cincinnati, OH" }, expected: false },
  { name: "Japan", job: { location: "Japan" }, expected: false },
  { name: "Singapore", job: { location: "Singapore" }, expected: false },
  { name: "EMEA-only remote", job: { location: "EMEA-only remote", isRemote: true }, expected: false },
  { name: "APAC-only remote", job: { location: "APAC-only remote", isRemote: true }, expected: false },
  { name: "Bengaluru with isRemote=true (office-tied remote)", job: { location: "Bengaluru, Karnataka", isRemote: true }, expected: false },
  { name: "KA, IN with isRemote=true", job: { location: "KA, IN", isRemote: true }, expected: false },
  { name: "Palo Alto, CA; Remote, US", job: { location: "Palo Alto, CA; Remote, US", isRemote: true }, expected: false },
  { name: "Remote with foreign country field", job: { location: "Remote", country: "United States", isRemote: true }, expected: false },
  { name: "Delhi Township in Ohio (False Positive Guard)", job: { location: "Delhi, OH, USA" }, expected: false },
  { name: "Null / Empty", job: { location: null, city: null }, expected: false },
  { name: "Ambiguous location string", job: { location: "Global HQ / Flexible" }, expected: false },
];

function runTests() {
  console.log("=== Startup Radar Delhi NCR Job Relevance Unit Tests ===");
  let passed = 0;
  let failed = 0;

  for (const tc of TEST_CASES) {
    const actual = isDelhiNcrRelevantJob(tc.job);
    if (actual === tc.expected) {
      console.log(`✅ PASS: [${tc.name}] -> ${actual}`);
      passed++;
    } else {
      console.error(`❌ FAIL: [${tc.name}] -> expected ${tc.expected}, got ${actual}`);
      failed++;
    }
  }

  console.log(`\nResults: ${passed} passed, ${failed} failed out of ${TEST_CASES.length} total tests.`);
  if (failed > 0) {
    process.exit(1);
  }
}

runTests();

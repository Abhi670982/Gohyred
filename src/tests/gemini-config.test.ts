import { getGeminiApiKey, hasGeminiApiKey, requireGeminiApiKey } from "../lib/gemini";

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`Assertion failed: ${message}`);
  }
}

async function testGeminiConfig() {
  console.log("=== Running Gemini Config Tests ===");

  const origGemini = process.env.GEMINI_API_KEY;
  const origGoogleGemini = process.env.GOOGLE_GEMINI_API_KEY;
  const origGenerative = process.env.GOOGLE_GENERATIVE_AI_API_KEY;

  try {
    // 1. All empty
    delete process.env.GEMINI_API_KEY;
    delete process.env.GOOGLE_GEMINI_API_KEY;
    delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;

    assert(getGeminiApiKey() === undefined, "Should return undefined when no keys set");
    assert(!hasGeminiApiKey(), "hasGeminiApiKey should be false when no keys set");
    let threw = false;
    try {
      requireGeminiApiKey();
    } catch {
      threw = true;
    }
    assert(threw, "requireGeminiApiKey should throw when no keys set");

    // 2. Precedence 3: GOOGLE_GENERATIVE_AI_API_KEY only
    process.env.GOOGLE_GENERATIVE_AI_API_KEY = "gen_ai_key_3";
    assert(getGeminiApiKey() === "gen_ai_key_3", "Fallback 2 failed");

    // 3. Precedence 2: GOOGLE_GEMINI_API_KEY overrides GOOGLE_GENERATIVE_AI_API_KEY
    process.env.GOOGLE_GEMINI_API_KEY = "google_gemini_key_2";
    assert(getGeminiApiKey() === "google_gemini_key_2", "Fallback 1 failed");

    // 4. Precedence 1: GEMINI_API_KEY overrides all
    process.env.GEMINI_API_KEY = "gemini_key_1";
    assert(getGeminiApiKey() === "gemini_key_1", "Primary GEMINI_API_KEY precedence failed");
    assert(hasGeminiApiKey(), "hasGeminiApiKey should be true");
    assert(requireGeminiApiKey() === "gemini_key_1", "requireGeminiApiKey failed");

    // 5. Whitespace GEMINI_API_KEY gracefully falls back to valid secondary
    process.env.GEMINI_API_KEY = "   ";
    assert(getGeminiApiKey() === "google_gemini_key_2", "Whitespace GEMINI_API_KEY should fall back to secondary");

    console.log("✓ Gemini configuration helper precedence verified successfully!");
  } finally {
    if (origGemini !== undefined) process.env.GEMINI_API_KEY = origGemini;
    else delete process.env.GEMINI_API_KEY;

    if (origGoogleGemini !== undefined) process.env.GOOGLE_GEMINI_API_KEY = origGoogleGemini;
    else delete process.env.GOOGLE_GEMINI_API_KEY;

    if (origGenerative !== undefined) process.env.GOOGLE_GENERATIVE_AI_API_KEY = origGenerative;
    else delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  }
}

testGeminiConfig().catch((err) => {
  console.error("❌ Test failed:", err);
  process.exit(1);
});

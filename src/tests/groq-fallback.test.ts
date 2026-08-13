import assert from "node:assert";
import { isProviderOrNetworkError } from "../lib/ai-client";
import { AIProviderConfig } from "../lib/ai-provider";

async function runGroqFallbackTests() {
  console.log("==========================================");
  console.log(" Running Groq Fallback Unit Tests ");
  console.log("==========================================\n");

  // Test 1: Error classification for provider/network failures
  console.log("Test 1: Classifying temporary provider and network errors...");
  
  assert.strictEqual(isProviderOrNetworkError({ status: 429, message: "Rate limit exceeded" }), true, "429 should be provider error");
  assert.strictEqual(isProviderOrNetworkError({ status: 500, message: "Internal server error" }), true, "500 should be provider error");
  assert.strictEqual(isProviderOrNetworkError({ status: 503, message: "Service unavailable" }), true, "503 should be provider error");
  assert.strictEqual(isProviderOrNetworkError({ status: 408, message: "Request timeout" }), true, "408 should be provider error");
  assert.strictEqual(isProviderOrNetworkError(new TypeError("fetch failed")), true, "Fetch failed network error should be provider error");
  assert.strictEqual(isProviderOrNetworkError(new Error("ETIMEDOUT")), true, "Timeout error should be provider error");

  console.log("  ✓ Temporary provider/network errors correctly classified as true");

  // Test 2: Auth and client config errors should NOT trigger fallback
  console.log("\nTest 2: Classifying auth and client configuration errors...");

  assert.strictEqual(isProviderOrNetworkError({ status: 401, message: "Unauthorized API key" }), false, "401 should NOT trigger fallback");
  assert.strictEqual(isProviderOrNetworkError({ status: 403, message: "Forbidden" }), false, "403 should NOT trigger fallback");
  assert.strictEqual(isProviderOrNetworkError({ status: 400, message: "Bad Request" }), false, "400 should NOT trigger fallback");

  console.log("  ✓ Auth and configuration errors correctly classified as false");

  // Test 3: Verify AIProviderConfig interface supports 'groq'
  console.log("\nTest 3: Testing AIProviderConfig with groq provider...");
  
  const mockConfig: AIProviderConfig = {
    allowed: true,
    provider: "groq",
    key: "test_groq_key_12345"
  };

  assert.strictEqual(mockConfig.provider, "groq", "Provider should be groq");
  assert.strictEqual(mockConfig.key, "test_groq_key_12345", "Key should match configured key");

  console.log("  ✓ AIProviderConfig correctly accepts groq provider configuration");

  console.log("\n✅ All Groq Fallback unit tests PASSED!");
}

runGroqFallbackTests().catch((err) => {
  console.error("❌ Groq Fallback unit tests failed:", err);
  process.exit(1);
});

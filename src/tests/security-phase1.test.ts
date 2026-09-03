import { generateSafeFallbackSvg, escapeXml, sanitizeColor, sanitizeAvatarLetter } from "../lib/svg-sanitizer";
import { isPrivateOrReservedIPv4, isPrivateOrReservedIPv6, validateSafePublicUrl } from "../lib/ssrf";
import { verifyCronAuth } from "../lib/cron-auth";
import { NextRequest } from "next/server";

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`Assertion failed: ${message}`);
  }
}

async function runSecurityTests() {
  console.log("=== Running Phase 1 Security Test Suite ===");

  // ── 1. SVG XSS & Sanitization Tests ─────────────────────────────────────────
  console.log("\n[1/3] Testing SVG XSS & Sanitization...");

  const xssPayloads = [
    '<script>alert(1)</script>',
    '<img src=x onerror=alert(1)>',
    '"><text><script>alert(1)</script></text>',
    '<svg/onload=alert(1)>',
    'javascript:alert(1)',
    '"><rect fill="black"/>',
    '\'"><script src="http://evil.com/xss.js"></script>',
  ];

  for (const payload of xssPayloads) {
    const escaped = escapeXml(payload);
    assert(!escaped.includes('<script'), `escapeXml failed to neutralize <script in payload: ${payload}`);
    assert(!escaped.includes('<img'), `escapeXml failed to neutralize <img in payload: ${payload}`);
    assert(!escaped.includes('<svg'), `escapeXml failed to neutralize <svg in payload: ${payload}`);
    assert(escaped.includes('&lt;') || !payload.includes('<'), `escapeXml failed to escape < in payload: ${payload}`);

    const svg = generateSafeFallbackSvg(payload, payload);
    assert(!svg.includes('<script>'), `SVG contains unescaped <script> tag for payload: ${payload}`);
    assert(!svg.includes('onload='), `SVG contains unescaped onload for payload: ${payload}`);
    assert(!svg.includes('onerror='), `SVG contains unescaped onerror for payload: ${payload}`);
    assert(!svg.includes('<img'), `SVG contains unescaped <img> for payload: ${payload}`);
    // Color should fall back to default hex
    assert(svg.includes('#6366f1'), `Invalid color did not fall back to default for payload: ${payload}`);
  }

  // Color sanitizer tests
  assert(sanitizeColor('#ff0000') === '#ff0000', 'Valid hex color was rejected');
  assert(sanitizeColor('#12345678') === '#12345678', 'Valid 8-char hex color was rejected');
  assert(sanitizeColor('red" onload="alert(1)') === '#6366f1', 'XSS color injection was not neutralized');
  assert(sanitizeColor('url(http://evil.com)') === '#6366f1', 'CSS url() color was not neutralized');

  // Avatar letter sanitizer tests
  assert(sanitizeAvatarLetter('Google') === 'G', 'Normal letter extraction failed');
  assert(sanitizeAvatarLetter('<script>') === '&lt;', 'Malicious letter was not escaped');
  assert(sanitizeAvatarLetter('') === 'J', 'Empty string fallback failed');

  console.log("✓ SVG Sanitizer passed all XSS payload tests");

  // ── 2. SSRF Tests ──────────────────────────────────────────────────────────
  console.log("\n[2/3] Testing SSRF & IP Validation...");

  const privateIPv4s = [
    '127.0.0.1',
    '127.0.1.1',
    '10.0.0.1',
    '10.254.254.254',
    '172.16.0.1',
    '172.31.255.255',
    '192.168.0.1',
    '192.168.1.254',
    '169.254.169.254',
    '0.0.0.0',
    '100.64.0.1',
    '224.0.0.1',
    '255.255.255.255',
  ];

  for (const ip of privateIPv4s) {
    assert(isPrivateOrReservedIPv4(ip), `Private IPv4 ${ip} was incorrectly marked as public/safe`);
  }

  const publicIPv4s = [
    '8.8.8.8',
    '1.1.1.1',
    '142.250.190.46',
    '104.244.42.1',
  ];

  for (const ip of publicIPv4s) {
    assert(!isPrivateOrReservedIPv4(ip), `Public IPv4 ${ip} was incorrectly marked as private`);
  }

  const privateIPv6s = [
    '::1',
    '::',
    '0:0:0:0:0:0:0:1',
    'fc00::1',
    'fd12:3456:789a:1::1',
    'fe80::1',
    'ff02::1',
    '::ffff:127.0.0.1',
    '::ffff:10.0.0.1',
    '::ffff:192.168.1.1',
  ];

  for (const ip of privateIPv6s) {
    assert(isPrivateOrReservedIPv6(ip), `Private IPv6 ${ip} was incorrectly marked as public/safe`);
  }

  // validateSafePublicUrl tests
  const blockedUrls = [
    'http://localhost',
    'http://localhost:3000',
    'http://127.0.0.1',
    'http://127.0.0.1:8080/admin',
    'http://127.1',
    'http://0',
    'http://2130706433',
    'http://0177.0.0.1',
    'http://0x7f000001',
    'http://10.0.0.1/secrets',
    'http://172.16.0.1',
    'http://192.168.1.1',
    'http://169.254.169.254/latest/meta-data/',
    'http://[::1]',
    'http://[::ffff:127.0.0.1]',
    'http://[::ffff:7f00:1]',
    'http://0.0.0.0:8000',
    'ftp://public-server.com/image.png',
    'file:///etc/passwd',
    'javascript:alert(1)',
    'http://metadata.google.internal',
    'http://server.local',
    'http://internal.corp/img.png',
    'http://user:pass@example.com/img.png',
  ];

  for (const url of blockedUrls) {
    const res = await validateSafePublicUrl(url);
    assert(!res.safe, `SSRF URL was incorrectly permitted: ${url}`);
  }

  console.log("✓ SSRF Validator passed all private/loopback/cloud metadata tests");

  // ── 3. Cron Fail-Closed Authentication Tests ────────────────────────────────
  console.log("\n[3/3] Testing Cron Fail-Closed Authentication...");

  const originalSecret = process.env.CRON_SECRET;

  try {
    // Case A: CRON_SECRET is undefined in environment -> MUST FAIL CLOSED
    delete process.env.CRON_SECRET;
    const req1 = new NextRequest("http://localhost/api/cron/cleanup", {
      method: "POST",
      headers: { authorization: "Bearer some_secret" },
    });
    const res1 = verifyCronAuth(req1);
    assert(!res1.authorized, "Missing CRON_SECRET in env must fail closed");

    // Case B: CRON_SECRET is empty string -> MUST FAIL CLOSED
    process.env.CRON_SECRET = "";
    const req2 = new NextRequest("http://localhost/api/cron/cleanup", {
      method: "POST",
      headers: { authorization: "Bearer " },
    });
    const res2 = verifyCronAuth(req2);
    assert(!res2.authorized, "Empty CRON_SECRET in env must fail closed");

    // Case C: Valid CRON_SECRET configured, but request has no auth header -> MUST REJECT
    process.env.CRON_SECRET = "super_secure_cron_token_12345";
    const req3 = new NextRequest("http://localhost/api/cron/cleanup", { method: "POST" });
    const res3 = verifyCronAuth(req3);
    assert(!res3.authorized, "Missing Authorization header must be rejected");

    // Case D: Incorrect secret token -> MUST REJECT
    const req4 = new NextRequest("http://localhost/api/cron/cleanup", {
      method: "POST",
      headers: { authorization: "Bearer wrong_secret_token" },
    });
    const res4 = verifyCronAuth(req4);
    assert(!res4.authorized, "Incorrect secret token must be rejected");

    // Case E: Malformed / different length secret -> MUST REJECT
    const req5 = new NextRequest("http://localhost/api/cron/cleanup", {
      method: "POST",
      headers: { authorization: "Bearer super_secure" },
    });
    const res5 = verifyCronAuth(req5);
    assert(!res5.authorized, "Prefix-only token must be rejected");

    // Case F: Correct Bearer token -> MUST ACCEPT
    const req6 = new NextRequest("http://localhost/api/cron/cleanup", {
      method: "POST",
      headers: { authorization: "Bearer super_secure_cron_token_12345" },
    });
    const res6 = verifyCronAuth(req6);
    assert(res6.authorized, "Valid Bearer authorization was rejected");

    // Case G: Correct x-cron-secret header -> MUST ACCEPT
    const req7 = new NextRequest("http://localhost/api/cron/cleanup", {
      method: "POST",
      headers: { "x-cron-secret": "super_secure_cron_token_12345" },
    });
    const res7 = verifyCronAuth(req7);
    assert(res7.authorized, "Valid x-cron-secret header was rejected");

    console.log("✓ Cron Authentication passed all fail-closed tests");
  } finally {
    if (originalSecret !== undefined) {
      process.env.CRON_SECRET = originalSecret;
    } else {
      delete process.env.CRON_SECRET;
    }
  }

  console.log("\n✅ ALL PHASE 1 SECURITY TESTS PASSED SUCCESSFULLY!\n");
}

runSecurityTests().catch((err) => {
  console.error("❌ Test failed:", err);
  process.exit(1);
});

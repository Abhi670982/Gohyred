import assert from 'assert';
import { mapSignInError, safeLogAuthError } from '../lib/auth-errors';
import { validateEmailInput, validatePasswordInput, validateAuthPayload } from '../lib/auth-validation';
import { checkRateLimit, resetRateLimit } from '../lib/rate-limiter';

async function runAuthHardeningRegressionTests() {
  console.log('============================================================');
  console.log('=== RUNNING AUTH SECURITY HARDENING & REGRESSION SUITE ===');
  console.log('============================================================\n');

  // 1. Empty & Whitespace Email Validation
  console.log('1. Testing Empty & Whitespace Email Validation...');
  const emptyRes = validateEmailInput('', true);
  const spaceRes = validateEmailInput('   ', true);
  assert.strictEqual(emptyRes.isValid, false);
  assert.strictEqual(emptyRes.error, 'Please enter a valid email address.');
  assert.strictEqual(spaceRes.isValid, false);
  assert.strictEqual(spaceRes.error, 'Please enter a valid email address.');
  console.log('   ✅ Empty and whitespace emails rejected cleanly.\n');

  // 2. Malformed Email Validation
  console.log('2. Testing Malformed Email Validation (abc, abc@, abc@gmail)...');
  const malformed1 = validateEmailInput('abc', true);
  const malformed2 = validateEmailInput('abc@', true);
  const malformed3 = validateEmailInput('abc@gmail', true);
  assert.strictEqual(malformed1.isValid, false);
  assert.strictEqual(malformed2.isValid, false);
  assert.strictEqual(malformed3.isValid, false);
  console.log('   ✅ Malformed email patterns rejected cleanly.\n');

  // 3. Script-like Email & HTML Injection Safety
  console.log('3. Testing Script-Like Email & HTML Injection Safety...');
  const scriptEmail = '<script>alert("kjdjc")</script>@gmail.com';
  const htmlEmail = '<svg/onload=alert(1)>@example.com';
  const scriptRes = validateEmailInput(scriptEmail, true);
  const htmlRes = validateEmailInput(htmlEmail, true);

  assert.strictEqual(scriptRes.isValid, false);
  assert.strictEqual(scriptRes.error, 'Please enter a valid email address.');
  assert.strictEqual(htmlRes.isValid, false);
  assert.strictEqual(htmlRes.error, 'Please enter a valid email address.');
  assert.ok(!scriptRes.error.includes('<script>'));
  console.log('   ✅ HTML & Script injection payloads blocked prior to network execution.\n');

  // 4. Oversized Input Constraints
  console.log('4. Testing Oversized Input Constraints...');
  const oversizedEmail = 'a'.repeat(250) + '@example.com'; // 262 chars > 254 limit
  const oversizedPassword = 'p'.repeat(130); // 130 chars > 128 limit

  const emailOverRes = validateEmailInput(oversizedEmail, true);
  const passOverRes = validatePasswordInput(oversizedPassword, true);

  assert.strictEqual(emailOverRes.isValid, false);
  assert.strictEqual(passOverRes.isValid, false);
  assert.strictEqual(passOverRes.error, 'Invalid email or password.');
  console.log('   ✅ Oversized inputs rejected safely.\n');

  // 5. Server-Side Request Body & Type Payload Validation
  console.log('5. Testing Server-Side Payload & Non-String Type Validation...');
  const nonObjectPayload = "just a string";
  const nonStringEmailPayload = { email: 12345, password: "SecretPassword123" };
  const mongoNoSqlPayload = { email: { "$gt": "" }, password: "SecretPassword123" };

  const resNonObject = validateAuthPayload(nonObjectPayload, true);
  const resNonString = validateAuthPayload(nonStringEmailPayload, true);
  const resNoSql = validateAuthPayload(mongoNoSqlPayload, true);

  assert.strictEqual(resNonObject.isValid, false);
  assert.strictEqual(resNonString.isValid, false);
  assert.strictEqual(resNoSql.isValid, false);
  assert.strictEqual(resNonString.error, 'Invalid email or password.');
  console.log('   ✅ Malformed objects and non-string payload injection attempts rejected.\n');

  // 6. Nonexistent Email vs Wrong Password Account Enumeration Indistinguishability
  console.log('6. Testing Account Enumeration Indistinguishability...');
  const nonexistentEmailErr = {
    errors: [{ code: 'form_identifier_not_found', message: "Identifier 'unknown@example.com' not found" }],
  };
  const wrongPasswordErr = {
    errors: [{ code: 'form_password_incorrect', message: 'Password is incorrect' }],
  };
  const invalidRoleErr = {
    errors: [{ code: 'form_param_format_invalid', message: 'Invalid role for account' }],
  };

  const mappedNonexistent = mapSignInError(nonexistentEmailErr);
  const mappedWrongPassword = mapSignInError(wrongPasswordErr);
  const mappedInvalidRole = mapSignInError(invalidRoleErr);

  assert.strictEqual(mappedNonexistent, 'Invalid email or password.');
  assert.strictEqual(mappedWrongPassword, 'Invalid email or password.');
  assert.strictEqual(mappedInvalidRole, 'Invalid email or password.');
  assert.strictEqual(mappedNonexistent, mappedWrongPassword);
  console.log('   ✅ Nonexistent emails, wrong passwords, and bad roles return 100% identical errors.\n');

  // 7. Non-JSON / HTML / SyntaxError Response Suppression
  console.log('7. Testing Non-JSON / HTML / SyntaxError Technical Exception Suppression...');
  const jsonParseErr = new SyntaxError('JSON.parse: unexpected character at line 1 column 1 of the JSON data');
  const htmlDocErr = new Error('Unexpected token < in JSON at position 0 (<html>500 Server Error</html>)');
  const prismaErr = new Error('PrismaClientKnownRequestError: Connection failed');

  assert.strictEqual(mapSignInError(jsonParseErr), 'Something went wrong. Please try again.');
  assert.strictEqual(mapSignInError(htmlDocErr), 'Something went wrong. Please try again.');
  assert.strictEqual(mapSignInError(prismaErr), 'Something went wrong. Please try again.');
  console.log('   ✅ Raw SyntaxError, HTML, and Prisma exceptions converted safely without leaking.\n');

  // 8. Rate-Limiting Sliding Window Behavior
  console.log('8. Testing Rate Limiting / Throttling Mechanism...');
  const testKey = 'test_ip_127_0_0_1';
  resetRateLimit(testKey);

  for (let i = 0; i < 5; i++) {
    const res = checkRateLimit(testKey, 5, 10000);
    assert.strictEqual(res.isAllowed, true, `Attempt ${i + 1} must be allowed`);
  }

  const blockedRes = checkRateLimit(testKey, 5, 10000);
  assert.strictEqual(blockedRes.isAllowed, false, 'Attempt exceeding rate limit must be blocked');
  assert.strictEqual(blockedRes.remaining, 0);
  resetRateLimit(testKey);
  console.log('   ✅ Rate limiter successfully throttles excessive authentication attempts.\n');

  // 9. Safe Diagnostic Logging Check
  console.log('9. Testing Safe Diagnostic Server Logging (Secret Redaction)...');
  let loggedMsg = '';
  const originalConsoleError = console.error;
  console.error = (msg: string) => {
    loggedMsg = msg;
  };

  safeLogAuthError('TestContext', new Error('Authentication failed with password=SecretKey123! and Bearer myToken123'));
  console.error = originalConsoleError;

  assert.ok(loggedMsg.includes('[REDACTED]'));
  assert.ok(!loggedMsg.includes('SecretKey123!'));
  assert.ok(!loggedMsg.includes('myToken123'));
  console.log('   ✅ Sensitive keys (passwords, tokens) safely redacted from server logs.\n');

  console.log('============================================================');
  console.log('=== ALL AUTH SECURITY HARDENING TESTS PASSED SUCCESSFULLY ===');
  console.log('============================================================\n');
}

runAuthHardeningRegressionTests().catch((err) => {
  console.error('Auth Hardening Test Error:', err);
  process.exit(1);
});

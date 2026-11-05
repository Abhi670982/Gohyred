import assert from "node:assert/strict";
import { canRelinkVerifiedAdminIdentity } from "@/lib/admin-auth";

const cases: Array<{
  name: string;
  input: Parameters<typeof canRelinkVerifiedAdminIdentity>[0];
  expected: boolean;
}> = [
  {
    name: "live instance, active admin, stored identity gone",
    input: { isLiveInstance: true, existingRole: "admin", existingStatus: "active", storedIdentityExists: false },
    expected: true,
  },
  {
    name: "role match is case-insensitive",
    input: { isLiveInstance: true, existingRole: "ADMIN", existingStatus: "active", storedIdentityExists: false },
    expected: true,
  },
  {
    name: "test/dev instance never relinks",
    input: { isLiveInstance: false, existingRole: "admin", existingStatus: "active", storedIdentityExists: false },
    expected: false,
  },
  {
    name: "non-admin row never relinks",
    input: { isLiveInstance: true, existingRole: "jobseeker", existingStatus: "active", storedIdentityExists: false },
    expected: false,
  },
  {
    name: "suspended admin never relinks",
    input: { isLiveInstance: true, existingRole: "admin", existingStatus: "suspended", storedIdentityExists: false },
    expected: false,
  },
  {
    name: "stored identity still exists -> refuse",
    input: { isLiveInstance: true, existingRole: "admin", existingStatus: "active", storedIdentityExists: true },
    expected: false,
  },
  {
    name: "lookup failure -> fail closed",
    input: { isLiveInstance: true, existingRole: "admin", existingStatus: "active", storedIdentityExists: null },
    expected: false,
  },
];

for (const c of cases) {
  assert.equal(canRelinkVerifiedAdminIdentity(c.input), c.expected, c.name);
  console.log(`  PASS: ${c.name}`);
}

console.log("Admin identity relink policy tests passed.");

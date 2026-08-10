import assert from "node:assert/strict";
import { fetchAmazonIndiaJobs } from "../src/lib/adapters/official-company-apis";
import { normalizeCompanyName } from "../src/lib/jobs/priorityCompanies";
import { validateJobSourceIntegrity } from "../src/lib/job-url-integrity";

function response(payload: unknown): Response {
  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

async function main() {
  const requests: string[] = [];
  const jobs = await fetchAmazonIndiaJobs({
    pageSize: 2,
    maxPages: 5,
    fetchImpl: async (input) => {
      const url = new URL(input.toString());
      requests.push(url.toString());
      const offset = Number(url.searchParams.get("offset"));
      if (offset === 0) {
        return response({
          hits: 3,
          jobs: [
            { id: "one", title: "Software Engineer", location: "IN, KA, Bengaluru", country_code: "IND", job_path: "/en/jobs/1/software-engineer", posted_date: "2026-08-01" },
            { id: "two", title: "Product Manager", location: "IN, TS, Hyderabad", country_code: "IND", job_path: "/en/jobs/2/product-manager", posted_date: "2026-08-02" },
          ],
        });
      }
      return response({
        hits: 3,
        jobs: [{ id: "three", title: "Data Engineer", location: "IN, MH, Mumbai", country_code: "IND", job_path: "/en/jobs/3/data-engineer", posted_date: "2026-08-03" }],
      });
    },
  });

  assert.equal(jobs.length, 3, "all official pages are collected");
  assert.equal(requests.length, 2, "pagination terminates on the short final page");
  assert.equal(jobs[0].url, "https://www.amazon.jobs/en/jobs/1/software-engineer", "stores the actual job URL");
  assert.equal(validateJobSourceIntegrity("careers", jobs[0].url).isValid, true, "official Amazon URL remains a careers source");

  let duplicateRequests = 0;
  const loopSafeJobs = await fetchAmazonIndiaJobs({
    pageSize: 1,
    maxPages: 5,
    fetchImpl: async () => {
      duplicateRequests++;
      return response({
        hits: 10,
        jobs: [{ id: "same", title: "Engineer", location: "IN, KA, Bengaluru", country_code: "IND", job_path: "/en/jobs/99/engineer" }],
      });
    },
  });

  assert.equal(loopSafeJobs.length, 1, "duplicate source jobs are deduplicated");
  assert.equal(duplicateRequests, 2, "duplicate-page loop terminates after detection");
  assert.equal(normalizeCompanyName("TCS"), "Tata Consultancy Services", "priority aliases canonicalize before ranking");
  console.log("Official company API tests passed");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});

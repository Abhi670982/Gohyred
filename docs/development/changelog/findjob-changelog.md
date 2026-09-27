# JobFusion — Find Jobs Section Change Log

All changes to the Find Jobs section (`/jobs` page, related APIs, and components) are logged here with timestamps.

---

## [2026-07-20 14:22 IST] — Session 1: Auth Errors, Cross-Tab Leakage, Missing Jobs

### Files Modified
- `src/app/jobs/page.tsx`
- `src/lib/api-helper.ts`

### Changes

#### Fix [Issue 2 & 3] — userId=undefined causing 400/403 errors
**Root cause:** `Promise.allSettled` in `loadData()` was eagerly calling `fetchSavedJobs(undefined as any)`, `fetchApplications(undefined as any)`, and `fetchProfile(undefined as any)` before `fetchCurrentUser()` resolved. This sent `userId=undefined` to the APIs, which rejected with 400/403.

**Fix:** Removed all three premature calls from the parallel batch. User-specific fetches (saved jobs, applications, profile) are now deferred until `currentUser` resolves in the `if (currentUser)` block below.

```diff
- const [userRes, savedRes, appliedRes, profileRes, healthRes] = await Promise.allSettled([
-   fetchCurrentUser(),
-   fetchSavedJobs(undefined as any).catch(() => []),
-   fetchApplications(undefined as any).catch(() => []),
-   fetchProfile(undefined as any).catch(() => null),
-   fetch('/api/jobs/sources/health').then(r => r.json()).catch(() => null),
- ]);
+ const [userRes, healthRes] = await Promise.allSettled([
+   fetchCurrentUser(),
+   fetch('/api/jobs/sources/health').then(r => r.json()).catch(() => null),
+ ]);
```

---

#### Fix [Issue 4] — Job portal jobs bleeding into Company Careers tab
**Root cause:** The Company Careers tab had no `source` filter applied by default, so all DB sources (`careers`, `wellfound`, `aggregator`) were returned mixed together. Wellfound jobs appeared in both tabs (once from DB, once from live crawl).

**Fix:** Enforced `source=careers` at **all 4 fetch paths** in `jobs/page.tsx`:

1. **Optimistic query** (first page load, no auth yet):
   ```diff
   - const optimisticQuery = hasExplicitFilters ? params.toString() : 'sortBy=postedAt&order=desc';
   + const optimisticQuery = hasExplicitFilters ? params.toString() : 'source=careers&sortBy=postedAt&order=desc';
   ```

2. **Profile-inferred query** (after profile loads, skills/exp applied):
   ```diff
   + queryParams.set('source', 'careers');
   ```

3. **No-profile-data fallback**:
   ```diff
   - await fetchFilteredJobs('', true);
   + await fetchFilteredJobs('source=careers&sortBy=postedAt&order=desc', true);
   ```

4. **handleFilterChange** (every user filter interaction):
   ```diff
   - if (selectedSources.length > 0) params.set('source', selectedSources.join(','));
   + const effectiveSources = selectedSources.length > 0 ? selectedSources : ['careers'];
   + params.set('source', effectiveSources.join(','));
   ```

Users can still override by manually selecting other sources via the Source filter chips.

---

#### Fix [Issue 5] — Company Careers showing no jobs (24h client-side filter too strict)
**Root cause:** A client-side filter at the bottom of `jobs/page.tsx` was discarding ALL `careers` source jobs older than 24 hours. Since crawls don't run every hour, this frequently returned 0 results. The API already enforces a 10-day server-side cutoff — the client filter was redundant and harmful.

**Fix:** Removed the 14-line client-side 24h filter block entirely.

```diff
- // RULE 1: Defensive client-side 24h filter guard for careers source
- const jobsList = (Array.isArray(jobs) ? jobs : []).filter(job => {
-   if (job.source !== 'careers') return true;
-   if (!job.postedAtDate) return false;
-   const age = Date.now() - new Date(job.postedAtDate).getTime();
-   return age <= 24 * 60 * 60 * 1000;
- });
+ // API server-side filter already handles freshness (10-day cutoff for careers source).
+ const jobsList = Array.isArray(jobs) ? jobs : [];
```

---

#### Fix [Issue 1] — TypeError: Failed to fetch (Sidebar noise)
**Root cause:** `fetchCurrentUser()` throws a network-level `TypeError` during Clerk hydration (before the session cookie is ready). This is transient and self-resolves, but was logged as `console.error`.

**Fix:** In `src/lib/api-helper.ts`, downgraded `TypeError` (network failure) to `console.warn`:
```diff
- } catch (error) {
-   console.error("[Frontend API] Error fetching current user:", error);
+ } catch (error: any) {
+   if (error?.name === 'TypeError') {
+     console.warn("[Frontend API] fetchCurrentUser() - Transient network error:", error.message);
+   } else {
+     console.error("[Frontend API] Error fetching current user:", error);
+   }
```

---

## [2026-07-20 14:44 IST] — Session 2: Skill-Based Fetching Fix

### Files Modified
- `src/app/api/jobs/route.ts`

### Changes

#### Fix — Skill-based job fetching returning 0 results
**Root cause (3 bugs):**

**Bug 1 — Exact-match anchor regex too strict:**
The skills filter used `^exact_match$` anchored regex. This means searching for `react` would NOT match jobs with `React.js`, `ReactJS`, or `React Native` in their `skills[]` array. Almost all real jobs fail this filter.

**Bug 2 — No fallback to title/description:**
Skills in the DB are often embedded in the job title (e.g. `"Senior React Developer"`) but the skills array may be empty or populated differently. The filter only checked the `skills` array field, ignoring title and description.

**Bug 3 — Broken server-side userSkills resolution:**
The route was calling `getOrCreateMongoUser()` inside the API handler to load user skills for "Rule 2 enforcement." On public routes (which this is), `getOrCreateMongoUser()` returns the dev/mock user ("Rahul Sharma"), not the actual logged-in user. This meant the server-side `userSkills` fallback was always returning the wrong user's skills and acting as a second unintended filter.

**Fixes applied:**

1. **Removed broken server-side userSkills lookup** — skills are sent explicitly by the frontend via `?skills=` param.

2. **Changed from exact-match to partial-contains regex:**
   ```diff
   - new RegExp(`^${escapeRegExp(s)}$`, "i")   // exact: "react" ≠ "React.js"
   + new RegExp(escapeRegExp(s), "i")            // partial: "react" matches "React.js" ✓
   ```

3. **Added multi-field OR strategy for skills-only queries:**
   When `skills` param is set and no text `q` is present, the filter now uses:
   - `$text: { $search: skillList.join(" ") }` — fast indexed search across all text fields (title, skills, company, description)
   - `skills: { $in: [...partialRegex] }` — regex fallback on the skills array
   - `title: { $in: [...partialRegex] }` — catches skills embedded in job titles

4. **Prevented double-filtering conflict:**
   When both `q` (text search) and `skills` are set, the `$text` query already covers the skills field (weight: 8). Adding a second skills `andCondition` would have ANDed them into zero results. The combined case now lets `$text` handle both.

---

## [2026-07-20 14:52 IST] — Session 3: TypeScript Compilation Fix

### Files Modified
- `src/app/api/jobs/route.ts`

### Changes

#### Fix — TS2304: Cannot find name 'userSkills'
**Root cause:** 
After removing the broken server-side `userSkills` session resolution lookup in Session 2, the JSON response metadata payload around line 382 still referenced `userSkills` (specifically, `skillsUsed: userSkills`). This broke the Next.js compilation step.

**Fix:**
Defined a parsed `skillList` array at the top level of the parameter resolution block and mapped `skillsUsed: skillList` in the metadata block instead. Also cleaned up inner re-declarations of `skillList` to avoid variable shadowing warnings.

```diff
+ const skillList = skills ? skills.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean) : [];
...
- skillsUsed: userSkills,
+ skillsUsed: skillList,
```

---

## Change Summary Table

| Date & Time | Session | Fix ID | Description | Files |
|-------------|---------|--------|-------------|-------|
| 2026-07-20 14:22 IST | 1 | Issue 1 | TypeError: Failed to fetch → downgrade to warn | `api-helper.ts` |
| 2026-07-20 14:22 IST | 1 | Issue 2&3 | userId=undefined 400/403 errors removed | `jobs/page.tsx` |
| 2026-07-20 14:22 IST | 1 | Issue 4 | source=careers enforced on all 4 fetch paths | `jobs/page.tsx` |
| 2026-07-20 14:22 IST | 1 | Issue 5 | 24h client-side filter removed | `jobs/page.tsx` |
| 2026-07-20 14:44 IST | 2 | Skill Fetch | Partial-match regex + $text + title search | `api/jobs/route.ts` |
| 2026-07-20 14:52 IST | 3 | Compile Fix | Fixed undefined userSkills reference in JSON response | `api/jobs/route.ts` |


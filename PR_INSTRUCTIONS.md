# Pull Request Instructions

## Create PR Manually

**Branch:** `integrate-sudhanshu-unrelated` → `main`

**PR URL:** https://github.com/Abhi670982/Gohyred/pull/new/integrate-sudhanshu-unrelated

---

## PR Title
```
feat: integrate unrelated collaborator improvements
```

---

## PR Description

```markdown
## Summary

This PR integrates **only the unrelated improvements** from the collaborator's sudhanshu branch while preserving the complete plan-limits implementation from PR #35.

## Changes Included

### ✅ Unrelated Improvements (Integrated)

1. **AI Provider Enhancement**
   - Added `skipIncrement` parameter to allow quota checking without consumption
   - Useful for resume analyzer to check limits before expensive operations

2. **Resume Analyzer Status API**
   - Added `weeklyUsage` tracking to the status endpoint
   - Uses existing plan-limits architecture with `getPlanLimits()` and `getUsageForPeriod()`

3. **Copy Improvements**
   - Landing page FAQ: Clarified "Job visits: upto 200–250 job visits per day"
   - Pricing modal: Same copy clarity improvements

4. **Styling Adjustments**
   - Hero section: Adjusted padding for better mobile responsiveness
   - Features section: Improved spacing

5. **Parser Improvements**
   - Changed PDF parser error to warning for better log clarity
   - Added Promise.resolve wrapper for pdf() call

6. **Code Cleanup**
   - Removed duplicate comment lines in pipeline.ts

### ❌ Duplicate Limits Implementation (Intentionally Excluded)

The collaborator's branch contained duplicate plan-limits logic that conflicted with the existing implementation from PR #35. These changes were **intentionally excluded**:

- Hardcoded limit constants
- Competing usage tracking implementations
- Alternative weekly-based resume upload limits
- Simpler increment logic without atomic protection

## Verification

✅ **TypeScript:** `npx tsc --noEmit` - PASSED  
✅ **Git Check:** `git diff --check` - PASSED  
✅ **Plan Limits:** All limit values unchanged  
✅ **Files Changed:** 6 files, 36 insertions, 21 deletions

## Plan Limits Verification

Confirmed unchanged:

**FREE:**
- 50 job visits/day ✓
- 2 searches/day ✓
- 2 Match My Skills/day ✓
- 20 saved jobs ✓
- 2 resume uploads/day ✓
- Resume Analysis/ATS: Pro-only ✓

**PRO MONTHLY:**
- 200 job visits/day ✓
- 5 resume uploads/day ✓
- 3 resume analyses/week ✓
- 3 ATS scores/week ✓
- Unlimited search ✓
- Unlimited Match My Skills ✓

**PRO YEARLY:**
- 250 job visits/day ✓
- 7 resume uploads/day ✓
- 5 resume analyses/week ✓
- 5 ATS scores/week ✓
- Unlimited search ✓
- Unlimited Match My Skills ✓

## Architecture Preserved

- ✅ `src/lib/plan-limits.ts` - Single source of truth (unchanged)
- ✅ `src/lib/entitlements.ts` - All enforcement functions (unchanged)
- ✅ `src/lib/usageService.ts` - Atomic quota tracking (unchanged)
- ✅ `src/lib/plans.ts` - Pricing configuration (unchanged)
- ✅ All API routes - Limit enforcement (unchanged)
- ✅ All components - Limit displays (unchanged)

## Review Checklist

- [ ] Verify Files Changed tab shows only the 6 files
- [ ] Confirm no duplicate limit implementations
- [ ] Verify existing plan-limits remain unchanged
- [ ] Check TypeScript/lint status
- [ ] Merge when all checks pass
```

---

## Steps to Create PR

1. Navigate to: https://github.com/Abhi670982/Gohyred/pull/new/integrate-sudhanshu-unrelated
2. Copy the PR title above
3. Copy the PR description above
4. Click "Create pull request"
5. Wait for CI checks to complete
6. Review the "Files changed" tab
7. Merge when ready

---

## Commit Details

**Branch:** integrate-sudhanshu-unrelated  
**Commit:** ee57664  
**Base:** origin/main (41029cb - PR #35)

**Files Changed:**
- src/app/api/resume-analyzer/status/route.ts (+15)
- src/app/page.tsx (±6)
- src/components/pricing/IsGohyredFreeModal.tsx (±2)
- src/lib/ai-provider.ts (±28)
- src/lib/parser.ts (±4)
- src/lib/pipeline.ts (-2)

**Total:** 6 files, 36 insertions(+), 21 deletions(-)

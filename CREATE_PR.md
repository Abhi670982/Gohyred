# Create Pull Request: Abhishek → main

## PR Link
[Compare & Create Pull Request (main...Abhishek)](https://github.com/Abhi670982/Gohyred/compare/main...Abhishek)

---

## PR Title
```
feat: integrate user onboarding, theme customizations, auth UI layout fixes, and crawler stability updates
```

---

## PR Description

```markdown
## Summary

This PR merges the `Abhishek` development branch into `main`. It incorporates several critical enhancements, including user onboarding improvements, dark mode default configuration, auth screen scrollability fixes, and crawler stability enhancements.

---

## Key Changes Included

### 1. 🎨 Theme & UI Layout Enhancements
- **Dark Mode Default**: Updated the app layout theme provider to default to `dark` mode for first-time visitors, while still allowing manual toggles.
- **Auth Screen Scrollability**: 
  - Redesigned the right panel form containers on the Sign In and Sign Up pages from a rigid centered layout to vertical flexboxes.
  - Replaced `lg:overflow-hidden` with `overflow-y-auto` to allow vertical scrolling when contents (e.g. lockout cards, error messages, or password requirement checklists) overflow the screen.
  - Vertically centered the form using `my-auto` to ensure it falls back elegantly to the top of the viewport instead of clipping.

### 2. ⚡ Onboarding & Profile Enhancements
- Restructured onboarding flow and profile panels to improve navigation and styling.
- Fixed UI layout sizing issues for skill tags/chips in the onboarding and admin panels.

### 3. 🕸️ Crawler Stability & Performance Optimizations
- Stabilized crawler orchestration and query response latency.
- Enabled worldwide job support.
- Optimized database query performance and streamlined data fetch routines.
- Added duplicate job detection and cleanup scripts to purge redundant records.

### 4. 🔒 Plan Usage & Limit Enforcements
- Implemented plan-based usage limits for saved jobs, daily searches, skills matching, and resume parsing.
- Polished pricing modal structures, pricing dynamic tier listings, and subscription details.

### 5. 🔍 Foundit & Naukri Placeholder Empty States
- Custom placeholder screen for `foundit` and `naukri` tabs when zero jobs are returned, showing a clean Clock layout and direct message saying: *"New job listings will be live shortly. In the meantime, please check out the other active portals!"* (the "Refresh Portal" button was removed for a cleaner visual flow).

---

## Verification Results

- ✅ **TypeScript:** `npx tsc --noEmit` - PASSED
- ✅ **Production Build:** `npm run build` - PASSED (Compiled successfully)
- ✅ **Workspace Integrity:** No conflict markers, git status is clean.

---

## How to Review
1. Go to the **Files Changed** tab on GitHub.
2. Confirm the styling updates in `src/app/layout.tsx`, `src/app/sign-in/[[...sign-in]]/page.tsx`, and `src/app/sign-up/[[...sign-up]]/page.tsx` are correct.
3. Review the database scripts under `scripts/`.
4. Run `npm run build` to confirm everything compiles correctly.
```

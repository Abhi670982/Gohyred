# Gohyred Subscription & Pricing System Audit

This document provides a comprehensive audit of the subscription, pricing, feature-access, entitlement, and payment systems in Gohyred.

---

## 1. Current Subscription Architecture

### Plan Assignment & Storage
* **Default Plan**: When a user registers or logs in via Clerk, `getOrCreateMongoUser()` in [`src/lib/auth-sync.ts`](file:///d:/CODING/collab/JobFusion/src/lib/auth-sync.ts) creates a `User` record in PostgreSQL. New users have no initial row in the `Subscription` table.
* **Subscription Storage**: User subscriptions are stored in the `Subscription` table in PostgreSQL (`prisma/schema.prisma`), which has a foreign key to the `Plan` table.
* **Fallback Behavior**: When a user has no active row in `Subscription`, [`src/lib/subscription.ts`](file:///d:/CODING/collab/JobFusion/src/lib/subscription.ts#L25) (`getCurrentPlan()`) returns `DEFAULT_FREE_SUBSCRIPTION` (`planId: 'free'`, `status: 'active'`).

### Plan Resolution Logic
Subscription status is resolved in [`src/lib/subscription.ts`](file:///d:/CODING/collab/JobFusion/src/lib/subscription.ts#L62) via `getCurrentSubscription(userId)`:
1. Queries `prisma.subscription.findUnique({ where: { userId } })`.
2. Evaluates `isPro`: Returns `true` if `planId` is `'pro_monthly'` or `'pro_yearly'` AND `status` is `'active'` or `'trialing'`.
3. Limits are resolved by passing `planId` into `getPlanLimits(planId)` in [`src/lib/plan-limits.ts`](file:///d:/CODING/collab/JobFusion/src/lib/plan-limits.ts#L59). Any unassigned or unknown plan defaults to `PLAN_LIMITS.free`.

### Frontend Retrieval
* **Status API**: `GET /api/user-plan/status` returns `{ isPro, planId, status, billingInterval, currentPeriodEnd }`.
* **Usage API**: `GET /api/user/usage` returns a full usage snapshot (`getPlanUsageSnapshot()` in [`src/lib/entitlements.ts`](file:///d:/CODING/collab/JobFusion/src/lib/entitlements.ts#L336)).
* **Client Caching**: Components cache `gohyred_user_plan_id` and `gohyred_is_pro` in `sessionStorage` to prevent visual loading flicker during page navigation.

---

## 2. Current Plans

The following plans are defined in the codebase ([`src/lib/plans.ts`](file:///d:/CODING/collab/JobFusion/src/lib/plans.ts), [`src/lib/plan-limits.ts`](file:///d:/CODING/collab/JobFusion/src/lib/plan-limits.ts), and Prisma `PlanId` enum):

| Plan | Price (INR) | Billing Period | Source of Truth | Notes |
| :--- | :--- | :--- | :--- | :--- |
| **Free** | ₹0 | Forever | `src/lib/plans.ts`<br>`src/lib/plan-limits.ts`<br>Prisma `PlanId.free` | Default plan for all authenticated users. |
| **Pro Monthly** | ₹117 / mo | Monthly | `src/lib/plans.ts`<br>`src/lib/plan-limits.ts`<br>Prisma `PlanId.pro_monthly` | Standard monthly subscription. |
| **Pro Yearly** | ₹1,179 / yr | Billed Annually | `src/lib/plans.ts`<br>`src/lib/plan-limits.ts`<br>Prisma `PlanId.pro_yearly` | Recommended / Most Popular plan (saves ~16%). |
| **Recruiter** | Custom | Contact Sales | `src/lib/plans.ts`<br>Prisma `PlanId.recruiter` | Enterprise tier listed in comparison table & database schema. |

---

## 3. Feature Access Matrix

The following matrix represents the **actual backend enforcement** defined in [`src/lib/plan-limits.ts`](file:///d:/CODING/collab/JobFusion/src/lib/plan-limits.ts) and [`src/lib/entitlements.ts`](file:///d:/CODING/collab/JobFusion/src/lib/entitlements.ts):

| Feature | Free Plan | Pro Monthly | Pro Yearly | Recruiter | Enforcement Location & Mechanism |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Job Openings Accessed** | 50 / day | 200 / day | 250 / day | Unlimited | **Backend API**: `checkJobVisitEntitlement()` via `user_job_visit_logs` table (Kolkata timezone day). |
| **Job Searches** | 2 / day | Unlimited | Unlimited | Unlimited | **Backend API**: `checkSearchEntitlement()` via `user_search_logs` table (manual search submissions only). |
| **Match My Skills** | 2 / day | Unlimited | Unlimited | Unlimited | **Backend API**: `checkMatchSkillsEntitlement()` via `user_usage` table under `match-my-skills`. |
| **Resume Uploads** | 2 / day | 5 / day | 7 / day | Unlimited | **Backend API**: `checkResumeUploadEntitlement()` via `user_usage` table under `resume-upload`. |
| **Saved Jobs** | 20 max | Unlimited | Unlimited | Unlimited | **Backend API**: `checkSavedJobEntitlement()` via `saved_jobs` table total count. |
| **Resume Analysis** | Not Available (0) | 3 / week | 5 / week | Unlimited | **Backend API**: `checkResumeAnalysisEntitlement()` via `user_usage` table under `resume-analysis` (weekly ISO week key, resets Monday). |
| **ATS Score** | Not Available (0) | 3 / week | 5 / week | Unlimited | **Backend API**: `checkAtsScoreEntitlement()` via `user_usage` table under `ats-score` (weekly ISO week key, resets Monday). |
| **Premium Job Portals** | Gated | Unlocked | Unlocked | Unlocked | **Backend API**: `canApplyToJobPortal()` in `src/lib/subscription.ts`. |
| **Email Support** | Included (Copy) | Included | Included | Included | **Unenforced**: Listed in pricing copy only. |
| **Priority Support** | False | False | False | Included | **Unenforced**: Listed in pricing copy only. |
| **Dedicated Account Mgr** | False | False | False | Included | **Unenforced**: Listed in pricing copy only. |
| **API Access** | False | False | False | Included | **Unenforced**: Listed in pricing copy only. |
| **Custom Integrations** | False | False | False | Included | **Unenforced**: Listed in pricing copy only. |
| **SLA-backed Uptime** | False | False | False | Included | **Unenforced**: Listed in pricing copy only. |

---

## 4. Job Access & Usage Limits

Job access logic is segmented into three distinct user states:

### 1. Logged-Out (Guest) Users
* **Browsing**: Query string defaults to `limit=40` ([`src/app/jobs/page.tsx`](file:///d:/CODING/collab/JobFusion/src/app/jobs/page.tsx#L496)).
* **Pagination**: Restricted to pages 1 & 2 (`if (isRestricted && page > 2) return;`).
* **Job Application**: Attempting to view apply links for gated portals redirects to sign-in.

### 2. Free Authenticated Users
* **Job Openings Accessed**: Restricted to 50 unique job visits per day. Enforced by `POST /api/jobs/apply-gate` via `checkJobVisitEntitlement()`.
* **Job Searches**: Restricted to 2 distinct search queries per day. Enforced in `GET /api/jobs` when `manualSearch=1`.
* **Match My Skills**: Restricted to 2 executions per day. Enforced in `GET /api/jobs` when `matchSkills=1`.
* **Saved Jobs**: Restricted to 20 cumulative saved jobs. Enforced in `POST /api/saved-jobs`.

### 3. Paid Subscription Users (Pro Monthly / Pro Yearly)
* **Job Openings Accessed**: Increased limit of 200/day (Pro Monthly) or 250/day (Pro Yearly).
* **Job Searches**: Unlimited.
* **Match My Skills**: Unlimited.
* **Saved Jobs**: Unlimited (no max count restriction).
* **Premium Portals**: Full access to apply links across all portal providers.

---

## 5. AI & Resume Feature Limits

AI features are governed by `usageService` ([`src/lib/usageService.ts`](file:///d:/CODING/collab/JobFusion/src/lib/usageService.ts)) using atomic database increments on the `user_usage` table.

### Daily vs Weekly Quota Windows
* **Daily Quotas** (`usageDate = YYYY-MM-DD` in Asia/Kolkata timezone):
  * **Resume Uploads**: Free = 2/day, Pro Monthly = 5/day, Pro Yearly = 7/day.
  * **AI Resume Review & Skills Extraction**: Free = 2/day (checked via `withAIProviderCheck` middleware and `canUseAI()`).
* **Weekly Quotas** (`usageDate = Monday YYYY-MM-DD` of the ISO week):
  * **Resume Analysis**: Free = 0 (Pro Required), Pro Monthly = 3/week, Pro Yearly = 5/week.
  * **ATS Score**: Free = 0 (Pro Required), Pro Monthly = 3/week, Pro Yearly = 5/week.
  * **Reset Schedule**: Automatically resets every Monday at 00:00:00 Asia/Kolkata time.

### Enforcement Point
Enforced in `POST /api/resume-analyzer` via `checkResumeAnalysisEntitlement()` and `checkAtsScoreEntitlement()`. A peek check is run prior to LLM processing, and the atomic increment runs upon completion so failed AI calls do not burn quota.

---

## 6. Payment & Subscription Flow

```text
User clicks "Upgrade" on Pricing Page / Modal
        ↓
ProComingSoonModal opens (Waitlist mode active on UI)
   OR
POST /api/payments/create-checkout (if direct checkout triggered)
        ↓
Dodo Payments SDK creates checkout session (test_mode)
        ↓
User completes payment on Dodo checkout page
        ↓
Dodo sends signed HTTP POST to /api/webhooks/dodo
        ↓
verifyAndProcessWebhook() verifies header signature using standardwebhooks
        ↓
Idempotency check via WebhookEvent table
        ↓
syncSubscription() maps productId → PlanId (pro_monthly / pro_yearly)
        ↓
Prisma updates Subscription table (status: 'active', currentPeriodEnd)
        ↓
getCurrentSubscription() returns isPro: true
        ↓
getPlanLimits() grants updated entitlements automatically
```

### Implementation Notes
* **Waitlist Interceptor**: Clicking "Upgrade Monthly" or "Upgrade Yearly" on the pricing cards currently opens `ProComingSoonModal` to capture waitlist signups (`/api/pro-waitlist`), as payment gateway keys are pending production configuration.
* **Checkout Route**: `POST /api/payments/create-checkout` is fully implemented using the `dodopayments` SDK.
* **Webhook Handler**: `POST /api/webhooks/dodo` is fully implemented with HMAC signature verification, event logging (`WebhookEvent`), and automatic PostgreSQL subscription state sync (`syncSubscription()`).

---

## 7. Source of Truth Analysis

### Multiple Sources Found

1. **`src/lib/plan-limits.ts`**: Centralized backend configuration (`PLAN_LIMITS`). Defines numerical limits for `jobsPerDay`, `searchesPerDay`, `matchMySkillsPerDay`, `resumeUploadsPerDay`, `resumeAnalysisPerWeek`, `atsPerWeek`, and `savedJobs`.
2. **`src/lib/plans.ts`**: Frontend UI plan metadata (`PLANS`, `FREE_PLAN_FEATURES`, `PRO_MONTHLY_FEATURES`, `PRO_YEARLY_FEATURES`, `COMPARISON_ROWS`).
3. **Prisma Schema (`prisma/schema.prisma`)**: Defines `PlanId` enum (`free`, `pro_monthly`, `pro_yearly`, `recruiter`) and database tables (`subscriptions`, `plans`, `user_usage`).

### Discrepancies & Inconsistencies

* **Free Plan Feature Copy vs Matrix**:
  * In `src/lib/plans.ts`, `FREE_PLAN_FEATURES` includes strings `"Resume Analysis — Pro"` and `"ATS Score — Pro"`.
  * In `COMPARISON_ROWS`, `free` is set to `false` for `Resume Analysis per week` and `ATS Score per week`.
* **Pro Limits Representation**:
  * `COMPARISON_ROWS` combines Pro Monthly and Pro Yearly limits into single string values like `'200 (yearly: 250)'` and `'3 (yearly: 5)'`, rather than separate columns.
* **Recruiter Plan**:
  * `COMPARISON_ROWS` includes a column for `recruiter` with features like `Dedicated Account Manager`, `API Access`, `Custom Integrations`, and `SLA-backed Uptime`.
  * However, there is no backend code or service logic enforcing or providing Recruiter entitlements beyond returning default fallbacks.

---

## 8. Current Pricing Comparison Data Audit

### Pricing Table Accuracy Report

| Displayed Feature | Displayed Free Value | Displayed Pro Value | Actual Backend Implementation | Status |
| :--- | :--- | :--- | :--- | :--- |
| **Job openings accessed per day** | `50` | `200 (yearly: 250)` | Free: 50/day<br>Pro Monthly: 200/day<br>Pro Yearly: 250/day | **Accurate** |
| **Job searches per day** | `2` | `Unlimited` | Free: 2/day<br>Pro: Unlimited | **Accurate** |
| **Match My Skills per day** | `2` | `Unlimited` | Free: 2/day<br>Pro: Unlimited | **Accurate** |
| **Resume uploads per day** | `2` | `5 (yearly: 7)` | Free: 2/day<br>Pro Monthly: 5/day<br>Pro Yearly: 7/day | **Accurate** |
| **Saved Jobs** | `20 max` | `No restrictive limit` | Free: 20 cumulative<br>Pro: Unlimited (`null`) | **Accurate** |
| **Resume Analysis per week** | `false` (Excluded) | `3 (yearly: 5)` | Free: 0 (Gated)<br>Pro Monthly: 3/week<br>Pro Yearly: 5/week | **Accurate** |
| **ATS Score per week** | `false` (Excluded) | `3 (yearly: 5)` | Free: 0 (Gated)<br>Pro Monthly: 3/week<br>Pro Yearly: 5/week | **Accurate** |
| **Email Support** | `false` | `true` | UI Copy / General Support | **Unenforced** |
| **Priority Support** | `false` | `false` | Recruiter Only | **Unenforced** |
| **Dedicated Account Mgr** | `false` | `false` | Recruiter Only | **Unenforced** |
| **API Access** | `false` | `false` | Recruiter Only | **Unenforced** |
| **Custom Integrations** | `false` | `false` | Recruiter Only | **Unenforced** |
| **SLA-backed Uptime** | `false` | `false` | Recruiter Only | **Unenforced** |

---

## 9. Problems and Inconsistencies

### Critical
* None identified. The backend entitlement checks in `src/lib/entitlements.ts` strictly validate against `src/lib/plan-limits.ts`, ensuring free users cannot exceed limits regardless of UI state.

### Important
1. **Single Pro Column in Matrix**: `COMPARISON_ROWS` merges `Pro Monthly` and `Pro Yearly` into a single column (`pro`), relying on inline parenthetical text (e.g. `'200 (yearly: 250)'`). Creating explicit columns for `Pro Monthly` and `Pro Yearly` makes feature limits clearer to users.
2. **Unenforced Enterprise Rows**: 6 out of 13 features in `COMPARISON_ROWS` (API Access, Custom Integrations, Dedicated Account Manager, Priority Support, SLA-backed Uptime, Email Support) are informational marketing items without backend code enforcement.

### Minor
1. **Duplicated Plan Metadata**: Plan prices (₹117 and ₹1,179) and feature arrays are defined in `src/lib/plans.ts`, while numerical limits are defined in `src/lib/plan-limits.ts`.
2. **Waitlist Interceptor**: The UI CTA buttons trigger `ProComingSoonModal` while backend checkout endpoints and webhooks are already fully constructed for Dodo Payments.

---

## 10. Recommended Single Source of Truth

To ensure complete synchronization across the application:

```text
Current Implementation:
  Frontend Copy (src/lib/plans.ts)
         ≠ (Separate Files)
  Backend Limits (src/lib/plan-limits.ts)

Recommended Architecture:
  src/lib/plan-limits.ts (Single Source of Truth)
         ↓
  Export PLAN_LIMITS & Config
         ↓
  ├── Read by src/lib/plans.ts (for Pricing UI & Matrix)
  ├── Read by src/lib/entitlements.ts (for API Gates)
  └── Read by src/app/api/user/usage/route.ts (for Dashboard Usage)
```

---

## Final Summary

1. **Current Subscription System**: Powered by Clerk authentication, PostgreSQL (`Subscription` and `UserUsage` tables), and Dodo Payments webhook synchronization.
2. **Currently Implemented Plans**: `Free` (₹0), `Pro Monthly` (₹117/mo), `Pro Yearly` (₹1,179/yr), and `Recruiter` (Custom).
3. **Feature Access**: Strict backend enforcement for Job Access (50/200/250), Searches (2/unlimited), Match My Skills (2/unlimited), Resume Uploads (2/5/7), Saved Jobs (20/unlimited), and Weekly Resume Analysis/ATS (0/3/5).
4. **Verified Limits**: All daily and weekly limits are tracked in Asia/Kolkata timezone with race-safe atomic database transactions in `src/lib/usageService.ts`.
5. **Pricing Table Accuracy**: 100% accurate for all 7 core functional features; remaining 6 items are general enterprise support/API disclosures.

# Gohyred Navigation Changes - Visual Reference

## Mobile Bottom Navigation

### BEFORE
```
┌─────────────────────────────────────────────────────────────┐
│                    Mobile Bottom Nav                         │
├──────────┬──────────┬──────────┬──────────┬─────────────────┤
│   Home   │   Jobs   │  Saved   │  Resume  │ Resume Analyzer │
│    🏠    │    💼    │    🔖    │    📄    │       ✨        │
└──────────┴──────────┴──────────┴──────────┴─────────────────┘
```

### AFTER
```
┌─────────────────────────────────────────────────────────────┐
│                    Mobile Bottom Nav                         │
├──────────┬──────────┬──────────┬──────────┬─────────────────┤
│   Home   │   Jobs   │  Saved   │  Resume  │  Subscriptions  │
│    🏠    │    💼    │    🔖    │    📄    │       💳        │
└──────────┴──────────┴──────────┴──────────┴─────────────────┘
```

## Resume Page - AI Analyzer Card States

### State 1: FREE USER (No Access)
```
┏━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━┓
┃  ✨  AI Resume Analyzer  [PRO]                             ┃
┃                                                             ┃
┃  Get your ATS score, detailed insights and complete        ┃
┃  professional report with Gohyred Pro                      ┃
┃                                                             ┃
┃                           [ ✨ Unlock Full Report ] ────────┃──> /pricing
┗━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━┛
```

### State 2: PRO USER (No Analysis Yet)
```
┏━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━┓
┃  ✨  AI Resume Analyzer  [PRO]                             ┃
┃                                                             ┃
┃  Get ATS score, keyword analysis, skill gaps & more        ┃
┃                                                             ┃
┃                           [ 🧠 Analyze Resume → ] ──────────┃──> /resume/analyzer
┗━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━┛
```

### State 3: PRO USER (Analysis Complete)
```
┏━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━┓
┃  ✨  AI Resume Analyzer  [PRO]                             ┃
┃                                                             ┃
┃  📊 86% overall  |  🎯 82% ATS                             ┃
┃     ↑ Real backend data, not hardcoded                     ┃
┃                                                             ┃
┃                           [ 📊 View Full Report ] ──────────┃──> /resume/analyzer
┗━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━┛
```

## User Flow Diagrams

### Free User Journey
```
Resume Page
    │
    ├─► See "AI Resume Analyzer" card
    │   ├─ Badge: "PRO"
    │   ├─ Message: "Get your ATS score... with Gohyred Pro"
    │   └─ CTA: "Unlock Full Report"
    │
    ├─► Click "Unlock Full Report"
    │
    └─► Redirect to /pricing
        │
        └─► User can upgrade to Pro
            │
            └─► After upgrade → Full analyzer access
```

### Pro User Journey (First Time)
```
Resume Page
    │
    ├─► See "AI Resume Analyzer" card
    │   ├─ Badge: "PRO"
    │   ├─ Message: "Get ATS score, keyword analysis..."
    │   └─ CTA: "Analyze Resume"
    │
    ├─► Click "Analyze Resume"
    │
    └─► Navigate to /resume/analyzer
        │
        ├─► Show "Ready to Analyze" screen
        │   ├─ Optional: Add target job description
        │   └─ Click "Analyze My Resume"
        │
        ├─► API: POST /api/resume-analyzer
        │   ├─ Check: hasProAccess() ✓
        │   ├─ Check: Weekly limit (backend)
        │   └─ Run: AI analysis (real, not mock)
        │
        └─► Show analysis results
            ├─ Real ATS score from backend
            ├─ Real overall score from backend
            ├─ Keyword analysis
            ├─ Skill gaps
            └─ Bullet point improvements
```

### Pro User Journey (Returning)
```
Resume Page
    │
    ├─► See "AI Resume Analyzer" card
    │   ├─ Badge: "PRO"
    │   ├─ Shows: "86% overall | 82% ATS" (real data)
    │   └─ CTA: "View Full Report"
    │
    ├─► Click "View Full Report"
    │
    └─► Navigate to /resume/analyzer
        │
        └─► Loads existing analysis from backend
            ├─ No API call needed (cached)
            ├─ Shows full report
            └─ Option to "Reanalyze" if user wants fresh data
```

### Pro User at Weekly Limit
```
Resume Page
    │
    ├─► See "AI Resume Analyzer" card (still visible)
    │
    ├─► Click "View Full Report" or "Analyze Resume"
    │
    └─► Navigate to /resume/analyzer
        │
        └─► API checks usage: getWeekUsage()
            │
            ├─ Used: 5/5 (weekly limit reached)
            │
            └─► Show "Weekly limit reached" card
                ├─ Title: "Weekly limit reached"
                ├─ Description: "You've used your weekly allowance"
                ├─ Reset: "Resets Monday" (from backend)
                └─ CTA: "View Dashboard" (NOT "Upgrade")
```

## Navigation Architecture

### Desktop Sidebar
```
┌────────────────────────┐
│ 🏢 Gohyred Logo        │
├────────────────────────┤
│                        │
│ 🏠 Dashboard           │
│ 💼 Find Jobs           │
│ 🔖 Saved Jobs          │
│ 📄 Resume              │
│ 💳 Subscriptions  ←NEW │
│                        │
├────────────────────────┤
│ ⚙️  Settings           │
│ ❓ Help & Support      │
├────────────────────────┤
│ [ Upgrade to Pro ]     │
├────────────────────────┤
│ 👤 User Profile        │
└────────────────────────┘
```

### Resume Analyzer Access
```
Old: Permanent nav item
     ┌──────────────────┐
     │ Resume Analyzer  │ ← Always visible in nav
     └──────────────────┘

New: Contextual access from Resume page
     ┌──────────────────────────────────┐
     │ Resume Page                      │
     │ ┌──────────────────────────────┐ │
     │ │ AI Resume Analyzer Card      │ │ ← Contextual entry point
     │ │ [ Analyze Resume ]           │ │
     │ └──────────────────────────────┘ │
     └──────────────────────────────────┘
           │
           ├─ Free User  → /pricing
           └─ Pro User   → /resume/analyzer
```

## Data Flow Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                    Frontend (Resume Page)                    │
│  ┌─────────────────────────────────────────────────────┐   │
│  │  useEffect(() => {                                   │   │
│  │    fetch('/api/resume-analyzer/status')             │   │
│  │  })                                                  │   │
│  └─────────────────────────────────────────────────────┘   │
└───────────────────────────┬─────────────────────────────────┘
                            │
                            ▼
┌─────────────────────────────────────────────────────────────┐
│           API: /api/resume-analyzer/status                   │
│  ┌─────────────────────────────────────────────────────┐   │
│  │  1. Get subscription (Prisma)                       │   │
│  │  2. Check isPro (pro_monthly or pro_yearly)         │   │
│  │  3. Get profile & existing analysis                 │   │
│  │  4. Get plan limits: getPlanLimits(planId)          │   │
│  │  5. Get usage: usageService.getWeekUsage()          │   │
│  └─────────────────────────────────────────────────────┘   │
└───────────────────────────┬─────────────────────────────────┘
                            │
                            ▼
┌─────────────────────────────────────────────────────────────┐
│                    Response Data                             │
│  {                                                           │
│    isPro: true/false,            ← From subscription DB     │
│    hasResume: true/false,        ← From profile DB          │
│    hasAccess: true/false,        ← Same as isPro            │
│    existingAnalysis: {                                      │
│      overallScore: 86,           ← Real from DB             │
│      atsScore: 82,               ← Real from DB             │
│      updatedAt: "2024-..."       ← Real from DB             │
│    } | null,                                                │
│    weeklyUsage: {                                           │
│      used: 2,                    ← Real usage count         │
│      limit: 5,                   ← From plan-limits.ts      │
│      remaining: 3                ← Calculated               │
│    }                                                         │
│  }                                                           │
└─────────────────────────────────────────────────────────────┘
```

## Key Principles

### ✅ DO
- Use backend API for ALL data
- Show loading states while fetching
- Handle error states gracefully
- Reuse existing plan/usage systems
- Differentiate Free vs Pro clearly
- Show professional limit-reached messages for Pro users

### ❌ DON'T
- Hardcode ATS scores or percentages
- Hardcode plan limits or features
- Create duplicate entitlement logic
- Show "Upgrade to Pro" when user is already Pro
- Display fake data while loading
- Block resume upload for Free users
- Remove Resume Analyzer functionality

## Testing Matrix

| User Type | State | Card Badge | Card Description | CTA Text | CTA Link | Shows Score? |
|-----------|-------|------------|------------------|----------|----------|--------------|
| Free | No Resume | PRO | Upgrade message | Unlock Full Report | /pricing | ❌ |
| Free | Has Resume | PRO | Upgrade message | Unlock Full Report | /pricing | ❌ |
| Pro | No Analysis | PRO | Feature description | Analyze Resume | /resume/analyzer | ❌ |
| Pro | Has Analysis | PRO | N/A (shows scores) | View Full Report | /resume/analyzer | ✅ Real |
| Pro | At Limit | PRO | Feature description | View Full Report | /resume/analyzer | ❌ |

## Responsive Breakpoints

```
Mobile:    < 1024px  → Bottom navigation (5 items)
Desktop:   ≥ 1024px  → Sidebar navigation (collapsible)
```

## Accessibility

- Touch targets: ≥ 44x44px on mobile
- Keyboard navigation: Full support
- Screen readers: Proper ARIA labels
- Focus states: Visible and clear
- Color contrast: WCAG AA compliant

---

**Last Updated:** Implementation complete
**Status:** ✅ Tested and verified
**TypeScript:** ✅ No errors
**Lint:** ✅ No new issues

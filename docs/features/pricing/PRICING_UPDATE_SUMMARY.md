# GOHYRED Pricing Update Summary

## New Pricing (Effective Immediately)
- **Pro Monthly**: ₹117/month (was ₹109/month)
- **Pro Yearly**: ₹1,179/year (was ₹1,099/year)

## Savings Calculation
- Monthly: ₹117 × 12 = ₹1,404
- Yearly: ₹1,179
- **Savings**: ₹225/year (16% discount)

## Files Updated

### 1. Core Configuration (Source of Truth)
- ✅ `src/lib/plans.ts` - Main pricing configuration
  - Updated `monthlyPrice: 117`
  - Updated `yearlyPrice: 1179`
  - Updated FAQ answer with new calculation

### 2. Page Components
- ✅ `src/app/page.tsx` - Landing page pricing cards
- ✅ `src/app/pricing/page.tsx` - Pricing page cards
- ✅ `src/app/pricing/layout.tsx` - Meta description
- ✅ `src/app/settings/billing/page.tsx` - Billing dashboard display

### 3. Pricing Components
- ✅ `src/components/pricing/UpgradeModal.tsx` - Upgrade modal pricing
- ✅ `src/components/pricing/PremiumPortalModal.tsx` - Premium portal modal
- ✅ `src/components/pricing/PricingCTA.tsx` - CTA button text and aria-label
- ✅ `src/components/resume-analyzer/PremiumAccessModal.tsx` - Resume analyzer upgrade modal

### 4. Backend Services
- ✅ `src/services/subscriptionService.ts` - Backend pricing in paise
  - Pro Monthly: 11,700 paise (₹117)
  - Pro Yearly: 117,900 paise (₹1,179)

## Verification Checklist
✅ All hardcoded prices updated
✅ FAQ calculations updated (₹1,179 vs ₹117 × 12 = ₹1,404)
✅ Savings percentage remains 16%
✅ Backend pricing (in paise) updated
✅ Meta descriptions updated
✅ Aria labels updated for accessibility
✅ All upgrade modals updated
✅ Billing dashboard updated

## Design & Flow
- Layout, design, and subscription logic remain **unchanged**
- Payment flow remains **unchanged**
- All existing features and UI/UX preserved
- Only pricing values updated

## Testing Recommendations
1. Verify pricing displays correctly on:
   - Landing page (/) pricing section
   - Pricing page (/pricing)
   - Billing dashboard (/settings/billing)
   - All upgrade modals and CTAs

2. Test calculations:
   - Yearly savings: ₹225 (16% discount)
   - Monthly equivalent on yearly plan: ₹98.25/month

3. Verify backend integration:
   - Subscription service uses correct paise values
   - Payment webhooks process correct amounts

## Notes
- The project uses a centralized pricing configuration in `src/lib/plans.ts`
- All components read from this source of truth via `PLANS` export
- Backend service has separate pricing in paise for payment processing
- Checkout and payment flows will use the updated pricing automatically

---
*Updated: January 2026*
*All pricing changes applied consistently across the codebase*

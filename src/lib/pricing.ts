export const PRO_PRICING = {
  monthly: {
    amount: 149.99,
    display: "₹149.99",
    interval: "month",
    periodLabel: "/month",
    shortLabel: "/mo",
    paise: 14999,
  },
  yearly: {
    amount: 1430.40,
    display: "₹1,430.40",
    interval: "year",
    periodLabel: "/year",
    shortLabel: "/yr",
    savings: "Save 20%",
    paise: 143040,
  }
} as const;

export function getProPriceDisplay(isYearly = false): string {
  return isYearly ? PRO_PRICING.yearly.display : PRO_PRICING.monthly.display;
}

export function getProPeriodLabel(isYearly = false): string {
  return isYearly ? PRO_PRICING.yearly.periodLabel : PRO_PRICING.monthly.periodLabel;
}

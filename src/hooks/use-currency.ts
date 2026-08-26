'use client';

import { useState, useEffect, useCallback } from 'react';
import type { Currency } from '@/types/subscription';
import { formatPrice, getPlanPrice, getPlanById } from '@/lib/plans';

const CURRENCY_STORAGE_KEY = 'gohyred_currency_preference';
const CURRENCY_CHANGE_EVENT = 'gohyred_currency_change';

/**
 * Shared, synchronized hook for currency preference (INR vs USD).
 * Persists selection in localStorage and synchronizes across all components in real-time.
 */
export function useCurrency() {
  const [currency, setCurrencyState] = useState<Currency>('INR');

  useEffect(() => {
    if (typeof window === 'undefined') return;

    // Load initial preference from localStorage
    try {
      const saved = localStorage.getItem(CURRENCY_STORAGE_KEY) as Currency;
      if (saved === 'INR' || saved === 'USD') {
        setCurrencyState(saved);
      }
    } catch {
      // Fallback to INR if localStorage is unavailable
    }

    // Listen for currency changes from other components on the page
    const handleCustomEvent = (e: Event) => {
      const customEvent = e as CustomEvent<Currency>;
      if (customEvent.detail === 'INR' || customEvent.detail === 'USD') {
        setCurrencyState(customEvent.detail);
      }
    };

    // Listen for cross-tab storage changes
    const handleStorageEvent = (e: StorageEvent) => {
      if (e.key === CURRENCY_STORAGE_KEY && (e.newValue === 'INR' || e.newValue === 'USD')) {
        setCurrencyState(e.newValue as Currency);
      }
    };

    window.addEventListener(CURRENCY_CHANGE_EVENT, handleCustomEvent);
    window.addEventListener('storage', handleStorageEvent);

    return () => {
      window.removeEventListener(CURRENCY_CHANGE_EVENT, handleCustomEvent);
      window.removeEventListener('storage', handleStorageEvent);
    };
  }, []);

  const setCurrency = useCallback((newCurrency: Currency) => {
    setCurrencyState(newCurrency);
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(CURRENCY_STORAGE_KEY, newCurrency);
        window.dispatchEvent(new CustomEvent(CURRENCY_CHANGE_EVENT, { detail: newCurrency }));
      } catch {
        // Handle quota/storage errors silently
      }
    }
  }, []);

  const toggleCurrency = useCallback(() => {
    setCurrency(currency === 'INR' ? 'USD' : 'INR');
  }, [currency, setCurrency]);

  const formatPlanPrice = useCallback(
    (price: number | null) => formatPrice(price, currency),
    [currency]
  );

  return {
    currency,
    setCurrency,
    toggleCurrency,
    formatPlanPrice,
  };
}

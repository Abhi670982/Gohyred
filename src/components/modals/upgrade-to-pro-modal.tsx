"use client";

import React, { useState, useEffect, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { X, Sparkles, Check, ShieldCheck, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PRO_PRICING } from "@/lib/pricing";
import { useRouter } from "next/navigation";

export interface UpgradeToProModalProps {
  open: boolean;
  onClose: () => void;
  context?: string;
  title?: string;
  description?: string;
  portalName?: string;
}

export function UpgradeToProModal({
  open,
  onClose,
  context,
  title,
  description,
  portalName,
}: UpgradeToProModalProps) {
  const router = useRouter();
  const [billingCycle, setBillingCycle] = useState<"monthly" | "yearly">("yearly");
  const [loading, setLoading] = useState(false);

  // Body scroll locking
  useEffect(() => {
    if (open) {
      const originalStyle = window.getComputedStyle(document.body).overflow;
      document.body.style.overflow = "hidden";
      return () => {
        document.body.style.overflow = originalStyle;
      };
    }
  }, [open]);

  // Keyboard Escape listener
  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (e.key === "Escape" && open) {
        onClose();
      }
    },
    [open, onClose]
  );

  useEffect(() => {
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [handleKeyDown]);

  if (!open) return null;

  // Resolve context badge label
  const ctxKey = (context || portalName || "").toLowerCase();
  let badgeLabel = "GOHYRED PRO";
  if (ctxKey.includes("internshala")) badgeLabel = "INTERNSHALA • PRO PORTAL";
  else if (ctxKey.includes("indeed")) badgeLabel = "INDEED • PRO PORTAL";
  else if (ctxKey.includes("naukri")) badgeLabel = "NAUKRI • PRO PORTAL";
  else if (ctxKey.includes("foundit") || ctxKey.includes("monster")) badgeLabel = "FOUNDIT • PRO PORTAL";
  else if (ctxKey.includes("ai") || ctxKey.includes("resume") || ctxKey.includes("analyzer")) badgeLabel = "AI CAREER TOOLS • PRO";
  else if (ctxKey.includes("portal")) badgeLabel = "PREMIUM JOB PORTALS";

  const displayTitle = title || "Unlock Gohyred Pro";
  const displayDescription =
    description || "Access premium job portals, AI resume tools and smarter job matching.";

  const features = [
    { title: "Premium Job Portals", desc: "LinkedIn, Wellfound, Indeed, Internshala, Naukri, Foundit" },
    { title: "AI Resume Tools", desc: "ATS optimization & AI builder" },
    { title: "Smart Job Matching", desc: "Real-time resume & skill alignment" },
    { title: "Priority Access", desc: "24/7 priority support & early alerts" },
  ];

  const handleCheckout = async () => {
    try {
      setLoading(true);
      const res = await fetch("/api/payments/create-checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          planId: billingCycle === "yearly" ? "pro_yearly" : "pro_monthly",
        }),
      });

      const data = await res.json();
      if (data.url) {
        window.location.href = data.url;
      } else {
        router.push("/pricing");
        onClose();
      }
    } catch {
      router.push("/pricing");
      onClose();
    } finally {
      setLoading(false);
    }
  };

  return (
    <AnimatePresence>
      <div
        className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
        role="dialog"
        aria-modal="true"
        aria-labelledby="upgrade-modal-title"
        aria-describedby="upgrade-modal-desc"
      >
        {/* Backdrop overlay */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          className="fixed inset-0 bg-black/75 backdrop-blur-sm"
          onClick={onClose}
        />

        {/* Modal Container */}
        <motion.div
          initial={{ opacity: 0, scale: 0.96, y: 10 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 10 }}
          transition={{ duration: 0.2, ease: "easeOut" }}
          className="relative w-full max-w-[560px] max-h-[90vh] flex flex-col bg-[#0B0F17] text-white rounded-2xl border border-indigo-500/20 shadow-[0_0_50px_-12px_rgba(99,102,241,0.25)] overflow-hidden z-10 my-auto"
        >
          {/* Subtle background glow */}
          <div className="absolute -top-24 -left-24 w-72 h-72 bg-indigo-600/15 rounded-full blur-3xl pointer-events-none" />
          <div className="absolute -bottom-24 -right-24 w-72 h-72 bg-blue-600/10 rounded-full blur-3xl pointer-events-none" />

          {/* Close Button */}
          <button
            onClick={onClose}
            aria-label="Close upgrade modal"
            className="absolute top-4 right-4 w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center transition-colors text-gray-300 hover:text-white z-20 touch-auto"
          >
            <X className="w-4 h-4" />
          </button>

          {/* Modal Content Wrapper (Scrollable if needed) */}
          <div className="p-5 sm:p-6 overflow-y-auto space-y-5">
            {/* Header section */}
            <div className="text-center space-y-2 pt-1">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-indigo-500/10 border border-indigo-500/20 text-indigo-400 text-[11px] font-bold tracking-wider uppercase">
                <Sparkles className="w-3 h-3 text-indigo-400" />
                <span>{badgeLabel}</span>
              </div>

              <h2 id="upgrade-modal-title" className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
                {displayTitle}
              </h2>

              <p id="upgrade-modal-desc" className="text-xs sm:text-sm text-gray-400 max-w-md mx-auto leading-relaxed">
                {displayDescription}
              </p>
            </div>

            {/* Compact 2x2 Feature Grid */}
            <div className="grid grid-cols-2 gap-2.5">
              {features.map((f, i) => (
                <div
                  key={i}
                  className="p-3 rounded-xl bg-white/[0.03] border border-white/[0.06] flex items-start gap-2.5"
                >
                  <div className="w-5 h-5 rounded-md bg-indigo-500/20 text-indigo-400 flex items-center justify-center flex-shrink-0 mt-0.5">
                    <Check className="w-3 h-3" />
                  </div>
                  <div>
                    <h3 className="text-xs font-bold text-white leading-snug">{f.title}</h3>
                    <p className="text-[10px] text-gray-400 leading-tight mt-0.5 line-clamp-1">{f.desc}</p>
                  </div>
                </div>
              ))}
            </div>

            {/* Billing Cycle Switcher */}
            <div className="p-1 rounded-xl bg-white/[0.04] border border-white/[0.06] flex items-center gap-1">
              <button
                type="button"
                onClick={() => setBillingCycle("monthly")}
                className={`flex-1 py-2 px-3 rounded-lg text-xs font-semibold transition-all flex items-center justify-center gap-1.5 ${
                  billingCycle === "monthly"
                    ? "bg-indigo-600 text-white shadow-md"
                    : "text-gray-400 hover:text-white"
                }`}
              >
                <span>Monthly</span>
                <span className="text-[11px] opacity-85">({PRO_PRICING.monthly.display}/mo)</span>
              </button>
              <button
                type="button"
                onClick={() => setBillingCycle("yearly")}
                className={`flex-1 py-2 px-3 rounded-lg text-xs font-semibold transition-all flex items-center justify-center gap-1.5 relative ${
                  billingCycle === "yearly"
                    ? "bg-indigo-600 text-white shadow-md"
                    : "text-gray-400 hover:text-white"
                }`}
              >
                <span>Yearly</span>
                <span className="text-[11px] opacity-85">({PRO_PRICING.yearly.display}/yr)</span>
                <span className="ml-1 px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-400 text-[9px] font-extrabold uppercase">
                  SAVE 20%
                </span>
              </button>
            </div>

            {/* Pricing Banner */}
            <div className="text-center py-2 px-4 rounded-xl bg-indigo-950/30 border border-indigo-500/15 flex items-center justify-between">
              <div className="text-left">
                <span className="text-2xl font-black text-white">
                  {billingCycle === "yearly" ? PRO_PRICING.yearly.display : PRO_PRICING.monthly.display}
                </span>
                <span className="text-xs text-gray-400">
                  {billingCycle === "yearly" ? " / year" : " / month"}
                </span>
              </div>
              {billingCycle === "yearly" ? (
                <div className="text-right">
                  <span className="inline-block px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 text-[10px] font-extrabold">
                    SAVE 20% OFF
                  </span>
                  <p className="text-[10px] text-gray-400 mt-0.5">Approx ₹119.20/month</p>
                </div>
              ) : (
                <div className="text-right">
                  <p className="text-[10px] text-gray-400">Cancel anytime</p>
                </div>
              )}
            </div>

            {/* Primary Action Button */}
            <div className="space-y-2">
              <Button
                id="upgrade-modal-cta"
                onClick={handleCheckout}
                disabled={loading}
                className="w-full h-11 rounded-xl bg-gradient-to-r from-indigo-600 to-blue-600 hover:from-indigo-500 hover:to-blue-500 text-white font-bold text-sm shadow-lg shadow-indigo-600/25 transition-all gap-2 border-0"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Opening checkout...</span>
                  </>
                ) : (
                  <>
                    <span>Upgrade to Pro →</span>
                  </>
                )}
              </Button>

              {/* Footer info */}
              <div className="flex items-center justify-center gap-1.5 text-[11px] text-gray-400 pt-1">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                <span>Cancel anytime • 100% Secure payment</span>
              </div>
            </div>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}

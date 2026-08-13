"use client";

import { useEffect, useRef, useState } from "react";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import { Megaphone, X, ArrowRight, Zap } from "lucide-react";

/* ─── Types ────────────────────────────────────────────────────────────────── */
interface AnnouncementData {
  message: string;
  link: string | null;
  isActive: boolean;
}

/* ─── Storage helpers ───────────────────────────────────────────────────────
   We only use DISMISS_KEY for manual close (24-hr re-show).
   No session gate since banner auto-dismisses after 9s anyway.
   ─────────────────────────────────────────────────────────────────────────── */
const DISMISS_KEY = "gohyred_ann_dismissed_at";
const DISMISS_TTL = 24 * 60 * 60 * 1000;
const AUTO_DISMISS_MS = 9000; // 9 s auto-dismiss

function wasDismissed(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const raw = localStorage.getItem(DISMISS_KEY);
    if (!raw) return false;
    return Date.now() - parseInt(raw, 10) < DISMISS_TTL;
  } catch {
    return false;
  }
}

function markDismissed() {
  try {
    localStorage.setItem(DISMISS_KEY, String(Date.now()));
  } catch {}
}

/* ─── Component ─────────────────────────────────────────────────────────── */
export default function AnnouncementBanner() {
  const [data, setData] = useState<AnnouncementData | null>(null);
  const [visible, setVisible] = useState(false);
  const [shimmer, setShimmer] = useState(false);
  const prefersReduced = useReducedMotion();
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const shimmerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  /* ── Fetch & gate ── */
  useEffect(() => {
    console.log('[Announcement] Checking gates...');
    console.log('[Announcement] Was dismissed?', wasDismissed());
    
    if (wasDismissed()) {
      console.log('[Announcement] Blocked by dismiss gate, not fetching');
      return;
    }

    console.log('[Announcement] Fetching from /api/announcement...');
    fetch("/api/announcement")
      .then(async (r) => {
        const contentType = r.headers.get("content-type");
        if (!r.ok || !contentType || !contentType.includes("application/json")) {
          console.warn('[Announcement] Non-JSON or unsuccessful response received:', r.status);
          return { success: false, data: null };
        }
        return r.json();
      })
      .then((json: { success: boolean; data: AnnouncementData | null }) => {
        console.log('[Announcement] API response:', json);
        if (json.success && json.data) {
          setData(json.data);
          // Entrance delay — let page paint first
          setTimeout(() => {
            console.log('[Announcement] Showing banner');
            setVisible(true);
          }, 600);
        } else {
          console.log('[Announcement] No data or not active');
        }
      })
      .catch((err) => {
        console.error('[Announcement] Fetch error:', err);
      });
  }, []);

  /* ── Auto-dismiss timer ── */
  // Declared above the effects that reference it to avoid "used before declared" errors.
  const handleClose = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    setVisible(false);
    markDismissed();
  };

  useEffect(() => {
    if (!visible) return;
    timerRef.current = setTimeout(() => handleClose(), AUTO_DISMISS_MS);
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  /* ── Periodic shimmer sweep ── */
  useEffect(() => {
    if (!visible || prefersReduced) return;
    // Run shimmer every 4 s
    shimmerRef.current = setInterval(() => {
      setShimmer(true);
      setTimeout(() => setShimmer(false), 700);
    }, 4000);
    return () => {
      if (shimmerRef.current) clearInterval(shimmerRef.current);
    };
  }, [visible, prefersReduced]);

  const handleExplore = () => {
    if (data?.link) window.open(data.link, "_blank", "noopener,noreferrer");
  };

  /* ── Keyboard: Esc to close ── */
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape" && visible) handleClose();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  /* ── Variants ── */
  const cardVariants = {
    hidden: {
      opacity: 0,
      x: prefersReduced ? 0 : 80,
      y: prefersReduced ? -20 : -20,
      scale: 0.88,
    },
    visible: {
      opacity: 1,
      x: 0,
      y: 0,
      scale: 1,
      transition: {
        type: "spring" as const,
        stiffness: 260,
        damping: 20,
        mass: 0.9,
      },
    },
    exit: {
      opacity: 0,
      x: prefersReduced ? 0 : 80,
      y: prefersReduced ? -10 : 0,
      scale: 0.9,
      transition: { duration: 0.28, ease: "easeIn" as const },
    },
  };

  const iconVariants = {
    idle: {
      scale: [1, 1.07, 1],
      y: [0, -3, 0],
      transition: {
        duration: 2.8,
        repeat: Infinity,
        repeatType: "loop" as const,
        ease: "easeInOut" as const,
      },
    },
  };

  const glowVariants = {
    idle: {
      opacity: [0.45, 0.75, 0.45],
      scale: [1, 1.12, 1],
      transition: {
        duration: 2.8,
        repeat: Infinity,
        repeatType: "loop" as const,
        ease: "easeInOut" as const,
      },
    },
  };

  return (
    <AnimatePresence>
      {visible && data && (
        <motion.div
          key="ann-popup"
          variants={cardVariants}
          initial="hidden"
          animate="visible"
          exit="exit"
          /* Fixed: top-right, below navbar (safe area) */
          className="fixed top-[72px] right-4 z-[9999] w-[calc(100vw-2rem)] max-w-sm pointer-events-auto"
          role="status"
          aria-live="polite"
          aria-label="Announcement"
        >
          {/* ── Card ── */}
          <div
            className="relative overflow-hidden rounded-2xl border border-white/10"
            style={{
              background:
                "linear-gradient(135deg, rgba(79,70,229,0.92) 0%, rgba(109,40,217,0.92) 50%, rgba(139,92,246,0.88) 100%)",
              boxShadow:
                "0 8px 32px rgba(79,70,229,0.45), 0 2px 8px rgba(0,0,0,0.25), inset 0 1px 0 rgba(255,255,255,0.12)",
              backdropFilter: "blur(20px)",
              WebkitBackdropFilter: "blur(20px)",
            }}
          >
            {/* Shimmer sweep */}
            <AnimatePresence>
              {shimmer && !prefersReduced && (
                <motion.div
                  key="shimmer"
                  initial={{ x: "-100%", opacity: 0 }}
                  animate={{ x: "200%", opacity: 0.22 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.65, ease: "easeOut" }}
                  className="pointer-events-none absolute inset-0 z-10"
                  style={{
                    background:
                      "linear-gradient(105deg, transparent 30%, rgba(255,255,255,0.85) 50%, transparent 70%)",
                    transform: "skewX(-15deg)",
                  }}
                />
              )}
            </AnimatePresence>

            {/* Glow orb behind icon */}
            {!prefersReduced && (
              <motion.div
                variants={glowVariants}
                animate="idle"
                className="pointer-events-none absolute -left-4 top-1/2 -translate-y-1/2 w-20 h-20 rounded-full blur-2xl"
                style={{ background: "rgba(167,139,250,0.5)" }}
              />
            )}

            <div className="relative z-10 flex items-start gap-3 p-4">
              {/* ── Icon ── */}
              <div className="flex-shrink-0 relative">
                {/* Glow ring */}
                {!prefersReduced && (
                  <motion.div
                    variants={glowVariants}
                    animate="idle"
                    className="absolute inset-0 rounded-full blur-md"
                    style={{ background: "rgba(167,139,250,0.6)" }}
                  />
                )}
                <motion.div
                  variants={prefersReduced ? undefined : iconVariants}
                  animate={prefersReduced ? undefined : "idle"}
                  className="relative w-11 h-11 rounded-xl flex items-center justify-center"
                  style={{
                    background:
                      "linear-gradient(135deg, rgba(255,255,255,0.22) 0%, rgba(255,255,255,0.08) 100%)",
                    border: "1px solid rgba(255,255,255,0.2)",
                    boxShadow: "0 2px 8px rgba(0,0,0,0.18)",
                  }}
                >
                  <Megaphone className="w-5 h-5 text-white" aria-hidden="true" />
                </motion.div>
              </div>

              {/* ── Body ── */}
              <div className="flex-1 min-w-0 pt-0.5">
                {/* NEW badge */}
                <div className="flex items-center gap-2 mb-1.5">
                  <motion.span
                    animate={
                      prefersReduced
                        ? {}
                        : {
                            scale: [1, 1.06, 1],
                            transition: {
                              duration: 1.6,
                              repeat: Infinity,
                              repeatType: "loop",
                              ease: "easeInOut",
                            },
                          }
                    }
                    className="inline-flex items-center gap-1 text-[10px] font-black tracking-widest uppercase px-2 py-0.5 rounded-full"
                    style={{
                      background: "rgba(255,255,255,0.2)",
                      border: "1px solid rgba(255,255,255,0.25)",
                      color: "rgba(255,255,255,0.95)",
                    }}
                  >
                    <Zap className="w-2.5 h-2.5" aria-hidden="true" />
                    NEW
                  </motion.span>
                </div>

                {/* Message */}
                <p className="text-sm font-bold text-white leading-snug mb-3">
                  {data.message}
                </p>

                {/* CTA */}
                {data.link && (
                  <motion.button
                    onClick={handleExplore}
                    whileHover={
                      prefersReduced
                        ? {}
                        : { scale: 1.03, boxShadow: "0 0 18px rgba(167,139,250,0.55)" }
                    }
                    whileTap={prefersReduced ? {} : { scale: 0.97 }}
                    className="group inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
                    style={{
                      background: "rgba(255,255,255,0.95)",
                      color: "#4f46e5",
                      boxShadow: "0 2px 10px rgba(0,0,0,0.15)",
                    }}
                    aria-label={`Explore: ${data.message}`}
                  >
                    Explore Now
                    <ArrowRight
                      className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5"
                      aria-hidden="true"
                    />
                  </motion.button>
                )}
              </div>

              {/* ── Close button ── */}
              <motion.button
                onClick={handleClose}
                whileHover={prefersReduced ? {} : { rotate: 90, scale: 1.1 }}
                whileTap={prefersReduced ? {} : { scale: 0.9 }}
                transition={{ duration: 0.18 }}
                aria-label="Dismiss announcement"
                className="flex-shrink-0 w-6 h-6 rounded-full flex items-center justify-center transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-white/50"
                style={{
                  background: "rgba(255,255,255,0.12)",
                  color: "rgba(255,255,255,0.75)",
                  border: "1px solid rgba(255,255,255,0.15)",
                }}
                onMouseEnter={(e) => {
                  (e.currentTarget as HTMLButtonElement).style.background =
                    "rgba(255,255,255,0.22)";
                  (e.currentTarget as HTMLButtonElement).style.color = "white";
                }}
                onMouseLeave={(e) => {
                  (e.currentTarget as HTMLButtonElement).style.background =
                    "rgba(255,255,255,0.12)";
                  (e.currentTarget as HTMLButtonElement).style.color =
                    "rgba(255,255,255,0.75)";
                }}
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </motion.button>
            </div>

            {/* Auto-dismiss progress bar */}
            {!prefersReduced && (
              <motion.div
                initial={{ scaleX: 1, originX: 0 }}
                animate={{ scaleX: 0 }}
                transition={{ duration: AUTO_DISMISS_MS / 1000, ease: "linear" }}
                className="absolute bottom-0 left-0 right-0 h-[2px] origin-left"
                style={{
                  background:
                    "linear-gradient(90deg, rgba(255,255,255,0.7), rgba(255,255,255,0.3))",
                }}
              />
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

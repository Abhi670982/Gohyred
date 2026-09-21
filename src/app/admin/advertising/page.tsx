"use client";

import React, { useState, useEffect, useCallback, useRef } from "react";
import { createPortal } from "react-dom";
import {
  Megaphone,
  Plus,
  Edit3,
  Trash2,
  Eye,
  CheckCircle2,
  AlertTriangle,
  Upload,
  ExternalLink,
  Calendar,
  Layers,
  Sparkles,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Check,
  Sun,
  Moon,
  X,
  ArrowRight,
  MousePointerClick,
  BarChart3,
  TrendingUp,
  Filter,
  Radio,
  Globe,
  History as HistoryIcon,
  Clock,
} from "lucide-react";
import { cn } from "@/lib/utils";
import RotatingAdCard, { Ad } from "@/components/advertising/rotating-ad-card";
import FindJobsPromotionCard from "@/components/advertising/find-jobs-promotion-card";
import FindJobsPromotionPlaceholder from "@/components/advertising/find-jobs-promotion-placeholder";

type PromotionSlot = "TOP_SLOT_1" | "TOP_SLOT_2" | "BOTTOM_SLOT_1" | "BOTTOM_SLOT_2" | "BOTTOM_SLOT_3" | "FIND_JOBS" | "FIND_JOBS_1" | "FIND_JOBS_2";

interface AnalyticsKpis {
  totalClicks: number;
  allTimeTotalClicks: number;
  todayClicks: number;
  last7DaysClicks: number;
  last30DaysClicks: number;
  activeAdsCount: number;
}

interface AnalyticsPerformanceItem {
  adId: string;
  companyName: string;
  adTitle: string;
  destinationUrl: string;
  placement: string;
  slot: string;
  status: string;
  clicks: number;
}

interface AnalyticsHistoryItem {
  adId: string;
  companyName: string;
  adTitle: string;
  destinationUrl: string;
  placement: string;
  slot: string;
  status: string;
  rawStatus?: string;
  isActive: boolean;
  totalClicks: number;
  createdAt: string;
  cancelledAt: string | null;
  startDate?: string;
  endDate?: string;
}

interface AnalyticsData {
  kpis: AnalyticsKpis;
  placementSlots?: Record<string, { slots: Record<string, number>; total: number }>;
  mapRadar: {
    slots: Record<string, number>;
    total: number;
  };
  placements: Record<string, number>;
  performance: AnalyticsPerformanceItem[];
  history?: AnalyticsHistoryItem[];
  availableAds: {
    id: string;
    companyName: string;
    adTitle: string;
    status: string;
  }[];
}

function formatAdDateTime(dateStr?: string | null): string {
  if (!dateStr) return "—";
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
}

function getSlotDisplayInfo(slotKey: string) {
  const map: Record<string, { name: string; badge: string }> = {
    MAP_RADAR_1: { name: "Slot 1 (Top Left)", badge: "TOP_1" },
    MAP_RADAR_2: { name: "Slot 2 (Top Right)", badge: "TOP_2" },
    MAP_RADAR_3: { name: "Slot 3 (Bottom Left)", badge: "BOT_1" },
    MAP_RADAR_4: { name: "Slot 4 (Bottom Center)", badge: "BOT_2" },
    MAP_RADAR_5: { name: "Slot 5 (Bottom Right)", badge: "BOT_3" },
    JOBS_1: { name: "Position 1 (Primary Sponsored)", badge: "POS_1" },
    JOBS_2: { name: "Position 2 (Secondary Sponsored)", badge: "POS_2" },
  };

  return (
    map[slotKey] || {
      name: slotKey.replace(/_/g, " "),
      badge: slotKey,
    }
  );
}

function getPlacementDisplayName(placementKey: string) {
  if (placementKey === "MAP_RADAR") return "Map Radar Position Attribution";
  if (placementKey === "JOBS") return "Find Jobs Position Attribution";
  return `${placementKey.replace(/_/g, " ")} Position Attribution`;
}

interface PromotionItem {
  id: string;
  companyName: string;
  companyWebsite?: string;
  companyEmail?: string;
  logoUrl?: string | null;
  adTitle: string;
  adDescription: string;
  ctaText?: string | null;
  destinationUrl: string;
  bannerUrl?: string | null;
  placement: string;
  slot: PromotionSlot | null;
  status: "DRAFT" | "PENDING" | "APPROVED" | "REJECTED" | "EXPIRED" | "CANCELLED";
  startDate: string;
  endDate: string;
  createdAt: string;
  updatedAt: string;
  approvedAt?: string | null;
  adminNotes?: string | null;
}

interface SlotData {
  live: PromotionItem | null;
  drafts: PromotionItem[];
}

interface ApiResponse {
  success: boolean;
  data?: {
    slots: Record<PromotionSlot, SlotData>;
    unassignedDrafts: PromotionItem[];
  };
  error?: string;
}

const SLOT_CONFIG: {
  slot: PromotionSlot;
  name: string;
  order: "TOP" | "BOTTOM";
  description: string;
  badge: string;
}[] = [
  {
    slot: "TOP_SLOT_1",
    name: "Top Slot 1",
    order: "TOP",
    description: "Top-left position with logo, brand name, and Ad tag",
    badge: "Top Left",
  },
  {
    slot: "TOP_SLOT_2",
    name: "Top Slot 2",
    order: "TOP",
    description: "Top-right position with logo, brand name, or rich promo placeholder",
    badge: "Top Right",
  },
  {
    slot: "BOTTOM_SLOT_1",
    name: "Bottom Slot 1",
    order: "BOTTOM",
    description: "Bottom-left position with brand name and Ad tag",
    badge: "Bottom Left",
  },
  {
    slot: "BOTTOM_SLOT_2",
    name: "Bottom Slot 2",
    order: "BOTTOM",
    description: "Bottom-center position with brand name and Ad tag",
    badge: "Bottom Center",
  },
  {
    slot: "BOTTOM_SLOT_3",
    name: "Bottom Slot 3",
    order: "BOTTOM",
    description: "Bottom-right position with brand name and Ad tag",
    badge: "Bottom Right",
  },
];

const FIND_JOBS_SLOT_CONFIGS: {
  slot: PromotionSlot;
  name: string;
  order: "FIND_JOBS";
  description: string;
  badge: string;
}[] = [
  {
    slot: "FIND_JOBS_1",
    name: "Find Jobs — Position 1",
    order: "FIND_JOBS",
    description: "Primary sponsored brand card (Position 1) on Find Jobs page",
    badge: "Position 1",
  },
  {
    slot: "FIND_JOBS_2",
    name: "Find Jobs — Position 2",
    order: "FIND_JOBS",
    description: "Secondary sponsored brand card (Position 2) on Find Jobs page (different brand)",
    badge: "Position 2",
  },
];

export default function AdminAdvertisingPage() {
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const [slotsData, setSlotsData] = useState<Record<PromotionSlot, SlotData>>({
    TOP_SLOT_1: { live: null, drafts: [] },
    TOP_SLOT_2: { live: null, drafts: [] },
    BOTTOM_SLOT_1: { live: null, drafts: [] },
    BOTTOM_SLOT_2: { live: null, drafts: [] },
    BOTTOM_SLOT_3: { live: null, drafts: [] },
    FIND_JOBS: { live: null, drafts: [] },
    FIND_JOBS_1: { live: null, drafts: [] },
    FIND_JOBS_2: { live: null, drafts: [] },
  });

  const [unassignedDrafts, setUnassignedDrafts] = useState<PromotionItem[]>([]);

  // Modal States
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingPromo, setEditingPromo] = useState<PromotionItem | null>(null);
  const [selectedSlotForNew, setSelectedSlotForNew] = useState<PromotionSlot>("TOP_SLOT_1");
  const [formError, setFormError] = useState<string | null>(null);

  // Form Fields
  const [formCompanyName, setFormCompanyName] = useState("");
  const [formDestinationUrl, setFormDestinationUrl] = useState("");
  const [formCompanyWebsite, setFormCompanyWebsite] = useState("");
  const [formAdTitle, setFormAdTitle] = useState("");
  const [formAdDescription, setFormAdDescription] = useState("");
  const [formCtaText, setFormCtaText] = useState("Learn more");
  const [formLogoUrl, setFormLogoUrl] = useState<string | null>(null);
  const [formSlot, setFormSlot] = useState<PromotionSlot>("TOP_SLOT_1");
  const [formStartDate, setFormStartDate] = useState(new Date().toISOString().split("T")[0]);
  const [formEndDate, setFormEndDate] = useState(
    new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().split("T")[0]
  );
  const [formAdminNotes, setFormAdminNotes] = useState("");
  const [isUploadingLogo, setIsUploadingLogo] = useState(false);
  const [formSaving, setFormSaving] = useState(false);

  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);

  // Preview Modal
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewPromo, setPreviewPromo] = useState<PromotionItem | null>(null);
  const [previewTheme, setPreviewTheme] = useState<"dark" | "light">("dark");

  // Conflict Modal
  const [conflictModalOpen, setConflictModalOpen] = useState(false);
  const [conflictPromoToPublish, setConflictPromoToPublish] = useState<PromotionItem | null>(null);
  const [conflictOccupant, setConflictOccupant] = useState<any>(null);

  // Remove Modal
  const [removeModalOpen, setRemoveModalOpen] = useState(false);
  const [promoToRemove, setPromoToRemove] = useState<PromotionItem | null>(null);
  const [isRemoving, setIsRemoving] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  // Clear notifications after 5s
  useEffect(() => {
    if (successMessage) {
      const t = setTimeout(() => setSuccessMessage(null), 5000);
      return () => clearTimeout(t);
    }
  }, [successMessage]);

  useEffect(() => {
    if (error) {
      const t = setTimeout(() => setError(null), 7000);
      return () => clearTimeout(t);
    }
  }, [error]);

  // Tab State
  const [activeTab, setActiveTab] = useState<"analytics" | "slots">("analytics");

  // Analytics State
  const [analyticsLoading, setAnalyticsLoading] = useState(true);
  const [analyticsRefreshing, setAnalyticsRefreshing] = useState(false);
  const [analyticsDateRange, setAnalyticsDateRange] = useState<"all" | "today" | "7d" | "30d">("all");
  const [analyticsPlacement, setAnalyticsPlacement] = useState<string>("ALL");
  const [analyticsAdId, setAnalyticsAdId] = useState<string>("ALL");
  const [analyticsData, setAnalyticsData] = useState<AnalyticsData | null>(null);

  // History Filter State
  const [historyPlacementFilter, setHistoryPlacementFilter] = useState<string>("ALL");
  const [historyStatusFilter, setHistoryStatusFilter] = useState<string>("ALL");
  const [historySearchQuery, setHistorySearchQuery] = useState<string>("");

  // Fetch promotions (Only event-driven, zero polling)
  const fetchPromotions = useCallback(async (showRefreshing = false) => {
    if (showRefreshing) setRefreshing(true);
    else setLoading(true);

    try {
      const res = await fetch("/api/admin/promotions");
      const data: ApiResponse = await res.json();

      if (data.success && data.data) {
        setSlotsData(data.data.slots);
        setUnassignedDrafts(data.data.unassignedDrafts || []);
      } else {
        setError(data.error || "Failed to load promotions");
      }
    } catch (err: any) {
      setError(err?.message || "Failed to connect to server");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  const fetchAnalytics = useCallback(async (showRefreshing = false) => {
    if (showRefreshing) setAnalyticsRefreshing(true);
    else setAnalyticsLoading(true);

    try {
      const params = new URLSearchParams({
        dateRange: analyticsDateRange,
        placement: analyticsPlacement,
        adId: analyticsAdId,
      });

      const res = await fetch(`/api/admin/advertising/analytics?${params.toString()}`);
      const data = await res.json();

      if (data.success && data.data) {
        setAnalyticsData(data.data);
      } else {
        setError(data.error || "Failed to load ad analytics");
      }
    } catch (err: any) {
      setError(err?.message || "Failed to fetch ad analytics");
    } finally {
      setAnalyticsLoading(false);
      setAnalyticsRefreshing(false);
    }
  }, [analyticsDateRange, analyticsPlacement, analyticsAdId]);

  // Keep fetchAnalytics in a ref for interval and event listeners
  const fetchAnalyticsRef = useRef(fetchAnalytics);
  useEffect(() => {
    fetchAnalyticsRef.current = fetchAnalytics;
  }, [fetchAnalytics]);

  // Automatic background refresh (every 10s) and immediate refresh on tab visibility
  useEffect(() => {
    if (activeTab !== "analytics") return;

    // 10s interval background polling
    const interval = setInterval(() => {
      // Silent background refresh (don't show full loading spinner)
      fetchAnalyticsRef.current(false);
    }, 10000);

    // Visibility change handler (immediate refresh when user returns to tab)
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        fetchAnalyticsRef.current(false);
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [activeTab]);

  useEffect(() => {
    fetchPromotions();
  }, [fetchPromotions]);

  useEffect(() => {
    fetchAnalytics();
  }, [fetchAnalytics]);

  // Open Editor for Creating New Promotion
  const handleOpenCreate = (slot: PromotionSlot) => {
    setEditingPromo(null);
    setSelectedSlotForNew(slot);
    setFormError(null);
    setFormCompanyName("");
    setFormDestinationUrl("");
    setFormCompanyWebsite("");
    setFormAdTitle("");
    setFormAdDescription("");
    setFormCtaText("Learn more");
    setFormLogoUrl(null);
    setFormSlot(slot);
    setFormStartDate(new Date().toISOString().split("T")[0]);
    setFormEndDate(new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().split("T")[0]);
    setFormAdminNotes("");
    setEditorOpen(true);
  };

  // Open Editor for Editing Existing Promotion
  const handleOpenEdit = (promo: PromotionItem) => {
    setEditingPromo(promo);
    setFormError(null);
    setFormCompanyName(promo.companyName);
    setFormDestinationUrl(promo.destinationUrl);
    setFormCompanyWebsite(promo.companyWebsite || "");
    setFormAdTitle(promo.adTitle || "");
    setFormAdDescription(promo.adDescription || "");
    setFormCtaText(promo.ctaText || "Learn more");
    setFormLogoUrl(promo.logoUrl || null);
    setFormSlot(promo.slot || "TOP_SLOT_1");
    setFormStartDate(promo.startDate ? new Date(promo.startDate).toISOString().split("T")[0] : "");
    setFormEndDate(promo.endDate ? new Date(promo.endDate).toISOString().split("T")[0] : "");
    setFormAdminNotes(promo.adminNotes || "");
    setEditorOpen(true);
  };

  // Upload Logo to Cloudinary via server endpoint
  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setError("Invalid file format. Please upload PNG, JPEG, or WebP.");
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      setError("File size exceeds 5MB limit.");
      return;
    }

    setIsUploadingLogo(true);
    const formData = new FormData();
    formData.append("file", file);

    try {
      const res = await fetch("/api/admin/promotions/upload-logo", {
        method: "POST",
        body: formData,
      });
      const data = await res.json();
      if (data.success && data.url) {
        setFormLogoUrl(data.url);
        setSuccessMessage("Logo uploaded successfully!");
      } else {
        setError(data.error || "Failed to upload logo.");
      }
    } catch (err: any) {
      setError(err?.message || "Logo upload failed.");
    } finally {
      setIsUploadingLogo(false);
    }
  };

  // Save Draft (Create or Update)
  const handleSaveDraft = async () => {
    setFormError(null);
    if (!formCompanyName.trim()) {
      setFormError("Company / Brand name is required.");
      return;
    }
    if (!formDestinationUrl.trim()) {
      setFormError("Destination URL is required.");
      return;
    }

    // Ensure URL has a valid protocol
    let finalDestinationUrl = formDestinationUrl.trim();
    if (!finalDestinationUrl.startsWith("http://") && !finalDestinationUrl.startsWith("https://")) {
      finalDestinationUrl = `https://${finalDestinationUrl}`;
    }

    setFormSaving(true);
    try {
      const payload = {
        companyName: formCompanyName.trim(),
        destinationUrl: finalDestinationUrl,
        companyWebsite: formCompanyWebsite.trim() || finalDestinationUrl,
        adTitle: formAdTitle.trim() || formCompanyName.trim(),
        adDescription: formAdDescription.trim() || `${formCompanyName.trim()} promotion`,
        ctaText: formCtaText.trim() || "Learn more",
        logoUrl: formLogoUrl,
        slot: formSlot,
        placement: formSlot === "FIND_JOBS_1" || formSlot === "FIND_JOBS_2" || formSlot === "FIND_JOBS" ? "jobs" : "both",
        startDate: formStartDate,
        endDate: formEndDate,
        adminNotes: formAdminNotes.trim() || null,
      };

      if (editingPromo) {
        // PATCH existing draft or stage edit of a live promotion
        const res = await fetch(`/api/admin/promotions/${editingPromo.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const data = await res.json();
        if (data.success) {
          setSuccessMessage(
            data.isStagedDraft
              ? "Live promotion preserved. Created staged draft for preview."
              : "Draft updated successfully!"
          );
          setEditorOpen(false);
          fetchPromotions(true);
        } else {
          setFormError(data.error || "Failed to update draft.");
        }
      } else {
        // POST new draft
        const res = await fetch("/api/admin/promotions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const data = await res.json();
        if (data.success) {
          setSuccessMessage("Promotion draft created successfully!");
          setEditorOpen(false);
          fetchPromotions(true);
        } else {
          setFormError(data.error || "Failed to create promotion.");
        }
      }
    } catch (err: any) {
      setFormError(err?.message || "Failed to save promotion.");
    } finally {
      setFormSaving(false);
    }
  };

  // Open Preview
  const handleOpenPreview = (promo: PromotionItem) => {
    setPreviewPromo(promo);
    setPreviewOpen(true);
  };

  // Publish Promotion
  const handlePublish = async (promo: PromotionItem, forceReplace = false) => {
    try {
      const res = await fetch(`/api/admin/promotions/${promo.id}/publish`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ forceReplace }),
      });
      const data = await res.json();

      if (res.status === 409 || data.conflict) {
        // Slot conflict detected!
        setConflictPromoToPublish(promo);
        setConflictOccupant(data.occupiedBy);
        setConflictModalOpen(true);
        setPreviewOpen(false);
        return;
      }

      if (data.success) {
        setSuccessMessage(data.message || "Promotion published successfully!");
        setConflictModalOpen(false);
        setPreviewOpen(false);
        setEditorOpen(false);
        fetchPromotions(true);
      } else {
        setError(data.error || "Failed to publish promotion.");
      }
    } catch (err: any) {
      setError(err?.message || "Failed to publish promotion.");
    }
  };

  // Remove Live Promotion
  const handleConfirmRemove = async () => {
    if (!promoToRemove) return;
    setIsRemoving(true);

    try {
      const res = await fetch(`/api/admin/promotions/${promoToRemove.id}/remove`, {
        method: "POST",
      });
      const data = await res.json();
      if (data.success) {
        setSuccessMessage(data.message || "Promotion removed from slot.");
        setRemoveModalOpen(false);
        setPromoToRemove(null);
        fetchPromotions(true);
      } else {
        setError(data.error || "Failed to remove promotion.");
      }
    } catch (err: any) {
      setError(err?.message || "Failed to remove promotion.");
    } finally {
      setIsRemoving(false);
    }
  };

  // Construct Mock Live Ads List for Preview Modal
  const getPreviewAds = (): Ad[] => {
    if (!previewPromo) return [];

    const previewAds: Ad[] = [];
    const targetSlot = previewPromo.slot || "TOP_SLOT_1";

    // Place current live ads in their slots, except replace targetSlot with the preview draft
    for (const [slotKey, slotItem] of Object.entries(slotsData)) {
      if (slotKey === targetSlot) {
        previewAds.push({
          id: previewPromo.id,
          companyName: previewPromo.companyName,
          destinationUrl: previewPromo.destinationUrl,
          logoUrl: previewPromo.logoUrl,
          adTitle: previewPromo.adTitle,
          adDescription: previewPromo.adDescription,
          ctaText: previewPromo.ctaText,
          slot: targetSlot,
        });
      } else if (slotItem.live) {
        previewAds.push({
          id: slotItem.live.id,
          companyName: slotItem.live.companyName,
          destinationUrl: slotItem.live.destinationUrl,
          logoUrl: slotItem.live.logoUrl,
          adTitle: slotItem.live.adTitle,
          adDescription: slotItem.live.adDescription,
          ctaText: slotItem.live.ctaText,
          slot: slotItem.live.slot,
        });
      }
    }

    return previewAds;
  };

  // Find companion promotion from other active slots for dual-card preview
  const getCompanionPromo = (current: PromotionItem | null): PromotionItem | null => {
    if (!current) return null;
    const currentBrand = (current.companyName || "").trim().toLowerCase();
    for (const slotItem of Object.values(slotsData)) {
      if (slotItem.live && slotItem.live.id !== current.id) {
        const liveBrand = (slotItem.live.companyName || "").trim().toLowerCase();
        if (liveBrand && liveBrand !== currentBrand) {
          return slotItem.live;
        }
      }
    }
    return null;
  };

  const topSlots = SLOT_CONFIG.filter((s) => s.order === "TOP");
  const bottomSlots = SLOT_CONFIG.filter((s) => s.order === "BOTTOM");

  return (
    <div className="space-y-8 pb-12">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#27272a] pb-6">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-indigo-500/10 border border-indigo-500/20 text-indigo-400">
              <Megaphone className="w-5 h-5" />
            </div>
            <h1 className="text-xl font-bold text-[#f4f4f5] tracking-tight">
              Advertising & Promotions
            </h1>
          </div>
          <p className="text-xs text-[#71717a] mt-1.5 leading-relaxed">
            Monitor real-time ad click analytics, track position attribution, and manage live sponsored placement slots.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={() => {
              if (activeTab === "analytics") {
                fetchAnalytics(true);
              } else {
                fetchPromotions(true);
              }
            }}
            disabled={refreshing || loading || analyticsLoading || analyticsRefreshing}
            className="flex items-center gap-2 px-3 py-2 rounded-xl bg-[#18181b] border border-[#27272a] text-xs font-semibold text-[#a1a1aa] hover:text-[#f4f4f5] hover:border-[#3f3f46] transition-all disabled:opacity-50 cursor-pointer"
            title="Refresh current view"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${(refreshing || analyticsRefreshing) ? "animate-spin text-indigo-400" : ""}`}
            />
            <span>Refresh</span>
          </button>

          <button
            onClick={() => handleOpenCreate("TOP_SLOT_1")}
            className="flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white shadow-lg shadow-indigo-600/20 transition-all cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>New Promotion Draft</span>
          </button>
        </div>
      </div>

      {/* Notifications */}
      {successMessage && (
        <div className="flex items-center gap-3 p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs animate-in fade-in slide-in-from-top-2 duration-200">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span className="flex-1 font-medium">{successMessage}</span>
          <button onClick={() => setSuccessMessage(null)} className="text-emerald-400/60 hover:text-emerald-400">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {error && (
        <div className="flex items-center gap-3 p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs animate-in fade-in slide-in-from-top-2 duration-200">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span className="flex-1 font-medium">{error}</span>
          <button onClick={() => setError(null)} className="text-rose-400/60 hover:text-rose-400">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex items-center gap-2 border-b border-[#27272a] pb-2">
        <button
          onClick={() => setActiveTab("analytics")}
          className={cn(
            "flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold transition-all cursor-pointer",
            activeTab === "analytics"
              ? "bg-indigo-600/15 text-indigo-400 border border-indigo-500/30 shadow-sm"
              : "text-[#a1a1aa] hover:text-[#f4f4f5] hover:bg-[#18181b]"
          )}
        >
          <BarChart3 className="w-4 h-4" />
          <span>Ad Click Analytics</span>
          {analyticsData && (
            <span className="px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 text-[10px] font-bold font-mono">
              {analyticsData.kpis.allTimeTotalClicks.toLocaleString()}
            </span>
          )}
        </button>

        <button
          onClick={() => setActiveTab("slots")}
          className={cn(
            "flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold transition-all cursor-pointer",
            activeTab === "slots"
              ? "bg-indigo-600/15 text-indigo-400 border border-indigo-500/30 shadow-sm"
              : "text-[#a1a1aa] hover:text-[#f4f4f5] hover:bg-[#18181b]"
          )}
        >
          <Layers className="w-4 h-4" />
          <span>Placements & Slots Management</span>
        </button>
      </div>

      {/* ─────────────────────────────────────────────────────────────
          TAB 1: AD CLICK ANALYTICS
      ───────────────────────────────────────────────────────────── */}
      {activeTab === "analytics" && (
        <div className="space-y-8 animate-in fade-in duration-200">
          {/* Section Header & Filters */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 p-4 sm:p-5 rounded-2xl bg-[#121215] border border-[#27272a]">
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                  Real-time Attribution
                </span>
                <h2 className="text-sm font-bold text-[#f4f4f5]">Ad Performance & Click Attribution</h2>
              </div>
              <p className="text-xs text-[#71717a] mt-1">
                Attribution by position, placement, and time range.
              </p>
            </div>

            {/* Filter Controls */}
            <div className="flex flex-wrap items-center gap-2.5">
              {/* Date Range Filter */}
              <div className="flex items-center gap-1 bg-[#18181b] border border-[#27272a] rounded-xl p-1">
                {(
                  [
                    { id: "all", label: "All Time" },
                    { id: "today", label: "Today" },
                    { id: "7d", label: "7 Days" },
                    { id: "30d", label: "30 Days" },
                  ] as const
                ).map((range) => (
                  <button
                    key={range.id}
                    onClick={() => setAnalyticsDateRange(range.id)}
                    className={cn(
                      "px-2.5 py-1 text-[11px] font-medium rounded-lg transition-all cursor-pointer",
                      analyticsDateRange === range.id
                        ? "bg-indigo-600 text-white shadow-sm font-semibold"
                        : "text-[#a1a1aa] hover:text-[#f4f4f5]"
                    )}
                  >
                    {range.label}
                  </button>
                ))}
              </div>

              {/* Placement Filter */}
              <select
                value={analyticsPlacement}
                onChange={(e) => setAnalyticsPlacement(e.target.value)}
                className="px-3 py-1.5 rounded-xl bg-[#18181b] border border-[#27272a] text-[#f4f4f5] text-xs focus:outline-none focus:border-indigo-500"
              >
                <option value="ALL">All Placements</option>
                <option value="MAP_RADAR">Map Radar (MAP_RADAR)</option>
                <option value="JOBS">Find Jobs (JOBS)</option>
              </select>

              {/* Ad Filter */}
              <select
                value={analyticsAdId}
                onChange={(e) => setAnalyticsAdId(e.target.value)}
                className="px-3 py-1.5 rounded-xl bg-[#18181b] border border-[#27272a] text-[#f4f4f5] text-xs focus:outline-none focus:border-indigo-500 max-w-[200px] truncate"
              >
                <option value="ALL">All Advertisements</option>
                {analyticsData?.availableAds?.map((ad) => (
                  <option key={ad.id} value={ad.id}>
                    {ad.companyName} ({ad.status})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Loading Indicator for Analytics */}
          {analyticsLoading && !analyticsData && (
            <div className="flex flex-col items-center justify-center py-20 gap-3 text-[#71717a]">
              <Loader2 className="w-6 h-6 animate-spin text-indigo-400" />
              <p className="text-xs">Loading ad analytics...</p>
            </div>
          )}

          {analyticsData && (
            <>
              {/* ─────────────────────────────────────────────────────────
                  KPI CARDS (Top Left: TOTAL AD CLICKS)
              ───────────────────────────────────────────────────────── */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {/* PROMINENT TOP-LEFT KPI: CURRENT ACTIVE CLICKS */}
                <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-indigo-500/15 via-purple-500/10 to-[#121215] border border-indigo-500/40 p-5 shadow-lg shadow-indigo-950/30">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-extrabold uppercase tracking-wider text-indigo-400">
                      CURRENT ACTIVE CLICKS
                    </span>
                    <div className="p-2 rounded-xl bg-indigo-500/20 text-indigo-400 border border-indigo-500/30">
                      <MousePointerClick className="w-4 h-4" />
                    </div>
                  </div>
                  <div className="mt-3">
                    <p className="text-3xl font-black text-white tracking-tight">
                      {analyticsData.kpis.totalClicks.toLocaleString()}
                    </p>
                    <p className="text-[11px] text-[#a1a1aa] mt-1.5 flex items-center gap-1.5">
                      <span className="inline-block w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                      All-time: <strong className="text-white">{analyticsData.kpis.allTimeTotalClicks.toLocaleString()}</strong> across active ads
                    </p>
                  </div>
                </div>

                {/* KPI 2: Today's Clicks */}
                <div className="rounded-2xl bg-[#121215] border border-[#27272a] p-5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-[#a1a1aa]">
                      Today's Clicks
                    </span>
                    <div className="p-2 rounded-xl bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                      <TrendingUp className="w-4 h-4" />
                    </div>
                  </div>
                  <div className="mt-3">
                    <p className="text-3xl font-black text-white tracking-tight">
                      {analyticsData.kpis.todayClicks.toLocaleString()}
                    </p>
                    <p className="text-[11px] text-[#71717a] mt-1.5">
                      Recorded since 00:00 today
                    </p>
                  </div>
                </div>

                {/* KPI 3: Last 7 Days */}
                <div className="rounded-2xl bg-[#121215] border border-[#27272a] p-5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-[#a1a1aa]">
                      Last 7 Days
                    </span>
                    <div className="p-2 rounded-xl bg-blue-500/10 text-blue-400 border border-blue-500/20">
                      <Calendar className="w-4 h-4" />
                    </div>
                  </div>
                  <div className="mt-3">
                    <p className="text-3xl font-black text-white tracking-tight">
                      {analyticsData.kpis.last7DaysClicks.toLocaleString()}
                    </p>
                    <p className="text-[11px] text-[#71717a] mt-1.5">
                      30-day volume: {analyticsData.kpis.last30DaysClicks.toLocaleString()}
                    </p>
                  </div>
                </div>

                {/* KPI 4: Active Ads */}
                <div className="rounded-2xl bg-[#121215] border border-[#27272a] p-5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-[#a1a1aa]">
                      Active Ads
                    </span>
                    <div className="p-2 rounded-xl bg-amber-500/10 text-amber-400 border border-amber-500/20">
                      <Megaphone className="w-4 h-4" />
                    </div>
                  </div>
                  <div className="mt-3">
                    <p className="text-3xl font-black text-white tracking-tight">
                      {analyticsData.kpis.activeAdsCount}
                    </p>
                    <p className="text-[11px] text-[#71717a] mt-1.5">
                      Live campaigns currently serving
                    </p>
                  </div>
                </div>
              </div>

              {/* ─────────────────────────────────────────────────────────
                  PLACEMENT SLOT ATTRIBUTION PANELS (GENERIC: MAP RADAR, JOBS, ETC.)
              ───────────────────────────────────────────────────────── */}
              {Object.entries(
                analyticsData.placementSlots || { MAP_RADAR: analyticsData.mapRadar }
              ).map(([placementKey, pData]) => {
                const isJobs = placementKey === "JOBS";
                const isMapRadar = placementKey === "MAP_RADAR";
                const entries = Object.entries(pData.slots || {});
                if (entries.length === 0) return null;

                const gridColsClass =
                  entries.length <= 2
                    ? "grid-cols-1 sm:grid-cols-2"
                    : entries.length === 3
                    ? "grid-cols-1 sm:grid-cols-3"
                    : entries.length === 4
                    ? "grid-cols-1 sm:grid-cols-2 lg:grid-cols-4"
                    : "grid-cols-1 sm:grid-cols-2 lg:grid-cols-5";

                return (
                  <div
                    key={placementKey}
                    className="rounded-2xl bg-[#121215] border border-[#27272a] p-5 space-y-4"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#27272a] pb-4">
                      <div>
                        <div className="flex items-center gap-2">
                          <span
                            className={cn(
                              "text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded border",
                              isJobs
                                ? "bg-blue-500/15 text-blue-400 border-blue-500/30"
                                : isMapRadar
                                ? "bg-indigo-500/15 text-indigo-400 border-indigo-500/30"
                                : "bg-purple-500/15 text-purple-400 border-purple-500/30"
                            )}
                          >
                            {placementKey.replace(/_/g, " ")}
                          </span>
                          <h3 className="text-sm font-bold text-[#f4f4f5]">
                            {getPlacementDisplayName(placementKey)} ({entries.length} Positions)
                          </h3>
                        </div>
                        <p className="text-xs text-[#71717a] mt-1">
                          Individual click tracking across each distinct {placementKey.replace(/_/g, " ")} slot.
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span
                          className={cn(
                            "px-3 py-1.5 rounded-xl border text-xs font-bold font-mono",
                            isJobs
                              ? "bg-blue-600/15 border-blue-500/30 text-blue-400"
                              : "bg-indigo-600/15 border-indigo-500/30 text-indigo-400"
                          )}
                        >
                          {placementKey.replace(/_/g, " ")} Total: {pData.total.toLocaleString()} clicks
                        </span>
                      </div>
                    </div>

                    {/* Generic Slot Attribution Grid */}
                    <div className={cn("grid gap-3", gridColsClass)}>
                      {entries.map(([slotKey, slotClicks]) => {
                        const info = getSlotDisplayInfo(slotKey);
                        const pct =
                          pData.total > 0
                            ? Math.round((slotClicks / pData.total) * 100)
                            : 0;

                        return (
                          <div
                            key={slotKey}
                            className="rounded-xl bg-[#18181b] border border-[#27272a] p-4 flex flex-col justify-between gap-3 hover:border-[#3f3f46] transition-all"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <span
                                  className={cn(
                                    "text-[10px] font-mono font-bold",
                                    isJobs ? "text-blue-400" : "text-indigo-400"
                                  )}
                                >
                                  {slotKey}
                                </span>
                                <p className="text-xs font-bold text-[#f4f4f5] mt-0.5">
                                  {info.name}
                                </p>
                              </div>
                              <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-white/5 text-[#a1a1aa] border border-[#27272a]">
                                {info.badge}
                              </span>
                            </div>

                            <div>
                              <div className="flex items-baseline justify-between">
                                <span className="text-2xl font-black text-white font-mono">
                                  {slotClicks.toLocaleString()}
                                </span>
                                <span className="text-[10px] font-semibold text-[#71717a]">
                                  {pct}% of {placementKey.toLowerCase().replace(/_/g, " ")}
                                </span>
                              </div>
                              {/* Progress bar */}
                              <div className="w-full h-1.5 rounded-full bg-[#27272a] mt-2 overflow-hidden">
                                <div
                                  className={cn(
                                    "h-full rounded-full transition-all duration-300",
                                    isJobs
                                      ? "bg-gradient-to-r from-blue-500 to-cyan-500"
                                      : "bg-gradient-to-r from-indigo-500 to-purple-500"
                                  )}
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}

              {/* ─────────────────────────────────────────────────────────
                  PLACEMENT DISTRIBUTION OVERVIEW
              ───────────────────────────────────────────────────────── */}
              <div className="rounded-2xl bg-[#121215] border border-[#27272a] p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-blue-500/15 text-blue-400 border border-blue-500/30">
                      Placements
                    </span>
                    <h3 className="text-sm font-bold text-[#f4f4f5]">
                      Placement-Level Clicks
                    </h3>
                  </div>
                  <span className="text-xs text-[#71717a]">
                    Total Placements: {Object.keys(analyticsData.placements || {}).length}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {Object.entries(analyticsData.placements || {}).map(([place, clicks]) => {
                    const totalAll = analyticsData.kpis.totalClicks || 1;
                    const pct = Math.round((clicks / totalAll) * 100);

                    return (
                      <div
                        key={place}
                        className="rounded-xl bg-[#18181b] border border-[#27272a] p-4 flex items-center justify-between"
                      >
                        <div>
                          <p className="text-xs font-bold text-[#f4f4f5] uppercase tracking-wide">
                            {place.replace(/_/g, " ")}
                          </p>
                          <p className="text-[11px] text-[#71717a] mt-0.5">
                            {pct}% of filtered clicks
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="text-xl font-black text-white font-mono">
                            {clicks.toLocaleString()}
                          </p>
                          <span className="text-[10px] text-[#a1a1aa]">clicks</span>
                        </div>
                      </div>
                    );
                  })}

                  {Object.keys(analyticsData.placements || {}).length === 0 && (
                    <div className="col-span-3 text-center py-6 text-xs text-[#71717a]">
                      No placement click events found for this filter.
                    </div>
                  )}
                </div>
              </div>

              {/* ─────────────────────────────────────────────────────────
                  AD PERFORMANCE ATTRIBUTION TABLE
              ───────────────────────────────────────────────────────── */}
              <div className="rounded-2xl bg-[#121215] border border-[#27272a] overflow-hidden">
                <div className="p-4 sm:p-5 border-b border-[#27272a] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-bold text-[#f4f4f5]">
                      Ad Performance Breakdown
                    </h3>
                    <p className="text-xs text-[#71717a] mt-0.5">
                      Attributed clicks per advertisement, placement, and slot position.
                    </p>
                  </div>
                  <span className="text-xs text-[#71717a] font-mono">
                    {analyticsData.performance.length} Attributed Segments
                  </span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs text-[#a1a1aa]">
                    <thead className="bg-[#18181b] border-b border-[#27272a] text-[10px] uppercase font-bold tracking-wider text-[#71717a]">
                      <tr>
                        <th className="py-3 px-4">Advertisement / Brand</th>
                        <th className="py-3 px-4">Placement</th>
                        <th className="py-3 px-4">Slot Position</th>
                        <th className="py-3 px-4">Status</th>
                        <th className="py-3 px-4 text-right">Clicks</th>
                        <th className="py-3 px-4 text-right">Destination</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#27272a]">
                      {analyticsData.performance.map((item, idx) => (
                        <tr
                          key={`${item.adId}-${item.placement}-${item.slot}-${idx}`}
                          className="hover:bg-[#18181b]/50 transition-colors"
                        >
                          <td className="py-3 px-4">
                            <div>
                              <p className="font-bold text-sm text-[#f4f4f5]">
                                {item.companyName}
                              </p>
                              <p className="text-[11px] text-[#71717a] truncate max-w-[240px]">
                                {item.adTitle}
                              </p>
                            </div>
                          </td>

                          <td className="py-3 px-4">
                            <span className="px-2 py-0.5 rounded-md bg-[#18181b] border border-[#27272a] text-[10px] font-semibold text-[#f4f4f5] uppercase font-mono">
                              {item.placement}
                            </span>
                          </td>

                          <td className="py-3 px-4">
                            <span className="px-2 py-0.5 rounded-md bg-indigo-500/15 border border-indigo-500/30 text-[10px] font-bold text-indigo-400 font-mono">
                              {item.slot}
                            </span>
                          </td>

                          <td className="py-3 px-4">
                            <span
                              className={cn(
                                "px-2 py-0.5 rounded-full text-[10px] font-bold uppercase",
                                item.status === "APPROVED"
                                  ? "bg-emerald-500/15 text-emerald-400 border border-emerald-500/30"
                                  : item.status === "DRAFT"
                                  ? "bg-amber-500/15 text-amber-400 border border-amber-500/30"
                                  : "bg-zinc-500/15 text-zinc-400 border border-zinc-500/30"
                              )}
                            >
                              {item.status}
                            </span>
                          </td>

                          <td className="py-3 px-4 text-right">
                            <div className="inline-flex flex-col items-end">
                              <span className="font-black text-sm text-white font-mono">
                                {item.clicks.toLocaleString()}
                              </span>
                              <div className="w-16 h-1 rounded-full bg-[#27272a] mt-1 overflow-hidden">
                                <div
                                  className="h-full rounded-full bg-indigo-500"
                                  style={{
                                    width: `${Math.min(
                                      100,
                                      Math.round((item.clicks / (analyticsData.kpis.totalClicks || 1)) * 100)
                                    )}%`,
                                  }}
                                />
                              </div>
                            </div>
                          </td>

                          <td className="py-3 px-4 text-right">
                            {item.destinationUrl && item.destinationUrl !== "—" ? (
                              <a
                                href={item.destinationUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-[11px] text-indigo-400 hover:text-indigo-300 font-medium hover:underline"
                              >
                                <span>Visit</span>
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            ) : (
                              <span className="text-[#71717a]">—</span>
                            )}
                          </td>
                        </tr>
                      ))}

                      {analyticsData.performance.length === 0 && (
                        <tr>
                          <td colSpan={6} className="py-12 text-center text-xs text-[#71717a]">
                            No ad click events recorded for the selected filter range.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* ─────────────────────────────────────────────────────────
                  AD HISTORY (HISTORICAL RECORDS & LIFECYCLE DATES)
              ───────────────────────────────────────────────────────── */}
              <div className="rounded-2xl bg-[#121215] border border-[#27272a] overflow-hidden">
                <div className="p-4 sm:p-5 border-b border-[#27272a] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-2">
                      <div className="p-1.5 rounded-lg bg-indigo-500/10 border border-indigo-500/20 text-indigo-400">
                        <HistoryIcon className="w-4 h-4" />
                      </div>
                      <h3 className="text-sm font-bold text-[#f4f4f5]">
                        Ad History & Lifetime Records
                      </h3>
                    </div>
                    <p className="text-xs text-[#71717a] mt-1">
                      Historical ledger aggregated by Ad ID. Preserves lifetime clicks and removal timestamps when ads expire or are replaced.
                    </p>
                  </div>

                  {/* History Filters */}
                  <div className="flex flex-wrap items-center gap-2">
                    {/* Search filter */}
                    <input
                      type="text"
                      placeholder="Search company or ad..."
                      value={historySearchQuery}
                      onChange={(e) => setHistorySearchQuery(e.target.value)}
                      className="px-3 py-1.5 rounded-xl bg-[#18181b] border border-[#27272a] text-[#f4f4f5] text-xs placeholder:text-[#52525b] focus:outline-none focus:border-indigo-500 w-44"
                    />

                    {/* Placement Filter */}
                    <select
                      value={historyPlacementFilter}
                      onChange={(e) => setHistoryPlacementFilter(e.target.value)}
                      className="px-3 py-1.5 rounded-xl bg-[#18181b] border border-[#27272a] text-[#f4f4f5] text-xs focus:outline-none focus:border-indigo-500"
                    >
                      <option value="ALL">All Placements</option>
                      <option value="MAP_RADAR">Map Radar</option>
                      <option value="JOBS">Find Jobs</option>
                    </select>

                    {/* Status Filter */}
                    <select
                      value={historyStatusFilter}
                      onChange={(e) => setHistoryStatusFilter(e.target.value)}
                      className="px-3 py-1.5 rounded-xl bg-[#18181b] border border-[#27272a] text-[#f4f4f5] text-xs focus:outline-none focus:border-indigo-500"
                    >
                      <option value="ALL">All Statuses</option>
                      <option value="ACTIVE">Active Only</option>
                      <option value="REMOVED">Removed / Cancelled</option>
                      <option value="EXPIRED">Expired</option>
                      <option value="DRAFT">Draft</option>
                    </select>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs text-[#a1a1aa]">
                    <thead className="bg-[#18181b] border-b border-[#27272a] text-[10px] uppercase font-bold tracking-wider text-[#71717a]">
                      <tr>
                        <th className="py-3 px-4">Company / Brand</th>
                        <th className="py-3 px-4">Placement</th>
                        <th className="py-3 px-4">Slot</th>
                        <th className="py-3 px-4 text-right">Lifetime Clicks</th>
                        <th className="py-3 px-4">Status</th>
                        <th className="py-3 px-4">Created Date</th>
                        <th className="py-3 px-4">Expired / Removed Date</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#27272a]">
                      {(analyticsData.history || [])
                        .filter((item) => {
                          if (historyPlacementFilter !== "ALL") {
                            const p = (item.placement || "").toUpperCase();
                            if (historyPlacementFilter === "MAP_RADAR" && !p.includes("MAP_RADAR") && p !== "BOTH") {
                              return false;
                            }
                            if (historyPlacementFilter === "JOBS" && !p.includes("JOBS") && p !== "BOTH") {
                              return false;
                            }
                          }
                          if (historyStatusFilter !== "ALL") {
                            if (historyStatusFilter === "ACTIVE" && item.status !== "ACTIVE") return false;
                            if (historyStatusFilter === "REMOVED" && item.status !== "REMOVED" && item.rawStatus !== "CANCELLED") return false;
                            if (historyStatusFilter === "EXPIRED" && item.status !== "EXPIRED") return false;
                            if (historyStatusFilter === "DRAFT" && item.rawStatus !== "DRAFT") return false;
                          }
                          if (historySearchQuery.trim()) {
                            const q = historySearchQuery.toLowerCase();
                            const match =
                              (item.companyName || "").toLowerCase().includes(q) ||
                              (item.adTitle || "").toLowerCase().includes(q) ||
                              (item.slot || "").toLowerCase().includes(q);
                            if (!match) return false;
                          }
                          return true;
                        })
                        .map((item) => (
                          <tr
                            key={item.adId}
                            className="hover:bg-[#18181b]/50 transition-colors"
                          >
                            <td className="py-3 px-4">
                              <div>
                                <p className="font-bold text-sm text-[#f4f4f5]">
                                  {item.companyName}
                                </p>
                                <p className="text-[11px] text-[#71717a] truncate max-w-[240px]">
                                  {item.adTitle}
                                </p>
                              </div>
                            </td>

                            <td className="py-3 px-4">
                              <span className="px-2 py-0.5 rounded-md bg-[#18181b] border border-[#27272a] text-[10px] font-semibold text-[#f4f4f5] uppercase font-mono">
                                {item.placement}
                              </span>
                            </td>

                            <td className="py-3 px-4">
                              <span className="px-2 py-0.5 rounded-md bg-indigo-500/15 border border-indigo-500/30 text-[10px] font-bold text-indigo-400 font-mono">
                                {item.slot}
                              </span>
                            </td>

                            <td className="py-3 px-4 text-right">
                              <span className="font-black text-sm text-white font-mono">
                                {item.totalClicks.toLocaleString()}
                              </span>
                            </td>

                            <td className="py-3 px-4">
                              <span
                                className={cn(
                                  "px-2 py-0.5 rounded-full text-[10px] font-bold uppercase",
                                  item.status === "ACTIVE"
                                    ? "bg-emerald-500/15 text-emerald-400 border border-emerald-500/30"
                                    : item.status === "REMOVED"
                                    ? "bg-rose-500/15 text-rose-400 border border-rose-500/30"
                                    : item.status === "EXPIRED"
                                    ? "bg-amber-500/15 text-amber-400 border border-amber-500/30"
                                    : item.rawStatus === "DRAFT"
                                    ? "bg-zinc-500/15 text-zinc-400 border border-zinc-500/30"
                                    : "bg-blue-500/15 text-blue-400 border border-blue-500/30"
                                )}
                              >
                                {item.status}
                              </span>
                            </td>

                            <td className="py-3 px-4 font-mono text-[11px] text-[#d4d4d8]">
                              {formatAdDateTime(item.createdAt)}
                            </td>

                            <td className="py-3 px-4 font-mono text-[11px] text-[#a1a1aa]">
                              {item.isActive
                                ? "—"
                                : item.cancelledAt
                                ? formatAdDateTime(item.cancelledAt)
                                : "—"}
                            </td>
                          </tr>
                        ))}

                      {(!analyticsData.history || analyticsData.history.length === 0) && (
                        <tr>
                          <td colSpan={7} className="py-12 text-center text-xs text-[#71717a]">
                            No advertising history records found.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* ─────────────────────────────────────────────────────────────
          TAB 2: PLACEMENTS & SLOTS MANAGEMENT (EXISTING LOGIC)
      ───────────────────────────────────────────────────────────── */}
      {activeTab === "slots" && (
        <div className="space-y-10 animate-in fade-in duration-200">
          {/* Loading Skeleton */}
          {loading && (
            <div className="flex flex-col items-center justify-center py-20 gap-3 text-[#71717a]">
              <Loader2 className="w-6 h-6 animate-spin text-indigo-400" />
              <p className="text-xs">Loading promotion slots...</p>
            </div>
          )}

          {!loading && (
            <>
              {/* ─────────────────────────────────────────────────────────────
                  SECTION 1: TOP ORDER (Top Slot 1, Top Slot 2)
              ───────────────────────────────────────────────────────────── */}
              <section className="space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-indigo-500/15 text-indigo-400 border border-indigo-500/30">
                      Top Order
                    </span>
                    <h2 className="text-sm font-bold text-[#f4f4f5]">Top Promotion Slots (2 Slots)</h2>
                  </div>
                  <span className="text-[11px] text-[#71717a]">Top-left & Top-right banner slots</span>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {topSlots.map((config) => {
                    const slotItem = slotsData[config.slot];
                    return (
                      <SlotCard
                        key={config.slot}
                        config={config}
                        slotItem={slotItem}
                        onOpenCreate={() => handleOpenCreate(config.slot)}
                        onOpenEdit={handleOpenEdit}
                        onOpenPreview={handleOpenPreview}
                        onPublish={(promo) => handlePublish(promo, false)}
                        onOpenRemove={(promo) => {
                          setPromoToRemove(promo);
                          setRemoveModalOpen(true);
                        }}
                      />
                    );
                  })}
                </div>
              </section>

              {/* ─────────────────────────────────────────────────────────────
                  SECTION 2: BOTTOM ORDER (Bottom Slot 1, Bottom Slot 2, Bottom Slot 3)
              ───────────────────────────────────────────────────────────── */}
              <section className="space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-amber-500/15 text-amber-400 border border-amber-500/30">
                      Bottom Order
                    </span>
                    <h2 className="text-sm font-bold text-[#f4f4f5]">Bottom Promotion Slots (3 Slots)</h2>
                  </div>
                  <span className="text-[11px] text-[#71717a]">Bottom 3 compact advertiser slots</span>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                  {bottomSlots.map((config) => {
                    const slotItem = slotsData[config.slot];
                    return (
                      <SlotCard
                        key={config.slot}
                        config={config}
                        slotItem={slotItem}
                        onOpenCreate={() => handleOpenCreate(config.slot)}
                        onOpenEdit={handleOpenEdit}
                        onOpenPreview={handleOpenPreview}
                        onPublish={(promo) => handlePublish(promo, false)}
                        onOpenRemove={(promo) => {
                          setPromoToRemove(promo);
                          setRemoveModalOpen(true);
                        }}
                      />
                    );
                  })}
                </div>
              </section>

              {/* ─────────────────────────────────────────────────────────────
                  SECTION 3: FIND JOBS PROMOTIONS (Position 1 & Position 2)
              ───────────────────────────────────────────────────────────── */}
              <section className="space-y-4 pt-4 border-t border-[#27272a]">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-blue-500/15 text-blue-400 border border-blue-500/30">
                      Find Jobs Page
                    </span>
                    <h2 className="text-sm font-bold text-[#f4f4f5]">Find Jobs Promotions (2 Dedicated Positions)</h2>
                  </div>
                  <span className="text-[11px] text-[#71717a]">Sponsored brand cards on Find Jobs</span>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {FIND_JOBS_SLOT_CONFIGS.map((config) => {
                    const slotItem = slotsData[config.slot] || { live: null, drafts: [] };
                    return (
                      <SlotCard
                        key={config.slot}
                        config={config}
                        slotItem={slotItem}
                        onOpenCreate={() => handleOpenCreate(config.slot)}
                        onOpenEdit={handleOpenEdit}
                        onOpenPreview={handleOpenPreview}
                        onPublish={(promo) => handlePublish(promo, false)}
                        onOpenRemove={(promo) => {
                          setPromoToRemove(promo);
                          setRemoveModalOpen(true);
                        }}
                      />
                    );
                  })}
                </div>
              </section>

              {/* ─────────────────────────────────────────────────────────────
                  SECTION 4: UNASSIGNED STAGED DRAFTS
              ───────────────────────────────────────────────────────────── */}
              {unassignedDrafts.length > 0 && (
                <section className="space-y-4 pt-4 border-t border-[#27272a]">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-purple-500/15 text-purple-400 border border-purple-500/30">
                        Unassigned
                      </span>
                      <h2 className="text-sm font-bold text-[#f4f4f5]">
                        Unassigned Staged Drafts ({unassignedDrafts.length})
                      </h2>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {unassignedDrafts.map((draft) => (
                      <div
                        key={draft.id}
                        className="p-3.5 rounded-xl bg-[#121215] border border-[#27272a] flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-bold text-[#f4f4f5] truncate">{draft.companyName}</p>
                          <p className="text-[11px] text-[#71717a] truncate">{draft.adTitle}</p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            onClick={() => handleOpenPreview(draft)}
                            className="p-1.5 rounded-lg text-[#71717a] hover:text-[#f4f4f5] hover:bg-[#18181b]"
                            title="Preview Draft"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => handleOpenEdit(draft)}
                            className="p-1.5 rounded-lg text-[#71717a] hover:text-indigo-400 hover:bg-[#18181b]"
                            title="Edit Draft"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      )}

      {/* ─────────────────────────────────────────────────────────────
          MODAL 1: PROMOTION EDITOR (Create / Edit)
      ───────────────────────────────────────────────────────────── */}
      {mounted && editorOpen && createPortal(
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-150">
          <div className="w-full max-w-xl bg-[#0e0e11] border border-[#27272a] rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
            {/* Header */}
            <div className="p-4 sm:p-5 border-b border-[#27272a] flex items-center justify-between bg-[#121215] shrink-0">
              <div>
                <h3 className="text-sm font-bold text-[#f4f4f5]">
                  {editingPromo ? "Edit Promotion" : "Create Promotion Draft"}
                </h3>
                <p className="text-[11px] text-[#71717a] mt-0.5">
                  {editingPromo?.status === "APPROVED"
                    ? "Editing a LIVE promotion will stage a draft to preview before replacing."
                    : "Fill in the promotion details to save as a draft or stage for publishing."}
                </p>
              </div>
              <button
                onClick={() => setEditorOpen(false)}
                className="p-1 rounded-lg text-[#71717a] hover:text-[#f4f4f5] hover:bg-[#18181b]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Inline Form Error */}
            {formError && (
              <div className="mx-5 mt-4 p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs flex items-center gap-2 shrink-0 animate-in fade-in">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span className="flex-1 font-medium">{formError}</span>
                <button
                  onClick={() => setFormError(null)}
                  className="text-rose-400/60 hover:text-rose-400"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Body */}
            <div className="p-5 overflow-y-auto space-y-4 scrollbar-thin flex-1 text-xs">
              {/* Slot Selector */}
              <div>
                <label className="block text-[11px] font-bold text-[#a1a1aa] mb-1.5 uppercase tracking-wider">
                  Promotion Slot Assignment *
                </label>
                <select
                  value={formSlot}
                  onChange={(e) => setFormSlot(e.target.value as PromotionSlot)}
                  className="w-full px-3 py-2 rounded-xl bg-[#18181b] border border-[#27272a] text-[#f4f4f5] text-xs focus:outline-none focus:border-indigo-500"
                >
                  <optgroup label="TOP ORDER (2 Slots)">
                    <option value="TOP_SLOT_1">Top Slot 1 (Top Left — Lenklyst position)</option>
                    <option value="TOP_SLOT_2">Top Slot 2 (Top Right — Rich Promo position)</option>
                  </optgroup>
                  <optgroup label="BOTTOM ORDER (3 Slots)">
                    <option value="BOTTOM_SLOT_1">Bottom Slot 1 (Bottom Left — TheElites position)</option>
                    <option value="BOTTOM_SLOT_2">Bottom Slot 2 (Bottom Center)</option>
                    <option value="BOTTOM_SLOT_3">Bottom Slot 3 (Bottom Right)</option>
                  </optgroup>
                  <optgroup label="FIND JOBS PROMOTIONS (2 Positions)">
                    <option value="FIND_JOBS_1">Position 1 (FIND_JOBS_1 — Primary sponsored brand card)</option>
                    <option value="FIND_JOBS_2">Position 2 (FIND_JOBS_2 — Secondary sponsored brand card)</option>
                  </optgroup>
                </select>
              </div>

              {/* Company Name */}
              <div>
                <label className="block text-[11px] font-bold text-[#a1a1aa] mb-1.5 uppercase tracking-wider">
                  Company / Brand Name *
                </label>
                <input
                  type="text"
                  placeholder="e.g. Notion, Stripe, Acme Corp"
                  value={formCompanyName}
                  onChange={(e) => setFormCompanyName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[#18181b] border border-[#27272a] text-[#f4f4f5] text-xs focus:outline-none focus:border-indigo-500 placeholder-[#52525b]"
                />
              </div>

              {/* Headline / Tagline */}
              <div>
                <label className="block text-[11px] font-bold text-[#a1a1aa] mb-1.5 uppercase tracking-wider">
                  Headline / Tagline
                </label>
                <input
                  type="text"
                  placeholder="e.g. Your team's second brain"
                  value={formAdTitle}
                  onChange={(e) => setFormAdTitle(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[#18181b] border border-[#27272a] text-[#f4f4f5] text-xs focus:outline-none focus:border-indigo-500 placeholder-[#52525b]"
                />
              </div>

              {/* Promotional Description */}
              <div>
                <label className="block text-[11px] font-bold text-[#a1a1aa] mb-1.5 uppercase tracking-wider">
                  Promotional Description
                </label>
                <textarea
                  rows={2}
                  placeholder="e.g. Bring docs, projects and knowledge into one connected workspace built for how your team actually works."
                  value={formAdDescription}
                  onChange={(e) => setFormAdDescription(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[#18181b] border border-[#27272a] text-[#f4f4f5] text-xs focus:outline-none focus:border-indigo-500 placeholder-[#52525b]"
                />
              </div>

              {/* Destination URL & Brand Website */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-[#a1a1aa] mb-1.5 uppercase tracking-wider">
                    Destination URL (Click Link) *
                  </label>
                  <input
                    type="url"
                    placeholder="https://notion.so/join"
                    value={formDestinationUrl}
                    onChange={(e) => setFormDestinationUrl(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[#18181b] border border-[#27272a] text-[#f4f4f5] text-xs focus:outline-none focus:border-indigo-500 placeholder-[#52525b]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[#a1a1aa] mb-1.5 uppercase tracking-wider">
                    Brand Website / Domain
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. notion.so"
                    value={formCompanyWebsite}
                    onChange={(e) => setFormCompanyWebsite(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[#18181b] border border-[#27272a] text-[#f4f4f5] text-xs focus:outline-none focus:border-indigo-500 placeholder-[#52525b]"
                  />
                </div>
              </div>

              {/* CTA Text */}
              <div>
                <label className="block text-[11px] font-bold text-[#a1a1aa] mb-1.5 uppercase tracking-wider">
                  CTA Button Text
                </label>
                <input
                  type="text"
                  placeholder="e.g. Learn more, Get Started, Try Free"
                  value={formCtaText}
                  onChange={(e) => setFormCtaText(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[#18181b] border border-[#27272a] text-[#f4f4f5] text-xs focus:outline-none focus:border-indigo-500 placeholder-[#52525b]"
                />
              </div>

              {/* Logo Upload */}
              <div>
                <label className="block text-[11px] font-bold text-[#a1a1aa] mb-1.5 uppercase tracking-wider">
                  Brand Logo (PNG, JPEG, WebP, &lt; 5MB)
                </label>
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-xl bg-[#18181b] border border-[#27272a] flex items-center justify-center overflow-hidden shrink-0">
                    {formLogoUrl ? (
                      <img src={formLogoUrl} alt="Logo preview" className="w-full h-full object-cover" />
                    ) : (
                      <Upload className="w-4 h-4 text-[#52525b]" />
                    )}
                  </div>
                  <div className="flex-1 flex items-center gap-2">
                    <input
                      type="file"
                      ref={fileInputRef}
                      onChange={handleLogoUpload}
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={isUploadingLogo}
                      className="px-3 py-1.5 rounded-xl bg-[#18181b] hover:bg-[#27272a] border border-[#27272a] text-xs font-semibold text-[#f4f4f5] transition-colors flex items-center gap-1.5 disabled:opacity-50"
                    >
                      {isUploadingLogo ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-400" />
                          <span>Uploading...</span>
                        </>
                      ) : (
                        <>
                          <Upload className="w-3.5 h-3.5 text-[#71717a]" />
                          <span>{formLogoUrl ? "Replace Logo" : "Upload Logo"}</span>
                        </>
                      )}
                    </button>
                    {formLogoUrl && (
                      <button
                        type="button"
                        onClick={() => setFormLogoUrl(null)}
                        className="px-2.5 py-1.5 rounded-xl hover:bg-rose-500/10 text-rose-400 border border-transparent hover:border-rose-500/20 text-xs"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Campaign Dates */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-[#a1a1aa] mb-1.5 uppercase tracking-wider">
                    Start Date
                  </label>
                  <input
                    type="date"
                    value={formStartDate}
                    onChange={(e) => setFormStartDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[#18181b] border border-[#27272a] text-[#f4f4f5] text-xs focus:outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[#a1a1aa] mb-1.5 uppercase tracking-wider">
                    End Date
                  </label>
                  <input
                    type="date"
                    value={formEndDate}
                    onChange={(e) => setFormEndDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[#18181b] border border-[#27272a] text-[#f4f4f5] text-xs focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              {/* Admin Notes */}
              <div>
                <label className="block text-[11px] font-bold text-[#a1a1aa] mb-1.5 uppercase tracking-wider">
                  Admin Internal Notes (Optional)
                </label>
                <textarea
                  rows={2}
                  placeholder="Notes about sponsor agreement, campaign tracking, etc."
                  value={formAdminNotes}
                  onChange={(e) => setFormAdminNotes(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[#18181b] border border-[#27272a] text-[#f4f4f5] text-xs focus:outline-none focus:border-indigo-500 placeholder-[#52525b]"
                />
              </div>
            </div>

            {/* Footer */}
            <div className="p-4 border-t border-[#27272a] flex items-center justify-end gap-2 bg-[#121215] shrink-0">
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="px-4 py-2 rounded-xl bg-[#18181b] hover:bg-[#27272a] border border-[#27272a] text-xs font-semibold text-[#a1a1aa] hover:text-[#f4f4f5] transition-colors"
              >
                Cancel
              </button>

              <button
                type="button"
                onClick={handleSaveDraft}
                disabled={formSaving}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white transition-all shadow-md shadow-indigo-600/20 flex items-center gap-1.5 disabled:opacity-50"
              >
                {formSaving ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Saving...</span>
                  </>
                ) : (
                  <span>Save Draft</span>
                )}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* ─────────────────────────────────────────────────────────────
          MODAL 2: "PREVIEW — NOT LIVE" MODAL
      ───────────────────────────────────────────────────────────── */}
      {mounted && previewOpen && previewPromo && createPortal(
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-150">
          <div className="w-full max-w-4xl bg-[#0e0e11] border border-[#27272a] rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
            {/* Header with Not Live Badge & Theme Toggle */}
            <div className="p-4 sm:p-5 border-b border-[#27272a] flex items-center justify-between bg-[#121215] shrink-0 gap-3 flex-wrap">
              <div className="flex items-center gap-2.5">
                <span className="text-[10px] font-extrabold uppercase tracking-widest px-2.5 py-1 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/40">
                  Preview — Not Live
                </span>
                <span className="text-xs text-[#a1a1aa] font-semibold">
                  Target Slot: <span className="text-[#f4f4f5]">{previewPromo.slot || "Unassigned"}</span>
                </span>
              </div>

              <div className="flex items-center gap-2.5">
                {/* Theme Selector for Preview */}
                <div className="flex items-center gap-1 bg-[#18181b] p-1 rounded-xl border border-[#27272a]">
                  <button
                    type="button"
                    onClick={() => setPreviewTheme("dark")}
                    className={cn(
                      "px-2.5 py-1 text-xs font-medium rounded-lg transition-all flex items-center gap-1.5",
                      previewTheme === "dark"
                        ? "bg-[#27272a] text-white shadow-xs font-semibold"
                        : "text-[#71717a] hover:text-[#f4f4f5]"
                    )}
                  >
                    <Moon className="w-3.5 h-3.5" />
                    Dark
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewTheme("light")}
                    className={cn(
                      "px-2.5 py-1 text-xs font-medium rounded-lg transition-all flex items-center gap-1.5",
                      previewTheme === "light"
                        ? "bg-white text-zinc-900 shadow-xs font-semibold"
                        : "text-[#71717a] hover:text-[#f4f4f5]"
                    )}
                  >
                    <Sun className="w-3.5 h-3.5" />
                    Light
                  </button>
                </div>

                <button
                  onClick={() => setPreviewOpen(false)}
                  className="p-1.5 rounded-lg text-[#71717a] hover:text-[#f4f4f5] hover:bg-[#18181b]"
                  title="Close preview"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Widget Preview in Container */}
            <div className="p-6 overflow-y-auto space-y-6 flex flex-col items-center bg-[#070709]">
              <div className="text-center space-y-1">
                <p className="text-xs font-semibold text-[#f4f4f5]">
                  Public Dual-Card Placement Simulation ({previewTheme === "dark" ? "Dark Theme" : "Light Theme"})
                </p>
                <p className="text-[11px] text-[#71717a] max-w-lg">
                  Each eligible page displays two distinct promotion cards simultaneously. Below is the exact public presentation showing Position 1 and Position 2.
                </p>
              </div>

              {/* Exact Public Dual-Card Layout Simulation */}
              <div
                className={cn(
                  "w-full max-w-4xl p-5 sm:p-6 rounded-2xl border transition-colors",
                  previewTheme === "dark"
                    ? "dark bg-[#0b0f17] border-white/10 text-white shadow-2xl"
                    : "bg-zinc-100/80 border-zinc-300 text-zinc-900 shadow-lg"
                )}
              >
                {(() => {
                  let pos1Promo: PromotionItem | null = null;
                  let pos2Promo: PromotionItem | null = null;

                  if (previewPromo.slot === "FIND_JOBS_2") {
                    pos1Promo = slotsData.FIND_JOBS_1?.live || slotsData.FIND_JOBS?.live || null;
                    pos2Promo = previewPromo;
                  } else if (previewPromo.slot === "FIND_JOBS_1" || previewPromo.slot === "FIND_JOBS") {
                    pos1Promo = previewPromo;
                    pos2Promo = slotsData.FIND_JOBS_2?.live || null;
                  } else {
                    // Non-Find Jobs promo preview
                    pos1Promo = previewPromo;
                    pos2Promo = getCompanionPromo(previewPromo);
                  }

                  // Brand deduplication safety in simulation
                  if (pos1Promo && pos2Promo) {
                    const b1 = (pos1Promo.companyName || "").trim().toLowerCase();
                    const b2 = (pos2Promo.companyName || "").trim().toLowerCase();
                    if (b1 && b1 === b2) {
                      pos2Promo = null; // Suppress duplicate brand
                    }
                  }

                  return (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 w-full">
                      {/* Position 1 */}
                      <div className="flex flex-col space-y-2">
                        <div className="flex items-center justify-between text-[11px] font-semibold text-muted-foreground px-1">
                          <span className="flex items-center gap-1.5">
                            <span className={cn("w-2 h-2 rounded-full", pos1Promo ? "bg-primary" : "bg-zinc-500")} />
                            Position 1 ({pos1Promo?.id === previewPromo.id ? "Preview Draft" : (pos1Promo ? pos1Promo.companyName : "Available Slot")})
                          </span>
                          <span className="text-[10px] uppercase font-bold text-primary">
                            {pos1Promo ? `Slot: ${pos1Promo.slot || "FIND_JOBS_1"}` : "Free Slot"}
                          </span>
                        </div>
                        {pos1Promo ? (
                          <FindJobsPromotionCard
                            promotion={{
                              id: pos1Promo.id,
                              companyName: pos1Promo.companyName,
                              companyWebsite: pos1Promo.companyWebsite,
                              logoUrl: pos1Promo.logoUrl,
                              adTitle: pos1Promo.adTitle,
                              adDescription: pos1Promo.adDescription,
                              ctaText: pos1Promo.ctaText,
                              destinationUrl: pos1Promo.destinationUrl,
                              slot: pos1Promo.slot || "FIND_JOBS_1",
                            }}
                            isPreview={true}
                          />
                        ) : (
                          <FindJobsPromotionPlaceholder onOpenRequestForm={() => {}} />
                        )}
                      </div>

                      {/* Position 2 */}
                      <div className="flex flex-col space-y-2">
                        <div className="flex items-center justify-between text-[11px] font-semibold text-muted-foreground px-1">
                          <span className="flex items-center gap-1.5">
                            <span className={cn("w-2 h-2 rounded-full", pos2Promo ? "bg-emerald-500" : "bg-amber-500")} />
                            Position 2 ({pos2Promo?.id === previewPromo.id ? "Preview Draft" : (pos2Promo ? pos2Promo.companyName : "Available Slot")})
                          </span>
                          <span className="text-[10px] uppercase font-bold text-emerald-400">
                            {pos2Promo ? `Slot: ${pos2Promo.slot || "FIND_JOBS_2"}` : "Free Slot"}
                          </span>
                        </div>
                        {pos2Promo ? (
                          <FindJobsPromotionCard
                            promotion={{
                              id: pos2Promo.id,
                              companyName: pos2Promo.companyName,
                              companyWebsite: pos2Promo.companyWebsite,
                              logoUrl: pos2Promo.logoUrl,
                              adTitle: pos2Promo.adTitle,
                              adDescription: pos2Promo.adDescription,
                              ctaText: pos2Promo.ctaText,
                              destinationUrl: pos2Promo.destinationUrl,
                              slot: pos2Promo.slot || "FIND_JOBS_2",
                            }}
                            isPreview={true}
                          />
                        ) : (
                          <FindJobsPromotionPlaceholder onOpenRequestForm={() => {}} />
                        )}
                      </div>
                    </div>
                  );
                })()}
              </div>

              {/* Preview Details Card */}
              <div className="w-full max-w-4xl p-4 rounded-xl bg-[#121215] border border-[#27272a] text-xs space-y-2">
                <div className="flex items-center justify-between text-[#71717a]">
                  <span>Advertiser:</span>
                  <span className="font-semibold text-[#f4f4f5]">{previewPromo.companyName}</span>
                </div>
                <div className="flex items-center justify-between text-[#71717a]">
                  <span>Destination:</span>
                  <a
                    href={previewPromo.destinationUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-indigo-400 hover:underline flex items-center gap-1 font-mono truncate max-w-[200px]"
                  >
                    {previewPromo.destinationUrl} <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
                <div className="flex items-center justify-between text-[#71717a]">
                  <span>Assigned Slot:</span>
                  <span className="font-bold text-amber-400">{previewPromo.slot}</span>
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="p-4 border-t border-[#27272a] flex items-center justify-between bg-[#121215] shrink-0">
              <button
                type="button"
                onClick={() => setPreviewOpen(false)}
                className="px-4 py-2 rounded-xl bg-[#18181b] hover:bg-[#27272a] border border-[#27272a] text-xs font-semibold text-[#a1a1aa] hover:text-[#f4f4f5]"
              >
                Close Preview
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setPreviewOpen(false);
                    handleOpenEdit(previewPromo);
                  }}
                  className="px-3.5 py-2 rounded-xl bg-[#18181b] hover:bg-[#27272a] border border-[#27272a] text-xs font-semibold text-[#f4f4f5] flex items-center gap-1.5"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>Edit Draft</span>
                </button>

                <button
                  type="button"
                  onClick={() => handlePublish(previewPromo, false)}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white shadow-md shadow-emerald-600/20 flex items-center gap-1.5"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Publish to Live Slot</span>
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* ─────────────────────────────────────────────────────────────
          MODAL 3: CONFLICT RESOLUTION (Slot Occupied Confirmation)
      ───────────────────────────────────────────────────────────── */}
      {mounted && conflictModalOpen && conflictPromoToPublish && conflictOccupant && createPortal(
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-150">
          <div className="w-full max-w-md bg-[#0e0e11] border border-amber-500/30 rounded-2xl shadow-2xl overflow-hidden flex flex-col">
            <div className="p-5 bg-amber-500/10 border-b border-amber-500/20 flex items-center gap-3 shrink-0">
              <div className="p-2 rounded-xl bg-amber-500/20 text-amber-400 shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-[#f4f4f5]">Slot Already Occupied</h3>
                <p className="text-[11px] text-amber-300/80 mt-0.5">
                  An active promotion is currently live in this slot.
                </p>
              </div>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <p className="text-[#a1a1aa] leading-relaxed">
                <span className="font-bold text-[#f4f4f5]">{conflictPromoToPublish.slot}</span> is currently occupied by:
              </p>

              {/* Current Occupant Box */}
              <div className="p-3.5 rounded-xl bg-[#18181b] border border-[#27272a] flex items-center gap-3">
                <div className="w-9 h-9 rounded-lg bg-[#27272a] flex items-center justify-center overflow-hidden shrink-0">
                  {conflictOccupant.logoUrl ? (
                    <img src={conflictOccupant.logoUrl} alt={conflictOccupant.companyName} className="w-full h-full object-cover" />
                  ) : (
                    <span className="text-xs font-bold text-amber-400">{conflictOccupant.companyName[0]}</span>
                  )}
                </div>
                <div className="min-w-0">
                  <p className="font-bold text-[#f4f4f5] text-xs truncate">{conflictOccupant.companyName}</p>
                  <p className="text-[10px] text-amber-400 font-medium">Currently Live</p>
                </div>
              </div>

              <div className="flex items-center justify-center text-[#71717a]">
                <ArrowRight className="w-4 h-4 rotate-90" />
              </div>

              {/* New Incoming Promotion Box */}
              <div className="p-3.5 rounded-xl bg-emerald-950/20 border border-emerald-500/30 flex items-center gap-3">
                <div className="w-9 h-9 rounded-lg bg-[#27272a] flex items-center justify-center overflow-hidden shrink-0">
                  {conflictPromoToPublish.logoUrl ? (
                    <img src={conflictPromoToPublish.logoUrl} alt={conflictPromoToPublish.companyName} className="w-full h-full object-cover" />
                  ) : (
                    <span className="text-xs font-bold text-emerald-400">{conflictPromoToPublish.companyName[0]}</span>
                  )}
                </div>
                <div className="min-w-0">
                  <p className="font-bold text-[#f4f4f5] text-xs truncate">{conflictPromoToPublish.companyName}</p>
                  <p className="text-[10px] text-emerald-400 font-medium">New Promotion to Publish</p>
                </div>
              </div>

              <p className="text-[11px] text-[#71717a] leading-relaxed">
                Clicking <strong>&quot;Replace &amp; Publish&quot;</strong> will atomically deactivate {conflictOccupant.companyName} and publish {conflictPromoToPublish.companyName}.
              </p>
            </div>

            <div className="p-4 border-t border-[#27272a] flex items-center justify-end gap-2 bg-[#121215] shrink-0">
              <button
                type="button"
                onClick={() => setConflictModalOpen(false)}
                className="px-4 py-2 rounded-xl bg-[#18181b] hover:bg-[#27272a] border border-[#27272a] text-xs font-semibold text-[#a1a1aa] hover:text-[#f4f4f5]"
              >
                Cancel
              </button>

              <button
                type="button"
                onClick={() => handlePublish(conflictPromoToPublish, true)}
                className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-xs font-semibold text-white shadow-md shadow-amber-600/20"
              >
                Replace & Publish
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* ─────────────────────────────────────────────────────────────
          MODAL 4: REMOVE CONFIRMATION
      ───────────────────────────────────────────────────────────── */}
      {mounted && removeModalOpen && promoToRemove && createPortal(
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-150">
          <div className="w-full max-w-md bg-[#0e0e11] border border-[#27272a] rounded-2xl shadow-2xl overflow-hidden flex flex-col">
            <div className="p-5 bg-rose-500/10 border-b border-rose-500/20 flex items-center gap-3 shrink-0">
              <div className="p-2 rounded-xl bg-rose-500/20 text-rose-400 shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-[#f4f4f5]">Remove Live Promotion?</h3>
                <p className="text-[11px] text-rose-300/80 mt-0.5">
                  Slot will become FREE immediately.
                </p>
              </div>
            </div>

            <div className="p-5 text-xs text-[#a1a1aa] space-y-3">
              <p>
                Are you sure you want to remove <strong className="text-[#f4f4f5]">{promoToRemove.companyName}</strong> from <strong className="text-[#f4f4f5]">{promoToRemove.slot}</strong>?
              </p>
              <p className="text-[11px] text-[#71717a]">
                The historical record is preserved in the database for auditing and reporting, but the promotion will no longer be visible to visitors.
              </p>
            </div>

            <div className="p-4 border-t border-[#27272a] flex items-center justify-end gap-2 bg-[#121215] shrink-0">
              <button
                type="button"
                onClick={() => setRemoveModalOpen(false)}
                className="px-4 py-2 rounded-xl bg-[#18181b] hover:bg-[#27272a] border border-[#27272a] text-xs font-semibold text-[#a1a1aa] hover:text-[#f4f4f5]"
              >
                Cancel
              </button>

              <button
                type="button"
                onClick={handleConfirmRemove}
                disabled={isRemoving}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white shadow-md shadow-rose-600/20 flex items-center gap-1.5 disabled:opacity-50"
              >
                {isRemoving ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Removing...</span>
                  </>
                ) : (
                  <span>Confirm Remove</span>
                )}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// SUB-COMPONENT: Individual Slot Card
// ─────────────────────────────────────────────────────────────
interface SlotCardProps {
  config: {
    slot: PromotionSlot;
    name: string;
    order: "TOP" | "BOTTOM" | "FIND_JOBS";
    description: string;
    badge: string;
  };
  slotItem?: SlotData;
  onOpenCreate: () => void;
  onOpenEdit: (promo: PromotionItem) => void;
  onOpenPreview: (promo: PromotionItem) => void;
  onPublish: (promo: PromotionItem) => void;
  onOpenRemove: (promo: PromotionItem) => void;
}

function SlotCard({
  config,
  slotItem,
  onOpenCreate,
  onOpenEdit,
  onOpenPreview,
  onPublish,
  onOpenRemove,
}: SlotCardProps) {
  const live = slotItem?.live;
  const drafts = slotItem?.drafts || [];

  return (
    <div className="p-5 rounded-2xl bg-[#121215] border border-[#27272a] flex flex-col justify-between gap-4 transition-all hover:border-[#3f3f46]/70 shadow-sm">
      {/* Top Header of the Slot Card */}
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-[#1c1c22] text-[#a1a1aa] border border-[#27272a]">
              {config.badge}
            </span>
            <h3 className="text-sm font-bold text-[#f4f4f5]">{config.name}</h3>
          </div>
          <p className="text-[11px] text-[#71717a] mt-1">{config.description}</p>
        </div>

        {/* State Badge */}
        {live ? (
          <span className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 text-[10px] font-bold uppercase tracking-wider shrink-0">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
            LIVE
          </span>
        ) : drafts.length > 0 ? (
          <span className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-500/10 text-amber-400 border border-amber-500/20 text-[10px] font-bold uppercase tracking-wider shrink-0">
            <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
            DRAFT
          </span>
        ) : (
          <span className="px-2.5 py-1 rounded-full bg-[#18181b] text-[#71717a] border border-[#27272a] text-[10px] font-bold uppercase tracking-wider shrink-0">
            FREE
          </span>
        )}
      </div>

      {/* Main Content Area of the Slot */}
      <div className="flex-1">
        {live ? (
          /* ── LIVE PROMOTION CARD ── */
          <div className="p-3.5 rounded-xl bg-[#18181b]/80 border border-[#27272a] space-y-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#27272a] border border-[#3f3f46]/50 flex items-center justify-center overflow-hidden shrink-0">
                {live.logoUrl ? (
                  <img src={live.logoUrl} alt={live.companyName} className="w-full h-full object-cover" />
                ) : (
                  <span className="text-xs font-bold text-emerald-400">{live.companyName.slice(0, 2).toUpperCase()}</span>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <h4 className="text-xs font-bold text-[#f4f4f5] truncate">{live.companyName}</h4>
                  <span className="text-[8px] font-semibold uppercase px-1 py-0.2 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                    Active
                  </span>
                </div>
                <a
                  href={live.destinationUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-[10px] text-indigo-400 hover:underline truncate block font-mono mt-0.5"
                >
                  {live.destinationUrl}
                </a>
              </div>
            </div>

            {/* Campaign info */}
            <div className="flex items-center justify-between text-[10px] text-[#71717a] pt-2 border-t border-[#27272a]/60">
              <div className="flex items-center gap-1">
                <Calendar className="w-3 h-3" />
                <span>
                  {new Date(live.startDate).toLocaleDateString("en-US", { month: "short", day: "numeric" })} —{" "}
                  {new Date(live.endDate).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
                </span>
              </div>
              {live.ctaText && <span className="text-[#a1a1aa]">CTA: {live.ctaText}</span>}
            </div>

            {/* Actions for Live Promotion */}
            <div className="flex items-center gap-2 pt-1">
              <button
                onClick={() => onOpenEdit(live)}
                className="flex-1 py-1.5 rounded-lg bg-[#27272a] hover:bg-[#3f3f46] text-[#f4f4f5] text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-colors"
                title="Stages a draft without touching the live version"
              >
                <Edit3 className="w-3 h-3" />
                <span>Edit (Stage Draft)</span>
              </button>

              <button
                onClick={() => onOpenPreview(live)}
                className="px-3 py-1.5 rounded-lg bg-[#27272a] hover:bg-[#3f3f46] text-[#f4f4f5] text-[11px] font-semibold flex items-center gap-1 transition-colors"
                title="Preview in 5-slot widget"
              >
                <Eye className="w-3 h-3" />
                <span>Preview</span>
              </button>

              <button
                onClick={() => onOpenRemove(live)}
                className="p-1.5 rounded-lg text-[#71717a] hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
                title="Remove from slot"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        ) : drafts.length > 0 ? (
          /* ── DRAFT CARD ── */
          <div className="p-3.5 rounded-xl bg-amber-950/10 border border-amber-500/20 space-y-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#27272a] border border-amber-500/30 flex items-center justify-center overflow-hidden shrink-0">
                {drafts[0].logoUrl ? (
                  <img src={drafts[0].logoUrl} alt={drafts[0].companyName} className="w-full h-full object-cover" />
                ) : (
                  <span className="text-xs font-bold text-amber-400">{drafts[0].companyName.slice(0, 2).toUpperCase()}</span>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <h4 className="text-xs font-bold text-[#f4f4f5] truncate">{drafts[0].companyName}</h4>
                <p className="text-[10px] text-[#71717a] truncate font-mono mt-0.5">{drafts[0].destinationUrl}</p>
              </div>
            </div>

            <div className="flex items-center gap-2 pt-1">
              <button
                onClick={() => onOpenEdit(drafts[0])}
                className="flex-1 py-1.5 rounded-lg bg-[#27272a] hover:bg-[#3f3f46] text-[#f4f4f5] text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-colors"
              >
                <Edit3 className="w-3 h-3" />
                <span>Edit Draft</span>
              </button>

              <button
                onClick={() => onOpenPreview(drafts[0])}
                className="px-3 py-1.5 rounded-lg bg-[#27272a] hover:bg-[#3f3f46] text-[#f4f4f5] text-[11px] font-semibold flex items-center gap-1 transition-colors"
              >
                <Eye className="w-3 h-3" />
                <span>Preview</span>
              </button>

              <button
                onClick={() => onPublish(drafts[0])}
                className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold flex items-center gap-1 transition-colors shadow-sm"
              >
                <ShieldCheck className="w-3 h-3" />
                <span>Publish</span>
              </button>
            </div>
          </div>
        ) : (
          /* ── FREE SLOT CARD ── */
          <div
            onClick={onOpenCreate}
            className="p-6 rounded-xl border border-dashed border-[#27272a] hover:border-indigo-500/50 bg-[#151518]/50 hover:bg-[#18181c] flex flex-col items-center justify-center text-center gap-2 cursor-pointer transition-all group"
          >
            <div className="w-8 h-8 rounded-full bg-[#1f1f23] group-hover:bg-indigo-600/20 border border-[#27272a] group-hover:border-indigo-500/40 flex items-center justify-center text-[#71717a] group-hover:text-indigo-400 transition-colors">
              <Plus className="w-4 h-4" />
            </div>
            <div>
              <p className="text-xs font-bold text-[#a1a1aa] group-hover:text-[#f4f4f5] transition-colors">
                Free Slot for Promotion
              </p>
              <p className="text-[10px] text-[#71717a] mt-0.5">Click to add an advertiser to this slot</p>
            </div>
          </div>
        )}
      </div>

      {/* Staged Drafts Indicator if Slot is Live but also has drafts */}
      {live && drafts.length > 0 && (
        <div className="pt-2 border-t border-[#27272a]/40 flex items-center justify-between text-[10px] text-amber-400/90">
          <span>{drafts.length} staged draft(s) available</span>
          <button
            onClick={() => onOpenPreview(drafts[0])}
            className="text-indigo-400 hover:underline font-semibold"
          >
            Preview Draft &rarr;
          </button>
        </div>
      )}
    </div>
  );
}

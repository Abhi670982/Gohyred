"use client";

import { useState, useEffect } from "react";
import {
  Settings as SettingsIcon,
  Shield,
  Zap,
  Globe,
  Loader2,
  CheckCircle,
  AlertTriangle,
  ToggleLeft,
  ToggleRight,
  Save,
  Mail,
  Megaphone,
  Link as LinkIcon,
  Calendar,
} from "lucide-react";

interface FeatureFlags {
  aiRecommendations: boolean;
  scraperEnabled: boolean;
  resumeParsing: boolean;
  quickQuestionsFeedback: boolean;
  [key: string]: unknown;
}

interface AnnouncementConfig {
  message: string;
  link: string;
  isActive: boolean;
  startDate: string;
  endDate: string;
}

interface SettingsPayload {
  maintenanceMode: boolean;
  homepageAnnouncement: string;
  geminiKeyPlaceholder: string;
  contactEmail: string;
  featureFlags: FeatureFlags;
  futureIntegrations: Record<string, any>;
}

/** Parse the stored homepageAnnouncement string into an AnnouncementConfig */
function parseAnnouncement(raw: string): AnnouncementConfig {
  const defaults: AnnouncementConfig = {
    message: "",
    link: "",
    isActive: false,
    startDate: "",
    endDate: "",
  };
  if (!raw) return defaults;
  try {
    const parsed = JSON.parse(raw);
    return {
      message: parsed.message ?? "",
      link: parsed.link ?? "",
      isActive: parsed.isActive ?? false,
      startDate: parsed.startDate ? parsed.startDate.slice(0, 10) : "",
      endDate: parsed.endDate ? parsed.endDate.slice(0, 10) : "",
    };
  } catch {
    // Legacy plain string
    return { ...defaults, message: raw, isActive: true };
  }
}

/** Serialize AnnouncementConfig back to a JSON string for storage */
function serializeAnnouncement(cfg: AnnouncementConfig): string {
  if (!cfg.message.trim()) return "";
  return JSON.stringify({
    message: cfg.message.trim(),
    link: cfg.link.trim() || null,
    isActive: cfg.isActive,
    startDate: cfg.startDate || null,
    endDate: cfg.endDate || null,
  });
}

export default function AdminSettings() {
  const [settings, setSettings] = useState<SettingsPayload | null>(null);
  const [announcement, setAnnouncement] = useState<AnnouncementConfig>(parseAnnouncement(""));
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState("");

  const fetchSettings = async () => {
    try {
      const res = await fetch("/api/admin/settings");
      const json = await res.json();
      if (json.success) {
        setSettings(json.data);
        setAnnouncement(parseAnnouncement(json.data.homepageAnnouncement ?? ""));
      } else {
        setError(json.error || "Failed to load global configurations.");
      }
    } catch (err: any) {
      setError(err.message || "Connection timeout with settings API.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchSettings();
  }, []);

  const handleSaveSettings = async () => {
    if (!settings) return;
    setSaving(true);
    setSuccessMsg("");
    try {
      const payload: SettingsPayload = {
        ...settings,
        homepageAnnouncement: serializeAnnouncement(announcement),
      };
      const res = await fetch("/api/admin/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (json.success) {
        setSuccessMsg("Settings updated successfully!");
        setSettings(json.data);
        setAnnouncement(parseAnnouncement(json.data.homepageAnnouncement ?? ""));
      } else {
        alert(json.error || "Failed to update configuration settings.");
      }
    } catch (err: any) {
      alert(err.message || "Timeout writing configurations to database.");
    } finally {
      setSaving(false);
    }
  };

  const handleToggleFlag = (key: keyof FeatureFlags) => {
    if (!settings) return;
    setSettings({
      ...settings,
      featureFlags: {
        ...settings.featureFlags,
        [key]: !settings.featureFlags[key],
      },
    });
  };

  const updateAnnouncement = (patch: Partial<AnnouncementConfig>) =>
    setAnnouncement((prev) => ({ ...prev, ...patch }));

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4">
        <Loader2 className="w-8 h-8 animate-spin text-indigo-500" />
        <p className="text-xs text-[#a1a1aa] font-semibold">Retrieving platform configurations...</p>
      </div>
    );
  }

  if (error || !settings) {
    return (
      <div className="rounded-2xl border border-[#27272a] bg-[#18181b]/30 p-8 max-w-md mx-auto text-center space-y-3">
        <AlertTriangle className="w-10 h-10 text-[#71717a] mx-auto" />
        <h3 className="text-sm font-bold text-[#f4f4f5]">Configuration Offline</h3>
        <p className="text-xs text-[#a1a1aa]">{error || "No database records retrieved."}</p>
      </div>
    );
  }

  return (
    <div className="space-y-8 animate-fade-in max-w-4xl">
      {/* Title */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-[#f4f4f5]" style={{ fontFamily: "var(--font-jakarta)" }}>
            Platform Settings & Feature Flags
          </h2>
          <p className="text-xs text-[#a1a1aa] mt-1">Configure global announcements, toggle feature flags, or audit API keys.</p>
        </div>
        <button
          onClick={handleSaveSettings}
          disabled={saving}
          className="flex items-center gap-1.5 px-4 py-2 bg-indigo-500 hover:bg-indigo-600 text-white text-xs font-bold rounded-xl shadow-md shadow-indigo-500/10 transition-all disabled:opacity-50 touch-auto"
        >
          {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
          {saving ? "Saving Changes..." : "Save Settings"}
        </button>
      </div>

      {successMsg && (
        <div className="flex items-center gap-2 p-3.5 rounded-xl border border-emerald-500/10 bg-emerald-500/[0.02] text-xs font-semibold text-emerald-400">
          <CheckCircle className="w-4 h-4" />
          <span>{successMsg}</span>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
        {/* Left Column: General & Key Config */}
        <div className="space-y-6">
          {/* General */}
          <div className="rounded-2xl border border-[#27272a] bg-[#18181b]/20 p-6 space-y-4">
            <h3 className="text-xs font-bold text-[#71717a] uppercase tracking-wider flex items-center gap-2">
              <Globe className="w-4 h-4 text-indigo-400" /> General Settings
            </h3>

            {/* Maintenance Mode */}
            <div className="flex items-center justify-between py-2 border-b border-[#27272a]/60">
              <div className="space-y-0.5">
                <p className="text-xs font-bold text-[#e4e4e7]">Maintenance Mode</p>
                <p className="text-[10px] text-[#71717a]">Disable public access and display holding screen.</p>
              </div>
              <button
                onClick={() => setSettings({ ...settings, maintenanceMode: !settings.maintenanceMode })}
                className="p-1 text-[#71717a] hover:text-[#f4f4f5] transition-all touch-auto"
              >
                {settings.maintenanceMode ? (
                  <ToggleRight className="w-8 h-8 text-red-400" />
                ) : (
                  <ToggleLeft className="w-8 h-8 text-[#52525b]" />
                )}
              </button>
            </div>

            {/* Homepage Announcement */}
            <div className="space-y-3 pt-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-[#e4e4e7] flex items-center gap-1.5">
                  <Megaphone className="w-3.5 h-3.5 text-indigo-400" />
                  Homepage Announcement Banner
                </label>
                {/* Active toggle */}
                <button
                  onClick={() => updateAnnouncement({ isActive: !announcement.isActive })}
                  className="p-0.5 text-[#71717a] hover:text-[#f4f4f5] transition-all touch-auto"
                  aria-label={announcement.isActive ? "Deactivate banner" : "Activate banner"}
                >
                  {announcement.isActive ? (
                    <ToggleRight className="w-7 h-7 text-indigo-400" />
                  ) : (
                    <ToggleLeft className="w-7 h-7 text-[#52525b]" />
                  )}
                </button>
              </div>

              {/* Message */}
              <textarea
                value={announcement.message}
                onChange={(e) => updateAnnouncement({ message: e.target.value })}
                placeholder="🚀 New Feature Alert! Try AI Resume Analyzer now and boost your job search!"
                rows={3}
                className="w-full bg-[#09090b]/60 border border-[#27272a] hover:border-[#3f3f46] text-xs text-[#f4f4f5] p-3 rounded-xl outline-none transition-all placeholder-[#71717a] resize-none"
              />

              {/* Link */}
              <div className="flex items-center gap-2">
                <LinkIcon className="w-3.5 h-3.5 text-[#71717a] flex-shrink-0" />
                <input
                  type="url"
                  value={announcement.link}
                  onChange={(e) => updateAnnouncement({ link: e.target.value })}
                  placeholder="https://gohyred.com/resume (optional — makes banner clickable)"
                  className="flex-1 bg-[#09090b]/60 border border-[#27272a] hover:border-[#3f3f46] text-xs text-[#f4f4f5] px-3 py-2 rounded-xl outline-none transition-all placeholder-[#71717a]"
                />
              </div>

              {/* Date range */}
              <div className="flex items-center gap-2">
                <Calendar className="w-3.5 h-3.5 text-[#71717a] flex-shrink-0" />
                <input
                  type="date"
                  value={announcement.startDate}
                  onChange={(e) => updateAnnouncement({ startDate: e.target.value })}
                  className="flex-1 bg-[#09090b]/60 border border-[#27272a] hover:border-[#3f3f46] text-xs text-[#f4f4f5] px-3 py-2 rounded-xl outline-none transition-all [color-scheme:dark]"
                  title="Start date (optional)"
                />
                <span className="text-[10px] text-[#71717a]">to</span>
                <input
                  type="date"
                  value={announcement.endDate}
                  onChange={(e) => updateAnnouncement({ endDate: e.target.value })}
                  className="flex-1 bg-[#09090b]/60 border border-[#27272a] hover:border-[#3f3f46] text-xs text-[#f4f4f5] px-3 py-2 rounded-xl outline-none transition-all [color-scheme:dark]"
                  title="End date (optional)"
                />
              </div>
              <p className="text-[9px] text-[#71717a]">
                Leave message empty to hide the banner. Date range is optional — omit to show indefinitely.
              </p>
            </div>
          </div>

          {/* AI configurations */}
          <div className="rounded-2xl border border-[#27272a] bg-[#18181b]/20 p-6 space-y-4">
            <h3 className="text-xs font-bold text-[#71717a] uppercase tracking-wider flex items-center gap-2">
              <Zap className="w-4 h-4 text-indigo-400" /> AI Configurations
            </h3>
            <div className="space-y-2">
              <label className="text-xs font-bold text-[#e4e4e7] block">Gemini API Key Override</label>
              <input
                type="text"
                value={settings.geminiKeyPlaceholder}
                onChange={(e) => setSettings({ ...settings, geminiKeyPlaceholder: e.target.value })}
                placeholder="AI parsing credentials (sk_gemini_...). E.g. sk_test..."
                className="w-full bg-[#09090b]/60 border border-[#27272a] hover:border-[#3f3f46] text-xs text-[#f4f4f5] px-3.5 py-2.5 rounded-xl outline-none transition-all placeholder-[#71717a]"
              />
              <p className="text-[9px] text-[#71717a]">
                Custom credentials stored securely. Leave blank to inherit system-default environment key.
              </p>
            </div>
          </div>

          {/* Contact Support Email */}
          <div className="rounded-2xl border border-[#27272a] bg-[#18181b]/20 p-6 space-y-4">
            <h3 className="text-xs font-bold text-[#71717a] uppercase tracking-wider flex items-center gap-2">
              <Mail className="w-4 h-4 text-indigo-400" /> Contact Email Settings
            </h3>
            <div className="space-y-2">
              <label className="text-xs font-bold text-[#e4e4e7] block">Contact Support Email</label>
              <input
                type="email"
                value={settings.contactEmail || ""}
                onChange={(e) => setSettings({ ...settings, contactEmail: e.target.value })}
                placeholder="support@gohyred.ai"
                className="w-full bg-[#09090b]/60 border border-[#27272a] hover:border-[#3f3f46] text-xs text-[#f4f4f5] px-3.5 py-2.5 rounded-xl outline-none transition-all placeholder-[#71717a]"
              />
              <p className="text-[9px] text-[#71717a]">
                All public contact form submissions will be forwarded to this support email address.
              </p>
            </div>
          </div>
        </div>

        {/* Right Column: Feature Flags & Integrations */}
        <div className="space-y-6">
          {/* Feature Flags */}
          <div className="rounded-2xl border border-[#27272a] bg-[#18181b]/20 p-6 space-y-4">
            <h3 className="text-xs font-bold text-[#71717a] uppercase tracking-wider flex items-center gap-2">
              <Shield className="w-4 h-4 text-indigo-400" /> Platform Feature Flags
            </h3>

            {/* AI match recommendations flag */}
            <div className="flex items-center justify-between py-2 border-b border-[#27272a]/60">
              <div className="space-y-0.5">
                <p className="text-xs font-bold text-[#e4e4e7]">AI Job Recommendations</p>
                <p className="text-[10px] text-[#71717a]">Perform skill matching logic on job listings.</p>
              </div>
              <button
                onClick={() => handleToggleFlag("aiRecommendations")}
                className="p-1 text-[#71717a] hover:text-[#f4f4f5] transition-all touch-auto"
              >
                {settings.featureFlags.aiRecommendations ? (
                  <ToggleRight className="w-8 h-8 text-indigo-400" />
                ) : (
                  <ToggleLeft className="w-8 h-8 text-[#52525b]" />
                )}
              </button>
            </div>

            {/* Scraper enable flag */}
            <div className="flex items-center justify-between py-2 border-b border-[#27272a]/60">
              <div className="space-y-0.5">
                <p className="text-xs font-bold text-[#e4e4e7]">Active Job Scrapers</p>
                <p className="text-[10px] text-[#71717a]">Run scheduled web crawlers to sync new openings.</p>
              </div>
              <button
                onClick={() => handleToggleFlag("scraperEnabled")}
                className="p-1 text-[#71717a] hover:text-[#f4f4f5] transition-all touch-auto"
              >
                {settings.featureFlags.scraperEnabled ? (
                  <ToggleRight className="w-8 h-8 text-indigo-400" />
                ) : (
                  <ToggleLeft className="w-8 h-8 text-[#52525b]" />
                )}
              </button>
            </div>

            {/* Resume parsing flag */}
            <div className="flex items-center justify-between py-2 border-b border-[#27272a]/60">
              <div className="space-y-0.5">
                <p className="text-xs font-bold text-[#e4e4e7]">Resume Upload & Parse</p>
                <p className="text-[10px] text-[#71717a]">Allow jobseekers to upload resumes and trigger parsing.</p>
              </div>
              <button
                onClick={() => handleToggleFlag("resumeParsing")}
                className="p-1 text-[#71717a] hover:text-[#f4f4f5] transition-all touch-auto"
              >
                {settings.featureFlags.resumeParsing ? (
                  <ToggleRight className="w-8 h-8 text-indigo-400" />
                ) : (
                  <ToggleLeft className="w-8 h-8 text-[#52525b]" />
                )}
              </button>
            </div>

            {/* Quick Questions feedback flag */}
            <div className="flex items-center justify-between py-2">
              <div className="space-y-0.5">
                <p className="text-xs font-bold text-[#e4e4e7]">Quick Questions Feedback</p>
                <p className="text-[10px] text-[#71717a]">Show the 3-question feedback card to visitors. Re-enabling starts a new campaign, resetting dismissals.</p>
              </div>
              <button
                onClick={() => handleToggleFlag("quickQuestionsFeedback")}
                className="p-1 text-[#71717a] hover:text-[#f4f4f5] transition-all touch-auto"
              >
                {settings.featureFlags.quickQuestionsFeedback ? (
                  <ToggleRight className="w-8 h-8 text-indigo-400" />
                ) : (
                  <ToggleLeft className="w-8 h-8 text-[#52525b]" />
                )}
              </button>
            </div>
          </div>

          {/* Future integrations */}
          <div className="rounded-2xl border border-[#27272a] bg-[#18181b]/20 p-6 space-y-4 opacity-75">
            <h3 className="text-xs font-bold text-[#71717a] uppercase tracking-wider flex items-center gap-2">
              <SettingsIcon className="w-4 h-4 text-indigo-400" /> Future Integrations
            </h3>
            <p className="text-xs text-[#71717a] leading-relaxed">
              Integrations like Slack webhooks, email broadcasts, and automatic database backup configurations are currently reserved for future phases.
            </p>
            <div className="p-3 border border-dashed border-[#27272a] rounded-xl text-center text-[10px] text-[#71717a] font-semibold">
              Module Locked (Phase 2/3)
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

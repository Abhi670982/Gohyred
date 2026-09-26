"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Shield, Loader2, Copy, Check } from "lucide-react";

/**
 * Client form for /admin-mfa/setup.
 *
 * Flow: POST /api/admin/mfa/setup → display secret/QR once → admin scans into
 * their authenticator → submits a code → POST /api/admin/mfa/verify confirms
 * possession → recovery codes shown exactly once → continue to dashboard.
 *
 * The secret is rendered for manual entry / QR generation only and is never
 * sent anywhere else; after enrollment it is never displayed again.
 */
export default function MfaSetupForm({
  adminName,
  restart,
}: {
  adminName: string;
  restart: boolean;
}) {
  const router = useRouter();
  const [secret, setSecret] = useState<string | null>(null);
  const [otpauthUri, setOtpauthUri] = useState<string | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);

  const startEnrollment = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/mfa/setup", { method: "POST" });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setError(data.error || "Failed to start enrollment");
        return;
      }
      setSecret(data.data.secret);
      setOtpauthUri(data.data.otpauthUri);

      // Generate the QR locally — the otpauth URI never leaves the browser.
      const QRCode = (await import("qrcode")).default;
      setQrDataUrl(await QRCode.toDataURL(data.data.otpauthUri, { margin: 1, width: 220 }));
    } catch {
      setError("Network error — please try again");
    } finally {
      setBusy(false);
    }
  };

  const confirmCode = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/mfa/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ totpCode: code }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setError(data.error || "Invalid code");
        return;
      }
      if (data.recoveryCodes?.length) {
        setRecoveryCodes(data.recoveryCodes);
      } else {
        router.push("/admin-console/dashboard");
      }
    } catch {
      setError("Network error — please try again");
    } finally {
      setBusy(false);
    }
  };

  const copy = async (value: string, tag: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(tag);
      setTimeout(() => setCopied(null), 1500);
    } catch {
      // clipboard unavailable — the value stays visible for manual entry
    }
  };

  const done = () => {
    // Best-effort revocation of the elevation on the device that just enrolled
    // is NOT desired — the admin stays signed in.  Clear displayed secrets.
    setSecret(null);
    setOtpauthUri(null);
    setQrDataUrl(null);
    router.push("/admin-console/dashboard");
  };

  return (
    <div className="min-h-screen bg-[#09090b] text-[#f4f4f5] flex items-center justify-center p-6">
      <div className="w-full max-w-md bg-[#18181b] border border-[#27272a] rounded-2xl p-8 space-y-6">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-indigo-500/10 border border-indigo-500/20">
            <Shield className="w-5 h-5 text-indigo-400" />
          </div>
          <div>
            <h1 className="text-lg font-bold">Two-Step Verification</h1>
            <p className="text-xs text-[#71717a]">
              {restart ? "Finish your pending enrollment" : "Secure your admin account"} — {adminName}
            </p>
          </div>
        </div>

        {!secret && (
          <div className="space-y-4">
            <p className="text-sm text-[#a1a1aa]">
              Add an authenticator app (Google Authenticator, Authy, 1Password) as a
              second step for admin access. You&apos;ll scan a QR code and confirm a
              6-digit code to finish.
            </p>
            <button
              onClick={startEnrollment}
              disabled={busy}
              className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-sm font-semibold transition-colors"
            >
              {busy ? <Loader2 className="w-4 h-4 animate-spin inline mr-2" /> : null}
              {restart ? "Restart enrollment" : "Begin setup"}
            </button>
          </div>
        )}

        {secret && !recoveryCodes && (
          <div className="space-y-5">
            <ol className="text-xs text-[#a1a1aa] space-y-1 list-decimal list-inside">
              <li>Scan the QR code with your authenticator app</li>
              <li>Enter the 6-digit code it shows to confirm</li>
            </ol>

            {qrDataUrl ? (
              <div className="flex justify-center">
                {/* Local QR of the otpauth URI — data URL never leaves the browser */}
                <img src={qrDataUrl} alt="Authenticator QR code" className="rounded-lg bg-white p-2" />
              </div>
            ) : (
              <div className="h-[236px] flex items-center justify-center text-xs text-[#71717a]">
                Generating QR…
              </div>
            )}

            <div className="space-y-1.5">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-[#71717a]">
                Can&apos;t scan? Enter this key manually
              </p>
              <div className="flex items-center gap-2 bg-[#09090b] border border-[#27272a] rounded-lg px-3 py-2">
                <code className="flex-1 text-[11px] font-mono break-all text-[#a1a1aa]">{secret}</code>
                <button onClick={() => copy(secret, "secret")} className="p-1 text-[#71717a] hover:text-[#f4f4f5]" title="Copy key">
                  {copied === "secret" ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>

            <input
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="123456"
              className="w-full bg-[#09090b] border border-[#27272a] rounded-xl px-4 py-2.5 text-center text-lg tracking-[0.4em] font-mono outline-none focus:border-indigo-500"
            />
            {error && <p className="text-xs text-red-400">{error}</p>}
            <button
              onClick={confirmCode}
              disabled={busy || code.length !== 6}
              className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-sm font-semibold transition-colors"
            >
              {busy ? <Loader2 className="w-4 h-4 animate-spin inline mr-2" /> : null}
              Confirm &amp; enable
            </button>
          </div>
        )}

        {recoveryCodes && (
          <div className="space-y-4">
            <p className="text-sm font-semibold text-emerald-400">Two-step verification is now active.</p>
            <p className="text-xs text-[#a1a1aa]">
              Save these single-use recovery codes somewhere safe. They are shown{" "}
              <span className="font-semibold text-[#f4f4f5]">only once</span> — each replaces a lost
              authenticator and works one time.
            </p>
            <div className="grid grid-cols-2 gap-2">
              {recoveryCodes.map((rc) => (
                <code key={rc} className="bg-[#09090b] border border-[#27272a] rounded-lg px-2.5 py-1.5 text-[11px] font-mono text-[#e4e4e7] text-center">
                  {rc}
                </code>
              ))}
            </div>
            <button
              onClick={() => copy(recoveryCodes.join("\n"), "codes")}
              className="w-full py-2 rounded-xl border border-[#27272a] hover:border-[#3f3f46] text-xs font-semibold text-[#a1a1aa] hover:text-[#f4f4f5] transition-colors"
            >
              {copied === "codes" ? "Copied!" : "Copy all codes"}
            </button>
            <button
              onClick={done}
              className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-sm font-semibold transition-colors"
            >
              Continue to dashboard
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

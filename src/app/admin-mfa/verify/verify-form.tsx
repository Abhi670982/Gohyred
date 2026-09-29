"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Shield, Loader2 } from "lucide-react";

/**
 * Second-factor form for /admin-mfa/verify.
 * Accepts a 6-digit authenticator code or a single-use recovery code.
 * Rate limiting and validation are enforced server-side; this form only
 * collects input and surfaces the server's verdict.
 */
export default function MfaVerifyForm({ adminName }: { adminName: string }) {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [useRecovery, setUseRecovery] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/mfa/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          useRecovery ? { recoveryCode: code } : { totpCode: code }
        ),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        if (data.code === "NOT_ENROLLED") {
          router.replace("/admin-mfa/setup");
          return;
        }
        // A 503 is a SERVER misconfiguration (missing/wrong
        // ADMIN_MFA_ENCRYPTION_KEY, or the MFA migration is not applied to the
        // deployed database). It is NOT a wrong code — saying so would send
        // the admin to re-type a perfectly valid Authenticator code forever.
        // Keyed on the status code as well as the discriminator so a 503 can
        // never fall through and be mislabelled as a bad code.
        if (res.status === 503 || data.code === "MFA_CONFIG_ERROR") {
          setError(
            "Two-step verification is not configured on this server. Your code may be correct — contact the site administrator."
          );
          return;
        }
        setError(
          res.status === 429
            ? `Too many attempts. Retry in ${data.retryAfter ?? 60}s.`
            : data.error || "Invalid code"
        );
        return;
      }
      router.push("/admin-console/dashboard");
      router.refresh();
    } catch {
      setError("Network error — please try again");
    } finally {
      setBusy(false);
    }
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
              {useRecovery
                ? "Enter a single-use recovery code"
                : `Enter the 6-digit code for ${adminName}`}
            </p>
          </div>
        </div>

        <input
          value={code}
          onChange={(e) =>
            setCode(
              useRecovery
                ? e.target.value.toUpperCase().slice(0, 10)
                : e.target.value.replace(/\D/g, "").slice(0, 6)
            )
          }
          onKeyDown={(e) => {
            if (e.key === "Enter" && code.length >= 6 && !busy) submit();
          }}
          inputMode={useRecovery ? "text" : "numeric"}
          autoComplete={useRecovery ? "off" : "one-time-code"}
          placeholder={useRecovery ? "XXXXXXXXXX" : "123456"}
          className="w-full bg-[#09090b] border border-[#27272a] rounded-xl px-4 py-2.5 text-center text-lg tracking-[0.3em] font-mono outline-none focus:border-indigo-500"
          autoFocus
        />

        {error && <p className="text-xs text-red-400 text-center">{error}</p>}

        <button
          onClick={submit}
          disabled={busy || code.length < 6}
          className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-sm font-semibold transition-colors"
        >
          {busy ? <Loader2 className="w-4 h-4 animate-spin inline mr-2" /> : null}
          Verify
        </button>

        <button
          onClick={() => {
            setUseRecovery(!useRecovery);
            setCode("");
            setError(null);
          }}
          className="w-full text-xs text-[#71717a] hover:text-[#a1a1aa] transition-colors"
        >
          {useRecovery
            ? "Use authenticator code instead"
            : "Lost your device? Use a recovery code"}
        </button>
      </div>
    </div>
  );
}

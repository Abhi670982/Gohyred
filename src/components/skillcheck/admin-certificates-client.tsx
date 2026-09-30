"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Eye, Loader2, Upload } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

interface CertRow {
  id: string;
  certificate_number: string;
  candidate_name: string;
  skill_name: string;
  percentage: number;
  level: string;
  issued_at: string;
  status: string;
  email_status: string;
  template_version: string;
}

interface TemplateRow {
  id: string;
  version: string;
  is_active: boolean;
  uploaded_at: string;
  file_name: string | null;
  preview_url: string | null;
}

export function AdminCertificatesClient({
  certificates,
  templates,
}: {
  certificates: CertRow[];
  templates: TemplateRow[];
}) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [preview, setPreview] = useState<TemplateRow | null>(null);

  async function upload(file: File) {
    setUploading(true);
    setError(null);
    setWarning(null);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch("/api/admin/skillcheck/certificates", {
        method: "POST",
        body: form,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Upload failed");
        return;
      }
      if (data.warning) setWarning(data.warning);
      router.refresh();
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function activate(version: string) {
    await fetch("/api/admin/skillcheck/certificates", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ version }),
    });
    router.refresh();
  }

  const active = templates.find((t) => t.is_active);

  return (
    <div className="space-y-6">
      {/* Universal template */}
      <Card className="border">
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Certificate Template</CardTitle>
          <p className="text-sm font-normal text-muted-foreground">
            One reusable master template. Dynamic fields — candidate, skill, score, level,
            date, ID, verification URL and QR — are applied automatically. Issued
            certificates keep the template version they were created with.
          </p>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex h-20 w-32 items-center justify-center overflow-hidden rounded-lg border bg-muted/40 text-xs text-muted-foreground">
              {active?.preview_url ? (
                <img src={active.preview_url} alt="Active template" className="h-full w-full object-cover" />
              ) : (
                "Built-in v1"
              )}
            </div>
            <div className="min-w-0">
            <p className="text-sm font-medium">
              {active
                ? `Active Universal Certificate Template${active.version ? ` — ${active.version}` : ""}`
                : "Built-in universal design (v1)"}
            </p>
              <p className="text-xs text-muted-foreground">
                {active
                  ? `Uploaded ${new Date(active.uploaded_at).toLocaleDateString("en-IN", { dateStyle: "medium" })}`
                  : "No custom template uploaded — the built-in Gohyred layout is used."}
              </p>
            </div>
            <div className="ml-auto flex gap-2">
              {active?.preview_url && (
                <Button size="sm" variant="outline" onClick={() => setPreview(active)}>
                  <Eye className="mr-1.5 h-3.5 w-3.5" /> Preview
                </Button>
              )}
              <Button
                size="sm"
                onClick={() => fileRef.current?.click()}
                disabled={uploading}
              >
                {uploading ? (
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Upload className="mr-1.5 h-3.5 w-3.5" />
                )}
                Upload new version
              </Button>
              <input
                ref={fileRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                aria-label="Upload certificate template"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) upload(f);
                }}
              />
            </div>
          </div>
          {error && <p className="text-sm text-destructive">{error}</p>}
          {warning && (
            <p className="rounded-lg bg-amber-500/10 p-3 text-sm leading-relaxed text-amber-700 dark:text-amber-400">
              {warning}
            </p>
          )}

          {templates.length > 0 && (
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Versions
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                {templates.map((t) => (
                  <span
                    key={t.id}
                    className={cn(
                      "inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs",
                      t.is_active ? "border-primary/40 bg-primary/10 text-primary" : "text-muted-foreground"
                    )}
                  >
                    {t.version}
                    {t.is_active ? (
                      <Check className="h-3 w-3" aria-label="Active" />
                    ) : (
                      <button
                        type="button"
                        onClick={() => activate(t.version)}
                        className="underline underline-offset-2 hover:text-foreground"
                      >
                        Set active
                      </button>
                    )}
                  </span>
                ))}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Issued certificates */}
      <Card className="border">
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Issued Certificates</CardTitle>
        </CardHeader>
        <CardContent>
          {certificates.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              No certificates have been issued yet. Certificates appear here
              automatically after candidates pass certificate-enabled tests.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground">
                    <th className="px-3 py-2.5 font-medium">Number</th>
                    <th className="px-3 py-2.5 font-medium">Candidate</th>
                    <th className="px-3 py-2.5 font-medium">Skill</th>
                    <th className="px-3 py-2.5 font-medium">Score</th>
                    <th className="px-3 py-2.5 font-medium">Issued</th>
                    <th className="px-3 py-2.5 font-medium">Email</th>
                    <th className="px-3 py-2.5 font-medium">Template</th>
                  </tr>
                </thead>
                <tbody>
                  {certificates.map((c) => (
                    <tr key={c.id} className="border-b last:border-0">
                      <td className="px-3 py-2.5 font-medium">{c.certificate_number}</td>
                      <td className="px-3 py-2.5">{c.candidate_name}</td>
                      <td className="px-3 py-2.5">{c.skill_name}</td>
                      <td className="px-3 py-2.5 tabular-nums">
                        {Math.round(Number(c.percentage))}% · {c.level}
                      </td>
                      <td className="px-3 py-2.5 text-xs text-muted-foreground">
                        {new Date(c.issued_at).toLocaleDateString("en-IN", { dateStyle: "medium" })}
                      </td>
                      <td className="px-3 py-2.5">
                        <Badge
                          variant="outline"
                          className={cn(
                            "border-transparent text-xs",
                            c.email_status === "sent"
                              ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                              : c.email_status === "failed"
                                ? "bg-destructive/10 text-destructive"
                                : "bg-muted text-muted-foreground"
                          )}
                        >
                          {c.email_status}
                        </Badge>
                      </td>
                      <td className="px-3 py-2.5 text-xs">{c.template_version}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Preview dialog */}
      {preview && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Template preview"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onClick={() => setPreview(null)}
        >
                    <img
            src={preview.preview_url ?? ""}
            alt={`Template ${preview.version}`}
            className="max-h-[85vh] max-w-full rounded-lg border bg-white shadow-xl"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
}

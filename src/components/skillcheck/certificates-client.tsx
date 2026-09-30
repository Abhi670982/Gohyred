"use client";

import Link from "next/link";
import { useState } from "react";
import { Award, Download, ExternalLink, FileX2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

interface CertRow {
  id: string;
  certificate_number: string;
  percentage: number;
  level: string;
  issued_at: string;
  status: "active" | "revoked";
  skill: { name: string; slug: string } | null;
}

export function CertificatesClient({
  certificates,
  error,
}: {
  certificates: CertRow[];
  error: boolean;
}) {
  const [downloading, setDownloading] = useState<string | null>(null);

  async function download(id: string) {
    setDownloading(id);
    try {
      // Navigate to signed-URL redirect.
      window.location.href = `/api/skillcheck/certificates/${id}/download`;
    } finally {
      setTimeout(() => setDownloading(null), 1500);
    }
  }

  return (
    <div className="mx-auto w-full max-w-4xl px-4 sm:px-6 py-8">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">My Certificates</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Certificates you have earned from passed SkillChecks. Each has a public
          verification link anyone can check.
        </p>
      </header>

      {error ? (
        <Card className="mt-6 border">
          <CardContent className="p-8 text-center text-sm text-muted-foreground">
            Certificates are temporarily unavailable. Please try again shortly.
          </CardContent>
        </Card>
      ) : certificates.length === 0 ? (
        <Card className="mt-6 border">
          <CardContent className="p-12 text-center">
            <FileX2 className="mx-auto h-8 w-8 text-muted-foreground/50" />
            <p className="mt-3 text-sm font-medium">
              You haven&apos;t earned a certificate yet.
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              Pass any SkillCheck to receive your first verified certificate.
            </p>
            <Button className="mt-5" asChild>
              <Link href="/skillcheck/tests">Browse SkillChecks</Link>
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="mt-6 space-y-3">
          {certificates.map((c) => (
            <Card key={c.id} className="border">
              <CardContent className="flex flex-wrap items-center gap-4 p-5">
                <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <Award className="h-5 w-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold">
                    {c.skill?.name ?? "SkillCheck"} — {Math.round(Number(c.percentage))}%
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {c.certificate_number} · {c.level} · Issued{" "}
                    {new Date(c.issued_at).toLocaleDateString("en-IN", {
                      day: "numeric",
                      month: "short",
                      year: "numeric",
                    })}
                  </p>
                </div>
                {c.status === "active" ? (
                  <Badge variant="outline" className="border-transparent bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                    Verified
                  </Badge>
                ) : (
                  <Badge variant="secondary">Revoked</Badge>
                )}
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => download(c.id)}
                    disabled={downloading === c.id}
                  >
                    <Download className="mr-1.5 h-3.5 w-3.5" /> PDF
                  </Button>
                  <Button size="sm" variant="outline" asChild>
                    <Link href={`/skillcheck/certificates/${c.id}`}>
                      <ExternalLink className="mr-1.5 h-3.5 w-3.5" /> View
                    </Link>
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

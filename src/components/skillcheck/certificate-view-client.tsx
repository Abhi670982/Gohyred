"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Download, Share2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  FIELD_ANCHORS,
  TEMPLATE_CANVAS,
  fitFontSize,
  fontFamilyFor,
  isTrustedCandidateName,
  certificateVerificationUrl,
  type FieldAnchor,
} from "@/lib/skillcheck/certificate-fields";

interface Cert {
  id: string;
  certificate_number: string;
  verification_token: string;
  percentage: number;
  level: string;
  issued_at: string;
  status: "active" | "revoked";
  skill: { name: string } | null;
  candidate_name?: string;
  test_title?: string;
}

/**
 * Same field map + same fit model as the PDF. Font size is expressed in
 * container-query width units (cqw) so the preview scales EXACTLY like the
 * PDF page does — 1cqw = 1% of canvas width at every screen size.
 */
function Field({
  text,
  anchor,
  canvasW,
  canvasH,
}: {
  text: string;
  anchor: FieldAnchor;
  canvasW: number;
  canvasH: number;
}) {
  const sizeCqw = +((fitFontSize(text, anchor) / canvasW) * 100).toFixed(3);
  const style: React.CSSProperties =
    anchor.align === "center"
      ? {
          left: `${((anchor.x - anchor.width / 2) / canvasW) * 100}%`,
          width: `${(anchor.width / canvasW) * 100}%`,
          top: `${(anchor.y / canvasH) * 100}%`,
          transform: "translateY(-50%)",
          textAlign: "center",
        }
      : {
          left: `${(anchor.x / canvasW) * 100}%`,
          width: `${(anchor.width / canvasW) * 100}%`,
          top: `${(anchor.y / canvasH) * 100}%`,
          transform: "translateY(-50%)",
          textAlign: "left",
        };
  return (
    <div
      style={{
        ...style,
        position: "absolute",
        fontFamily: fontFamilyFor(anchor),
        fontSize: `${sizeCqw}cqw`,
        fontWeight: anchor.weight,
        color: anchor.color,
        lineHeight: 1.15,
        whiteSpace: anchor === FIELD_ANCHORS.verificationUrl ? "normal" : "nowrap",
        overflowWrap: "anywhere",
      }}
    >
      {text}
    </div>
  );
}

export function CertificateViewClient({
  certificate,
  previewUrl,
}: {
  certificate: Cert;
  previewUrl: string | null;
}) {
  const [qr, setQr] = useState("");
  // Canonical URL from the shared field-map helper — same as the PDF uses
  // (certificate-number based; never localhost-derived).
  const verifyUrl = certificateVerificationUrl(certificate.certificate_number);
  // §11: never silently show a placeholder identity in the preview.
  const candidateName = isTrustedCandidateName(certificate.candidate_name)
    ? (certificate.candidate_name as string)
    : null;

  useEffect(() => {
    fetch(`/api/skillcheck/qr?url=${encodeURIComponent(verifyUrl)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d?.dataUrl && setQr(d.dataUrl))
      .catch(() => {});
  }, [verifyUrl]);

  async function share() {
    const text = `I earned a ${certificate.skill?.name ?? "SkillCheck"} certificate (${Math.round(Number(certificate.percentage))}%) on Gohyred.`;
    if (navigator.share) {
      try {
        await navigator.share({ title: "Gohyred SkillCheck Certificate", text, url: verifyUrl });
        return;
      } catch {
        /* fall through */
      }
    }
    await navigator.clipboard.writeText(`${text} ${verifyUrl}`).catch(() => {});
  }

  const issued = new Date(certificate.issued_at).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  const W = TEMPLATE_CANVAS.width;
  const H = TEMPLATE_CANVAS.height;
  const a = FIELD_ANCHORS;
  const skillLabel =
    certificate.test_title ?? `${certificate.skill?.name ?? "SkillCheck"} SkillCheck`;

  return (
    <div className="mx-auto w-full max-w-4xl px-4 sm:px-6 py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">
            {certificate.skill?.name ?? "SkillCheck"} Certificate
          </h1>
          <p className="mt-0.5 text-sm text-muted-foreground">{certificate.certificate_number}</p>
        </div>
        {certificate.status === "active" ? (
          <Badge variant="outline" className="border-transparent bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
            Verified
          </Badge>
        ) : (
          <Badge variant="secondary">Revoked</Badge>
        )}
      </div>

      {/*
        ONE certificate canvas (template ratio). Background + dynamic fields
        share the same coordinate system; the whole canvas scales uniformly.
      */}
      <Card className="mt-5 overflow-hidden border p-0">
        <CardContent className="p-0">
          <div
            className="relative w-full"
            style={{
              aspectRatio: `${W} / ${H}`,
              background: "#FDFDFB",
              containerType: "inline-size",
            }}
          >
            {previewUrl ? (
                            <img
                src={previewUrl}
                alt="Certificate"
                className="absolute inset-0 h-full w-full"
                style={{ objectFit: "contain" }}
              />
            ) : (
              <div className="absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">
                Built-in certificate layout (no master template uploaded)
              </div>
            )}

            {previewUrl && (
              <>
                {candidateName ? (
                  <Field text={candidateName} anchor={a.candidateName} canvasW={W} canvasH={H} />
                ) : (
                  <div
                    className="absolute inset-0 flex items-center justify-center bg-black/60 text-sm font-medium text-white"
                    style={{ zIndex: 5 }}
                  >
                    Candidate name could not be verified — contact support.
                  </div>
                )}
                <Field text={skillLabel} anchor={a.skillName} canvasW={W} canvasH={H} />
                <Field text={`${Math.round(Number(certificate.percentage))}%`} anchor={a.score} canvasW={W} canvasH={H} />
                <Field text={certificate.level} anchor={a.level} canvasW={W} canvasH={H} />
                <Field text={issued} anchor={a.assessmentDate} canvasW={W} canvasH={H} />
                <Field text={certificate.certificate_number} anchor={a.certificateId} canvasW={W} canvasH={H} />
                <Field text={verifyUrl} anchor={a.verificationUrl} canvasW={W} canvasH={H} />
                <Field text={verifyUrl} anchor={a.footerVerificationUrl} canvasW={W} canvasH={H} />
                {qr && (
                                    <img
                    src={qr}
                    alt="Scan to verify"
                    className="absolute"
                    style={{
                      left: `${(a.qrCode.x / W) * 100}%`,
                      top: `${(a.qrCode.y / H) * 100}%`,
                      width: `${(a.qrCode.size / W) * 100}%`,
                    }}
                  />
                )}
              </>
            )}
          </div>
        </CardContent>
      </Card>

      <div className="mt-4 flex flex-wrap gap-2">
        <Button asChild>
          <a href={`/api/skillcheck/certificates/${certificate.id}/download`}>
            <Download className="mr-2 h-4 w-4" /> Download PDF
          </a>
        </Button>
        <Button variant="outline" onClick={share}>
          <Share2 className="mr-2 h-4 w-4" /> Share
        </Button>
        <Button variant="outline" asChild>
          <Link href="/skillcheck/certificates">All certificates</Link>
        </Button>
      </div>
    </div>
  );
}

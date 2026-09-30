/**
 * certificate-pdf.ts — SERVER ONLY. Universal Gohyred SkillCheck certificate.
 *
 * RENDERING MODEL (fixed after the coordinate-mismatch bug):
 *  - The uploaded master template's intrinsic pixel canvas (1491 × 1055) IS the
 *    page. The background image covers it 1:1 — never stretched.
 *  - Dynamic fields are positioned from ONE authoritative map
 *    (certificate-fields.ts FIELD_ANCHORS), measured from that exact artwork.
 *  - The whole canvas is scaled uniformly once, at the end, to A4 landscape.
 *  - If NO template exists, a clean built-in fallback layout is used.
 *
 * The browser preview (/skillcheck/certificates/[id]) positions fields from the
 * same map via percentage conversion — preview and PDF cannot drift.
 */

import { promises as fs } from "fs";
import path from "path";
import { getGovServiceClient, GOV_CERT_BUCKET } from "@/lib/gov-supabase";
import {
  FIELD_ANCHORS,
  TEMPLATE_CANVAS,
  PDF_HEIGHT_MM,
  fitFontSize,
  fontFamilyFor,
  certificateDate,
  certificateVerificationUrl,
  verificationUrlFor,
  validateCertificateData,
  type FieldAnchor,
} from "./certificate-fields";

export interface CertificatePdfData {
  certificateNumber: string;
  verificationToken: string;
  candidateName: string;
  skillName: string;
  testTitle: string;
  percentage: number;
  level: string;
  issuedAt: string;
  templateVersion: string;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/* ── Assets (local/base64 only — no external requests) ────────────────────── */

async function loadTemplateDataUrl(version: string): Promise<{ url: string; width: number; height: number } | null> {
  try {
    const sb = getGovServiceClient();
    const folder = `certificates/templates/${version}`;
    const { data: files } = await sb.storage.from(GOV_CERT_BUCKET).list(folder, { limit: 10 });
    const file =
      (files ?? []).find((f) => f.name.startsWith("master.") || f.name.startsWith("template.")) ?? null;
    if (!file) return null;
    const { data } = await sb.storage.from(GOV_CERT_BUCKET).download(`${folder}/${file.name}`);
    if (!data) return null;
    const buf = Buffer.from(await data.arrayBuffer());
    // Sniff intrinsic dimensions (PNG/JPEG) — the canvas of record.
    let w = 0;
    let h = 0;
    if (buf[0] === 0x89 && buf[1] === 0x50) {
      w = buf.readUInt32BE(16);
      h = buf.readUInt32BE(20);
    } else if (buf[0] === 0xff && buf[1] === 0xd8) {
      let off = 2;
      while (off + 9 < buf.length) {
        if (buf[off] !== 0xff) break;
        const m = buf[off + 1];
        const len = buf.readUInt16BE(off + 2);
        if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
          h = buf.readUInt16BE(off + 5);
          w = buf.readUInt16BE(off + 7);
          break;
        }
        off += 2 + len;
      }
    }
    if (!w || !h) return null;
    const mime = file.name.endsWith(".png")
      ? "image/png"
      : file.name.endsWith(".webp")
        ? "image/webp"
        : "image/jpeg";
    return { url: `data:${mime};base64,${buf.toString("base64")}`, width: w, height: h };
  } catch {
    return null;
  }
}

async function loadLogoDataUrl(): Promise<string | null> {
  for (const file of ["gohyred-icon.png", "logo.png"]) {
    try {
      const buf = await fs.readFile(path.join(process.cwd(), "public", file));
      return `data:image/png;base64,${buf.toString("base64")}`;
    } catch {
      /* next */
    }
  }
  return null;
}

async function qrDataUrl(url: string): Promise<string> {
  try {
    const mod = await import("qrcode");
    const QR = (mod as any).default ?? mod;
    return await QR.toDataURL(url, {
      margin: 0,
      width: 480,
      errorCorrectionLevel: "M",
      color: { dark: "#13233F", light: "#FFFFFF" },
    });
  } catch {
    return "";
  }
}

/* ── Field rendering helpers (shared semantics with the preview) ──────────── */

/** CSS px width of the PDF page at 96dpi (A4 landscape, 297mm). */
export const PAGE_PX = 1122.52;

/**
 * Convert a canvas-space font size to page-space px. Field sizes in the map
 * are calibrated to the TEMPLATE canvas (1491px); the PDF page renders that
 * canvas uniformly scaled, so fonts must scale by the same factor.
 */
function fontPxFor(canvasSize: number, canvasW: number): number {
  return +((canvasSize / canvasW) * PAGE_PX).toFixed(2);
}

function fieldDiv(
  id: string,
  text: string,
  a: FieldAnchor,
  canvasW: number,
  canvasH: number
): string {
  const size = fontPxFor(fitFontSize(text, a), canvasW);
  const x =
    a.align === "center"
      ? `left:${((a.x - a.width / 2) / canvasW) * 100}%;width:${(a.width / canvasW) * 100}%;text-align:center;`
      : `left:${(a.x / canvasW) * 100}%;width:${(a.width / canvasW) * 100}%;text-align:left;`;
  return `<div class="df df-${id}" style="${x}top:${(a.y / canvasH) * 100}%;transform:translateY(-50%);font-family:${fontFamilyFor(a)};font-size:${size}px;font-weight:${a.weight};color:${a.color};line-height:1.15;">${escapeHtml(text)}</div>`;
}

function qrDiv(url: string, canvasW: number, canvasH: number): string {
  const q = FIELD_ANCHORS.qrCode;
  return `<img class="df df-qr" src="${url}" alt="Scan to verify" style="left:${(q.x / canvasW) * 100}%;top:${(q.y / canvasH) * 100}%;width:${(q.size / canvasW) * 100}%;" />`;
}

/* ── Built-in fallback (no template uploaded) ─────────────────────────────── */

function builtInHtml(d: CertificatePdfData, logo: string | null, qr: string): string {
  const c = { bg: "#FDFDFB", navy: "#13233F", navySoft: "#3D4C66", blue: "#1D4ED8", blueSoft: "#C7D7F5", gold: "#C9A227", goldDeep: "#A67C00", muted: "#6B7280" };
  const url = certificateVerificationUrl(d.certificateNumber);
  const dateStr = certificateDate(d.issuedAt);
  const a = FIELD_ANCHORS;
  const W = TEMPLATE_CANVAS.width;
  const H = TEMPLATE_CANVAS.height;
  const pct = (v: number, total: number) => `${(v / total) * 100}%`;

  const field = (text: string, anchor: FieldAnchor, key: string) => {
    const size = fontPxFor(fitFontSize(text, anchor), W);
    const x =
      anchor.align === "center"
        ? `left:${pct(anchor.x - anchor.width / 2, W)};width:${pct(anchor.width, W)};text-align:center;`
        : `left:${pct(anchor.x, W)};width:${pct(anchor.width, W)};text-align:left;`;
    return `<div class="df df-${key}" style="${x}top:${pct(anchor.y, H)};transform:translateY(-50%);font-family:${fontFamilyFor(anchor)};font-size:${size}px;font-weight:${anchor.weight};color:${anchor.color};line-height:1.15;">${escapeHtml(text)}</div>`;
  };

  const seal = `
  <svg viewBox="0 0 100 100" style="position:absolute;left:${pct(1170, W)};top:${pct(755, H)};width:${pct(150, W)};" aria-hidden="true">
    <defs><linearGradient id="gg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#E7C55F"/><stop offset="0.5" stop-color="${c.gold}"/><stop offset="1" stop-color="${c.goldDeep}"/>
    </linearGradient></defs>
    <circle cx="50" cy="50" r="46" fill="url(#gg)"/>
    <circle cx="50" cy="50" r="39" fill="none" stroke="#7A5B08" stroke-width="1" stroke-dasharray="2.6 3.2"/>
    <circle cx="50" cy="50" r="30" fill="#FFFDF5" stroke="${c.goldDeep}" stroke-width="1"/>
    <path d="M50 30 l5.2 10.6 11.7 1.7 -8.5 8.3 2 11.6 -10.4 -5.5 -10.4 5.5 2 -11.6 -8.5 -8.3 11.7 -1.7 z" fill="${c.gold}" stroke="${c.goldDeep}" stroke-width="0.8"/>
    <text x="50" y="72" text-anchor="middle" font-family="Arial" font-size="7.4" font-weight="bold" fill="#7A5B08" letter-spacing="1.4">CERTIFIED</text>
  </svg>`;

  return `<!doctype html>
<html><head><meta charset="utf-8" /><style>
  @page { size: 297mm ${PDF_HEIGHT_MM}mm; margin: 0; }
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html, body { width: 297mm; height: ${PDF_HEIGHT_MM}mm; overflow: hidden; }
  body { background: ${c.bg}; color: ${c.navy}; font-family: Arial, Helvetica, sans-serif;
         -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .stage { position: relative; width: 100%; height: 100%; }
  .df { position: absolute; white-space: nowrap; }
  .df-url, .df-skill { white-space: normal; overflow-wrap: anywhere; }
  .frame { position: absolute; inset: 4.2%; border: 0.5mm solid ${c.navy}; border-radius: 1.5mm; }
  .frame-inner { position: absolute; inset: 5.2%; border: 0.16mm solid ${c.blue}; border-radius: 1mm; }
  .panel {
    position: absolute; left: ${pct(a.certificateId.x - 40, W)}; top: ${pct(630, H)};
    width: ${pct(1160 - a.certificateId.x + 80, W)}; height: ${pct(135, H)};
    background: #FFFFFF; border: 0.22mm solid ${c.blueSoft}; border-radius: 2mm;
    box-shadow: 0 0.6mm 2mm rgba(19,35,63,0.06);
  }
  .brand { position: absolute; left: 50%; top: ${pct(68, H)}; transform: translate(-50%, -50%);
    display: flex; align-items: center; gap: 3mm; }
  .brand img { height: 34px; width: auto; }
  .brand-name { font-size: 15pt; font-weight: bold; letter-spacing: 0.22em; }
  .brand-sub { font-size: 8.5pt; letter-spacing: 0.34em; color: ${c.blue}; font-weight: 600; }
  .title { position: absolute; left: 0; right: 0; top: ${pct(200, H)}; transform: translateY(-50%);
    text-align: center; font-family: Georgia, 'Times New Roman', serif; font-weight: 700;
    font-size: 34px; color: ${c.navy}; }
  .presented { position: absolute; left: 0; right: 0; top: ${pct(361, H)}; transform: translateY(-50%);
    text-align: center; font-size: 10px; letter-spacing: 0.34em; color: ${c.navySoft}; font-weight: 600; }
  .completing { position: absolute; left: 0; right: 0; top: ${pct(492, H)}; transform: translateY(-50%);
    text-align: center; font-size: 13px; color: ${c.muted}; }
  .proficiency { position: absolute; left: 0; right: 0; top: ${pct(594, H)}; transform: translateY(-50%);
    text-align: center; font-size: 12px; color: ${c.navySoft}; }
  .plabel { position: absolute; transform: translate(-50%, -50%); font-size: 9px;
    letter-spacing: 0.26em; color: ${c.muted}; font-weight: 700; }
  .idlabel { position: absolute; font-size: 9px; letter-spacing: 0.24em; color: ${c.muted}; font-weight: 700; }
  .scantoverify { position: absolute; left: ${pct(a.qrCode.x, W)}; width: ${pct(a.qrCode.size, W)};
    top: ${pct(880, H)}; text-align: center; font-size: 8px; letter-spacing: 0.3em;
    color: ${c.muted}; font-weight: 700; }
  .sig { position: absolute; right: ${pct(120, W)}; top: ${pct(800, H)}; text-align: center; width: 160px; }
  .sig-script { font-family: 'Segoe Script','Brush Script MT',cursive; font-size: 20px; }
  .sig-rule { width: 90%; height: 1px; background: ${c.navy}; opacity: .5; margin: 2px auto; }
  .sig-name { font-size: 11px; font-weight: bold; }
  .sig-role { font-size: 9.5px; color: ${c.muted}; }
  .footer { position: absolute; left: 0; right: 0; top: ${pct(950, H)}; transform: translateY(-50%);
    text-align: center; }
  .tagline { font-size: 11px; font-weight: 600; color: ${c.navySoft}; }
  .verify { margin-top: 2px; font-size: 8.5px; color: ${c.muted}; }
</style></head>
<body><div class="stage">
  <div class="frame"></div><div class="frame-inner"></div>
  ${logo ? `<div class="brand"><img src="${logo}" alt="" /><div style="text-align:left;line-height:1.1;"><span class="brand-name">GOHYRED</span><br/><span class="brand-sub">SkillCheck</span></div></div>` : ""}
  <div class="title">CERTIFICATE OF<br/>SKILL VERIFICATION</div>
  <div class="presented">THIS CERTIFICATE IS PROUDLY PRESENTED TO</div>
  ${field(d.candidateName, { ...a.candidateName, y: 426 }, "candidate")}
  <div class="completing">for successfully completing the</div>
  ${field(`${d.testTitle || d.skillName}`, { ...a.skillName, y: 543 }, "skill")}
  <div class="proficiency">and demonstrating proficiency in the assessed skill.</div>
  <div class="panel"></div>
  <span class="plabel" style="left:${pct(401, W)};top:${pct(658, H)};">SCORE</span>
  <span class="plabel" style="left:${pct(723, W)};top:${pct(658, H)};">LEVEL</span>
  <span class="plabel" style="left:${pct(1050, W)};top:${pct(658, H)};">ASSESSMENT DATE</span>
  ${field(`${Math.round(d.percentage)}%`, { ...a.score, y: 714 }, "score")}
  ${field(d.level, { ...a.level, y: 714 }, "level")}
  ${field(dateStr, { ...a.assessmentDate, y: 714 }, "date")}
  <span class="idlabel" style="left:${pct(189, W)};top:${pct(795, H)};">CERTIFICATE ID</span>
  ${field(d.certificateNumber, { ...a.certificateId, y: 822 }, "certid")}
  <span class="idlabel" style="left:${pct(189, W)};top:${pct(847, H)};">VERIFICATION URL</span>
  ${field(url, { ...a.verificationUrl, y: 874 }, "url")}
  ${qrDiv(qr, W, TEMPLATE_CANVAS.height)}
  <div class="scantoverify">SCAN TO VERIFY</div>
  <div class="sig"><div class="sig-script">Abhishek</div><div class="sig-rule"></div>
    <div class="sig-name">Abhishek</div><div class="sig-role">Co-Founder, Gohyred</div></div>
  ${seal}
  <div class="footer"><div class="tagline">Test. Prove. Get Certified. Get Hired. 🚀</div>
    <div class="verify">Verify this certificate at:</div>
    ${field(url, { ...a.footerVerificationUrl }, "footerurl")}</div>
</div></body></html>`;
}

/* ── Overlay (uploaded master template) ───────────────────────────────────── */

function overlayHtml(
  d: CertificatePdfData,
  template: { url: string; width: number; height: number },
  qr: string
): string {
  const a = FIELD_ANCHORS;
  const W = template.width;
  const H = template.height;
  const url = certificateVerificationUrl(d.certificateNumber);
  const dateStr = certificateDate(d.issuedAt);
  const skillLabel = d.testTitle || `${d.skillName} SkillCheck`;

  // §11/§12: refuse to render placeholder identity or invalid data.
  validateCertificateData({
    candidateName: d.candidateName,
    skillName: d.skillName,
    testTitle: skillLabel,
    percentage: d.percentage,
    level: d.level,
    certificateNumber: d.certificateNumber,
    verificationUrl: url,
  });

  return `<!doctype html>
<html><head><meta charset="utf-8" /><style>
  @page { size: 297mm ${PDF_HEIGHT_MM}mm; margin: 0; }
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html, body { width: 297mm; height: ${PDF_HEIGHT_MM}mm; overflow: hidden; }
  body { font-family: Arial, Helvetica, sans-serif;
         -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .stage { position: relative; width: 100%; height: 100%; }
  .bg { position: absolute; inset: 0; width: 100%; height: 100%; }
  .df { position: absolute; white-space: nowrap; }
  .df-url, .df-skill { white-space: normal; overflow-wrap: anywhere; line-height: 1.25; }
  .df-qr { display: block; }
</style></head>
<body>
  <div class="stage">
    <img class="bg" src="${template.url}" alt="" />
    ${fieldDiv("candidate", d.candidateName, a.candidateName, W, H)}
    ${fieldDiv("skill", skillLabel, a.skillName, W, H)}
    ${fieldDiv("score", `${Math.round(d.percentage)}%`, a.score, W, H)}
    ${fieldDiv("level", d.level, a.level, W, H)}
    ${fieldDiv("date", dateStr, a.assessmentDate, W, H)}
    ${fieldDiv("certid", d.certificateNumber, a.certificateId, W, H)}
    ${fieldDiv("url", url, a.verificationUrl, W, H)}
    ${fieldDiv("footerurl", url, a.footerVerificationUrl, W, H)}
    ${qr ? qrDiv(qr, W, H) : ""}
  </div>
</body></html>`;
}

/* ── Public entry point ───────────────────────────────────────────────────── */

export async function generateCertificatePdf(d: CertificatePdfData): Promise<Buffer> {
  const [template, logo, qr] = await Promise.all([
    loadTemplateDataUrl(d.templateVersion),
    loadLogoDataUrl(),
    qrDataUrl(verificationUrlFor(d.verificationToken)),
  ]);

  const html = template ? overlayHtml(d, template, qr) : builtInHtml(d, logo, qr);

  const puppeteer = (await import("puppeteer")).default;
  const browser = await puppeteer.launch({
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-gpu"],
  });
  try {
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: "load" });
    return Buffer.from(
      await page.pdf({
        width: "297mm",
        height: `${PDF_HEIGHT_MM}mm`,
        printBackground: true,
        pageRanges: "1",
      })
    );
  } finally {
    await browser.close();
  }
}

export { verificationUrlFor } from "./certificate-fields";

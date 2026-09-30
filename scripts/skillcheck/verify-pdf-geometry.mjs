// PDF geometry validation: render each generated PDF back to an image via
// Puppeteer's PDF viewer? Instead — validate the SOURCE HTML geometry: rebuild
// the overlay HTML and measure each .df element's box vs its anchor region.
import puppeteer from "puppeteer";
import { createClient } from "@supabase/supabase-js";
import fs from "fs";

const sb = createClient(process.env.NEXT_PUBLIC_GOV_SUPABASE_URL, process.env.GOV_SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const { data: tpl } = await sb.from("skillcheck_certificate_templates").select("version, storage_path").eq("is_active", true).maybeSingle();
const { data: blob } = await sb.storage.from("gohyred-skillcheck-certificates").download(tpl.storage_path);
const dataUrl = `data:image/png;base64,${Buffer.from(await blob.arrayBuffer()).toString("base64")}`;

// Reconstruct the same HTML the renderer builds (import the TS module via tsx handled by runner).
const { generateCertificatePdf } = await import("../../src/lib/skillcheck/certificate-pdf.ts");
// Instead of parsing PDF internals, re-render the overlay HTML at page scale and measure.
const { FIELD_ANCHORS, TEMPLATE_CANVAS, fitFontSize } = await import("../../src/lib/skillcheck/certificate-fields.ts");

const W = TEMPLATE_CANVAS.width, H = TEMPLATE_CANVAS.height;
const a = FIELD_ANCHORS;
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
const url = `https://www.gohyred.com/verify/a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6a7b8c9d0e1f2a3b4`;
const field = (text, anchor) => {
  const sizePx = ((fitFontSize(text, anchor) / W) * 1122.52);
  const x = anchor.align === "center"
    ? `left:${((anchor.x - anchor.width / 2) / W) * 100}%;width:${(anchor.width / W) * 100}%;text-align:center;`
    : `left:${(anchor.x / W) * 100}%;width:${(anchor.width / W) * 100}%;text-align:left;`;
  return `<div class="df" id="f-${anchor === a.candidateName ? "c" : anchor === a.skillName ? "s" : anchor === a.score ? "sc" : anchor === a.level ? "l" : anchor === a.assessmentDate ? "d" : anchor === a.certificateId ? "id" : "u"}" data-key="${[a.candidateName,a.skillName,a.score,a.level,a.assessmentDate,a.certificateId,a.verificationUrl].indexOf(anchor)}" style="${x}top:${(anchor.y / H) * 100}%;transform:translateY(-50%);font-size:${sizePx}px;white-space:nowrap;">${esc(text)}</div>`;
};

const html = `<!doctype html><html><head><style>
@page { size: 297mm 210.15mm; margin: 0; }
* { margin:0; padding:0; box-sizing:border-box; }
body { width: 1122.52px; height: ${((1122.52 / W) * H).toFixed(2)}px; position: relative; overflow: hidden; }
.bg { position:absolute; inset:0; width:100%; height:100%; }
.df { position:absolute; font-family: Georgia, serif; font-weight:700; color:#13233F; line-height:1.15; }
.df-url { font-family: Arial; font-weight:400; color:#4A5568; white-space:normal; overflow-wrap:anywhere; }
</style></head><body>
<img class="bg" src="${dataUrl}" />
${field("Abhishek Chauhan", a.candidateName)}
${field("SQL SkillCheck", a.skillName)}
${field("90%", a.score)}
${field("Advanced", a.level)}
${field("30 September 2026", a.assessmentDate)}
${field("GH-SC-QQAM6N", a.certificateId)}
${field(url, a.verificationUrl)}
</body></html>`;

const browser = await puppeteer.launch({ headless: true, args: ["--no-sandbox", "--disable-gpu"] });
const page = await browser.newPage();
await page.setViewport({ width: 1200, height: 900 });
await page.setContent(html, { waitUntil: "load" });
await page.evaluate(() => document.fonts.ready);

const boxes = await page.evaluate(() => {
  const out = {};
  for (const el of document.querySelectorAll(".df")) {
    const r = el.getBoundingClientRect();
    out[el.dataset.key] = { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
  }
  return out;
});
// Page height in px:
const pageH = await page.evaluate(() => document.body.getBoundingClientRect().height);
const toCanvas = (v, axis) => (v / (axis === "x" ? 1122.52 : pageH)) * (axis === "x" ? W : H);

const BLANKS = {
  "0": { top: 367, bottom: 486, name: "candidateName" },
  "1": { top: 499, bottom: 588, name: "skillName" },
  "2": { top: 668, bottom: 767, name: "score" },
  "3": { top: 668, bottom: 767, name: "level" },
  "4": { top: 668, bottom: 767, name: "assessmentDate" },
  // ID/URL values share their label rows (label bands 788–802 / 840–854),
  // positioned to the RIGHT of the labels per the template layout.
  "5": { top: 783, bottom: 807, name: "certificateId" },
  "6": { top: 836, bottom: 858, name: "verificationUrl" },
};

let fail = 0;
const names = ["candidateName","skillName","score","level","assessmentDate","certificateId","verificationUrl"];
for (const k of Object.keys(boxes)) {
  const b = boxes[k];
  const reg = BLANKS[k];
  const topC = toCanvas(b.top, "y"), botC = toCanvas(b.bottom, "y");
  const okV = topC >= reg.top - 14 && botC <= reg.bottom + 14; // 14px tolerance
  const inX = toCanvas(b.left, "x") >= 100 && toCanvas(b.right, "x") <= W - 100;
  const status = okV && inX ? "OK " : "BAD";
  if (!okV || !inX) fail++;
  console.log(`${status} ${reg.name.padEnd(17)} y=[${topC.toFixed(0)}→${botC.toFixed(0)}] expected band [${reg.top}→${reg.bottom}]  x=[${toCanvas(b.left,"x").toFixed(0)}→${toCanvas(b.right,"x").toFixed(0)}]`);
}
console.log(fail === 0 ? "ALL FIELDS IN CORRECT REGIONS" : `${fail} FIELD(S) OUT OF REGION`);
await browser.close();
process.exit(fail === 0 ? 0 : 1);

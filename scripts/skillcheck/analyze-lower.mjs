// Refinement: lower band (QR/signature/ID) + result panel label x-centers.
import { createClient } from "@supabase/supabase-js";
import puppeteer from "puppeteer";

const sb = createClient(process.env.NEXT_PUBLIC_GOV_SUPABASE_URL, process.env.GOV_SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const { data: tpl } = await sb.from("skillcheck_certificate_templates").select("version, storage_path").eq("is_active", true).maybeSingle();
const { data: blob } = await sb.storage.from("gohyred-skillcheck-certificates").download(tpl.storage_path);
const dataUrl = `data:image/png;base64,${Buffer.from(await blob.arrayBuffer()).toString("base64")}`;

const browser = await puppeteer.launch({ headless: true, args: ["--no-sandbox", "--disable-gpu"] });
const page = await browser.newPage();
await page.setContent(`<!doctype html><html><body><canvas id="c"></canvas></body></html>`, { waitUntil: "load" });

const r = await page.evaluate(async (src) => {
  const img = new Image();
  img.src = src;
  await new Promise((res, rej) => { img.onload = res; img.onerror = rej; });
  const canvas = document.getElementById("c");
  canvas.width = img.naturalWidth; canvas.height = img.naturalHeight;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(img, 0, 0);
  const W = canvas.width, H = canvas.height;
  const data = ctx.getImageData(0, 0, W, H).data;
  const lum = (i) => (0.2126 * data[i] + 0.7152 * data[i+1] + 0.0722 * data[i+2]) / 255;
  const dark = (x, y) => 1 - lum((y * W + x) * 4) > 0.12;

  // 1) Result panel labels row (~652-665): find x clusters of ink
  const colInk = (y0, y1) => {
    const cols = new Array(W).fill(0);
    for (let x = 0; x < W; x++) for (let y = y0; y < y1; y++) if (dark(x, y)) cols[x]++;
    return cols;
  };
  const clusters = (cols, minGap = 30) => {
    const out = []; let s = -1;
    for (let x = 0; x < cols.length; x++) {
      const on = cols[x] > 0;
      if (on && s === -1) s = x;
      if (!on && s !== -1) { if (x - s > 8) out.push([s, x]); s = -1; }
    }
    if (s !== -1) out.push([s, cols.length]);
    // merge close clusters
    const merged = [];
    for (const c of out) {
      if (merged.length && c[0] - merged[merged.length-1][1] < minGap) merged[merged.length-1][1] = c[1];
      else merged.push([...c]);
    }
    return merged.map(([a,b]) => ({ from: a, to: b, center: Math.round((a+b)/2), centerPct: +(((a+b)/2)/W*100).toFixed(1) }));
  };

  const panelLabels = clusters(colInk(648, 668), 60);
  const panelValuesRow = clusters(colInk(690, 760), 60); // should be ~empty (blank)
  const lowerCols = clusters(colInk(767, 905), 50);

  // 2) Lower-left rows (x 150-560): find label lines
  const rowInk = (x0, x1, y0, y1) => {
    const rows = [];
    for (let y = y0; y < y1; y++) { let c = 0; for (let x = x0; x < x1; x++) if (dark(x, y)) c++; rows.push(c); }
    const out = []; let s = -1;
    for (let i = 0; i < rows.length; i++) {
      const on = rows[i] > 2;
      if (on && s === -1) s = i;
      if (!on && s !== -1) { if (i - s > 3) out.push([y0 + s, y0 + i]); s = -1; }
    }
    if (s !== -1) out.push([y0 + s, y1]);
    return out;
  };
  const lowerLeftRows = rowInk(150, 560, 755, 915);
  // 3) Center column rows (x 600-900): QR box + SCAN TO VERIFY
  const centerRows = rowInk(600, 900, 755, 960);
  // 4) Right column rows (x 1000-1350): signature/seal
  const rightRows = rowInk(1000, 1350, 755, 915);

  return { W, H, panelLabels, panelValuesRow, lowerCols, lowerLeftRows, centerRows, rightRows };
}, dataUrl);

console.log("RESULT PANEL LABELS (x-clusters):", JSON.stringify(r.panelLabels));
console.log("PANEL VALUES REGION ink (should be ~empty):", JSON.stringify(r.panelValuesRow));
console.log("LOWER BAND x-CLUSTERS (767-905):", JSON.stringify(r.lowerCols));
console.log("LOWER-LEFT rows (x150-560):", JSON.stringify(r.lowerLeftRows));
console.log("CENTER col rows (x600-900):", JSON.stringify(r.centerRows));
console.log("RIGHT col rows (x1000-1350):", JSON.stringify(r.rightRows));
await browser.close();

// ESM JS (no TS transform) — analyze the ACTIVE master certificate template:
// row darkness profile -> static text bands -> measured blank regions.
import { createClient } from "@supabase/supabase-js";
import fs from "fs";
import puppeteer from "puppeteer";

const sb = createClient(
  process.env.NEXT_PUBLIC_GOV_SUPABASE_URL,
  process.env.GOV_SUPABASE_SERVICE_ROLE_KEY,
  { auth: { persistSession: false } }
);
const { data: tpl } = await sb
  .from("skillcheck_certificate_templates")
  .select("version, storage_path")
  .eq("is_active", true)
  .maybeSingle();
if (!tpl) throw new Error("No active template");
console.log("active template:", tpl.version, tpl.storage_path);
const { data: blob } = await sb.storage
  .from("gohyred-skillcheck-certificates")
  .download(tpl.storage_path);
if (!blob) throw new Error("Could not download template");
const dataUrl = `data:image/png;base64,${Buffer.from(await blob.arrayBuffer()).toString("base64")}`;

const browser = await puppeteer.launch({ headless: true, args: ["--no-sandbox", "--disable-gpu"] });
const page = await browser.newPage();
await page.setContent(`<!doctype html><html><body><canvas id="c"></canvas></body></html>`, { waitUntil: "load" });

const result = await page.evaluate(async (src) => {
  const img = new Image();
  img.src = src;
  await new Promise((res, rej) => { img.onload = res; img.onerror = rej; });
  const canvas = document.getElementById("c");
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(img, 0, 0);
  const W = canvas.width, H = canvas.height;
  const data = ctx.getImageData(0, 0, W, H).data;
  const lum = (i) => (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) / 255;

  const x0 = Math.floor(W * 0.1), x1 = Math.floor(W * 0.9);
  const rowDark = new Float32Array(H);
  for (let y = 0; y < H; y++) {
    let sum = 0;
    for (let x = x0; x < x1; x += 2) sum += 1 - lum((y * W + x) * 4);
    rowDark[y] = sum / ((x1 - x0) / 2);
  }
  const thr = 0.035;
  const bands = [];
  let start = -1;
  for (let y = 0; y < H; y++) {
    const dark = rowDark[y] > thr;
    if (dark && start === -1) start = y;
    if (!dark && start !== -1) { if (y - start > 4) bands.push([start, y]); start = -1; }
  }
  if (start !== -1) bands.push([start, H]);

  const bandExtent = (b) => {
    let minX = W, maxX = 0;
    for (let y = b[0]; y < b[1]; y++) {
      for (let x = x0; x < x1; x++) {
        if (1 - lum((y * W + x) * 4) > 0.12) { if (x < minX) minX = x; if (x > maxX) maxX = x; }
      }
    }
    return [minX, maxX, +(((minX + maxX) / 2) / W * 100).toFixed(1)];
  };
  return { W, H, bands: bands.map((b) => ({ top: b[0], bottom: b[1], topPct: +((b[0]/H)*100).toFixed(2), botPct: +((b[1]/H)*100).toFixed(2), h: b[1]-b[0], ext: bandExtent(b) })) };
}, dataUrl);

console.log(`CANVAS: ${result.W} x ${result.H}`);
console.log("TEXT BANDS (top to bottom):  [topPx -> bottomPx] (top% -> bot%) h=px  x-extent [min,max] centerX%");
for (const b of result.bands) {
  console.log(`  ${String(b.top).padStart(5)} -> ${String(b.bottom).padStart(5)}  (${String(b.topPct).padStart(5)}% -> ${String(b.botPct).padStart(5)}%)  h=${String(b.h).padStart(4)}  [${b.ext[0]}, ${b.ext[1]}] c=${b.ext[2]}%`);
}
fs.writeFileSync("scripts/skillcheck/template-analysis.json", JSON.stringify(result, null, 2));
console.log("saved -> scripts/skillcheck/template-analysis.json");
await browser.close();

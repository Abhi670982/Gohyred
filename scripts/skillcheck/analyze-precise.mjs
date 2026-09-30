// Precise per-row measurements: ID row, URL row, panel borders, footer rows.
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
  const img = new Image(); img.src = src;
  await new Promise((res, rej) => { img.onload = res; img.onerror = rej; });
  const canvas = document.getElementById("c");
  canvas.width = img.naturalWidth; canvas.height = img.naturalHeight;
  const ctx = canvas.getContext("2d"); ctx.drawImage(img, 0, 0);
  const W = canvas.width, H = canvas.height;
  const data = ctx.getImageData(0, 0, W, H).data;
  const lum = (i) => (0.2126*data[i] + 0.7152*data[i+1] + 0.0722*data[i+2]) / 255;
  const dark = (x, y) => 1 - lum((y*W+x)*4) > 0.12;
  // x-extent of ink for a row band
  const rowExtent = (y0, y1, xFrom = 140, xTo = 1400) => {
    let minX = W, maxX = 0;
    for (let y = y0; y < y1; y++) for (let x = xFrom; x < xTo; x++) if (dark(x, y)) { if (x < minX) minX = x; if (x > maxX) maxX = x; }
    return minX <= maxX ? [minX, maxX] : null;
  };
  // horizontal border lines: rows where ink spans > 60% of panel width
  const hLines = [];
  for (let y = 600; y < 800; y++) {
    let c = 0; for (let x = 250; x < 1250; x += 2) if (dark(x, y)) c++;
    if (c / 500 > 0.55) hLines.push(y);
  }
  // footer rows fine profile (930-1010)
  const footerRows = [];
  for (let y = 930; y < 1010; y++) {
    let c = 0; for (let x = 400; x < 1100; x++) if (dark(x, y)) c++;
    footerRows.push([y, c]);
  }
  // gap scan: blank runs inside a row between x bounds
  const gaps = (y0, y1, xFrom = 140, xTo = 1400) => {
    const runs = []; let s = -1;
    for (let x = xFrom; x < xTo; x++) {
      let has = false;
      for (let y = y0; y < y1; y++) if (dark(x, y)) { has = true; break; }
      if (!has && s === -1) s = x;
      if (has && s !== -1) { if (x - s > 25) runs.push([s, x]); s = -1; }
    }
    if (s !== -1 && xTo - s > 25) runs.push([s, xTo]);
    return runs;
  };
  return {
    W, H,
    idRowLabel: rowExtent(786, 804, 140, 675),
    urlRowLabel: rowExtent(838, 856, 140, 675),
    idGaps: gaps(788, 802),
    urlGaps: gaps(840, 854),
    panelLines: hLines,
    footerExtent1: rowExtent(941, 959, 300, 1200),
    footerExtent2: rowExtent(975, 995, 300, 1200),
  };
}, dataUrl);
console.log("ID label extent:", JSON.stringify(r.idRowLabel));
console.log("URL label extent:", JSON.stringify(r.urlRowLabel));
console.log("ID row blank gaps:", JSON.stringify(r.idGaps));
console.log("URL row blank gaps:", JSON.stringify(r.urlGaps));
console.log("panel border lines y:", JSON.stringify(r.panelLines));
console.log("footer band1 (tagline):", JSON.stringify(r.footerExtent1));
console.log("footer band2 (verify):", JSON.stringify(r.footerExtent2));
console.log("canvas:", r.W, "x", r.H);
await browser.close();

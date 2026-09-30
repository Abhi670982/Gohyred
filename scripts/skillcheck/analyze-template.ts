/**
 * Analyze the active master certificate template to locate its static text
 * bands and blank regions, so dynamic-field anchors are MEASURED, not guessed.
 * Loads the PNG in headless Chrome, computes row/column darkness profiles.
 */
const { createClient } = require("@supabase/supabase-js");
const fs = require("fs");
const path = require("path");
const puppeteer = require("puppeteer");

(async () => {
  // Pull the ACTIVE template straight from storage (source of truth).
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
  const { data: blob } = await sb.storage
    .from("gohyred-skillcheck-certificates")
    .download(tpl.storage_path);
  if (!blob) throw new Error("Could not download template");
  const dataUrl = `data:image/png;base64,${Buffer.from(await blob.arrayBuffer()).toString("base64")}`;

  const browser = await puppeteer.launch({
    headless: true,
    args: ["--no-sandbox", "--disable-gpu"],
  });
  const page = await browser.newPage();
  await page.setContent(`<!doctype html><html><body>
    <canvas id="c" width="1491" height="1055"></canvas>
    <script>/* inline */</script>
  </body></html>`, { waitUntil: "load" });

  // Inject image and run analysis inside the page.
  const result = await page.evaluate(async (src) => {
    const img = new Image();
    img.src = src;
    await new Promise((res) => (img.onload = res));
    const canvas = document.getElementById("c");
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(img, 0, 0);
    const { width: W, height: H } = canvas;
    const data = ctx.getImageData(0, 0, W, H).data;

    const lum = (i) =>
      (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) / 255;

    // Row darkness profile (average darkness per row, center 80% columns to
    // ignore border art at edges).
    const x0 = Math.floor(W * 0.1), x1 = Math.floor(W * 0.9);
    const rowDark = new Float32Array(H);
    for (let y = 0; y < H; y++) {
      let sum = 0;
      for (let x = x0; x < x1; x += 2) sum += 1 - lum((y * W + x) * 4);
      rowDark[y] = sum / ((x1 - x0) / 2);
    }

    // Find text bands: rows darker than threshold, merged into ranges.
    const thr = 0.035;
    const bands = [];
    let start = -1;
    for (let y = 0; y < H; y++) {
      const dark = rowDark[y] > thr;
      if (dark && start === -1) start = y;
      if (!dark && start !== -1) {
        if (y - start > 4) bands.push([start, y]);
        start = -1;
      }
    }
    if (start !== -1) bands.push([start, H]);

    // For a few key bands, compute horizontal extent of dark pixels to find
    // centering and column profile of the widest band (result panel region).
    const bandExtent = (b) => {
      let minX = W, maxX = 0;
      for (let y = b[0]; y < b[1]; y += 1) {
        for (let x = x0; x < x1; x += 1) {
          if (1 - lum((y * W + x) * 4) > 0.12) {
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
          }
        }
      }
      return [minX, maxX];
    };

    return {
      W,
      H,
      bands: bands.map((b) => ({
        topPx: b[0],
        bottomPx: b[1],
        topPct: +((b[0] / H) * 100).toFixed(2),
        bottomPct: +((b[1] / H) * 100).toFixed(2),
        heightPx: b[1] - b[0],
        extent: bandExtent(b),
      })),
    };
  }, dataUrl);

  console.log("TEMPLATE:", result.W, "x", result.H);
  console.log("TEXT BANDS (top→bottom):");
  for (const b of result.bands) {
    console.log(
      `  y=${String(b.topPx).padStart(5)}→${String(b.bottomPx).padStart(5)}  ` +
      `(${String(b.topPct).padStart(5)}%→${String(b.bottomPct).padStart(5)}%)  ` +
      `h=${String(b.heightPx).padStart(4)}  x-extent=[${b.extent[0]}, ${b.extent[1]}]`
    );
  }
  fs.writeFileSync(
    path.join(__dirname, "template-analysis.json"),
    JSON.stringify(result, null, 2)
  );
  console.log("saved → scripts/skillcheck/template-analysis.json");
  await browser.close();
})().catch((e) => {
  console.error("analysis failed:", e.message);
  process.exit(1);
});

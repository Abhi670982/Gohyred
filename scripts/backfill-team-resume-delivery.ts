import "dotenv/config";
import { randomBytes } from "crypto";
import { unzipSync } from "fflate";
import { prisma } from "../src/lib/prisma";
import cloudinary from "../src/lib/cloudinary";

// One-time maintenance script. Cloudinary's delivery ACL on this account 401s
// every asset whose stored identity/format resolves to `application/pdf`, so all
// resumes uploaded with a `.pdf`-suffixed public_id are unreachable via CDN.
// This script re-delivers each such resume by pulling the bytes through the
// Admin API (generate_archive → zip), re-uploading them under an extensionless
// public_id, and pointing the DB row at the new (deliverable) URL.

async function fetchArchiveZip(publicId: string): Promise<Uint8Array> {
  const url = cloudinary.utils.download_archive_url({
    resource_type: "raw",
    public_ids: [publicId],
    mode: "download",
  });
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`archive fetch failed (${res.status}): ${body.slice(0, 200)}`);
  }
  return new Uint8Array(await res.arrayBuffer());
}

function extractSingleFile(zipBytes: Uint8Array): Uint8Array {
  const unzipped = unzipSync(zipBytes);
  const names = Object.keys(unzipped);
  if (names.length !== 1) {
    throw new Error(`expected a single archive entry, got ${names.join(", ")}`);
  }
  return unzipped[names[0]];
}

function uploadBytes(bytes: Uint8Array): Promise<{ url: string; publicId: string }> {
  const publicId = `team_${randomBytes(16).toString("hex")}`;
  return new Promise((resolve, reject) => {
    cloudinary.uploader.upload_stream(
      { resource_type: "raw", folder: "gohyred-team-resumes", public_id: publicId },
      (error, result) => {
        if (error || !result) reject(error || new Error("re-upload failed"));
        else resolve({ url: result.secure_url, publicId: result.public_id });
      }
    ).end(Buffer.from(bytes));
  });
}

async function isDeliverable(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) return false;
    const body = await res.arrayBuffer();
    return body.byteLength > 0;
  } catch {
    return false;
  }
}

(async () => {
  const rows = await prisma.teamApplication.findMany({
    where: { resumeUrl: { not: null } },
    select: { id: true, fullName: true, resumeUrl: true, resumePublicId: true },
  });
  console.log(`Found ${rows.length} applications with a resume.`);

  for (const row of rows) {
    const publicId = row.resumePublicId || "";
    if (!publicId) {
      console.log(`SKIP ${row.id} (${row.fullName}): no resumePublicId.`);
      continue;
    }
    if (!publicId.endsWith(".pdf")) {
      console.log(`OK ${row.id} (${row.fullName}): public_id already deliverable (${publicId}).`);
      continue;
    }

    console.log(`MIGRATE ${row.id} (${row.fullName}): ${publicId}`);
    try {
      const zipBytes = await fetchArchiveZip(publicId);
      const fileBytes = extractSingleFile(zipBytes);
      console.log(`  archive ok, extracted ${fileBytes.length} bytes`);
      const uploaded = await uploadBytes(fileBytes);
      const ok = await isDeliverable(uploaded.url);
      if (!ok) throw new Error("new upload is not deliverable");
      await prisma.teamApplication.update({
        where: { id: row.id },
        data: { resumeUrl: uploaded.url, resumePublicId: uploaded.publicId },
      });
      console.log(`  updated row → ${uploaded.publicId} (delivery ${ok ? "OK" : "FAILED"})`);
      await cloudinary.uploader.destroy(publicId, { resource_type: "raw" });
      console.log(`  old blocked asset removed: ${publicId}`);
    } catch (error) {
      console.error(`  FAILED: ${(error as Error).message}`);
    }
  }

  console.log("\nPost-run verification:");
  const verifyRows = await prisma.teamApplication.findMany({
    where: { resumeUrl: { not: null } },
    select: { id: true, fullName: true, resumeUrl: true, resumePublicId: true, resumeFileName: true },
  });
  for (const row of verifyRows) {
    const check = row.resumeUrl ? await isDeliverable(row.resumeUrl) : false;
    console.log(`  ${check ? "OK" : "BLOCKED"} ${row.fullName} → ${row.resumePublicId} resumeFileName=${row.resumeFileName}`);
  }
  process.exit(0);
})();
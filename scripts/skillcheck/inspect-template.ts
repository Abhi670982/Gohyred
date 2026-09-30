const { createClient } = require("@supabase/supabase-js");
const fs = require("fs");
(async () => {
  const sb = createClient(
    process.env.NEXT_PUBLIC_GOV_SUPABASE_URL,
    process.env.GOV_SUPABASE_SERVICE_ROLE_KEY,
    { auth: { persistSession: false } }
  );
  const { data: templates, error } = await sb
    .from("skillcheck_certificate_templates")
    .select("*")
    .order("uploaded_at", { ascending: false });
  console.log("templates:", error ? "ERR " + error.message : JSON.stringify(templates, null, 1));

  const { data: certs } = await sb.from("skillcheck_certificates").select("id, certificate_number, template_version, storage_path, email_status, created_at").limit(20);
  console.log("certificates:", certs?.length ?? 0, JSON.stringify(certs ?? [], null, 1));

  if (templates?.length) {
    for (const t of templates) {
      const folder = `certificates/templates/${t.version}`;
      const { data: files } = await sb.storage.from("gohyred-skillcheck-certificates").list(folder, { limit: 5 });
      console.log(`folder ${folder}:`, (files ?? []).map((f) => `${f.name} (${f.metadata?.width ?? "?"}x${f.metadata?.height ?? "?"})`).join(", ") || "empty");
      const file = (files ?? []).find((f) => f.name.startsWith("master.") || f.name.startsWith("template."));
      if (file) {
        const { data } = await sb.storage.from("gohyred-skillcheck-certificates").download(`${folder}/${file.name}`);
        if (data) {
          const buf = Buffer.from(await data.arrayBuffer());
          fs.writeFileSync(`scripts/skillcheck/_template-${t.version}.bin`, buf);
          // PNG or JPEG sniff
          if (buf[0] === 0x89 && buf[1] === 0x50) {
            console.log(`  ${t.version}: PNG ${buf.readUInt32BE(16)}x${buf.readUInt32BE(20)} ratio=${(buf.readUInt32BE(16)/buf.readUInt32BE(20)).toFixed(4)} (A4=1.4143)`);
          } else if (buf[0] === 0xff && buf[1] === 0xd8) {
            let off = 2, dims = null;
            while (off + 9 < buf.length) {
              if (buf[off] !== 0xff) break;
              const m = buf[off + 1], len = buf.readUInt16BE(off + 2);
              if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
                dims = { h: buf.readUInt16BE(off + 5), w: buf.readUInt16BE(off + 7) }; break;
              }
              off += 2 + len;
            }
            console.log(`  ${t.version}: JPEG ${dims?.w}x${dims?.h} ratio=${dims ? (dims.w/dims.h).toFixed(4) : "?"} (A4=1.4143)`);
          } else {
            console.log(`  ${t.version}: unknown format, ${buf.length} bytes`);
          }
        }
      }
    }
  }
})();

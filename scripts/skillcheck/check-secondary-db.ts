const url = process.env.NEXT_PUBLIC_GOV_SUPABASE_URL;
const key = process.env.GOV_SUPABASE_SERVICE_ROLE_KEY;
console.log("url present:", !!url, "service key present:", !!key);
if (!url || !key) process.exit(0);
const { createClient } = require("@supabase/supabase-js");
const sb = createClient(url, key, { auth: { persistSession: false } });
(async () => {
  const { error } = await sb.from("skillcheck_tests").select("id").limit(1);
  console.log("skillcheck_tests table:", error ? `ERR ${error.code} ${error.message}` : "exists (empty)");
  const { data: buckets, error: e2 } = await sb.storage.listBuckets();
  console.log("storage buckets:", e2 ? "ERR " + e2.message : (buckets ?? []).map((b: any) => b.name).join(", ") || "(none)");
})();

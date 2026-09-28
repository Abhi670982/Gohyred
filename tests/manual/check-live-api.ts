async function main() {
  try {
    const res = await fetch("http://localhost:3000/api/map/startups?mode=dataset");
    console.log("Status:", res.status);
    const json = await res.json();
    console.log("Success:", json.success);
    console.log("Total count:", json.pagination?.totalCount);
    const kpmg = (json.data || []).filter((s: any) =>
      s.name.toLowerCase().includes("kpmg") || s.slug.toLowerCase().includes("kpmg")
    );
    console.log("KPMG in /api/map/startups?mode=dataset:", kpmg.length);
    for (const k of kpmg) {
      console.log(JSON.stringify(k, null, 2));
    }
  } catch (err: any) {
    console.error("Fetch error:", err.message);
  }
}

main();

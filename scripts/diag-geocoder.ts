import "dotenv/config";
import { geocodeAddress, rateLimitWait } from "../src/lib/startup-radar/geocoder";
import { geocodeHitMatchesAddress, isWithinDelhiNcr } from "../src/lib/startup-radar/address";
import { isWithinDelhiNcr as registryIsWithinDelhiNcr } from "../src/lib/startup-radar/location-registry";

async function main() {
  const cases = [
    "Plot No.119, Sector - 44, Gurugram, Haryana, 122001, India",
    "Sector 44, Gurugram, Haryana 122003, India",
    "626, 6th Floor, DLF Tower-A, Jasola, New Delhi, 110025, IN",
    "Times Internet Ecstasy IT Park Plot 391, Udyog Vihar, Phase 3, Gurugram, 122016, India",
  ];
  for (const address of cases) {
    const result = await geocodeAddress(address);
    if (!result) {
      console.log(`NULL   ← ${address}`);
      continue;
    }
    const matches = geocodeHitMatchesAddress(result.displayName, address);
    console.log(
      `lat=${result.latitude.toFixed(5)} lng=${result.longitude.toFixed(5)} ` +
      `hitMatch=${matches} inNcr=${registryIsWithinDelhiNcr(result.latitude, result.longitude)} ` +
      `category=${result.category}\n  displayName: ${result.displayName?.slice(0, 110)}\n  ← ${address}`
    );
    await rateLimitWait();
  }
}

main()
  .then(() => process.exit(0))
  .catch((e) => { console.error(e); process.exit(1); });

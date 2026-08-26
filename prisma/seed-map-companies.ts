/**
 * Seed Script: Initial Verified Delhi NCR Company Map Metadata & Aliases
 *
 * Populates CompanyMapMetadata and CompanyMapAlias tables with verified
 * Delhi NCR startups and tech employers.
 */

import { prisma } from "../src/lib/prisma";
import { normalizeCompanyName } from "../src/lib/startup-radar/company-normalizer";

interface SeedCompany {
  canonicalKey: string;
  displayName: string;
  officialWebsite: string;
  careersUrl: string;
  city: string;
  region: string;
  country: string;
  latitude: number;
  longitude: number;
  sector: string;
  fundingStage: string;
  aliases: string[];
}

const SEED_COMPANIES: SeedCompany[] = [
  // 17 Explicitly Requested Companies
  {
    canonicalKey: "zomato",
    displayName: "Zomato",
    officialWebsite: "https://www.zomato.com",
    careersUrl: "https://careers.zomato.com",
    city: "Gurugram",
    region: "Delhi NCR",
    country: "India",
    latitude: 28.4149,
    longitude: 77.0900,
    sector: "FoodTech",
    fundingStage: "growth",
    aliases: ["zomato", "zomato media", "zomato limited", "zomato pvt ltd"],
  },
  {
    canonicalKey: "urban-company",
    displayName: "Urban Company",
    officialWebsite: "https://www.urbancompany.com",
    careersUrl: "https://careers.urbancompany.com",
    city: "Gurugram",
    region: "Delhi NCR",
    country: "India",
    latitude: 28.5122,
    longitude: 77.0817,
    sector: "Consumer Services",
    fundingStage: "growth",
    aliases: ["urban company", "urbanclap", "urbanclap technologies"],
  },
  {
    canonicalKey: "policybazaar",
    displayName: "Policybazaar",
    officialWebsite: "https://www.policybazaar.com",
    careersUrl: "https://pbfintech.in/careers",
    city: "Gurugram",
    region: "Delhi NCR",
    country: "India",
    latitude: 28.4505,
    longitude: 77.0718,
    sector: "InsurTech",
    fundingStage: "growth",
    aliases: ["policybazaar", "pb fintech", "pb fintech limited"],
  },
  {
    canonicalKey: "make-my-trip",
    displayName: "MakeMyTrip",
    officialWebsite: "https://www.makemytrip.com",
    careersUrl: "https://careers.makemytrip.com",
    city: "Gurugram",
    region: "Delhi NCR",
    country: "India",
    latitude: 28.4896,
    longitude: 77.0922,
    sector: "TravelTech",
    fundingStage: "growth",
    aliases: ["makemytrip", "make my trip", "makemytrip india", "makemytrip india pvt ltd"],
  },
  {
    canonicalKey: "delhivery",
    displayName: "Delhivery",
    officialWebsite: "https://www.delhivery.com",
    careersUrl: "https://careers.delhivery.com",
    city: "Gurugram",
    region: "Delhi NCR",
    country: "India",
    latitude: 28.4550,
    longitude: 77.0705,
    sector: "LogisticsTech",
    fundingStage: "growth",
    aliases: ["delhivery", "delhivery limited", "delhivery pvt ltd"],
  },
  {
    canonicalKey: "cars24",
    displayName: "Cars24",
    officialWebsite: "https://www.cars24.com",
    careersUrl: "https://careers.cars24.com",
    city: "Gurugram",
    region: "Delhi NCR",
    country: "India",
    latitude: 28.4417,
    longitude: 77.0393,
    sector: "AutoTech",
    fundingStage: "growth",
    aliases: ["cars24", "cars24 services", "cars24 services pvt ltd"],
  },
  {
    canonicalKey: "spinny",
    displayName: "Spinny",
    officialWebsite: "https://www.spinny.com",
    careersUrl: "https://spinny.com/careers",
    city: "Gurugram",
    region: "Delhi NCR",
    country: "India",
    latitude: 28.4157,
    longitude: 77.0393,
    sector: "AutoTech",
    fundingStage: "growth",
    aliases: ["spinny", "valicious", "valicious products"],
  },
  {
    canonicalKey: "oyo",
    displayName: "OYO",
    officialWebsite: "https://www.oyorooms.com",
    careersUrl: "https://careers.oyorooms.com",
    city: "Gurugram",
    region: "Delhi NCR",
    country: "India",
    latitude: 28.3994,
    longitude: 77.0387,
    sector: "HospitalityTech",
    fundingStage: "growth",
    aliases: ["oyo", "oyo rooms", "oravel stays"],
  },
  {
    canonicalKey: "pristyn-care",
    displayName: "Pristyn Care",
    officialWebsite: "https://www.pristyncare.com",
    careersUrl: "https://pristyncare.com/careers",
    city: "Gurugram",
    region: "Delhi NCR",
    country: "India",
    latitude: 28.4033,
    longitude: 77.0592,
    sector: "HealthTech",
    fundingStage: "growth",
    aliases: ["pristyn care", "pristyn care pvt ltd"],
  },
  {
    canonicalKey: "shiprocket",
    displayName: "Shiprocket",
    officialWebsite: "https://www.shiprocket.in",
    careersUrl: "https://shiprocket.in/careers",
    city: "Gurugram",
    region: "Delhi NCR",
    country: "India",
    latitude: 28.5089,
    longitude: 77.0897,
    sector: "LogisticsTech",
    fundingStage: "growth",
    aliases: ["shiprocket", "bigfoot retail", "bigfoot retail solutions"],
  },
  {
    canonicalKey: "info-edge",
    displayName: "Info Edge",
    officialWebsite: "https://www.infoedge.in",
    careersUrl: "https://infoedge.in/careers",
    city: "Noida",
    region: "Delhi NCR",
    country: "India",
    latitude: 28.5869,
    longitude: 77.3145,
    sector: "HRTech / Internet",
    fundingStage: "growth",
    aliases: ["info edge", "naukri", "info edge india", "info edge india limited"],
  },
  {
    canonicalKey: "indiamart",
    displayName: "IndiaMART",
    officialWebsite: "https://www.indiamart.com",
    careersUrl: "https://indiamart.com/careers",
    city: "Noida",
    region: "Delhi NCR",
    country: "India",
    latitude: 28.4962,
    longitude: 77.4022,
    sector: "B2B E-Commerce",
    fundingStage: "growth",
    aliases: ["indiamart", "indiamart intermesh", "indiamart intermesh limited"],
  },
  {
    canonicalKey: "physics-wallah",
    displayName: "PhysicsWallah",
    officialWebsite: "https://www.pw.live",
    careersUrl: "https://pw.live/careers",
    city: "Noida",
    region: "Delhi NCR",
    country: "India",
    latitude: 28.6230,
    longitude: 77.3664,
    sector: "EdTech",
    fundingStage: "growth",
    aliases: ["physicswallah", "physics wallah", "pw"],
  },
  {
    canonicalKey: "bharatpe",
    displayName: "BharatPe",
    officialWebsite: "https://bharatpe.com",
    careersUrl: "https://bharatpe.com/careers",
    city: "Gurugram",
    region: "Delhi NCR",
    country: "India",
    latitude: 28.4951,
    longitude: 77.0892,
    sector: "Fintech",
    fundingStage: "growth",
    aliases: ["bharatpe", "resilient innovations"],
  },
  {
    canonicalKey: "housing",
    displayName: "Housing.com",
    officialWebsite: "https://housing.com",
    careersUrl: "https://housing.com/careers",
    city: "Gurugram",
    region: "Delhi NCR",
    country: "India",
    latitude: 28.4443,
    longitude: 77.0430,
    sector: "PropTech",
    fundingStage: "growth",
    aliases: ["housing", "housing.com", "locon solutions"],
  },
  {
    canonicalKey: "tata-1mg",
    displayName: "Tata 1mg",
    officialWebsite: "https://www.1mg.com",
    careersUrl: "https://1mg.com/careers",
    city: "Gurugram",
    region: "Delhi NCR",
    country: "India",
    latitude: 28.4713,
    longitude: 77.0487,
    sector: "HealthTech",
    fundingStage: "growth",
    aliases: ["tata 1mg", "1mg", "1mg technologies"],
  },
  {
    canonicalKey: "cashkaro",
    displayName: "CashKaro",
    officialWebsite: "https://cashkaro.com",
    careersUrl: "https://cashkaro.com/careers",
    city: "Gurugram",
    region: "Delhi NCR",
    country: "India",
    latitude: 28.4551,
    longitude: 77.0711,
    sector: "Fintech / E-Commerce",
    fundingStage: "growth",
    aliases: ["cashkaro", "pouring pounds"],
  },

  // Additional Verified hiring employers
  {
    canonicalKey: "pine-labs",
    displayName: "Pine Labs",
    officialWebsite: "https://www.pinelabs.com",
    careersUrl: "https://www.pinelabs.com/careers",
    city: "Noida",
    region: "Delhi NCR",
    country: "India",
    latitude: 28.5355,
    longitude: 77.3910,
    sector: "Fintech",
    fundingStage: "growth",
    aliases: ["pine labs", "pine labs pvt ltd", "pine labs private limited"],
  },
  {
    canonicalKey: "innovaccer",
    displayName: "Innovaccer",
    officialWebsite: "https://innovaccer.com",
    careersUrl: "https://innovaccer.com/careers",
    city: "Noida",
    region: "Delhi NCR",
    country: "India",
    latitude: 28.5355,
    longitude: 77.3910,
    sector: "HealthTech",
    fundingStage: "growth",
    aliases: ["innovaccer", "innovaccer inc", "innovaccer india"],
  },
  {
    canonicalKey: "ixigo",
    displayName: "Ixigo",
    officialWebsite: "https://www.ixigo.com",
    careersUrl: "https://www.ixigo.com/careers",
    city: "Gurugram",
    region: "Delhi NCR",
    country: "India",
    latitude: 28.4595,
    longitude: 77.0266,
    sector: "TravelTech",
    fundingStage: "growth",
    aliases: ["ixigo", "le travenues technology", "le travenues technology limited"],
  },
  {
    canonicalKey: "blinkit",
    displayName: "Blinkit",
    officialWebsite: "https://blinkit.com",
    careersUrl: "https://blinkit.com/careers",
    city: "Gurugram",
    region: "Delhi NCR",
    country: "India",
    latitude: 28.4595,
    longitude: 77.0266,
    sector: "Quick Commerce",
    fundingStage: "growth",
    aliases: ["blinkit", "grofers", "grofers india", "grofers india pvt ltd"],
  },
  {
    canonicalKey: "paytm",
    displayName: "Paytm",
    officialWebsite: "https://paytm.com",
    careersUrl: "https://paytm.com/careers",
    city: "Noida",
    region: "Delhi NCR",
    country: "India",
    latitude: 28.5355,
    longitude: 77.3910,
    sector: "Fintech",
    fundingStage: "growth",
    aliases: ["paytm", "one97", "one97 communications", "one97 communications limited"],
  },
  {
    canonicalKey: "nykaa",
    displayName: "Nykaa",
    officialWebsite: "https://www.nykaa.com",
    careersUrl: "https://www.nykaa.com/careers",
    city: "Gurugram",
    region: "Delhi NCR",
    country: "India",
    latitude: 28.4595,
    longitude: 77.0266,
    sector: "E-Commerce",
    fundingStage: "growth",
    aliases: ["nykaa", "fsn e-commerce", "fsn e-commerce ventures"],
  },
  {
    canonicalKey: "blusmart",
    displayName: "BluSmart",
    officialWebsite: "https://blusmart.in",
    careersUrl: "https://blusmart.in/careers",
    city: "Gurugram",
    region: "Delhi NCR",
    country: "India",
    latitude: 28.4595,
    longitude: 77.0266,
    sector: "EV Mobility",
    fundingStage: "growth",
    aliases: ["blusmart", "blusmart mobility", "gensol mobility"],
  },
  {
    canonicalKey: "classplus",
    displayName: "Classplus",
    officialWebsite: "https://classplusapp.com",
    careersUrl: "https://classplusapp.com/careers",
    city: "Noida",
    region: "Delhi NCR",
    country: "India",
    latitude: 28.5355,
    longitude: 77.3910,
    sector: "EdTech",
    fundingStage: "growth",
    aliases: ["classplus", "bunch microtechnologies"],
  },
];

export async function seedCompanyMapMetadata(): Promise<{ seeded: number; aliases: number }> {
  console.log("[Seed] Seeding initial verified Delhi NCR CompanyMapMetadata and Aliases...");
  let seeded = 0;
  let aliasCount = 0;

  for (const company of SEED_COMPANIES) {
    const metadata = await prisma.companyMapMetadata.upsert({
      where: { canonicalKey: company.canonicalKey },
      update: {
        displayName: company.displayName,
        officialWebsite: company.officialWebsite,
        careersUrl: company.careersUrl,
        city: company.city,
        region: company.region,
        country: company.country,
        latitude: company.latitude,
        longitude: company.longitude,
        sector: company.sector,
        fundingStage: company.fundingStage,
        verified: true,
        isEnabled: true,
        showOnMap: true,
      },
      create: {
        canonicalKey: company.canonicalKey,
        displayName: company.displayName,
        officialWebsite: company.officialWebsite,
        careersUrl: company.careersUrl,
        city: company.city,
        region: company.region,
        country: company.country,
        latitude: company.latitude,
        longitude: company.longitude,
        sector: company.sector,
        fundingStage: company.fundingStage,
        verified: true,
        isEnabled: true,
        showOnMap: true,
      },
    });

    seeded++;

    // Seed aliases
    for (const rawAlias of company.aliases) {
      const normalizedAlias = normalizeCompanyName(rawAlias);
      if (!normalizedAlias) continue;

      await prisma.companyMapAlias.upsert({
        where: { normalizedAlias },
        update: {
          rawAlias,
          metadataId: metadata.id,
        },
        create: {
          metadataId: metadata.id,
          rawAlias,
          normalizedAlias,
        },
      });

      aliasCount++;
    }
  }

  console.log(`[Seed] Successfully seeded ${seeded} CompanyMapMetadata records and ${aliasCount} CompanyMapAliases.`);
  return { seeded, aliases: aliasCount };
}

// Auto-run if executed directly via tsx
if (require.main === module) {
  seedCompanyMapMetadata()
    .catch((err) => {
      console.error("[Seed Error]:", err);
      process.exit(1);
    })
    .finally(() => {
      prisma.$disconnect();
    });
}

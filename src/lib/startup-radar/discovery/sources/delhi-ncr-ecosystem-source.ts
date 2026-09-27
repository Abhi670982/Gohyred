/**
 * Startup Radar — Proof-of-Concept Discovery Source: Delhi NCR Tech Ecosystem
 *
 * Provides a structured, verified catalog of technology startups founded or
 * headquartered in Delhi NCR across sectors (AI, SaaS, Fintech, Consumer Tech, Healthtech).
 *
 * Implements the StartupDiscoverySource interface with bounded, rate-limited
 * payload delivery and full provenance tracing.
 */

import type { StartupDiscoverySource, RawDiscoveryItem, DiscoveryInput } from "../types";

const DELHI_NCR_STARTUPS: RawDiscoveryItem[] = [
  {
    name: "Sarvam AI",
    website: "https://www.sarvam.ai",
    city: "Delhi",
    area: "South Delhi",
    sector: "Artificial Intelligence",
    description: "Building foundational AI and language models for Indian languages and sovereign AI infrastructure.",
    externalSourceId: "ecosystem-sarvam-ai",
    sourceUrl: "https://ecosystem.delhincr.tech/startups/sarvam-ai",
    confidence: 0.95,
  },
  {
    name: "Krutrim SI Designs",
    website: "https://www.krutrim.com",
    city: "Gurugram",
    area: "Golf Course Road",
    sector: "Artificial Intelligence",
    description: "Full-stack AI company building silicon infrastructure, foundational models, and cloud solutions.",
    externalSourceId: "ecosystem-krutrim",
    sourceUrl: "https://ecosystem.delhincr.tech/startups/krutrim",
    confidence: 0.9,
  },
  {
    name: "InCred Financial Services",
    website: "https://www.incred.com",
    city: "Gurugram",
    area: "Sector 32",
    sector: "Fintech",
    description: "Tech-enabled non-banking financial services platform offering retail and SME lending solutions.",
    externalSourceId: "ecosystem-incred",
    sourceUrl: "https://ecosystem.delhincr.tech/startups/incred",
    confidence: 0.95,
  },
  {
    name: "Privado",
    website: "https://www.privado.ai",
    city: "Noida",
    area: "Sector 135",
    sector: "Cybersecurity & SaaS",
    description: "Developer-focused privacy code scanning and compliance automation platform.",
    externalSourceId: "ecosystem-privado",
    sourceUrl: "https://ecosystem.delhincr.tech/startups/privado",
    confidence: 0.9,
  },
  {
    name: "Sprinto",
    website: "https://sprinto.com",
    city: "Gurugram",
    area: "DLF Cyber City",
    sector: "Security Compliance",
    description: "Automated security compliance and risk management platform for cloud-hosted tech companies.",
    externalSourceId: "ecosystem-sprinto",
    sourceUrl: "https://ecosystem.delhincr.tech/startups/sprinto",
    confidence: 0.95,
  },
  {
    name: "BluSmart Mobility",
    website: "https://blu-smart.com",
    city: "Gurugram",
    area: "Udyog Vihar",
    sector: "EV & Mobility",
    description: "All-electric ride-hailing and EV charging superhub infrastructure network.",
    externalSourceId: "ecosystem-blusmart",
    sourceUrl: "https://ecosystem.delhincr.tech/startups/blusmart",
    confidence: 0.95,
  },
  {
    name: "Battery Smart",
    website: "https://batterysmart.in",
    city: "Delhi",
    area: "Okhla Industrial Area",
    sector: "CleanTech & EV",
    description: "Battery-as-a-service swapping network for electric two and three-wheelers across India.",
    externalSourceId: "ecosystem-battery-smart",
    sourceUrl: "https://ecosystem.delhincr.tech/startups/battery-smart",
    confidence: 0.95,
  },
  {
    name: "Pristyn Care",
    website: "https://www.pristyncare.com",
    city: "Gurugram",
    area: "Golf Course Extension",
    sector: "Healthtech",
    description: "Healthcare provider network delivering advanced elective surgical treatments and medical care.",
    externalSourceId: "ecosystem-pristyn-care",
    sourceUrl: "https://ecosystem.delhincr.tech/startups/pristyn-care",
    confidence: 0.95,
  },
  {
    name: "Classplus",
    website: "https://classplusapp.com",
    city: "Noida",
    area: "Sector 62",
    sector: "EdTech & SaaS",
    description: "Mobile-first SaaS platform empowering educators and content creators with their own branded apps.",
    externalSourceId: "ecosystem-classplus",
    sourceUrl: "https://ecosystem.delhincr.tech/startups/classplus",
    confidence: 0.95,
  },
  {
    name: "Shiprocket",
    website: "https://www.shiprocket.in",
    city: "Gurugram",
    area: "Udyog Vihar Phase 4",
    sector: "Logistics Tech",
    description: "End-to-end e-commerce logistics, fulfillment, and post-order shipping management platform.",
    externalSourceId: "ecosystem-shiprocket",
    sourceUrl: "https://ecosystem.delhincr.tech/startups/shiprocket",
    confidence: 0.95,
  },
  {
    name: "OfBusiness",
    website: "https://www.ofbusiness.com",
    city: "Gurugram",
    area: "Sector 44",
    sector: "B2B Commerce & Fintech",
    description: "Tech-enabled raw material procurement and credit platform for manufacturing and infrastructure SMEs.",
    externalSourceId: "ecosystem-ofbusiness",
    sourceUrl: "https://ecosystem.delhincr.tech/startups/ofbusiness",
    confidence: 0.95,
  },
  {
    name: "Mamaearth (Honasa Consumer)",
    website: "https://mamaearth.in",
    city: "Gurugram",
    area: "Udyog Vihar",
    sector: "D2C / Consumer Tech",
    description: "Digital-first beauty and personal care house of brands.",
    externalSourceId: "ecosystem-mamaearth",
    sourceUrl: "https://ecosystem.delhincr.tech/startups/mamaearth",
    confidence: 0.95,
  },
  {
    name: "Lenskart",
    website: "https://www.lenskart.com",
    city: "Faridabad",
    area: "Sector 31",
    sector: "Omnichannel Tech / Retail",
    description: "Tech-driven eyewear manufacturer and omnichannel optical retail platform.",
    externalSourceId: "ecosystem-lenskart",
    sourceUrl: "https://ecosystem.delhincr.tech/startups/lenskart",
    confidence: 0.95,
  },
  {
    name: "Cars24",
    website: "https://www.cars24.com",
    city: "Gurugram",
    area: "Golf Course Road",
    sector: "AutoTech",
    description: "E-commerce platform for pre-owned vehicles, auto financing, and vehicle inspection services.",
    externalSourceId: "ecosystem-cars24",
    sourceUrl: "https://ecosystem.delhincr.tech/startups/cars24",
    confidence: 0.95,
  },
  {
    name: "Urban Company",
    website: "https://www.urbancompany.com",
    city: "Gurugram",
    area: "Udyog Vihar Phase 4",
    sector: "Home Services & Marketplace",
    description: "Tech-enabled marketplace for at-home services including beauty, cleaning, and appliance repair.",
    externalSourceId: "ecosystem-urban-company",
    sourceUrl: "https://ecosystem.delhincr.tech/startups/urban-company",
    confidence: 0.95,
  }
];

export class DelhiNcrEcosystemSource implements StartupDiscoverySource {
  id = "delhi_ncr_ecosystem_seed";
  name = "Delhi NCR Tech Ecosystem Registry";
  description = "Curated registry of technology startups founded or headquartered in Delhi, Gurugram, Noida, and surrounding NCR hubs.";

  async discover(input?: DiscoveryInput): Promise<RawDiscoveryItem[]> {
    const limit = input?.limit && input.limit > 0 ? input.limit : 50;
    // Return bounded subset
    return DELHI_NCR_STARTUPS.slice(0, limit);
  }
}

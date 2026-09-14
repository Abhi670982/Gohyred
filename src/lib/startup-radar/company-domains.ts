/**
 * Canonical Company Domains & Resolution Dictionary
 *
 * Provides accurate, clean company domains for startups and tech companies
 * on Startup Radar, while filtering out third-party job aggregators, ATS hosts,
 * and search engines.
 */

// Aggregator and ATS domains that must NEVER be used as a company's root domain
export const BLOCKED_DOMAINS = new Set([
  'linkedin.com',
  'indeed.com',
  'naukri.com',
  'adzuna.in',
  'adzuna.com',
  'bebee.com',
  'appcast.io',
  'click.appcast.io',
  'google.com',
  'remotive.com',
  'glassdoor.com',
  'monster.com',
  'foundit.in',
  'shine.com',
  'timesjobs.com',
  'internshala.com',
  'unstop.com',
  'wellfound.com',
  'angel.co',
  'simplyhired.com',
  'ziprecruiter.com',
  'jobrapido.com',
  'jooble.org',
  'careerbuilder.com',
  'pageuppeople.com',
  'greenhouse.io',
  'grnh.se',
  'lever.co',
  'smartrecruiters.com',
  'workday.com',
  'myworkdayjobs.com',
  'ashbyhq.com',
  'bamboohr.com',
  'recruitee.com',
  'ripplehire.com',
  'oraclecloud.com',
  'taleo.net',
  'icims.com',
  'jobvite.com',
  'workable.com',
  'breezy.hr',
  'freshteam.com',
  'darwinbox.in',
  'keka.com',
  'jobhai.com'
]);

/**
 * Curated canonical domain mappings for known companies and startups.
 */
export const CANONICAL_DOMAINS: Record<string, string> = {
  // Indian Unicorns & Top Startups
  'swiggy': 'swiggy.com',
  'zomato': 'zomato.com',
  'phonepe': 'phonepe.com',
  'razorpay': 'razorpay.com',
  'meesho': 'meesho.com',
  'dream11': 'dream11.com',
  'urban company': 'urbancompany.com',
  'urbanclap': 'urbancompany.com',
  'lenskart': 'lenskart.com',
  'zepto': 'zeptonow.com',
  'blinkit': 'blinkit.com',
  'cred': 'cred.club',
  'paytm': 'paytm.com',
  'ola': 'olacabs.com',
  'ola electric': 'olaelectric.com',
  'nykaa': 'nykaa.com',
  'physicswallah': 'pw.live',
  'physics wallah': 'pw.live',
  'groww': 'groww.in',
  'zerodha': 'zerodha.com',
  'unacademy': 'unacademy.com',
  'upgrad': 'upgrad.com',
  'ixigo': 'ixigo.com',
  'boat': 'boat-lifestyle.com',
  'mamaearth': 'mamaearth.in',
  'spinny': 'spinny.com',
  'cars24': 'cars24.com',
  'cardekho': 'cardekho.com',
  'policybazaar': 'policybazaar.com',
  'paisabazaar': 'paisabazaar.com',
  'delhivery': 'delhivery.com',
  'inmobi': 'inmobi.com',
  'postman': 'postman.com',
  'browserstack': 'browserstack.com',
  'hasura': 'hasura.io',
  'freshworks': 'freshworks.com',
  'chargebee': 'chargebee.com',
  'clevertap': 'clevertap.com',
  'moglix': 'moglix.com',
  'infra.market': 'infra.market',
  'ofbusiness': 'ofbusiness.com',
  'zetwerk': 'zetwerk.com',
  'lead squared': 'leadsquared.com',
  'leadsquared': 'leadsquared.com',
  'darwinbox': 'darwinbox.com',
  'yellow.ai': 'yellow.ai',
  'gupshup': 'gupshup.io',
  'glance': 'glance.com',
  'classplus': 'classplus.co',
  'astrotalk': 'astrotalk.com',
  'internshala': 'internshala.com',
  'registerkaro': 'registerkaro.in',
  'travclan': 'travclan.com',
  'zippee': 'zippee.delivery',
  'cipherschools': 'cipherschools.com',
  'primebook': 'primebook.in',
  'head up for tails': 'headsupfortails.com',
  'heads up for tails': 'headsupfortails.com',
  'happiest minds': 'happiestminds.com',
  'happiest minds technologies': 'happiestminds.com',
  'the ksocial': 'theksocial.com',
  'tradelink technologies': 'tradelink.com',
  'tradelink technologies limited': 'tradelink.com',
  'optima learn': 'optimalearn.com',
  'revx hospitality': 'revxhospitality.com',
  'revx hospitality private limited': 'revxhospitality.com',
  'livekeeping': 'livekeeping.com',
  'livekeeping (an indiamart company)': 'livekeeping.com',
  'indiamart': 'indiamart.com',
  'visit health': 'getvisitapp.com',
  'optimum informatics': 'optimuminformatics.com',
  'planetspark': 'planetspark.in',
  'zell education': 'zelleducation.com',
  'siriusai': 'siriusai.co',
  'weblink': 'weblink.in',
  'cobold digital': 'cobold.in',
  'quick forex': 'quickforex.in',
  'quick forex limited': 'quickforex.in',
  'kraftshala': 'kraftshala.com',
  'womennovator': 'womennovator.co.in',
  'womennnovator': 'womennovator.co.in',
  'jakson group': 'jakson.com',
  'jakson': 'jakson.com',
  'wood macdonald': 'woodmac.com',
  'wood mackenzie': 'woodmac.com',
  'dunnhumby': 'dunnhumby.com',
  'sopra steria': 'soprasteria.com',
  'aristocrat': 'aristocrat.com',
  'pitney bowes': 'pitneybowes.com',
  'birlasoft': 'birlasoft.com',
  'manikaran power': 'manikaranpowerltd.in',
  'manikaran power limited': 'manikaranpowerltd.in',
  'switchfly': 'switchfly.com',
  'travelsees': 'travelsees.com',
  'wanna party': 'wannaparty.in',
  'bioport solutions': 'bioportsolution.com',
  'mobileprogramming': 'mobileprogramming.com',
  'valeur fabtex': 'valeurfabtex.com',
  'suntec web services': 'suntecindia.com',
  'chegg': 'chegg.com',
  'chegg india': 'chegg.com',
  'deel': 'deel.com',
  'telus digital': 'telusdigital.com',
  'smart working': 'smartworking.com',
  'iss stoxx': 'issgovernance.com',
  'ajay enterprises': 'ajayenterprises.com',
  'cosmohometech': 'cosmohometech.com',
  'posist': 'posist.com',
  'restroworks': 'restroworks.com',
  'air india sats': 'aisats.in',
  'air india sats airport services private limited (aisats)': 'aisats.in',
  'niit': 'niit.com',
  'agrim': 'agrim.app',
  'siterecon': 'siterecon.ai',
  'scrubsy': 'scrubsy.in',
  'titan capital': 'titancapital.vc',
  'saroj education group': 'seglko.org',
  'genelek technologies': 'genelek.com',
  'genelek technologies private limited': 'genelek.com',
  'fitfeast': 'fitfeast.in',
  'fitfeast (fitship private limited)': 'fitfeast.in',
  'g2mhub': 'g2mhub.com',
  'g2mhub global private limited': 'g2mhub.com',
  'bass n treble': 'bassntreble.com',
  'arihant publications': 'arihantbooks.com',
  'seasoul cosmetics': 'seasoulcosmetics.com',
  'seasoul cosmetics private limited': 'seasoulcosmetics.com',
  'marduk technologies': 'marduktechnologies.com',
  'tripoclan': 'tripoclan.com',
  'dhun solutions': 'dhun.solutions',
  'nauticon': 'nauticon.in',
  'nauticon private limited': 'nauticon.in',
  'cbai technologies': 'cbai.in',
  'cbai technologies private limited': 'cbai.in',
  'tvl media': 'tvlmedia.in',
  'pet project india': 'petproject.co.in',
  'pet project india private limited': 'petproject.co.in',
  'wigope technologies': 'wigope.com',
  'wigope technologies private limited': 'wigope.com',
  'assystem in india': 'assystem.com',
  'assystem': 'assystem.com',
  'ion': 'iongroup.com',
  'hr placers': 'hrplacers.com',
  'unibots': 'unibots.in',
  'virtusa': 'virtusa.com',
  'globallogic': 'globallogic.com',
  'cbre': 'cbre.co.in',
  'tower research capital': 'tower-research.com',
  'quest global': 'quest-global.com',
  'r1 rcm': 'r1rcm.com',
  'vertiv': 'vertiv.com',
  'expedia group': 'expediagroup.com',
  'expedia': 'expedia.com',
  'wsp in india': 'wsp.com',
  'wsp': 'wsp.com',
  'onified.ai': 'onified.ai',
  'trendai': 'trendai.io',
  'creato': 'creato.in',
  'ostocybersecurity': 'ostocber.com',
  'osto cybersecurity': 'ostocber.com',
  'mindrops': 'mindrops.com',
  'cadence': 'cadence.com',
  'yes italy edutech': 'yesitaly.in',
  'yes italy edutech pvt. ltd.': 'yesitaly.in',
  'starzen': 'starzen.in',
  'ascendion': 'ascendion.com',
  'vayuz technologies': 'vayuz.com',
  'thinkverge': 'thinkverge.com',
  'chumley': 'chumley.in',
  'skillbee': 'skillbee.com',
  'skillbee india private limited': 'skillbee.com',
  'teknowledge': 'teknowledge.com',
  'mott macdonald': 'mottmac.com',
  'alight solutions': 'alight.com',
  'dp world': 'dpworld.com',
  'air liquide': 'airliquide.com',
  'united airlines': 'united.com',
  'united airlines india knowledge center': 'united.com',

  // Global Tech & Enterprise Leaders
  'databricks': 'databricks.com',
  'servicenow': 'servicenow.com',
  'zscaler': 'zscaler.com',
  'snowflake': 'snowflake.com',
  'canva': 'canva.com',
  'airbnb': 'airbnb.com',
  'deloitte': 'deloitte.com',
  'hcltech': 'hcltech.com',
  'hcl technologies': 'hcltech.com',
  'openai': 'openai.com',
  'roblox': 'roblox.com',
  'mongodb': 'mongodb.com',
  'epam systems': 'epam.com',
  'epam': 'epam.com',
  'ust': 'ust.com',
  'kyndryl': 'kyndryl.com',
  'bairesdev': 'bairesdev.com',
  'tata consultancy services': 'tcs.com',
  'tcs': 'tcs.com',
  'mastercard': 'mastercard.com',
  'luxoft': 'luxoft.com',
  'amazon': 'amazon.com',
  'exl': 'exlservice.com',
  'natwest group': 'natwestgroup.com',
  'natwest': 'natwestgroup.com',
  'barclays': 'barclays.com',
  'adobe': 'adobe.com',
  'siemens': 'siemens.com',
  'siemens energy': 'siemens-energy.com',
  'accenture': 'accenture.com',
  'accenture in india': 'accenture.com',
  'ahead': 'thinkahead.com',
  'american express': 'americanexpress.com',
  'ericsson': 'ericsson.com',
  'simcorp': 'simcorp.com',
  'iris software': 'irissoftware.com',
  'iris software inc.': 'irissoftware.com',
  'sumo logic': 'sumologic.com',
  'agileengine': 'agileengine.com',
  'emerson': 'emerson.com',
  'bitwarden': 'bitwarden.com',
  'speechify': 'speechify.com',
  'thales': 'thalesgroup.com',
  'autozone': 'autozone.com',
  'honeywell': 'honeywell.com',
  'honeywell technologies': 'honeywell.com',
  'gartner': 'gartner.com',
  'schneider electric': 'se.com',
  'cvent': 'cvent.com',
  'moody\'s corporation': 'moodys.com',
  'moodys': 'moodys.com',
  'synchrony': 'synchrony.com',
  'stryker': 'stryker.com',
  'onespan': 'onespan.com',
  'numerix': 'numerix.com',
  's&p global': 'spglobal.com',
  'sp global': 'spglobal.com',
  'stripe': 'stripe.com',
  'epic games': 'epicgames.com',
  'grafana labs': 'grafana.com',
  'yugabyte': 'yugabyte.com',
};

/**
 * Clean a company name to its core brand token.
 * "Happiest Minds Technologies Private Limited" -> "happiest minds"
 * "Swiggy India Pvt Ltd" -> "swiggy"
 */
export function cleanBrandName(name: string | null | undefined): string {
  if (!name || typeof name !== 'string') return '';
  return name
    .toLowerCase()
    .replace(/\b(private\s+limited|pvt\.?\s*ltd\.?|limited|ltd\.?|llp|inc\.?|incorporated|corp\.?|corporation|technologies|solutions|services|group|international|india|technologies\s+private\s+limited)\b/gi, '')
    .replace(/[^\w\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Determine the canonical domain for a company name.
 */
export function getCanonicalCompanyDomain(name: string | null | undefined): string | null {
  if (!name || typeof name !== 'string') return null;
  const rawLower = name.trim().toLowerCase();

  // 1. Direct check if name has an embedded domain (e.g. "EaseMyTrip.com", "Attentive.ai", "Fairdeal.Market")
  const domainMatch = rawLower.match(/([a-z0-9-]+)\.(com|in|io|ai|co|org|net|market|tech|me|delivery|app|solutions)/i);
  if (domainMatch && domainMatch[0] && isRealCompanyDomain(domainMatch[0])) {
    return domainMatch[0].toLowerCase();
  }

  // 2. Direct dictionary match
  if (CANONICAL_DOMAINS[rawLower]) {
    return CANONICAL_DOMAINS[rawLower];
  }

  const brand = cleanBrandName(name);
  if (brand && CANONICAL_DOMAINS[brand]) {
    return CANONICAL_DOMAINS[brand];
  }

  // 3. Check prefix / token match
  for (const [key, domain] of Object.entries(CANONICAL_DOMAINS)) {
    if (rawLower.startsWith(key) || brand.startsWith(key)) {
      return domain;
    }
  }

  // 4. Default heuristic for clean brand tokens (e.g. "Swiggy" -> "swiggy.com", "Publicis Sapient" -> "publicissapient.com")
  const words = brand.split(/\s+/).filter(Boolean);
  if (words.length >= 1 && words.length <= 3) {
    const joined = words.join('');
    if (joined.length >= 3 && joined.length <= 30 && /^[a-z0-9]+$/i.test(joined)) {
      return `${joined}.com`;
    }
  }

  return null;
}

/**
 * Validate that a domain is not an ATS or aggregator host.
 */
export function isRealCompanyDomain(domain: string | null | undefined): boolean {
  if (!domain || typeof domain !== 'string') return false;
  const lower = domain.toLowerCase().trim().replace(/^www\./, '');
  if (!lower.includes('.') || lower.length < 4) return false;
  for (const blocked of BLOCKED_DOMAINS) {
    if (lower === blocked || lower.endsWith(`.${blocked}`)) {
      return false;
    }
  }
  return true;
}

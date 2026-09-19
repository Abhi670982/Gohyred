import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  isValidLogoUrl,
  extractDomain,
  getStartupLogoCandidateUrls,
  resolveStartupLogoUrl,
  getInitials,
  getInitialsScheme,
  markLogoUrlFailed,
  isLogoUrlFailed,
  markDomainFailed,
  isDomainFailed
} from '../lib/startup-radar/logo-resolver';
import { getCanonicalCompanyDomain } from '../lib/startup-radar/company-domains';

describe('Startup Radar Logo Resolution System', () => {
  it('should validate genuine logo URLs and reject third-party scrapers and invalid strings', () => {
    assert.equal(isValidLogoUrl('https://example.com/logo.png'), true);
    assert.equal(isValidLogoUrl('http://example.com/logo.png'), true);
    assert.equal(isValidLogoUrl('data:image/png;base64,iVBOR...'), true);
    assert.equal(isValidLogoUrl('/logos/custom.svg'), true);
    assert.equal(isValidLogoUrl('https://res.cloudinary.com/jobfusion/image/upload/v123/swiggy.png'), true);

    // Reject invalid strings
    assert.equal(isValidLogoUrl(''), false);
    assert.equal(isValidLogoUrl(null), false);
    assert.equal(isValidLogoUrl(undefined), false);
    assert.equal(isValidLogoUrl('null'), false);
    assert.equal(isValidLogoUrl('undefined'), false);
    assert.equal(isValidLogoUrl('a'), false);
    assert.equal(isValidLogoUrl('abc.png'), false);

    // Reject third-party speculative scrapers
    assert.equal(isValidLogoUrl('https://www.google.com/s2/favicons?domain=swiggy.com&sz=128'), false);
    assert.equal(isValidLogoUrl('https://t0.gstatic.com/faviconV2?client=SOCIAL&type=FAVICON&url=http://centricity.co.in&size=128'), false);
    assert.equal(isValidLogoUrl('https://unavatar.io/swiggy.com?fallback=false'), false);
    assert.equal(isValidLogoUrl('https://icons.duckduckgo.com/ip3/swiggy.com.ico'), false);
    assert.equal(isValidLogoUrl('https://centricity.co.in/favicon.ico'), false);
  });

  it('should accurately extract root domain from URLs and subdomains while blocking aggregators', () => {
    assert.equal(extractDomain('https://www.swiggy.com/about'), 'swiggy.com');
    assert.equal(extractDomain('careers.phonepe.com/jobs'), 'phonepe.com');
    assert.equal(extractDomain('https://jobs.lever.co/company'), null); // blocked ATS
    assert.equal(extractDomain('https://www.linkedin.com/jobs/view/123'), null); // blocked aggregator
  });

  it('should resolve curated canonical domains and not fabricate speculative domains for unknown companies', () => {
    assert.equal(getCanonicalCompanyDomain('Swiggy'), 'swiggy.com');
    assert.equal(getCanonicalCompanyDomain('Zomato Media Pvt Ltd'), 'zomato.com');
    assert.equal(getCanonicalCompanyDomain('Fujitsu'), 'fujitsu.com');
    assert.equal(getCanonicalCompanyDomain('The Nudge Institute'), 'thenudge.org');
    assert.equal(getCanonicalCompanyDomain('EaseMyTrip.com'), 'easemytrip.com');
    assert.equal(getCanonicalCompanyDomain('16alpha.in'), '16alpha.in');

    // Unknown companies without embedded domain or dictionary entry must return null
    assert.equal(getCanonicalCompanyDomain('Prodigy Health AI'), null);
    assert.equal(getCanonicalCompanyDomain('Agni Plywood'), null);
    assert.equal(getCanonicalCompanyDomain('Kapoor Creation'), null);
    assert.equal(getCanonicalCompanyDomain('Nedisha'), null);
    assert.equal(getCanonicalCompanyDomain('CompletelyUnknownStartupXYZ'), null);
  });

  it('should NOT generate Google favicon, Unavatar, DuckDuckGo, or .ico candidates for any startup', () => {
    const startup = {
      name: 'Centricity',
      domain: 'centricity.co.in',
      website: 'https://centricity.co.in',
      logoUrl: 'https://www.google.com/s2/favicons?domain=centricity.co.in&sz=128' // stale DB favicon
    };
    const candidates = getStartupLogoCandidateUrls(startup);
    assert.deepEqual(candidates, []);
    assert.equal(resolveStartupLogoUrl(startup), null);
    assert.equal(getInitials('Centricity'), 'C');
  });

  it('should prefer valid DB logoUrl as primary candidate when genuine', () => {
    const startup = {
      name: 'Custom Startup',
      logoUrl: 'https://res.cloudinary.com/demo/image/upload/custom-logo.png',
      domain: 'customstartup.com'
    };
    const candidates = getStartupLogoCandidateUrls(startup);
    assert.equal(candidates.length, 1);
    assert.equal(candidates[0], 'https://res.cloudinary.com/demo/image/upload/custom-logo.png');
    assert.equal(resolveStartupLogoUrl(startup), 'https://res.cloudinary.com/demo/image/upload/custom-logo.png');
  });

  it('should return empty candidate list and render initials for unknown companies without logo', () => {
    const startup = {
      name: 'Prodigy Health AI',
      logoUrl: null,
      domain: null,
      website: null
    };
    const candidates = getStartupLogoCandidateUrls(startup);
    assert.deepEqual(candidates, []);
    assert.equal(resolveStartupLogoUrl(startup), null);
    assert.equal(getInitials('Prodigy Health AI'), 'PH');
  });

  it('should track failed stored logos in session cache and exclude them from subsequent candidate lists', () => {
    const testUrl = 'https://res.cloudinary.com/demo/image/upload/broken-logo-404.png';
    assert.equal(isLogoUrlFailed(testUrl), false);

    markLogoUrlFailed(testUrl);
    assert.equal(isLogoUrlFailed(testUrl), true);

    const startup = {
      name: 'Broken Logo Company',
      logoUrl: testUrl,
      domain: 'brokenlogo.com'
    };
    const candidates = getStartupLogoCandidateUrls(startup);
    assert.deepEqual(candidates, []);
    assert.equal(resolveStartupLogoUrl(startup), null);
    assert.equal(getInitials('Broken Logo Company'), 'BL');
  });

  it('should track failed domains in session cache and exclude them', () => {
    const testDomain = 'failed-domain-xyz.com';
    assert.equal(isDomainFailed(testDomain), false);

    markDomainFailed(testDomain);
    assert.equal(isDomainFailed(testDomain), true);

    const startup = {
      name: 'Failed Domain Startup',
      domain: testDomain
    };
    const candidates = getStartupLogoCandidateUrls(startup);
    assert.deepEqual(candidates, []);
  });

  it('should extract consistent initials from single and multi-word company names', () => {
    assert.equal(getInitials('Swiggy'), 'S');
    assert.equal(getInitials('Zomato'), 'Z');
    assert.equal(getInitials('Urban Company'), 'UC');
    assert.equal(getInitials('Happiest Minds Technologies Private Limited'), 'HM');
    assert.equal(getInitials('S&P Global'), 'SG');
    assert.equal(getInitials('Dream11'), 'D');
    assert.equal(getInitials('Level AI'), 'LA');
    assert.equal(getInitials('Centricity'), 'C');
    assert.equal(getInitials('CCN News 24'), 'CN');
    assert.equal(getInitials('Unimonks'), 'U');
    assert.equal(getInitials('Agni Plywood'), 'AP');
    assert.equal(getInitials('Kapoor Creation'), 'KC');
    assert.equal(getInitials('The Nudge Institute'), 'TN');
    assert.equal(getInitials(''), '?');
    assert.equal(getInitials(null), '?');
  });

  it('should return deterministic color scheme for initials avatar', () => {
    const scheme1 = getInitialsScheme('Centricity');
    const scheme2 = getInitialsScheme('Centricity');
    assert.deepEqual(scheme1, scheme2);
    assert.ok(scheme1.bg.startsWith('linear-gradient'));
    assert.equal(scheme1.color, '#ffffff');
  });
});

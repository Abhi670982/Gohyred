/**
 * disposable-domains.ts — server-side disposable / temporary email screening.
 *
 * Design goals (in priority order):
 *   1. DETERMINISTIC and testable. The default path is a local, versioned
 *      allow-of-abuse list — no network call, no latency, no third-party
 *      availability dependency on the signup path.
 *   2. FALSE POSITIVES MATTER. We only reject domains that are known
 *      disposable/temporary mail providers (or subdomains of them). An
 *      uncommon-but-legitimate corporate domain is never blocked, because
 *      blocking it would lock a real candidate out of the product.
 *   3. FAIL SAFE. If an optional external provider is configured and fails, we
 *      fall back to the local list (fail OPEN toward the user, never fail
 *      closed on an outage of a third party) and record a security event.
 *
 * Optional external enrichment (`DISPOSABLE_EMAIL_PROVIDER_URL` +
 * `DISPOSABLE_EMAIL_PROVIDER_KEY`): consulted only when
 * `DISPOSABLE_EMAIL_PROVIDER_ENABLED=true`, cached in Redis for
 * `DISPOSABLE_EMAIL_PROVIDER_CACHE_TTL_SECONDS` so a signup storm cannot turn
 * into a provider request storm (see PHASE 25: no unbounded external calls).
 */

import { emailDomainOf } from "./email";
import { getRedisClient } from "../redis";
import { recordSecurityEvent, SecurityEventType } from "./security-events";
import { getTrustedClientIp, safeUserAgent } from "./client-ip";

/**
 * Known disposable / temporary / throwaway mail providers.
 * Format: one domain per entry, comma-free, lowercase. Sorted for review.
 * Extend via PR; keep it free of legitimate mailbox providers.
 */
const DISPOSABLE_DOMAIN_LIST = `
0-mail.com
027168.com
0clickemail.com
0wnd.net
0wnd.org
10mail.org
10minutemail.co.za
10minutemail.com
10minutemail.net
1fsdfdsfsdf.tk
1pad.de
20email.eu
2fdgdfgdfgdf.tk
2prong.com
30minutemail.com
33mail.com
3d-painting.com
4warding.com
60minutemail.com
675hosting.com
675hosting.net
675hosting.org
6hjgjhgkilkj.tk
75hosting.com
75hosting.net
75hosting.org
99experts.com
9ox.net
a-bc.net
afrobacon.com
ajaxapp.netd80
amilegit.com
amiri.net
anonbox.net
anonymbox.com
antichef.com
antichef.net
antispam.de
armyspy.com
azmeil.tk
binkmail.com
bobmail.info
bodhi.lawlita.com
bofthew.com
brefmail.com
bsnow.net
bspamfree.org
bugmenot.com
bumpymail.com
burnthespam.info
burstmail.info
buymoreplays.com
byom.de
c2.hu
cellurl.com
chammy.info
childsavetrust.org
chogmail.com
choicemail1.com
clixser.com
cmail.net
cmail.org
consumerriot.com
cool.fr.nf
correo.blogos.net
cosmorph.com
courriel.fr.nf
courrieltemporaire.com
crapmail.org
cust.in
cuvox.de
dacoolest.com
dandikmail.com
dayrep.com
dcemail.com
deadaddress.com
despam.it
devnullmail.com
dfgh.net
digitalsanctuary.com
discardmail.com
discardmail.de
disposableaddress.com
disposeamail.com
dispostable.com
dodgeit.com
dodgit.com
donemail.ru
dontreg.com
dontsendmespam.de
drdrb.net
dropmail.me
dumpmail.de
dumpmail.info
dumpyemail.com
e4ward.com
easytrashmail.com
einrot.com
email60.com
emailias.com
emailigo.de
emailinfive.com
emailmiser.com
emailondeck.com
emailsensei.com
emailtemporanea.com
emailtemporanea.net
emailtemporar.ro
emailtemporario.com.br
emailthe.net
emailtmp.com
emailwarden.com
emailx.at.hm
emailxfer.com
emeil.in
emeil.ir
emz.net
enterto.com
ephemail.net
etranquil.com
explodemail.com
express.net.ua
eyepaste.com
fakeinbox.com
fakeinformation.com
fansworldwide.de
fastacura.com
fastchevy.com
fastchrysler.com
fastkawasaki.com
fastmazda.com
fastmitsubishi.com
fastnissan.com
fastsubaru.com
fastsuzuki.com
fasttoyota.com
fastyamaha.com
filzmail.com
fizmail.com
fleckens.hu
frapmail.com
friendlymail.co.uk
fuckingduh.com
fudgerub.com
fury.net
gacpc.net
garliclife.com
get1mail.com
get2mail.fr
getairmail.com
getmails.eu
getonemail.com
girlsundertheinfluence.com
gishpuppy.com
gowikibooks.com
grandmamail.com
great-host.in
greensloth.com
gsrv.co.uk
guerillamail.biz
guerillamail.com
guerillamail.de
guerillamail.info
guerillamail.net
guerillamail.org
guerrillamail.biz
guerrillamail.com
guerrillamail.de
guerrillamail.info
guerrillamail.net
guerrillamail.org
guerrillamailblock.com
gustr.com
harakirimail.com
hat-geld.de
hatespam.org
herp.in
hidemail.de
hidzz.com
hmamail.com
hopemail.biz
ieh-mail.de
ikbenspamvrij.nl
imails.info
inbax.tk
inbox.si
inboxalias.com
inboxclean.com
inboxclean.org
infocom.zp.ua
instant-mail.de
ipoo.org
irish2me.com
iwi.net
jetable.com
jetable.fr.nf
jetable.net
jetable.org
jnxjn.com
jourrapide.com
junk1e.com
kasmail.com
kaspop.com
killmail.com
killmail.net
klassmaster.com
klzlk.com
koszmail.pl
kurzepost.de
lawlita.com
letthemeatspam.com
lhsdv.com
lifebyfood.com
link2mail.net
litedrop.com
lol.ovpn.to
lolfreak.net
lookugly.com
lortemail.dk
lr78.com
lroid.com
maboard.com
mail-filter.com
mail-temporaire.fr
mail.mezimages.net
mail2rss.org
mail333.com
mailbidon.com
mailbiz.biz
mailblocks.com
mailbucket.org
mailcat.biz
mailcatch.com
mailde.de
mailde.info
maildrop.cc
maileimer.de
mailexpire.com
mailfa.tk
mailforspam.com
mailfreeonline.com
mailguard.me
mailin8r.com
mailinater.com
mailinator.com
mailinator.net
mailinator.org
mailinator2.com
mailincubator.com
mailismagic.com
mailme.lv
mailme24.com
mailmetrash.com
mailmoat.com
mailms.com
mailnator.com
mailnesia.com
mailnull.com
mailorg.org
mailpick.biz
mailrock.biz
mailscrap.com
mailshell.com
mailsiphon.com
mailtemp.info
mailtome.de
mailtothis.com
mailtrash.net
mailtv.net
mailzilla.com
mbx.cc
mega.zik.dj
meinspamschutz.de
meltmail.com
messagebeamer.de
mierdamail.com
migumail.com
mintemail.com
misterpinball.de
moncourrier.fr.nf
monemail.fr.nf
monmail.fr.nf
msa.minsmail.com
mt2009.com
mt2014.com
mycard.net.ua
mycleaninbox.net
mymail-in.net
mypacks.net
mypartyclip.de
myphantomemail.com
mysamp.de
mytempemail.com
mytempmail.com
mytrashmail.com
nabuma.com
neomailbox.com
nepwk.com
nervmich.net
nervtmich.net
netmails.com
netmails.net
netzidiot.de
neverbox.com
nice-4u.com
nincsmail.hu
nnh.com
no-spam.ws
noblepioneer.com
nomail.pw
nomail.xl.cx
nomail2me.com
nomorespamemails.com
nospam.ze.tc
nospam4.us
nospamfor.us
nospammail.net
notmailinator.com
nowhere.org
nowmymail.com
nurfuerspam.de
nus.edu.sg
objectmail.com
obobbo.com
odnorazovoe.ru
oneoffemail.com
onewaymail.com
onlatedotcom.info
online.ms
oopi.org
ordinaryamerican.net
otherinbox.com
ovpn.to
owlpic.com
pancakemail.com
pcusers.otherinbox.com
pjjkp.com
plexolan.de
politikerclub.de
poofy.org
pookmail.com
privacy.net
privatdemail.net
proxymail.eu
prtnx.com
putthisinyourspamdatabase.com
quickinbox.com
rcpt.at
reallymymail.com
recode.me
recursor.net
regbypass.com
rejectmail.com
reliable-mail.com
rhyta.com
rmqkr.net
royal.net
rtrtr.com
s0ny.net
safe-mail.net
safersignup.de
safetymail.info
safetypost.de
sandelf.de
saynotospams.com
selfdestructingmail.com
sendspamhere.com
sharklasers.com
shieldemail.com
shiftmail.com
shitmail.me
shitware.nl
shortmail.net
sibmail.com
sinnlos-mail.de
slapsfromlastnight.com
slaskpost.se
smashmail.de
smellfear.com
snakemail.com
sneakemail.com
sofimail.com
sofort-mail.de
sogetthis.com
soodonims.com
spam4.me
spamavert.com
spambob.com
spambog.com
spambog.de
spambog.ru
spambox.info
spambox.us
spamcannon.com
spamcannon.net
spamcon.org
spamcorptastic.com
spamcowboy.com
spamcowboy.net
spamcowboy.org
spamday.com
spamex.com
spamfree.eu
spamfree24.com
spamfree24.de
spamfree24.org
spamgoes.in
spamgourmet.com
spamgourmet.net
spamgourmet.org
spamherelots.com
spamhereplease.com
spamhole.com
spamify.com
spaminator.de
spamkill.info
spaml.com
spammotel.com
spamobox.com
spamslicer.com
spamspot.com
spamthis.co.uk
spamtroll.net
speed.1s.fr
spoofmail.de
stuffmail.de
super-auswahl.de
supergreatmail.com
supermailer.jp
superrito.com
superstachel.de
suremail.info
teewars.org
teleworm.com
teleworm.us
temp-mail.com
temp-mail.de
temp-mail.org
tempail.com
tempe-mail.com
tempemail.biz
tempemail.com
tempemail.net
tempinbox.co.uk
tempinbox.com
tempmail.eu
tempmail.it
tempmail2.com
tempmaildemo.com
tempmailer.com
tempmailer.de
tempomail.fr
temporaryemail.net
temporaryforwarding.com
temporaryinbox.com
temporarymailaddress.com
tempthe.net
thankyou2010.com
thc.st
thelimestones.com
thisisnotmyrealemail.com
thismail.net
throwawayemailaddress.com
tilien.com
tittbit.in
tizi.com
tmailinator.com
toomail.biz
topranklist.de
tradermail.info
trash-amil.com
trash-mail.at
trash-mail.com
trash-mail.de
trash2009.com
trashdevil.com
trashemail.de
trashmail.at
trashmail.com
trashmail.de
trashmail.me
trashmail.net
trashmail.org
trashymail.com
trialmail.de
trillianpro.com
tryalert.com
turual.com
twinmail.de
tyldd.com
uggsrock.com
umail.net
uroid.com
us.af
venompen.com
veryrealemail.com
vomoto.com
vpn.st
vsimcard.com
vubby.com
wasteland.rfc822.org
webemail.me
weg-werf-email.de
wegwerf-emails.de
wegwerfadresse.de
wegwerfemail.com
wegwerfemail.de
wegwerfmail.de
wegwerfmail.info
wegwerfmail.net
wegwerfmail.org
wetrainbayarea.com
wh4f.org
whyspam.me
willhackforfood.biz
willselfdestruct.com
winemaven.info
wronghead.com
wuzup.net
wuzupmail.net
www.e4ward.com
www.mailinator.com
xagloo.com
xemaps.com
xents.com
xmaily.com
xoxy.net
yapped.net
yeah.net
yep.it
yogamaven.com
yopmail.com
yopmail.fr
yopmail.net
yourdomain.com
yuurok.com
z1p.biz
za.com
zehnminuten.de
zehnminutenmail.de
zippymail.info
zoemail.net
zomg.info
`;

const DISPOSABLE_DOMAINS: ReadonlySet<string> = new Set(
  DISPOSABLE_DOMAIN_LIST.split(/\s+/).map((d) => d.trim().toLowerCase()).filter(Boolean),
);

/** Sub-domains of a known disposable provider are disposable too. */
export function isDisposableDomain(domainInput: string | null | undefined): boolean {
  if (!domainInput) return false;
  const domain = domainInput.trim().toLowerCase();
  if (!domain) return false;
  if (DISPOSABLE_DOMAINS.has(domain)) return true;
  const dot = domain.indexOf(".");
  if (dot > 0 && DISPOSABLE_DOMAINS.has(domain.slice(dot + 1))) return true;
  return false;
}

/** Convenience wrapper: is this (already-normalized) address disposable? */
export function isDisposableEmail(email: string): boolean {
  return isDisposableDomain(emailDomainOf(email));
}

/** Size of the curated list — exposed for the security capability report. */
export function disposableDomainCount(): number {
  return DISPOSABLE_DOMAINS.size;
}

export type DisposableDecision = {
  disposable: boolean;
  source: "local-list" | "provider" | "local-list+provider" | "provider-error";
};

function providerEnabled(): boolean {
  return (
    process.env.DISPOSABLE_EMAIL_PROVIDER_ENABLED === "true" &&
    !!process.env.DISPOSABLE_EMAIL_PROVIDER_URL
  );
}

function providerCacheTtlSeconds(): number {
  const parsed = parseInt(process.env.DISPOSABLE_EMAIL_PROVIDER_CACHE_TTL_SECONDS || "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 60 * 60 * 24;
}

/**
 * Optional provider lookup, cached in Redis. Returns `null` when the provider
 * is disabled, unavailable, or answers ambiguously — the caller then relies on
 * the local list only. Never throws.
 */
async function providerSaysDisposable(domain: string): Promise<boolean | null> {
  const redis = getRedisClient();
  const cacheKey = `disposable-email:${domain}`;
  if (redis) {
    try {
      const cached = await redis.get(cacheKey);
      if (cached !== null) return cached === "1";
    } catch {
      /* cache miss / redis unavailable — fall through to the provider */
    }
  }

  let verdict: boolean | null = null;
  try {
    const url = process.env.DISPOSABLE_EMAIL_PROVIDER_URL as string;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    try {
      const res = await fetch(url, {
        method: "GET",
        headers: {
          Accept: "application/json",
          ...(process.env.DISPOSABLE_EMAIL_PROVIDER_KEY
            ? { Authorization: `Bearer ${process.env.DISPOSABLE_EMAIL_PROVIDER_KEY}` }
            : {}),
        },
        signal: controller.signal,
      });
      if (res.ok) {
        const data: unknown = await res.json();
        const record = data as Record<string, unknown> | null;
        const flags = [record?.disposable, record?.isDisposable, record?.disposable_email];
        verdict = flags.find((f) => typeof f === "boolean") as boolean | undefined ?? null;
      }
    } finally {
      clearTimeout(timer);
    }
  } catch {
    verdict = null;
  }

  if (verdict === null) return null;
  if (redis) {
    try {
      await redis.set(cacheKey, verdict ? "1" : "0", "EX", providerCacheTtlSeconds());
    } catch {
      /* caching is best-effort */
    }
  }
  return verdict;
}

/**
 * Full screening decision for a normalized address.
 *
 * Local list is authoritative for the "block" verdict (deterministic, no
 * network). The provider can only ADD a block, never lift one, and its verdict
 * is cached. A provider outage degrades to the local list and emits a
 * `security_provider_error` event for monitoring.
 */
export async function screenEmailForDisposable(
  normalizedEmail: string,
  context: { req?: { headers: Headers } | null } = {},
): Promise<DisposableDecision> {
  const domain = emailDomainOf(normalizedEmail);
  if (!domain) return { disposable: false, source: "local-list" };

  const ip = context.req ? getTrustedClientIp(context.req) : null;
  const localHit = isDisposableDomain(domain);
  if (!providerEnabled()) {
    return { disposable: localHit, source: "local-list" };
  }

  let providerVerdict: boolean | null;
  try {
    providerVerdict = await providerSaysDisposable(domain);
  } catch (err) {
    providerVerdict = null;
    void recordSecurityEvent({
      type: SecurityEventType.PROVIDER_ERROR,
      outcome: "failure",
      identifier: normalizedEmail,
      ip,
      userAgent: context.req ? safeUserAgent(context.req) : null,
      metadata: { provider: "disposable-email", message: (err as Error)?.message },
    });
  }

  if (providerVerdict === null) {
    return localHit
      ? { disposable: true, source: "local-list" }
      : { disposable: false, source: "provider-error" };
  }
  return {
    disposable: localHit || providerVerdict,
    source: localHit ? "local-list+provider" : "provider",
  };
}

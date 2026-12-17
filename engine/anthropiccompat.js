'use strict';
/**
 * #7206: providers whose own endpoint speaks Claude Code's API (DeepSeek first; GLM, MiniMax and Kimi are later rows of the
 * same table). An agent on one runs on the claude runner, pointed at the vendor's address with the person's key,
 * the way a Qwen agent (#5977, engine/qwenaccounts.js) runs on the codex runner pointed at its endpoint.
 *
 * An account is NOT a Claude account. It is a folder in the person's home, ~/.kosmos-<vendor>-<label>, holding
 * kosmos-vendor.json (mode 600): { "vendor": "deepseek", "model": "deepseek-chat", "key": "..." }; an AWS Bedrock account
 * (#9760) holds { vendor, model, profile, region } and no key. The folder is the
 * agent's CLAUDE_CONFIG_DIR, and it holds no Claude sign-in. Every path that judges a Claude account (the key check
 * against api.anthropic.com, the sign-in and usage readers, the machine banner) walks ~/.claude-* folders and never
 * sees this one, by construction. A Claude KEY account pointed at another address was rejected: adding its key asks
 * api.anthropic.com, which would refuse a DeepSeek key and receive it (#7206 survey, 22 such paths).
 *
 * The vendor's address is the table's, never the account file's: a person picks a vendor, not an address, so a
 * hand-edited ACCOUNT file cannot point an agent's key somewhere else. (The agent's own work-folder settings can set
 * Claude Code's environment, as they can for any agent; the agent already holds its key, so that is no new exposure.)
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const subscription = require('./subscription');
const inflight = require('./inflight');
const securewrite = require('./securewrite');

const STATE = subscription.STATE; // CONNECTED | NONE | UNKNOWN -- one vocabulary

/* One row per vendor. baseUrl is what Claude Code is pointed at (ANTHROPIC_BASE_URL). checkUrl is where the key is
   checked: the vendor's own model list, which answers a refused key with 401 and costs nothing (a message would
   cost the person a request). models[0] is the default. From the vendor's own documentation, checked by Kitty on
   2026-10-26 (#7206); a live run with a real key is still to be measured. */
const VENDORS = Object.freeze({
  deepseek: Object.freeze({
    id: 'deepseek',
    name: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/anthropic',
    checkUrl: 'https://api.deepseek.com/models',
    models: Object.freeze(['deepseek-chat', 'deepseek-reasoner']),
    keyPage: 'https://platform.deepseek.com/api_keys',
  }),
  /* #7206 slice 2a: GLM (Z.ai). The address and models are Z.ai's own Claude Code guide (docs.z.ai/devpack/tool/claude,
     read 2026-11-05: ANTHROPIC_BASE_URL https://api.z.ai/api/anthropic, the key as ANTHROPIC_AUTH_TOKEN, GLM-5.3 and
     GLM-5.3-Flash). The key is checked at the Coding Plan's model list, the endpoint Z.ai's docs give Coding Plan keys:
     measured with a made-up key, it answers 401. The Anthropic address cannot be the check: measured, it answers HTTP 200
     with {"code":401} in the body for any key and any path, so every key would read as accepted. A real key's 200 there
     is not measured yet (no key held); that is part of the switch-on measurement. */
  glm: Object.freeze({
    id: 'glm',
    name: 'Z.ai GLM',   // the menus' and the policy's name, so a person sees one name for it
    baseUrl: 'https://api.z.ai/api/anthropic',
    checkUrl: 'https://api.z.ai/api/coding/paas/v4/models',
    models: Object.freeze(['glm-5.3', 'glm-5.3-flash']),
    keyPage: 'https://z.ai/manage-apikey/apikey-list',
    /* 2b: the page knows it now (its key form, menus, setup row and words), so 2a's pageReady hold and its test-only
       override are gone: GLM is offered exactly when its own switch (compat-glm-on) is. */
  }),
  /* #7206 slice 3: MiniMax. The address and the key variable are MiniMax's own Claude Code guide
     (platform.minimax.io/docs/token-plan/claude-code, read 2026-11-05: ANTHROPIC_BASE_URL https://api.minimax.io/anthropic,
     the key as ANTHROPIC_AUTH_TOKEN, model MiniMax-M3.1-Flash). MiniMax's pages name different models (M3, M3.1-Flash,
     M2.7), so the id is the Claude Code page's and is on the switch-on checklist. checkUrl is the platform's model
     list. Measured 2026-11-05 with a made-up key only: 401 there with a Bearer key. A real key's answer there is not
     measured (no key held); that is the switch-on checklist's first item. Off until its own switch
     (compat-minimax-on) exists. */
  minimax: Object.freeze({
    id: 'minimax',
    name: 'MiniMax',
    baseUrl: 'https://api.minimax.io/anthropic',
    checkUrl: 'https://api.minimax.io/v1/models',
    models: Object.freeze(['MiniMax-M3.1-Flash']),
    keyPage: 'https://platform.minimax.io/console/plan',
  }),
  /* #9793: Kimi (Moonshot's platform). From Moonshot's platform guide for Claude Code
     (platform.kimi.ai/docs/guide/claude-code-kimi, read 2026-12-03): ANTHROPIC_BASE_URL https://api.moonshot.ai/anthropic,
     the key as ANTHROPIC_AUTH_TOKEN, and kimi-k3 as the model it sets (kimi-k3.1-pro is named there too). Not the
     Kimi Code membership (kimi.com), which has another address and another kind of key; the form says which key this
     is. No real key's model list has been read: the ids are on the switch-on checklist (.claude/plans/kimi-9793.md).
     Measured 2026-12-03 with a made-up key only: 401 at checkUrl with a Bearer key. Off until its own switch
     (compat-kimi-on) exists. */
  kimi: Object.freeze({
    id: 'kimi',
    name: 'Kimi',
    baseUrl: 'https://api.moonshot.ai/anthropic',
    checkUrl: 'https://api.moonshot.ai/v1/models',
    models: Object.freeze(['kimi-k3', 'kimi-k3.1-pro']),
    keyPage: 'https://platform.kimi.ai/console/api-keys',
  }),
  /* kosmos#9760 piece 1: Claude models on the person's own AWS Bedrock. A row of another KIND: the account holds no
     key at all, only the name of an AWS profile the person already signed in with (`aws sso login` or a credentials
     file) and a region. Claude Code selects Bedrock itself (CLAUDE_CODE_USE_BEDROCK=1) and signs every request with
     that profile, so there is no address to point it at (baseUrl and checkUrl are null) and nothing for Kosmos to
     hold. The model ids are the US cross-region inference profiles Claude Code 2.1.351 names for Bedrock (read from
     the installed program 2026-12-17), so the regions are the US ones those profiles serve. No live AWS account has
     answered yet: the first real call, and a live check, wait for Josh to name the AWS account (#9760, 12-17). Off
     until its switch (compat-bedrock-on) is created. The agent runs with that profile for all its work, so it can use
     whatever the profile allows in AWS, not only Bedrock: piece 1b's form asks for a profile limited to Bedrock. */
  bedrock: Object.freeze({
    id: 'bedrock',
    name: 'AWS Bedrock',
    kind: 'aws',
    baseUrl: null,
    checkUrl: null,
    models: Object.freeze(['us.anthropic.claude-sonnet-5-5', 'us.anthropic.claude-opus-5-5', 'us.anthropic.claude-haiku-5-5']),
    regions: Object.freeze(['us-east-1', 'us-east-2', 'us-west-2']),
    tiers: Object.freeze({ sonnet: 'us.anthropic.claude-sonnet-5-5', opus: 'us.anthropic.claude-opus-5-5', haiku: 'us.anthropic.claude-haiku-5-5' }),
    keyPage: null,
  }),
});

/* #9760: what an account of a vendor holds: 'key' (a key sent to the vendor's address; every row before Bedrock) or
   'aws' (an AWS profile name and a region; no secret). */
function kindOf(v) { return v && v.kind === 'aws' ? 'aws' : 'key'; }

/* Review 2: the vendor for an id, from the table's OWN keys only. A plain lookup also finds inherited names
   ("constructor", "toString"), so a hand-edited file naming one would have thrown inside list() and taken the whole
   account list down. */
function vendorOf(id) {
  return typeof id === 'string' && Object.prototype.hasOwnProperty.call(VENDORS, id) ? VENDORS[id] : null;
}

/**
 * #7206 slice 1b (Splinter, 2026-10-26 14:28): whether vendor providers show ANYWHERE a person can reach (Settings,
 * setup, creating or switching an agent, the add route). OFF by default: Claude Code at a vendor's address with only a
 * key, in an empty config folder (no login, no onboarding stop, no anthropic.com traffic) has not been measured on a
 * real run, and nothing unproven ships to a person. It is turned on, after that measurement, by a support switch rather
 * than a setting, the mirror of Meta Muse's off switch (engine/musestatus.js): a marker file in the Kosmos data folder,
 * one per vendor (DeepSeek's is compat-providers-on, see markerFor), read by the board and by every agent's launch alike. (No environment
 * variable: an agent's launchd job never carries one, review 3.) A Mac only: the Windows
 * launch does not point an agent at a vendor yet. Read on every check, so creating or deleting the marker needs no
 * restart.
 */
const ON_MARKER = 'compat-providers-on';   // DeepSeek's switch alone since slice 2a (markerFor); its name is kept, so no board moves
/* #7206 slice 2a review 1: one switch per vendor, so measuring one vendor and switching it on never turns on another
   that nobody has measured. DeepSeek keeps the original marker; every later row has its own, compat-<id>-on. */
function markerFor(id) { return id === 'deepseek' ? ON_MARKER : 'compat-' + id + '-on'; }
/**
 * enabled(platform, vendor): with a vendor, whether THAT vendor is offered; with none, whether any is (for the routes
 * that refuse before they know which). An unknown vendor is never on.
 */
function enabled(platform = process.platform, vendor) {
  if (platform !== 'darwin') return false;
  /* 2a review 4: "any vendor" is asked by leaving the vendor out entirely. A vendor slot passed but empty (a caller whose
     vendor came back undefined) is off, never "any": a missing vendor must fail closed. */
  if (arguments.length >= 2 && vendor === undefined) return false;
  const ids = vendor === undefined ? Object.keys(VENDORS) : (vendorOf(vendor) ? [vendor] : []);
  /* 1b review 3: the marker is the ONLY on-state. An environment variable reached the board but never an agent's launchd
     job (its plist carries a fixed environment), so an agent made with it on could not start. The marker is read by
     both, from the data folder. An unreadable data folder leaves it off: off is the default. */
  try { return ids.some((id) => fs.existsSync(path.join(require('./store').ROOT, markerFor(id)))); } catch { return false; }
}
/* Whether any vendor is offered: for the routes that refuse before they know which. Named, so "any" is never an empty
   vendor by accident. */
function anyEnabled(platform = process.platform) { return enabled(platform); }
/* The sentence every refusal uses while the switch is off. */
const NOT_YET = 'is not available in Kosmos yet';
function notYet(vendor) { const v = vendorOf(vendor); return `${v ? v.name : 'That provider'} ${NOT_YET}`; }

/* A function, not a const (the #1337 rule): a caller may set AGENT_WORKFORCE_HOME after requiring this module. */
function homeDir() { return process.env.AGENT_WORKFORCE_HOME || os.homedir(); }

/* Review (slice 1b): NOT kosmos-endpoint.json, which marks a Qwen home (qwenaccounts.isEndpointHome reads any folder
   holding it as Qwen's), so a vendor folder could never be mistaken for one. */
const ENDPOINT_BASENAME = 'kosmos-vendor.json';
function dirPrefix(vendor) { return '.kosmos-' + vendor + '-'; }
function forgottenPrefix(vendor) { return '.removed-kosmos-' + vendor + '-'; }
function endpointFile(dir) { return path.join(path.resolve(String(dir || '')), ENDPOINT_BASENAME); }

/** The vendor a folder's NAME says it belongs to, or null. */
function vendorOfName(dir) {
  if (!dir) return null;
  const base = path.basename(path.resolve(String(dir)));
  for (const id of Object.keys(VENDORS)) {
    if (base.startsWith(dirPrefix(id)) && base.length > dirPrefix(id).length) return id;
  }
  return null;
}

/**
 * Why a stored account cannot be used, in words a person can act on, or null when it can. The same check guards what
 * is stored and what is read back, so a hand-edited file is refused before the launch line too.
 */
function accountProblem(ep) {
  const e = ep && typeof ep === 'object' ? ep : {};
  const v = vendorOf(e.vendor);
  if (!v) return 'it names no provider Kosmos knows';
  if (!v.models.includes(e.model)) return `${v.name} has no model called ${String(e.model || '').slice(0, 60) || '(none)'}`;
  if (kindOf(v) === 'aws') {
    /* #9760: a Bedrock account is a profile and a region, never a key: one in the file is refused, so a key can never
       be stored here by a hand edit or an old form and then sit unused on disk. */
    if (e.key !== undefined && e.key !== null && e.key !== '') return `a ${v.name} account holds no key: it uses an AWS profile you are signed in with`;
    const prof = String(e.profile == null ? '' : e.profile);
    if (!prof) return `it names no AWS profile`;
    /* An AWS profile name, including the @ / : + = , that SSO profile names often carry, and never a space, a quote, a
       control character or anything else that is not one printable token. It reaches the pane as one argument
       (a tmux -e pair), never through a shell. */
    if (!/^[A-Za-z0-9._@\/:+=,-]{1,64}$/.test(prof)) return 'that does not look like an AWS profile name: use letters, digits and . _ - @ / : + = , only';
    if (!v.regions.includes(e.region)) return `${v.name} is not offered here in ${String(e.region || '').slice(0, 30) || '(no region)'}; pick one of ${v.regions.join(', ')}`;
    return null;
  }
  const k = String(e.key == null ? '' : e.key);
  if (!k) return `it has no ${v.name} key`;
  if (/[\s\u0000-\u001f\u007f]/.test(k)) return 'that does not look like a key: a key has no spaces, line breaks or control characters in it';
  /* Review 1: printable ASCII only. Any other character cannot be sent in a header at all, so the check would read it
     as "could not reach" and store it, and the agent would fail later inside Claude Code. */
  if (!/^[\x21-\x7e]+$/.test(k)) return 'that does not look like a key: a key is plain letters, digits and symbols';
  if (k.length > 4096) return 'that key is too long';
  return null;
}

function normalize(ep) {
  if (kindOf(vendorOf(ep.vendor)) === 'aws') return { vendor: String(ep.vendor), model: String(ep.model), profile: String(ep.profile), region: String(ep.region) };
  return { vendor: String(ep.vendor), model: String(ep.model), key: String(ep.key) };
}

/**
 * Read an account. Four outcomes kept distinct: absent (no file), unreadable (cannot be read or parsed), invalid (it
 * parses but accountProblem refuses it, with the reason), ok. A vendor in the file that disagrees with the folder's
 * name is invalid: the name is what every other reader goes by.
 */
function readAccount(dir) {
  /* Review 4: ONE answer to "is this an account" for every reader (list, check, delete, launch): neither the folder
     nor its file may be a link. The launch refused a linked file while the list followed it, so they disagreed. */
  try { if (fs.lstatSync(path.resolve(String(dir || ''))).isSymbolicLink()) return { kind: 'invalid', because: 'its folder is a link' }; } catch { /* absent: below */ }
  try { if (fs.lstatSync(endpointFile(dir)).isSymbolicLink()) return { kind: 'invalid', because: 'its settings file is a link' }; } catch { /* absent: below */ }
  let raw;
  try { raw = fs.readFileSync(endpointFile(dir), 'utf8'); } catch (e) {
    return e && e.code === 'ENOENT' ? { kind: 'absent' } : { kind: 'unreadable' };
  }
  let ep;
  try { ep = JSON.parse(raw); } catch { return { kind: 'unreadable' }; }
  const problem = accountProblem(ep);
  if (problem) return { kind: 'invalid', because: problem };
  const named = vendorOfName(dir);
  if (named && named !== ep.vendor) return { kind: 'invalid', because: 'its folder and its settings name different providers' };
  return { kind: 'ok', account: normalize(ep) };
}

/** True when an account home is one of these: named like one. Used wherever the question is "is this agent on a
    vendor endpoint" (the status and sign-in exemptions), so a folder whose file went missing is still one and fails
    closed at launch, never judged as a Claude home. */
function isCompatHome(dir) { return vendorOfName(dir) !== null; }

function rowFor(dir) {
  const vendor = vendorOfName(dir);
  if (!vendor) return null;
  const got = readAccount(dir);
  if (got.kind === 'absent') return null;
  const v = vendorOf(vendor);
  const acct = got.kind === 'ok' ? got.account : null;
  return {
    provider: vendor,
    providerName: v.name,
    dir,
    label: path.basename(dir).slice(dirPrefix(vendor).length),
    isDefault: false,
    email: null,
    authMode: kindOf(v) === 'aws' ? 'aws' : 'key',   // #9760: the page learns 'aws' in piece 1b
    keyTail: acct && typeof acct.key === 'string' && acct.key.length >= 16 ? acct.key.slice(-4) : null,   // never a large share of a short key
    ...(kindOf(v) === 'aws' ? {
      awsProfile: acct ? acct.profile : null, awsRegion: acct ? acct.region : null,
      // #9760: true when the folder was named by Kosmos from the profile and region, false when a name was given
      awsNamed: !!acct && path.basename(dir).slice(dirPrefix(vendor).length) === awsLabel(acct.profile, acct.region),
    } : {}),
    model: acct ? acct.model : null,
    accountProblem: got.kind === 'ok' ? null : (got.because || 'we could not read this account'),
  };
}

/** Every account of one vendor (or of every vendor, when vendor is omitted) on this computer. READ, never asserted. */
function list(vendor) {
  const out = [];
  let entries = [];
  try { entries = fs.readdirSync(homeDir()); } catch { entries = []; }
  for (const name of entries.sort()) {
    const dir = path.join(homeDir(), name);
    const v = vendorOfName(dir);
    if (!v || (vendor && v !== vendor)) continue;
    let st = null;
    try { st = fs.lstatSync(dir); } catch { st = null; }
    if (!st || !st.isDirectory()) continue; // a symlink or a file named like an account is not one
    /* Review 2: one folder Kosmos cannot read never takes the list down with it. */
    let row = null;
    try { row = rowFor(dir); } catch { row = null; }
    if (row) out.push(row);
  }
  return out;
}

function cleanLabel(label) {
  return String(label == null ? '' : label).trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
}

/** #9760: the label a Bedrock account added with no name is stored under: its profile and region. A profile name the
    label cannot spell exactly (capitals, or . _ @ / : + = ,) gets 8 hex characters of its sha256, so two different
    profiles (Acme and acme, a/b and a-b) never share a folder. */
function awsLabel(profile, region) {
  const p = String(profile == null ? '' : profile);
  return cleanLabel(p + '-' + String(region == null ? '' : region))
    + (cleanLabel(p) === p ? '' : '-' + require('node:crypto').createHash('sha256').update(p).digest('hex').slice(0, 8));
}

/** The account folder for a vendor and label, or a refusal. */
function dirForLabel(vendor, label) {
  if (!vendorOf(vendor)) return { ok: false, because: 'Kosmos does not know that provider' };
  const slug = cleanLabel(label);
  if (!slug) return { ok: false, because: 'give this account a name using letters, numbers or dashes' };
  return { ok: true, label: slug, dir: path.join(homeDir(), dirPrefix(vendor) + slug) };
}

/**
 * Write an account (creating the folder). Refuses a symlinked folder, so the key can never land through a planted
 * link, and a folder whose name names another vendor. Through securewrite.writeSecret: mode 600, flushed before the
 * rename.
 */
function storeAccount(dir, ep) {
  const problem = accountProblem(ep);
  if (problem) throw new Error(problem);
  const d = path.resolve(String(dir || ''));
  if (vendorOfName(d) !== ep.vendor) throw new Error('an account folder must be named for its provider');
  let st = null;
  try { st = fs.lstatSync(d); } catch { st = null; }
  if (st && st.isSymbolicLink()) throw new Error('an account directory must not be a symlink');
  fs.mkdirSync(d, { recursive: true, mode: 0o700 });
  securewrite.writeSecret(endpointFile(d), JSON.stringify(normalize(ep), null, 2) + '\n', 0o600);
}

/* ---- live check ------------------------------------------------------------ */

let fetcher = null;
function setFetcher(fn) { fetcher = typeof fn === 'function' ? fn : null; }

/** GET the vendor's model list with the key. Never returns a raw error message, never follows a redirect. */
async function askModels(vendor, key, timeoutMs) {
  const f = fetcher || (async (url, init) => {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), timeoutMs || 5000);
    try {
      const res = await fetch(url, { ...init, redirect: 'manual', signal: ctl.signal });
      let body = null;
      try { body = await res.json(); } catch { body = null; }
      return { status: res.status, body };
    } finally { clearTimeout(t); }
  });
  try {
    return await f(vendorOf(vendor).checkUrl, { method: 'GET', headers: { authorization: 'Bearer ' + key } }, timeoutMs);
  } catch (err) {
    return { status: 0, body: null, unreachable: true, timedOut: !!(err && err.name === 'AbortError') };
  }
}

/**
 * The live verdict for a key. CONNECTED: the vendor answered and lists the model. NONE only on the vendor's own
 * positive answer: it refuses the key (401/403), or lists models and this one is not among them. Anything else is
 * UNKNOWN, never a guessed NONE.
 */
async function validateLive(ep, opts) {
  const v = vendorOf(ep.vendor);
  if (kindOf(v) === 'aws') return awsProfileCheck(ep);
  const r = await askModels(ep.vendor, ep.key, opts && opts.timeoutMs);
  if (r.unreachable && r.timedOut) return { state: STATE.UNKNOWN, because: v.name + ' did not answer in time' };
  if (r.unreachable) return { state: STATE.UNKNOWN, because: 'we could not reach ' + v.name };
  if (r.status === 401 || r.status === 403) return { state: STATE.NONE, because: v.name + ' did not accept this key' };
  if (r.status !== 200) return { state: STATE.UNKNOWN, because: `we asked ${v.name} for its models and it answered ${r.status || 'nothing usable'}` };
  const data = r.body && Array.isArray(r.body.data) ? r.body.data : null;
  if (!data) return { state: STATE.UNKNOWN, because: v.name + ' answered, but not with a list of models' };
  const ids = data.map((m) => (m && typeof m.id === 'string' ? m.id : '')).filter(Boolean);
  if (ids.includes(ep.model)) return { state: STATE.CONNECTED, because: `${v.name} accepted the key and has ${ep.model}` };
  return { state: STATE.NONE, because: `${v.name} accepted the key but does not offer ${ep.model}` };
}

/* The default files only: the launch removes AWS_CONFIG_FILE and AWS_SHARED_CREDENTIALS_FILE (LAUNCH_VARS), so the
   agent reads ~/.aws. Read from homeDir(), the person's home (AGENT_WORKFORCE_HOME overrides it, as it does for the
   account folders); the agent's AWS SDK reads its own $HOME, which is the same folder when that override is unset. */
function awsProfileNames() {
  const names = new Set();
  let readAny = false;
  const files = [
    [path.join(homeDir(), '.aws', 'config'), true],
    [path.join(homeDir(), '.aws', 'credentials'), false],
  ];
  for (const [file, isConfig] of files) {
    let text;
    try { text = fs.readFileSync(file, 'utf8'); readAny = true; } catch { continue; }
    for (const line of text.split(/\r?\n/)) {
      const m = /^\s*\[\s*([^\]]+?)\s*\]\s*(?:[#;].*)?$/.exec(line);   // a trailing # or ; comment is allowed
      if (!m) continue;
      const sec = m[1];
      if (isConfig) {
        if (sec === 'default') names.add('default');
        else { const pm = /^profile\s+(\S+)$/.exec(sec); if (pm) names.add(pm[1]); }
      } else names.add(sec);
    }
  }
  return { names, readAny };
}
/* #9760: a Bedrock account's check, LOCAL in this slice. It asks only whether the profile is one the person's AWS
   files name (~/.aws/config "[profile x]" or "[default]", ~/.aws/credentials "[x]"); it reads section names and nothing
   else, and never sends anything. So it can say NONE for a profile that does not exist and never CONNECTED: whether
   AWS accepts the profile, and offers the model there, is a live check that needs a signed request and a real account
   (#9760 piece 1c). */
function awsProfileCheck(ep) {
  const { names, readAny } = awsProfileNames();
  /* #9760: profileMissing / profileFound say which answer this is, so the page never decides by these words. */
  if (!readAny) return { state: STATE.NONE, profileMissing: true, because: `this computer has no AWS settings yet, so the profile ${ep.profile} does not exist here` };
  if (!names.has(ep.profile)) return { state: STATE.NONE, profileMissing: true, because: `this computer's AWS settings have no profile called ${ep.profile}` };
  return { state: STATE.UNKNOWN, profileFound: true, because: 'Set up' };   // #9760: Mona's pass 12-17, it does not claim AWS said yes
}

const CACHE_MS = 20000;
const UNREACHABLE_CACHE_MS = 60000;
const LIST_TIMEOUT_MS = 1500;
const liveCache = new Map();

/** checkLive for a stored account. opts.cached: answer from a recent answer for the same account. */
async function checkLive(dir, opts) {
  const got = readAccount(dir);
  if (got.kind === 'absent') return { state: STATE.NONE, checkedLive: true, because: 'nobody has set up this account yet' };
  if (got.kind === 'unreadable') return { state: STATE.UNKNOWN, checkedLive: true, because: 'we could not read this account' };
  if (got.kind === 'invalid') return { state: STATE.NONE, checkedLive: true, because: got.because };
  /* Review 5: a hash, so the cache holds no second copy of the key. */
  const key = path.resolve(String(dir)) + '\u0000' + require('node:crypto').createHash('sha256').update(JSON.stringify(got.account)).digest('hex');
  const hit = liveCache.get(key);
  const ttl = hit && hit.value && hit.value.state === STATE.UNKNOWN ? UNREACHABLE_CACHE_MS : CACHE_MS;
  if (opts && opts.cached && hit && Date.now() - hit.at >= 0 && Date.now() - hit.at < ttl) return hit.value;
  const value = { ...(await validateLive(got.account, { timeoutMs: opts && opts.timeoutMs })), checkedLive: true };
  liveCache.set(key, { at: Date.now(), value });
  return value;
}
function resetLiveCacheForTest() { liveCache.clear(); }

async function listLiveNow(vendor) {
  /* #7206 2a review 2: only accounts whose vendor's own switch is on are checked. Filtering after the check hid the row
     but had already sent its key to the vendor. */
  return Promise.all(list(vendor).filter((row) => enabled(process.platform, row.provider)).map(async (row) => {
    try {
      return { ...row, connection: await module.exports.checkLive(row.dir, { cached: true, timeoutMs: LIST_TIMEOUT_MS }) };
    } catch {
      return { ...row, connection: { state: STATE.UNKNOWN, checkedLive: true, because: 'we could not check this account just now' } };
    }
  }));
}
const listLive = inflight.collapse(listLiveNow);

/* ---- forget and remove ------------------------------------------------------ */

/* There is no default vendor account (every one is a named folder). Present for callers written for every keyed
   provider, such as the server's account delete, which compare a folder with the provider's default. */
function defaultDir() { return null; }

/* What kind of credential an account holds, in the shape the other providers' identityOf answers. */
function identityOf(dir) {
  if (readAccount(dir).kind === 'absent') return null;
  return { authMode: kindOf(vendorOf(vendorOfName(dir))) === 'aws' ? 'aws' : 'key' };   // #9760: as rowFor says it
}

/** Shared guards for forget and remove: a real vendor account folder directly in this home, not a symlink, not in use. */
function guard(dir, usedBy) {
  const home = path.resolve(homeDir());
  const clean = path.resolve(String(dir == null ? '' : dir));
  const vendor = vendorOfName(clean);
  const notOurs = 'that is not a provider account on this computer';
  if (path.dirname(clean) !== home || !vendor) return { because: notOurs };
  let st = null;
  try { st = fs.lstatSync(clean); } catch { st = null; }
  if (st && !st.isDirectory()) return { because: notOurs };
  const agents = (Array.isArray(usedBy) ? usedBy : []).filter((n) => typeof n === 'string' && n);
  if (agents.length) {
    return {
      usedBy: agents,
      because: agents.length === 1
        ? `${agents[0]} is set up to run on this account. Move it to another account or remove it first.`
        : `${agents.length} agents are set up to run on this account: ${agents.join(', ')}. Move them to another account or remove them first.`,
    };
  }
  if (!st) return { gone: true, clean };
  /* The name is not the account: a name-shaped folder with no account file is not ours to move or delete. */
  if (readAccount(clean).kind === 'absent') return { because: notOurs };
  return { clean, vendor, label: path.basename(clean).slice(dirPrefix(vendor).length) };
}

/** Forget an account without deleting it: rename its folder aside so it stops being listed (reversible). */
function forgetAccount(dir, usedBy) {
  const g = guard(dir, usedBy);
  if (g.gone) return { ok: true, forgotten: false, because: 'that account is already gone from this computer' };
  if (!g.clean) return { ok: false, forgotten: false, ...(g.usedBy ? { usedBy: g.usedBy } : {}), because: g.because };
  const home = path.resolve(homeDir());
  let target = path.join(home, forgottenPrefix(g.vendor) + g.label);
  for (let n = 2; fs.existsSync(target) && n < 500; n += 1) target = path.join(home, `${forgottenPrefix(g.vendor)}${g.label}-${n}`);
  if (fs.existsSync(target)) return { ok: false, forgotten: false, because: 'we could not find a free name to move that account to' };
  try { fs.renameSync(g.clean, target); } catch { return { ok: false, forgotten: false, because: 'we could not move that account out of the way' }; }
  return { ok: true, forgotten: true, movedTo: target, wasDefault: false, because: null };
}

/** Delete an account's folder (and its key) from this computer. Irreversible; the UI asks first. */
function removeAccount(dir, usedBy) {
  const g = guard(dir, usedBy);
  if (g.gone) return { ok: true, removed: false, because: 'that account is already gone from this computer' };
  if (!g.clean) return { ok: false, removed: false, ...(g.usedBy ? { usedBy: g.usedBy } : {}), because: g.because };
  try { fs.rmSync(g.clean, { recursive: true, force: true }); } catch { return { ok: false, removed: false, because: 'we could not delete that account from this computer' }; }
  return { ok: true, removed: true, wasDefault: false, because: null };
}

/* ---- launch ----------------------------------------------------------------- */

/* Every variable the launch owns (ANTHROPIC_*, Claude Code's provider switches, and since #9760 the AWS ones). The supervisor UNSETS each it does not set (the AWS ones on a Bedrock launch only): the tmux server's
   global environment and Windows' whole-environment copy can carry one into every Claude pane (#7206 survey), and an
   inherited ANTHROPIC_API_KEY or base URL would send this agent, and its key, somewhere else. */
const LAUNCH_VARS = Object.freeze([
  'ANTHROPIC_BASE_URL', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_API_KEY', 'ANTHROPIC_MODEL',
  'ANTHROPIC_SMALL_FAST_MODEL', 'ANTHROPIC_DEFAULT_SONNET_MODEL', 'ANTHROPIC_DEFAULT_OPUS_MODEL',
  'ANTHROPIC_DEFAULT_HAIKU_MODEL', 'ANTHROPIC_CUSTOM_HEADERS', 'ANTHROPIC_BETAS', 'CLAUDE_CODE_SUBAGENT_MODEL',
  /* Review 1: Claude Code's other provider switches (any one makes it ignore the base URL) and its own sign-in token. */
  'CLAUDE_CODE_USE_BEDROCK', 'CLAUDE_CODE_USE_VERTEX', 'CLAUDE_CODE_USE_FOUNDRY', 'CLAUDE_CODE_OAUTH_TOKEN',
  /* #9760 round 5: Claude Code's other provider switches and their addresses and keys, read from the installed program
     (2.1.351): any one could move an agent off the provider its account names. Removed for every launch. */
  'CLAUDE_CODE_USE_MANTLE', 'CLAUDE_CODE_USE_ANTHROPIC_AWS', 'CLAUDE_CODE_USE_GATEWAY',
  'CLAUDE_CODE_USE_ANTHROPIC_GOOGLE_CLOUD', 'ANTHROPIC_BEDROCK_MANTLE_BASE_URL', 'ANTHROPIC_AWS_BASE_URL',
  'ANTHROPIC_AWS_API_KEY', 'CLAUDE_CODE_SKIP_MANTLE_AUTH', 'ANTHROPIC_BEDROCK_REGION_PREFIX',
  'ANTHROPIC_BEDROCK_SERVICE_TIER',
  /* #9760: the AWS side. Any of these inherited would decide which AWS identity, file, address or region a Bedrock agent
     uses (an access key beats the profile). A Bedrock launch sets the profile, the region and the Bedrock switch itself
     and removes the rest. The supervisor removes the AWS_* names on a Bedrock launch only: Claude Code reads them only on
     Bedrock (CLAUDE_CODE_USE_BEDROCK is removed for every other launch), and a key vendor's agent keeps the AWS settings
     its own tool work was given. AWS_CA_BUNDLE is kept, so a Bedrock agent behind a company TLS proxy can still reach
     AWS. */
  'AWS_PROFILE', 'AWS_DEFAULT_PROFILE', 'AWS_REGION', 'AWS_DEFAULT_REGION', 'AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY',
  'AWS_SESSION_TOKEN', 'AWS_BEARER_TOKEN_BEDROCK', 'AWS_CONFIG_FILE', 'AWS_SHARED_CREDENTIALS_FILE',
  'ANTHROPIC_BEDROCK_BASE_URL', 'CLAUDE_CODE_SKIP_BEDROCK_AUTH', 'ANTHROPIC_SMALL_FAST_MODEL_AWS_REGION',
  'AWS_WEB_IDENTITY_TOKEN_FILE', 'AWS_ROLE_ARN', 'AWS_ROLE_SESSION_NAME', 'AWS_CONTAINER_CREDENTIALS_FULL_URI',
  'AWS_CONTAINER_CREDENTIALS_RELATIVE_URI', 'AWS_CONTAINER_AUTHORIZATION_TOKEN', 'AWS_CONTAINER_AUTHORIZATION_TOKEN_FILE',
  'AWS_ENDPOINT_URL', 'AWS_ENDPOINT_URL_BEDROCK', 'AWS_ENDPOINT_URL_BEDROCK_RUNTIME', 'AWS_ENDPOINT_URL_SSO',
  'AWS_ENDPOINT_URL_SSO_OIDC', 'AWS_ENDPOINT_URL_STS', 'AWS_EC2_METADATA_SERVICE_ENDPOINT',
  'AWS_EC2_METADATA_SERVICE_ENDPOINT_MODE', 'AWS_EC2_METADATA_DISABLED', 'AWS_IGNORE_CONFIGURED_ENDPOINT_URLS',
  'AWS_USE_FIPS_ENDPOINT', 'AWS_USE_DUALSTACK_ENDPOINT',
  /* Set, not removed: Claude Code's own background requests (updates, error reports) are not sent to Anthropic. */
  'CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC',
]);

/**
 * What the supervisor sets to point Claude Code at the vendor: { ok, env, model } or { ok: false, because } (the
 * supervisor then refuses to start the agent, rather than starting Claude Code against Anthropic with no sign-in).
 * The model goes to --model as well, since the supervisor's own --model would otherwise send a claude-* id.
 */
function launchEnv(dir) {
  const named = vendorOfName(dir);
  const refuse = (because) => ({ ok: false, because: `this ${named ? vendorOf(named).name + ' ' : ''}account cannot be used: ${because}` });
  const got = readAccount(dir);   // refuses a linked folder or settings file itself (review 4)
  if (got.kind !== 'ok') {
    const nothing = named && kindOf(vendorOf(named)) === 'aws' ? 'it has no AWS profile set up' : 'it has no key set up';
    return refuse(got.kind === 'invalid' ? got.because : (got.kind === 'absent' ? nothing : 'its settings file could not be read'));
  }
  const a = got.account;
  const v = vendorOf(a.vendor);
  if (kindOf(v) === 'aws') {
    /* #9760: Claude Code on Bedrock, signed with the person's own profile. No address and no token: neither exists. */
    return {
      ok: true,
      model: a.model,
      env: {
        CLAUDE_CODE_USE_BEDROCK: '1',
        AWS_PROFILE: a.profile,
        AWS_REGION: a.region,
        ANTHROPIC_MODEL: a.model,
        ANTHROPIC_SMALL_FAST_MODEL: v.tiers.haiku,
        ANTHROPIC_DEFAULT_SONNET_MODEL: v.tiers.sonnet,
        ANTHROPIC_DEFAULT_OPUS_MODEL: v.tiers.opus,
        ANTHROPIC_DEFAULT_HAIKU_MODEL: v.tiers.haiku,
        CLAUDE_CODE_SUBAGENT_MODEL: a.model,
        CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
      },
    };
  }
  return {
    ok: true,
    model: a.model,
    env: {
      ANTHROPIC_BASE_URL: v.baseUrl,
      ANTHROPIC_AUTH_TOKEN: a.key,
      ANTHROPIC_MODEL: a.model,
      ANTHROPIC_SMALL_FAST_MODEL: a.model,
      ANTHROPIC_DEFAULT_SONNET_MODEL: a.model,
      ANTHROPIC_DEFAULT_OPUS_MODEL: a.model,
      ANTHROPIC_DEFAULT_HAIKU_MODEL: a.model,
      CLAUDE_CODE_SUBAGENT_MODEL: a.model,
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    },
  };
}

/* The supervisor's entry: `node anthropiccompat.js launch-env <dir>` prints NAME=VALUE pairs NUL-separated (exit 0),
   the names to unset first being LAUNCH_VARS less what the account sets, which the supervisor works out from its own
   copy of the list (and it keeps the AWS ones off a key vendor's list); or the refusal sentence (exit 2). Any other failure prints a sentence
   too (exit 3), never a stack trace the supervisor would drop. */
if (require.main === module) {
  try {
    const [verb, dir] = process.argv.slice(2);
    if (verb !== 'launch-env') process.exit(64);
    /* 1b review 2: the switch is a kill switch too. An agent made while it was on does not start with its key once it is
       off (a restart, a crash loop, a hand-edited job): the supervisor refuses the launch with this sentence. */
    /* '' (never on) for a folder no vendor names, never undefined, which would mean "is any vendor on". */
    if (!enabled(process.platform, vendorOfName(dir) || '')) {
      const v = vendorOf(vendorOfName(dir));
      process.stdout.write(`${notYet(v ? v.id : '')}, so this agent was not started on it`);
      process.exit(2);
    }
    const r = launchEnv(dir);
    if (!r.ok) { process.stdout.write(r.because); process.exit(2); }
    process.stdout.write(Object.entries(r.env).map(([k, val]) => k + '=' + val).join('\0') + '\0');
  } catch {
    process.stdout.write('Kosmos could not read this account');
    process.exit(3);
  }
}

module.exports = {
  STATE, VENDORS, ENDPOINT_BASENAME, LAUNCH_VARS, vendorOf, kindOf, awsProfileCheck,
  enabled, anyEnabled, notYet, ON_MARKER, markerFor,
  homeDir, dirPrefix, forgottenPrefix, endpointFile, vendorOfName, isCompatHome, accountProblem, readAccount,
  list, cleanLabel, awsLabel, dirForLabel, storeAccount,
  setFetcher, askModels, validateLive, checkLive, listLive, resetLiveCacheForTest,
  defaultDir, identityOf, forgetAccount, removeAccount,
  launchEnv,
};

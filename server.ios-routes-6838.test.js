'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * #7055 (slice 6 of the iPhone plan, #6838): the board still answers every route the iPhone app calls.
 *
 * Once screens are native, the phone reads the board's routes directly, so renaming or dropping one breaks the phone
 * silently: nothing on the board side calls the route any more, and the phone's own suites read captured JSON, not a
 * live board. This test finds every route the app and its notification extension send to the board, with the method
 * each uses, boots a sandboxed board, and asks it for each one. A route counts as answered when the board's reply
 * differs from its reply to a made-up sibling path, measured here rather than assumed, so a route that exists but
 * 404s for an unknown agent ("no such agent") still counts, and a route that has gone does not.
 *
 * How routes are found (review 5: heuristics over route strings kept missing new shapes, so this counts REQUESTS):
 * every place the app builds a request (URLRequest(, URLRequest.init(, NSMutableURLRequest(, or a URLSession fetch
 * or Data(contentsOf:) from a URL) must account for
 * itself, in one of four ways:
 *   1. a board route: its whole "/api/..." route is in URL(string: on the same line; read automatically;
 *   2. another service: the coordinator's /v1 paths or account pages, the relay gate's /_kosmos, an https URL whose
 *      host is written out with nothing joined, or a path joined onto the coordinator, in its argument; skipped;
 *   3. a web view navigation (webView.load(URLRequest(...))): a page, not an API call; skipped;
 *   4. anything else: declared in SITES below, with the routes it sends and source text that pins them.
 * A request that fits none of these fails the test, however its URL was built. A method is read only from the
 * request's own variable (r.httpMethod for var r = URLRequest(...)), and every httpMethod in the app must belong to a
 * request, so a method can never be credited to the wrong request, and every URL swap must belong to a request
 * found here or a SITES file. And every "/api/..." route written anywhere in the
 * app must be used by a request on its own line or tied to a SITES entry, so a route sent some other way (a URL
 * built first and fetched later, say) is reported rather than missed. A route read in place must be the whole route:
 * only its base, ! or ? and .absoluteURL may follow it, no method set in a branch, no URL replaced later; a helper declared in SITES has every
 * caller's argument checked, so a new route passed through it is not silent either. The coordinator's and relay's routes live in other
 * repos; the phone's links into board PAGES (/?tab=...) are a contract with web/index.html, not with server.js.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-iosroutes-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_FAKE_PANES = path.join(SANDBOX, 'panes.txt');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
// The accounts and Claude config the board reads, in the sandbox too (review 2: parity with the sibling tests).
process.env.AGENT_WORKFORCE_HOME = path.join(SANDBOX, 'home');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');

require('./test-support/faketmux-win').serveOnWindows();   // kosmos#8378: fake tmux's reads on Windows, where its script cannot run
const { start, server } = require('./server');

// Every Swift file under ios/ except the logic suites' own (their fixtures name routes the app never calls) and
// ios/tools (kosmos#9727: programs run by hand on a Mac, never built into the app; signin-live talks to the Kosmos+
// sign-in server, not to a board).
const IOS = path.join(__dirname, 'ios');
function swiftFiles(dir = IOS) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === 'LogicTests' || (dir === IOS && e.name === 'tools') ? [] : swiftFiles(p);
    return e.name.endsWith('.swift') ? [p] : [];
  });
}
// Today: 12 requests name their board route in place; far fewer means the parser stopped matching.
const FLOOR = 10;

/* Requests whose URL is built away from the request (category 4), one entry per request, matched by its text. Each
   names the routes it sends; pins are source text (comments excluded) that ties those routes to the code. method is
   what the request sets: a literal, none (GET), or 'variable', in which case callers lists every caller's method. */
const SITES = [
  // kosmos#11471: the marketplace's art, a file the board serves, asked for only for a key and piece its layout names.
  { file: 'ios/Kosmos/MarketLogic.swift', text: 'var r = URLRequest(url: URL(string: "/market-art/\\(key)-\\(piece).webp", relativeTo: mac)!.absoluteURL)', method: 'GET',
    routes: ['GET /market-art/month-end-close-hero.webp'], pins: ['["hero", "tile", "icon"].contains(piece)'] },
  // kosmos#11478: /giphy's picture, accepted only as the board's /api/gifs/image?url= path the search returned.
  { file: 'ios/Kosmos/ComposerLogic.swift', text: 'let r = URLRequest(url: u.absoluteURL)', method: 'GET',
    routes: ['GET /api/gifs/image'], pins: ['static let imagePrefix = "/api/gifs/image?url="'] },
  // kosmos#11478: /giphy's Send copies the GIF into an agent's chat or a project's room.
  { file: 'ios/Kosmos/ComposerLogic.swift', text: 'var r = URLRequest(url: url)', method: 'POST',
    routes: ['POST /api/agent/x/gif', 'POST /api/project/x/gif'], pins: ['let url = URL(string: "/api/\\(scope.rawValue)/\\(name)/gif"', 'enum Scope: String { case agent, project }'] },
  // kosmos#11730: Talk's "How is it going?" reads the Mac's sentence on what the agent is doing; the session is percent-encoded first.
  { file: 'ios/Kosmos/TalkLogic.swift', text: 'var r = URLRequest(url: url)', method: 'GET',
    routes: ['GET /api/agent/x/progress'], pins: ['URL(string: "/api/agent/\\(seg)/progress"'] },
  // kosmos#10161: Leave it for a missed run; the project id is percent-encoded before the URL is built.
  { file: 'ios/Kosmos/TasksLogic.swift', text: 'var r = URLRequest(url: url.absoluteURL)', method: 'POST',
    routes: ['POST /api/project/x/task/1/missed-leave'], pins: ['URL(string: "/api/project/\\(id)/task/\\(number)/missed-leave"'] },
  // kosmos#8626: an OpenAI account's models, for the provider switch's model menu (the board's fillSwitchModel).
  { file: 'ios/Kosmos/AgentInfoLogic.swift', text: 'var r = URLRequest(url: url)', method: 'GET',
    routes: ['GET /api/accounts/openai/models'], pins: ['URLComponents(url: URL(string: "/api/accounts/openai/models"', 'URLQueryItem(name: "dir"'] },
  { file: 'ios/Kosmos/BoardRoom.swift', text: 'var r = URLRequest(url: url)', method: 'GET',
    routes: ['GET /api/project/x/room'], pins: ['URLComponents(url: URL(string: "/api/project/\\(project)/room"'] },
  // kosmos#7810: one agent's conversation, the whole window or (?tail=N) only its newest messages.
  { file: 'ios/Kosmos/BoardLogic.swift', text: 'var thread = URLRequest(url: url)', method: 'GET',
    routes: ['GET /api/agent/x/thread', 'GET /api/agent/x/thread?tail=30'],
    pins: ['URLComponents(url: URL(string: "/api/agent/\\(session)/thread"', 'URLQueryItem(name: "tail"'] },
  // A chat file and its thumbnail: the path comes from the board, accepted only as /api/attachment/<24 hex>[/preview].
  // kosmos#7864: and a link preview's picture, the same request, accepted only as the board's /api/unfurl/image?url= path.
  { file: 'ios/Kosmos/BoardLogic.swift', text: 'var r = URLRequest(url: url)', method: 'GET',
    routes: ['GET /api/attachment/000000000000000000000000', 'GET /api/attachment/000000000000000000000000/preview',
      'GET /api/unfurl/image'],
    pins: ['let prefix = "/api/attachment/"', '$0 == url + "/preview"', '$0.hasPrefix("/api/unfurl/image?url=")'],
    callers: { pattern: /\battachmentRequest\(mac:[^,]+,\s*path:\s*([^)]+)\)/g, every: /\battachmentRequest\(/g,
      skip: /\bfunc\s+attachmentRequest\(/, expect: ['a.url', 'path'], scope: 'app' } },
  // kosmos#11129: a direct conversation's current decision, pinned or unpinned. dmPinPost sends both; its two callers
  // pass their route as a literal, so a new caller or a changed route fails here.
  { file: 'ios/Kosmos/BoardLogic.swift', text: 'var r = URLRequest(url: URL(string: path, relativeTo: mac)!.absoluteURL)', method: 'POST',
    routes: ['POST /api/agent/x/thread/pin', 'POST /api/agent/x/thread/unpin'],
    pins: ['dmPinPost(mac: mac, path: "/api/agent/\\(session)/thread/pin"', 'dmPinPost(mac: mac, path: "/api/agent/\\(session)/thread/unpin"'],
    callers: { pattern: /\bdmPinPost\(mac:[^,]+,\s*path:\s*("[^"]*")/g, every: /\bdmPinPost\(/g,
      skip: /\bfunc\s+dmPinPost\(/, expect: ['"/api/agent/\\(session)/thread/pin"', '"/api/agent/\\(session)/thread/unpin"'], scope: 'file' } },
  // The phone's notification switches: read with GET, written with PUT, through request(_:method:).
  { file: 'ios/Kosmos/SettingsLogic.swift', text: 'var r = URLRequest(url: url, cachePolicy', method: 'variable',
    routes: ['GET /api/phone-notify', 'PUT /api/phone-notify'], pins: ['URL(string: "/api/phone-notify"'],
    callers: { pattern: /\brequest\(\s*[^,()]+,\s*method:\s*([^,)]+)/g, every: /\brequest\(/g, skip: /\bfunc\s+request\(/,
      expect: ['"GET"', '"PUT"'], scope: 'file' } },
  // kosmos#8959 slice D1a: the computer's Automation settings. Each box's route is a literal in Box.path, read with GET
  // and written with its writeMethod (POST for the general settings, PUT for the rest), through request(_:_:method:body:).
  { file: 'ios/Kosmos/AutomationLogic.swift', text: 'var r = URLRequest(url: url, cachePolicy', method: 'variable',
    routes: ['GET /api/settings', 'POST /api/settings', 'GET /api/heartbeat-setting', 'PUT /api/heartbeat-setting', 'GET /api/agycap-setting', 'PUT /api/agycap-setting', 'GET /api/workcap-setting', 'PUT /api/workcap-setting', 'GET /api/limits', 'PUT /api/limits', 'GET /api/feedback-setting', 'PUT /api/feedback-setting', 'GET /api/community-setting', 'PUT /api/community-setting', 'GET /api/agent-language', 'PUT /api/agent-language', 'GET /api/recommender-setting', 'PUT /api/recommender-setting', 'GET /api/assigner-setting', 'PUT /api/assigner-setting'],
    pins: ['case .autoSave: return "/api/settings"', 'case .prompter: return "/api/heartbeat-setting"', 'case .geminiCap: return "/api/agycap-setting"', 'case .accountCap: return "/api/workcap-setting"', 'case .messages: return "/api/limits"', 'case .dailyReport: return "/api/feedback-setting"', 'case .community: return "/api/community-setting"', 'case .language: return "/api/agent-language"', 'case .recommender: return "/api/recommender-setting"', 'case .assigner: return "/api/assigner-setting"', 'var writeMethod: String { self == .autoSave ? "POST" : "PUT" }'],
    callers: { pattern: /\brequest\(\s*[^,()]+,\s*[^,()]+,\s*method:\s*([^,)]+)/g, every: /\brequest\(/g, skip: /\bfunc\s+request\(/,
      expect: ['"GET"', 'box.writeMethod'], scope: 'file' } },
  // The notification extension: a notification's words, and an agent's picture (the request to "/" gets the board's
  // picture path, accepted only as /api/agent/<x>/avatar; kosmos#7345: a notice with no words asks the same route for
  // the session the push names).
  { file: 'ios/KosmosNotice/NoticeLogic.swift', text: 'var r = URLRequest(url: url, cachePolicy', method: 'GET',
    routes: ['GET /api/phone/notice', 'GET /api/agent/x/avatar'],
    pins: ['path.hasPrefix("/api/agent/"), path.hasSuffix("/avatar")'],
    callers: { pattern: /\brequest\(host:[^,]+,\s*path:\s*("[^"]*"|[\w.]+)/g, every: /\brequest\(host:/g,
      skip: /\bfunc\s+request\(host:/, expect: ['"/"', '"/api/agent/\\(session)/avatar"', '"/api/phone/notice"'], scope: 'file' } },
  // kosmos#7074: a task's page. The URL is built by taskRoute (the task number is a real number here, since the board's
  // routes take only digits); every caller passes its route's last part as a literal ("close", "reopen", "seen",
  // "activity"), so a new one changes the callers and fails here. As for the other SITES files, the whole file is then
  // exempt from the URL-swap check (accepted: no request in it swaps its URL).
  { file: 'ios/Kosmos/TaskPageLogic.swift', text: 'var press = URLRequest(url: url)', method: 'POST',
    routes: ['POST /api/project/x/task/1/close', 'POST /api/project/x/task/1/reopen'],
    pins: ['URL(string: "/api/project/\\(project)/task/\\(number)/\\(tail)"'],
    callers: { pattern: /\btaskRoute\(mac:[^,]+,\s*project:[^,]+,\s*number:[^,]+,\s*("[^"]*"|[^)]+)\)/g, every: /\btaskRoute\(/g,
      skip: /\bfunc\s+taskRoute\(/, expect: ['"close"', '"reopen"', '"seen"', '"activity"', '"message"', '"due"', '"text"', '"hold"', '"repeat"', '"receipt"', '"undo"', '"built"',
        '"part/\\(part)/who"', '"part/\\(part)/close"', '"part/\\(part)/reopen"', '"parts"', '"hold-shown"'], scope: 'app' } },
  // kosmos#8958 slice B1 (and B3: how often it repeats): a message on the task, its due date and its words, through one POST helper (taskPost); each
  // caller names its route by the literal taskRoute is given.
  { file: 'ios/Kosmos/TaskPageLogic.swift', text: 'var r = URLRequest(url: url)', method: 'POST',
    routes: ['POST /api/project/x/task/1/message', 'POST /api/project/x/task/1/due', 'POST /api/project/x/task/1/text',
      'POST /api/project/x/task/1/repeat', 'POST /api/project/x/task/1/undo', 'POST /api/project/x/task/1/parts',
      'POST /api/project/x/task/1/part/1/who', 'POST /api/project/x/task/1/part/1/close', 'POST /api/project/x/task/1/part/1/reopen', 'POST /api/project/x/task/1/built',
      'POST /api/project/x/task/1/hold-shown'],   // kosmos#12072
    pins: ['taskRoute(mac: mac, project: project, number: number, "message")', 'taskRoute(mac: mac, project: project, number: number, "due")',
      'taskRoute(mac: mac, project: project, number: number, "text")', 'taskRoute(mac: mac, project: project, number: number, "repeat")',
      'taskPost(taskRoute(mac: mac, project: project, number: number, "undo")', 'taskPost(taskRoute(mac: mac, project: project, number: number, "parts")',
      'taskRoute(mac: mac, project: project, number: number, "part/\\(part)/who")', 'taskRoute(mac: mac, project: project, number: number, "part/\\(part)/close")',
      'taskRoute(mac: mac, project: project, number: number, "part/\\(part)/reopen")',
      'taskPost(taskRoute(mac: mac, project: project, number: number, "built")',
      'taskPost(taskRoute(mac: mac, project: project, number: number, "hold-shown")'] },
  // kosmos#8958 slice B2: Put on hold / Take off hold.
  { file: 'ios/Kosmos/TaskPageLogic.swift', text: 'var hold = URLRequest(url: url)', method: 'POST',
    routes: ['POST /api/project/x/task/1/hold'], pins: ['taskRoute(mac: mac, project: project, number: number, "hold")'] },
  { file: 'ios/Kosmos/TaskPageLogic.swift', text: 'var seen = URLRequest(url: url)', method: 'POST',
    routes: ['POST /api/project/x/task/1/seen'], pins: ['taskRoute(mac: mac, project: project, number: number, "seen")'] },
  { file: 'ios/Kosmos/TaskPageLogic.swift', text: 'var activity = URLRequest(url: url)', method: 'GET',
    routes: ['GET /api/project/x/task/1/activity'], pins: ['taskRoute(mac: mac, project: project, number: number, "activity")'] },
  { file: 'ios/Kosmos/TaskPageLogic.swift', text: 'var receipt = URLRequest(url: url)', method: 'GET',
    routes: ['GET /api/project/x/task/1/receipt'], pins: ['taskRoute(mac: mac, project: project, number: number, "receipt")'] },
  // kosmos#8958 slice B5: what an undo would do (doing it goes through taskPost, above).
  { file: 'ios/Kosmos/TaskPageLogic.swift', text: 'var plan = URLRequest(url: url)', method: 'GET',
    routes: ['GET /api/project/x/task/1/undo'], pins: ['taskRoute(mac: mac, project: project, number: number, "undo")'] },
  // kosmos#7679: an agent's and a project's Files. filesRequest builds one GET from the path its owner picks (the newest
  // few, a folder, or a project's list); a listed file downloads through fetchFile (attachmentRequest above) from the
  // path filesDownloadPath builds, so those two routes are this file's too.
  { file: 'ios/Kosmos/FilesLogic.swift', text: 'var r = URLRequest(url: url)', method: 'GET',
    routes: ['GET /api/agent/x/files', 'GET /api/agent/x/files/browse', 'GET /api/project/x/documents',
      'GET /api/agent/x/files/download', 'GET /api/project/x/file-download'],
    pins: ['path = "/api/agent/\\(session)/files/browse"', 'path = "/api/agent/\\(session)/files"',
      'path = "/api/project/\\(id)/documents"', 'base = "/api/agent/\\(s)/files/download"',
      'base = "/api/project/\\(id)/file-download"'] },
];
/* A SITES entry's callers (review 6): every call of the helper, in every app file, has its argument read, and the set
   of arguments must equal expect; a call the pattern cannot read is a problem too. So a new route passed to a helper
   is never silent. scope 'file' is for a private helper, which only its own file can call. */

const REQUEST = /\bURLRequest(?:\.init)?\(|\bNSMutableURLRequest\(|\.(?:data|download|bytes)\(from:|\.(?:dataTask|downloadTask)\(with:\s*URL\(|contentsOf:\s*URL\(string:/g;
// An https URL counts only with its host written out and nothing interpolated or joined (review 8: the Mac itself is
// reached as https://<address>).
const OTHER_SERVICE = /URL\(string: "(\/(v1\/|_kosmos\/|account"|delete-account")|https?:\/\/[A-Za-z0-9.-]+(\/[^"\\]*)?"\s*\))|\bcoordinator\.appendingPathComponent\(/;
// An absolute URL that carries a board path is the board, never another service (review 6).
const ABSOLUTE_BOARD = /"https?:\/\/[^"]*\/api\//;
const PAGE_LOAD = /\bwebView\??\.load\(URLRequest\($/;   // tested on the text before the request
const SETS_METHOD = /\bhttpMethod\s*=(?!=)/;
const FUNC = /^\s*(@\w+(\([^)]*\))?\s+)*((static|private|fileprivate|public|internal|open|mutating|override|final|nonisolated|class|required|convenience)\s+)*func\s/;

/* What a request at (line i, column at) does to itself, read only from its own variable, inside its scope (brace depth
   on string-blanked code), before the variable is bound again or a function starts: the method it sets (claiming
   that line), whether the method is set inside a branch of its scope or after an early exit (reviews 6, 7: the other
   path keeps GET), and
   whether its URL is reassigned after it is built. */
function requestAt(code, bare, i, at, claimed) {
  const out = { method: 'GET', conditional: false, urlSet: false };
  // Bound by var/let, or by a bare reassignment of an existing variable (review 7).
  const bound = code[i].slice(0, at).match(/(?:\b(?:var|let)\s+|^\s*)(\w+)\s*(?::\s*[\w.?]+\s*)?=\s*$/);
  if (!bound) return out;
  const name = bound[1];
  const setsAt = new RegExp(`\\b${name}\\.httpMethod\\s*=(?!=)`);
  const value = new RegExp(`\\b${name}\\.httpMethod\\s*=\\s*("([A-Z]+)"|(\\w+))`);
  const urlAt = new RegExp(`\\b${name}\\.url\\s*=(?!=)`);
  let depth = 0, exited = false;
  for (let j = i; j < Math.min(bare.length, i + 60); j++) {
    const line = j === i ? bare[j].slice(at) : bare[j];
    // The variable bound again (with or without var/let) or a new function ends this request's scope (review 7).
    if (j > i && (FUNC.test(line) || new RegExp(`(\\b(var|let)\\s+|^\\s*)${name}\\s*=(?!=)`).test(line))) break;
    // The request returned before the method is set means it can also go out without it (reviews 7, 8: only an
    // exit that returns this request counts, not an unrelated guard or a return inside a closure).
    if (j > i && new RegExp(`\\breturn\\s+${name}\\b`).test(line)) exited = true;
    if (urlAt.test(line)) { out.urlSet = true; claimed.add(`url:${j}`); }
    if (setsAt.test(line) && !claimed.has(j)) {
      claimed.add(j);
      const m = (j === i ? code[j].slice(at) : code[j]).match(value);
      out.method = m && m[2] ? m[2] : 'variable';
      if (depth > 0 || exited) out.conditional = true;
    }
    for (const ch of line) { if (ch === '{') depth++; else if (ch === '}') depth--; }
    if (depth < 0) break;
  }
  return out;
}

/* The text of a request's own argument: from the opening parenthesis at the site to its match (review 7: a URL
   elsewhere on the line must not decide what this request is). */
function argumentOf(line, at) {
  const open = line.indexOf('(', at);
  for (let k = open, depth = 0; k >= 0 && k < line.length; k++) {
    if (line[k] === '(') depth++;
    else if (line[k] === ')' && --depth === 0) return line.slice(open, k + 1);
  }
  return line.slice(open < 0 ? at : open);
}

/* Every board route the app sends, from the given Swift files ({ rel, text }), and every problem found. */
function routesFrom(files) {
  const found = new Map();
  const problems = [];
  const matchedSites = new Set();
  let inPlace = 0;
  const consumed = new Set();
  const scanned = files.map(({ rel, text }) => ({ rel, ...scanSwift(text) }));
  for (const { rel, code, bare } of scanned) {
    const claimed = new Set();
    bare.forEach((line, i) => {
      for (const site of line.matchAll(REQUEST)) {
        const at = site.index;
        const where = `${rel}:${i + 1}`;
        if (PAGE_LOAD.test(code[i].slice(0, at + 'URLRequest('.length))) continue;
        const req = requestAt(code, bare, i, at, claimed);
        const lits = routeLiterals(code[i]);
        const arg = argumentOf(code[i], at);
        if (ABSOLUTE_BOARD.test(arg)) { problems.push(`${where}: a full https URL with a board path; write the route as "/api/..." relative to the Mac`); continue; }
        if (lits.length > 1) { problems.push(`${where}: ${lits.length} board routes on one line; give each request its own line`); continue; }
        if (lits.length === 1) {
          const { lit, at: litAt, end } = lits[0];
          consumed.add(`${rel}:${i}:${litAt}`);   // reported or read here, never reported again as unused
          if (!/URL\(string:\s*$/.test(code[i].slice(0, litAt))) { problems.push(`${where}: ${lit} is not built with URL(string:) on the request's line; write it that way or add the request to SITES`); continue; }
          // Only these may follow the literal (review 8, an allowlist where review 6 had a denylist): the base it is
          // relative to, ! or ?, and .absoluteURL, then the request's own ) or its next argument. Anything else (a
          // join, an appended component, query items) changes the route this test would ask for.
          if (!/^"\s*(,\s*relativeTo:\s*[\w.]+\s*)?\)\s*[!?]?\s*(\.absoluteURL)?\s*[,)]/.test(code[i].slice(end))) { problems.push(`${where}: ${lit} is extended after the literal; write the whole route as one "/api/..." string`); continue; }
          if (req.method === 'variable') { problems.push(`${where}: ${lit} sets its method from a variable; add the request to SITES with its callers`); continue; }
          if (req.conditional) { problems.push(`${where}: ${lit} sets its method inside a branch, so it sends two methods; add the request to SITES`); continue; }
          if (req.urlSet) { problems.push(`${where}: ${lit} has its URL replaced after it is built; add the request to SITES`); continue; }
          inPlace++;
          if (!found.has(`${req.method} ${lit}`)) found.set(`${req.method} ${lit}`, where);
          continue;
        }
        if (OTHER_SERVICE.test(arg)) continue;
        const decl = SITES.filter((d) => d.file === rel && code[i].includes(d.text));
        if (decl.length !== 1) { problems.push(`${where}: a request this test cannot read (its URL is built elsewhere); add it to SITES with the routes it sends, or name its service in OTHER_SERVICE`); continue; }
        const d = decl[0];
        if (matchedSites.has(d)) { problems.push(`${where}: a second request matches the SITES entry for ${d.text}; make each entry's text unique`); continue; }
        matchedSites.add(d);
        const joined = code.join('\n');
        for (const pin of d.pins) if (!joined.includes(pin)) problems.push(`${rel}: no longer has ${pin}; update SITES for ${d.routes.join(', ')}`);
        if (d.method === 'variable' ? req.method !== 'variable' : req.method !== d.method) problems.push(`${where}: sets ${req.method}, SITES says ${d.method}`);
        if (req.conditional) problems.push(`${where}: sets its method inside a branch; SITES cannot say which`);
        if (d.callers) {
          if (d.callers.scope === 'file' && !code.some((l) => d.callers.skip.test(l) && /\bprivate\b/.test(l))) {
            problems.push(`${rel}: the helper is no longer private, so other files can call it; set its SITES scope to 'app'`);
          }
          const calls = (d.callers.scope === 'file' ? code : scanned.flatMap((f) => f.code)).filter((l) => !d.callers.skip.test(l)).join('\n');
          const read = [...calls.matchAll(d.callers.pattern)];
          const used = [...new Set(read.map((m) => m[1].trim()))].sort();
          if (used.join('|') !== [...d.callers.expect].sort().join('|')) problems.push(`${rel}: the helper's callers pass ${used.join(', ')}; SITES expects ${d.callers.expect.join(', ')} (a new route through it?)`);
          if (read.length !== [...calls.matchAll(d.callers.every)].length) problems.push(`${rel}: a call of the helper the pattern could not read; update SITES`);
        }
        for (const r of d.routes) if (!found.has(r)) found.set(r, `${where} (SITES)`);
      }
    });
    /* Every whole board route written in the app is used by a request on its own line, or tied to a SITES entry (a pin
       or a helper argument it expects), so a route written away from its request is never silent (review 7). */
    const own = SITES.filter((d) => d.file === rel);
    code.forEach((l, j) => {
      for (const { lit, at } of routeLiterals(l)) {
        if (consumed.has(`${rel}:${j}:${at}`)) continue;
        if (own.some((d) => d.pins.some((pin) => l.includes(pin)) || (d.callers && d.callers.expect.some((e) => e.startsWith('"/api/') && l.includes(e))))) continue;
        problems.push(`${rel}:${j + 1}: ${lit} is not used by a request on its line; build the request there, or add it to SITES`);
      }
    });
    // Every URL swap belongs to a request found here, or sits in a SITES file (review 8: a wrapper that takes a
    // builder's request and replaces its URL would otherwise send a route nobody checks).
    bare.forEach((l, j) => {
      if (/\.url\s*=(?!=)/.test(l) && !claimed.has(`url:${j}`) && !own.length) problems.push(`${rel}:${j + 1}: a request's URL replaced where this test cannot see which request; build the request with its route, or add it to SITES`);
    });
    // Every method line belongs to a request, so none is credited to the wrong one or set where nobody reads it.
    bare.forEach((l, j) => { if (SETS_METHOD.test(l) && !claimed.has(j)) problems.push(`${rel}:${j + 1}: an httpMethod set on no request this test found`); });
  }
  return { found, problems, inPlace, unmatched: SITES.filter((d) => files.some((f) => f.rel === d.file) && !matchedSites.has(d)) };
}

// kosmos#8378: SITES names files with /, so the relative path is joined with / on every platform (Windows: \\).
const appFiles = () => swiftFiles().map((f) => ({ rel: path.relative(__dirname, f).split(path.sep).join('/'), text: fs.readFileSync(f, 'utf8') }));

/* A whole Swift file as two per-line views, scanned once so state carries across lines (review 3):
   - code: comments removed (line comments and nested block comments), raw strings (#"..."#) and multi-line strings blanked, ordinary
     strings kept, so route literals can be read from it;
   - bare: code with every string's contents blanked too, so a brace, an httpMethod or a URLRequest( inside a string
     is never taken for code.
   Interpolations count parentheses, so \(f(a) + "x") ends where it should. A route inside a raw or multi-line string
   is blanked, so its request has no route in place and must be declared: it is never read silently. */
function scanSwift(text) {
  const code = [''], bare = [''];
  const put = (c, b = c) => { if (c === '\n') { code.push(''); bare.push(''); } else { code[code.length - 1] += c; bare[bare.length - 1] += b; } };
  const keepNewlines = (t) => { for (const c of t) put(c === '\n' ? '\n' : ' '); };
  // stack of open string states: { multi, interp: paren depth inside an interpolation or -1 when in the string body }
  const stack = [];
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    const top = stack[stack.length - 1];
    const inBody = top && top.interp < 0;
    if (inBody) {
      if (c === '\\' && text[i + 1] === '(') { top.interp = 0; put('\\'); put('('); i++; continue; }
      if (c === '\\') { put(c, ' '); if (text[i + 1] !== '\n') put(text[i + 1], ' '); i++; continue; }
      if (top.multi ? text.startsWith('"""', i) : c === '"') {
        stack.pop();
        if (top.multi) { put('"'); put('"'); put('"'); i += 2; } else put('"');
        continue;
      }
      if (top.multi) put(c === '\n' ? '\n' : ' '); else put(c, c === '\n' ? '\n' : ' ');
      continue;
    }
    if (top && top.interp >= 0) {
      if (c === '(') top.interp++;
      else if (c === ')') { if (top.interp === 0) { top.interp = -1; put(')', ' '); continue; } top.interp--; }
    }
    if (text.startsWith('//', i)) { while (i < text.length && text[i] !== '\n') i++; i--; continue; }
    if (text.startsWith('/*', i)) {
      let depth = 0, j = i;
      for (; j < text.length; j++) {
        if (text.startsWith('/*', j)) { depth++; j++; } else if (text.startsWith('*/', j)) { depth--; j++; if (depth === 0) break; }
      }
      keepNewlines(text.slice(i, j + 1)); i = j; continue;
    }
    if (text.startsWith('#"', i)) {
      const end = text.indexOf('"#', i + 2); const j = end < 0 ? text.length : end + 1;
      keepNewlines(text.slice(i, j + 1)); i = j; continue;
    }
    if (text.startsWith('"""', i)) { stack.push({ multi: true, interp: -1 }); put('"'); put('"'); put('"'); i += 2; continue; }
    if (c === '"') { stack.push({ multi: false, interp: -1 }); put('"'); continue; }
    put(c);
  }
  return { code, bare };
}

/* The board-route literals on a line of code, each with the column it starts at: each "/api/..." string, its
   interpolations (balanced, nested parens and strings inside them included) replaced by the placeholder x, its query
   string kept. Multi-line strings were blanked by scanSwift. A literal used only as a prefix ("/api/",
   "/api/attachment/") ends in a slash and is not a route. */
function routeLiterals(code) {
  const out = [];
  for (let i = code.indexOf('"/api/'); i >= 0; i = code.indexOf('"/api/', i + 1)) {
    let lit = '';
    let j = i + 1;
    for (; j < code.length && code[j] !== '"'; j++) {
      if (code[j] === '\\' && code[j + 1] === '(') {
        let depth = 1, k = j + 2, str = false;
        for (; k < code.length && depth > 0; k++) {
          if (code[k] === '"') str = !str;
          else if (!str && code[k] === '(') depth++;
          else if (!str && code[k] === ')') depth--;
        }
        lit += 'x';
        j = k - 1;
      } else lit += code[j];
    }
    if (!lit.endsWith('/')) out.push({ lit, at: i, end: j });
    i = j;
  }
  return out;
}

let base;
test.before(async () => {
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(() => {
  try { server.close(); } catch { /* already closed */ }
  fs.rmSync(SANDBOX, { recursive: true, force: true });
});

async function ask(method, p) {
  const init = { method, redirect: 'manual', headers: {} };
  if (method !== 'GET' && method !== 'HEAD') { init.headers['content-type'] = 'application/json'; init.body = '{}'; }
  const res = await fetch(base + p, init);
  return `${res.status} ${await res.text()}`;
}

// A made-up path at the same depth, keeping the route's query string. kosmos#7111: when the route ENDS in a placeholder
// (/api/project/x/agent/x), replacing that last part only names another agent on the same route, which the board answers
// the same way, so the part before it is made up instead (/api/project/x/no-such-route/x). This also applies to the task
// tail routes written as /task/x/x in SITES (the number is made up there); both made-up-sibling controls still hold.
const madeUp = (p, tag = 'no-such-route-7055') => {
  const [bare, q] = p.split('?');
  // kosmos#7838: also at four parts (/api/project/x, the project's own PUT): replacing the id there only names another
  // project, which the board refuses the same way, so /api/no-such-route-7055/x is asked instead.
  const made = /\/x$/.test(bare) && bare.split('/').length >= 4 ? bare.replace(/\/[^/]+\/x$/, '/' + tag + '/x') : bare.replace(/\/[^/]+$/, '/' + tag);
  return made + (q ? '?' + q : '');
};
// True when the board answers this route with something other than its reply to a route it does not have.
async function isAnswered(method, p) {
  return (await ask(method, p)) !== (await ask(method, madeUp(p)));
}

test('every request the app builds is read, skipped for a reason, or declared, with its method', () => {
  const { found, problems, inPlace, unmatched } = routesFrom(appFiles());
  assert.deepEqual(problems, [], 'requests this test could not account for');
  assert.deepEqual(unmatched.map((d) => `${d.file}: ${d.text}`), [], 'SITES entries that match no request any more');
  assert.ok(inPlace >= FLOOR, `only ${inPlace} requests name their board route in place: ${[...found.keys()].join(', ')}`);
  // Pinned so a broken method reading cannot pass: the chat send is a POST, the status read a GET, the seen mark a POST.
  for (const k of ['POST /api/agent/x/thread', 'GET /api/status', 'POST /api/project/x/seen', 'GET /api/tasks?view=tasks']) {
    assert.ok(found.has(k), `${k} missing from: ${[...found.keys()].join(', ')}`);
  }
});

test('CONTROL: shapes that once slipped through silently are now reported', () => {
  const one = (text) => routesFrom([{ rel: 'ios/Kosmos/Probe.swift', text }]);
  // A route built away from its request (review 5).
  assert.match(one('func a(mac: URL) -> URLRequest {\n  let url = URL(string: feed, relativeTo: mac)!\n  return URLRequest(url: url)\n}').problems.join(), /cannot read/);
  // A neighbour's method is never credited to the request above it (review 5).
  const n = one('func b(mac: URL, reply: URL) {\n  let room = URLRequest(url: URL(string: "/api/p/x/room", relativeTo: mac)!)\n  var answer = URLRequest(url: reply)\n  answer.httpMethod = "POST"\n}');
  assert.ok(n.found.has('GET /api/p/x/room') && !n.found.has('POST /api/p/x/room'), [...n.found.keys()].join());
  assert.match(n.problems.join(), /cannot read/);
  // A route joined together, or hidden in a raw string, is a request this test cannot read (review 4).
  assert.match(one('let r = URLRequest(url: URL(string: "/api/agent/" + s, relativeTo: mac)!)').problems.join(), /not built with URL\(string:\)|cannot read/);
  assert.match(one('let r = URLRequest(url: URL(string: #"/api/x"#, relativeTo: mac)!)').problems.join(), /cannot read/);
  // A method set on a variable that is not the request's own is never read as the request's.
  assert.match(one('var r = URLRequest(url: URL(string: "/api/x", relativeTo: mac)!)\nq.httpMethod = "POST"').problems.join(), /no request this test found/);
  // Ordinary non-board Swift is not a problem: a file path, a web link, a log line, an https request.
  // Review 6: an https URL carrying a board path; a join after the literal; a method set in a branch; a URL replaced;
  // other request shapes; a new route through a declared helper.
  assert.match(one('var r = URLRequest(url: URL(string: "https://\\(host)/api/agent/\\(s)/thread")!)\nr.httpMethod = "POST"').problems.join(), /full https URL/);
  assert.match(one('let r = URLRequest(url: URL(string: "/api/agent/\\(s)/thread", relativeTo: mac)!.appendingPathComponent("older"))').problems.join(), /extended after the literal/);
  assert.match(one('var r = URLRequest(url: URL(string: "/api/phone-notify", relativeTo: mac)!)\nif let body {\n  r.httpMethod = "PUT"\n}').problems.join(), /inside a branch/);
  assert.match(one('var r = URLRequest(url: URL(string: "/api/status", relativeTo: mac)!)\nr.url = URL(string: "/api/status-v2", relativeTo: mac)').problems.join(), /URL replaced/);
  for (const shape of ['URLRequest.init(url: u)', 'NSMutableURLRequest(url: u)', 'session.dataTask(with: URL(string: path, relativeTo: mac)!)', 'client.load(URLRequest(url: u))']) {
    assert.match(one(`let r = ${shape}`).problems.join(), /cannot read/, shape);
  }
  const notice = fs.readFileSync(path.join(__dirname, 'ios/KosmosNotice/NoticeLogic.swift'), 'utf8')
    + '\nextension Notice { static func ack(a: String, c: String) -> URLRequest? { request(host: a, path: "/api/phone/notice/ack", query: nil, cookie: c) } }';
  assert.match(routesFrom([{ rel: 'ios/KosmosNotice/NoticeLogic.swift', text: notice }]).problems.join(), /a new route through it/);
  // Review 7: a route written away from its request; a reused variable; an early exit before the method.
  assert.match(one('let url = URL(string: "/api/status", relativeTo: mac)!\nsession.dataTask(with: url) { _, _, _ in }').problems.join(), /not used by a request/);
  const reuse = one('var r = URLRequest(url: URL(string: "/api/status", relativeTo: mac)!)\nsend(r)\nr = URLRequest(url: URL(string: "/api/p/x/seen", relativeTo: mac)!)\nr.httpMethod = "POST"');
  assert.ok(reuse.found.has('GET /api/status') && reuse.found.has('POST /api/p/x/seen'), [...reuse.found.keys()].join());
  assert.match(one('var r = URLRequest(url: URL(string: "/api/phone-notify", relativeTo: mac)!)\nguard let body else { return r }\nr.httpMethod = "PUT"').problems.join(), /inside a branch/);
  // Review 8: other ways of extending a route; a URL swapped on a builder's result; an https URL to the Mac; an
  // unrelated guard is not an exit; a typed binding.
  assert.match(one('var r = URLRequest(url: URL(string: "/api/agent/\\(s)/thread", relativeTo: mac)!.absoluteURL.appending(component: "older"))').problems.join(), /extended after the literal/);
  assert.match(one('guard var r = Board.threadRequest(mac: mac, session: s) else { return nil }\nr.url = r.url?.appendingPathComponent("older")').problems.join(), /URL replaced where/);
  assert.match(one('let r = URLRequest(url: URL(string: "https://\\(address)\\(path)")!)').problems.join(), /cannot read/);
  const guarded = one('var r = URLRequest(url: URL(string: "/api/agent/\\(s)/thread", relativeTo: mac)!.absoluteURL)\nguard let body = try? encode(x) else { return nil }\nr.httpMethod = "POST"');
  assert.deepEqual(guarded.problems, []);
  assert.ok(guarded.found.has('POST /api/agent/x/thread'), [...guarded.found.keys()].join());
  const typed = one('var r: URLRequest = URLRequest(url: URL(string: "/api/p/x/seen", relativeTo: mac)!)\nr.httpMethod = "POST"');
  assert.ok(typed.found.has('POST /api/p/x/seen') && typed.problems.length === 0, typed.problems.join());
  const quiet = one('if request.httpMethod == "GET" { return request }\nlet f = dir.appendingPathComponent("threads.json")\nlet link = "https://example.com/api/docs"\nprint("GET /api/status")\nvar h = URLRequest(url: URL(string: "https://hooks.example.com/n")!)\nh.httpMethod = "POST"');
  assert.deepEqual(quiet.problems, []);
});

test('the board answers every route the iPhone app calls (not its reply to a route that does not exist)', async () => {
  const gone = [];
  for (const [key, where] of routesFrom(appFiles()).found) {
    const [method, p] = key.split(' ');
    if (!(await isAnswered(method, p))) gone.push(`${key} (called at ${where}): the board answers "${(await ask(method, p)).slice(0, 80)}"`);
  }
  assert.deepEqual(gone, [], 'routes the phone calls that the board no longer answers:\n' + gone.join('\n'));
});

test('CONTROL: at the prefix, method and query of each route, two made-up siblings get the same reply', async () => {
  // Byte for byte, aimed at exactly the comparison each verdict uses (review 2): a reply that quoted the path back,
  // or a catch-all under a real prefix that echoed the last segment, would make every gone route look answered.
  const differ = [];
  for (const key of routesFrom(appFiles()).found.keys()) {
    const [method, p] = key.split(' ');
    const a = await ask(method, madeUp(p, 'no-such-route-7055a'));
    const b = await ask(method, madeUp(p, 'no-such-route-7055b'));
    if (a !== b) differ.push(`${key}: "${a.slice(0, 60)}" vs "${b.slice(0, 60)}"`);
  }
  assert.deepEqual(differ, [], 'made-up siblings answered differently, so the comparison means nothing for these');
});

test('CONTROL: a route the board does not have is reported as gone, and a real one as answered', async () => {
  assert.equal(await isAnswered('POST', '/api/agent/x/no-such-route-7055b'), false);
  assert.equal(await isAnswered('GET', '/api/status'), true);
  // A real path asked with a method the board does not serve there falls through too, so a route that loses the
  // phone's method is caught, not only one that loses its path (review 3).
  assert.equal(await isAnswered('POST', '/api/status'), false);
  // kosmos#7111: a route ending in a placeholder is judged against a made-up part before it: a real one is answered,
  // and one whose fixed part is made up is still gone (so the new rule cannot call every such route answered).
  assert.equal(await isAnswered('POST', '/api/project/x/agent/x'), true);
  assert.equal(await isAnswered('POST', '/api/project/x/no-such-member-route/x'), false);
});

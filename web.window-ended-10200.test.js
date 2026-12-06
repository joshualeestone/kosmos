'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#10200 (Josh 12-06 01:08): a window opened from his own other computer went a day and the tunnel ended it; the
 * board's banner said "This phone or computer was signed out of your Kosmos", which he never did. The tunnel now says
 * `window_ended` in that 401, and every signed-out sentence then says what is true. Without the flag, nothing changes.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const nodePath = require('node:path');

const PAGE = fs.readFileSync(nodePath.join(__dirname, 'web', 'index.html'), 'utf8');
const page = require('./test-support/page');
const SCRIPT = page.scriptOf(PAGE);

// The page's own functions and sentences, with the flag as the page declares it (a `let`, so lifted by hand).
function load() {
  return new Function(page.liftAll(SCRIPT, page.PLATFORM_COPY_FNS) + '\n'
    + 'let WINDOW_ENDED = false;\n'
    + page.liftConst(SCRIPT, 'ORG_SIGNED_OUT_SENTENCE') + '\n'
    + page.liftConst(SCRIPT, 'SIGNED_OUT_SENTENCE') + '\n'
    + page.liftConst(SCRIPT, 'WINDOW_ENDED_SENTENCE') + '\n'
    + page.liftConst(SCRIPT, 'WINDOW_ENDED_LONG') + '\n'
    + page.lift(SCRIPT, 'relaySignedOut') + '\n'
    + page.lift(SCRIPT, 'signedOutLead') + '\n'
    + page.lift(SCRIPT, 'signedOutLong') + '\n'
    + page.liftConst(SCRIPT, 'DEVICE_SIGNIN_BUTTON') + '\n'
    + page.lift(SCRIPT, 'esc') + '\n'
    + page.lift(SCRIPT, 'deviceSignedOutHtml') + '\n'
    + 'return { relaySignedOut, signedOutLead, signedOutLong, deviceSignedOutHtml, ORG_SIGNED_OUT_SENTENCE, SIGNED_OUT_SENTENCE };')();
}

test('a plain signed-out answer keeps the signed-out sentences (#718 state 3 unchanged)', () => {
  const p = load();
  assert.equal(p.relaySignedOut(401, { signed_out: true, error: 'this device is not signed in to this Mac' }), true);
  assert.equal(p.signedOutLead(), p.ORG_SIGNED_OUT_SENTENCE);
  assert.equal(p.signedOutLong(), p.SIGNED_OUT_SENTENCE);
});

test('an ended window never says signed out, and says nobody signed the person out (#10200)', () => {
  const p = load();
  // The relay's own body, verbatim (kosmos-relay words.rs WINDOW_ENDED_JSON on peerrenew-10200, "this Mac" filled in).
  const RELAY_BODY = '{"signed_out":true,"window_ended":true,"error":"this window\'s time ran out, so this Mac stopped serving it; nobody signed you out"}';
  assert.equal(p.relaySignedOut(401, JSON.parse(RELAY_BODY)), true);
  for (const s of [p.signedOutLead(), p.signedOutLong()]) {
    assert.doesNotMatch(s, /signed out of your Kosmos/, s);
    assert.match(s, /Nobody signed you out[.,]/, s);
    assert.match(s, /opened from Kosmos on this phone or computer/, s);
    assert.match(s, /and your agents are fine\./, s);
    assert.match(s, /Open it again from Kosmos on this phone or computer/, s);
  }
  // Where there is no Sign in button (the long form), it says where the button is.
  assert.match(p.signedOutLong(), /, or sign in from the Agents or Projects page\.$/);
  assert.match(p.signedOutLead(), /, or sign in\.$/);
  // The sign-in box: no bold "Sign in again" above "Nobody signed you out".
  const html = p.deviceSignedOutHtml('agents');
  assert.match(html, /<b>This window&#39;s time ran out\.<\/b>|<b>This window's time ran out\.<\/b>/);
  assert.match(html, /Nobody signed you out/);
  assert.doesNotMatch(html, /signed out of your Kosmos|Sign in again to see/);
  // Review 2: the latest answer wins. A later plain 401 (a real Sign out everywhere, an unpairing) brings back the
  // signed-out sentence, so the page never says "nobody signed you out" about a real sign-out.
  p.relaySignedOut(401, { signed_out: true });
  assert.equal(p.signedOutLead(), p.ORG_SIGNED_OUT_SENTENCE);
  assert.match(p.deviceSignedOutHtml('agents'), /Sign in again to see your agents\./);
});

// The model lines, run: modelLine and tileModelLine with the page's flags declared (review 3).
function runLines(agent, f) {
  return new Function('a', 'f', `
    const cardStOf = () => ({ pres: 'off' });
    let BOARD_NEEDS_SIGNIN = f.needs === true;
    let BOARD_SIGNED_OUT = f.relay === true;
    let WINDOW_ENDED = f.ended === true;
    ${page.liftAll(SCRIPT, ['modelLine', 'tileModelLine'])}
    return [modelLine(a), tileModelLine(a)];
  `)(agent, f);
}

test('the model line says a window closed only while the relay says so (#10200 review 3)', () => {
  assert.equal(runLines({}, { relay: true, ended: true })[0], 'Time ran out: open this window again to see its model');
  assert.equal(runLines({}, { relay: true })[0], 'Signed out: sign in to see its model', 'CONTROL: a plain sign-out');
  // A stale flag with only "not signed in yet" (a 403 after the window ended) says the sign-in line, not a closed window.
  assert.equal(runLines({}, { needs: true, ended: true })[0], 'Signed out: sign in to see its model');
  // The tile names the earlier model under a closed window exactly as under a sign-out.
  const earlier = { earlierModelName: 'Opus 5' };
  assert.equal(runLines(earlier, { relay: true, ended: true })[1], 'Claude Opus 5');
  assert.equal(runLines(earlier, { relay: true })[1], 'Claude Opus 5', 'CONTROL');
});

test('the member picker and the projects read do not say signed out for a closed window (#10200 review 2)', () => {
  const p0 = load(); p0.relaySignedOut(401, { signed_out: true, window_ended: true }); p0.signedOutLongEnded = p0.signedOutLong();
  // Several of these are text pins, not runs: the painters need the DOM. They break on a reformat, on purpose.
  const picker = SCRIPT.match(/BOARD_SIGNED_OUT \? \(\(typeof WINDOW_ENDED !== 'undefined' && WINDOW_ENDED\)[^\n]*\n\s*\? 'this window\\'s time ran out'/);
  assert.ok(picker, 'the member picker no longer branches on WINDOW_ENDED');
  // The agent page's note is rewritten when the relay's answer changes between a sign-out and a closed window: its
  // kind tells them apart (a text check: paintDetailSignedOut needs the DOM).
  assert.match(page.lift(SCRIPT, 'paintDetailSignedOut'), /WINDOW_ENDED\) \? 'relay-ended' : 'relay'/);
  // Its ended wording never says "sign in again" (review 5), and the plain one keeps it.
  const detail = page.lift(SCRIPT, 'paintDetailSignedOut');
  assert.match(detail, /kind === 'relay-ended'[^\n]*\n\s*\? 'shows what it last read, and nothing on it can be saved until then;/);
  assert.match(detail, /: 'shows what it last read, and nothing on it can be saved until you sign in again;/);
  // The add-agents box paints exactly signedOutLong() (review 5: a text pin, the painter needs the DOM).
  assert.match(SCRIPT, /setLive\(box, '<p class="fhint">' \+ \(typeof signedOutLong === 'function' \? signedOutLong\(\) : SIGNED_OUT_SENTENCE\) \+ '<\/p>'\);/);
  // The long form still says why nothing is drawn.
  assert.match(p0.signedOutLongEnded, /cannot see your agents or projects/);
  // A retired projects read must not set the flag: relaySignedOut comes after the generation check.
  const at = SCRIPT.indexOf("const res = await fetch('/api/projects');");
  const seg = SCRIPT.slice(at, at + 2000);
  // The org note's change-guard compares against the lead it paints, so a change of wording repaints (review 8).
  assert.match(SCRIPT, /orgNote\.textContent\.startsWith\(lead \+ ' '\);/);
  // The tick poll, the main path that sets the flag, asks relaySignedOut too (review 7).
  assert.match(SCRIPT, /BOARD_SIGNED_OUT = relaySignedOut\(res\.status, said\);/);
  assert.ok(seg.indexOf('if (mine !== PJ_GEN) return false;') < seg.indexOf('relaySignedOut(res.status, body)'),
    'relaySignedOut runs before the generation check');
});

test('window_ended counts only on a 401 that is a sign-out (#10200)', () => {
  for (const [status, body] of [[200, { signed_out: true, window_ended: true }], [401, { window_ended: true }], [403, { signed_out: true, window_ended: true }], [401, { signed_out: true, window_ended: 'yes' }]]) {
    const p = load();
    p.relaySignedOut(status, body);
    assert.equal(p.signedOutLead(), p.ORG_SIGNED_OUT_SENTENCE, status + ' ' + JSON.stringify(body));
  }
});

test('a recovered projects page retires the ended-window note too (#10200 review 1)', () => {
  // staleReadMsg is a const arrow inside loadProjects: taken from the line that defines it, with the page's helpers.
  const at = SCRIPT.indexOf('const staleReadMsg = (t) =>');
  assert.ok(at > 0, 'staleReadMsg moved');
  const end = SCRIPT.indexOf(';', SCRIPT.indexOf('WINDOW_ENDED_LONG', at));
  const src = SCRIPT.slice(at, end + 1);
  assert.ok(src.startsWith('const staleReadMsg =') && src.includes('WINDOW_ENDED_LONG'), 'staleReadMsg changed shape: ' + src);
  const p = new Function(page.liftAll(SCRIPT, page.PLATFORM_COPY_FNS) + '\n'
    + 'let WINDOW_ENDED = false;\n'
    + page.liftConst(SCRIPT, 'SIGNED_OUT_SENTENCE') + '\n'
    + page.liftConst(SCRIPT, 'OFFLINE_SENTENCE') + '\n'
    + page.liftConst(SCRIPT, 'WINDOW_ENDED_SENTENCE') + '\n'
    + page.liftConst(SCRIPT, 'WINDOW_ENDED_LONG') + '\n'
    + page.lift(SCRIPT, 'signedOutLong') + '\n'
    + src + '\n'
    + 'return { staleReadMsg, signedOutLong, end: () => { WINDOW_ENDED = true; }, clear: () => { WINDOW_ENDED = false; } };')();
  p.end();
  const shown = p.signedOutLong();
  assert.equal(p.staleReadMsg(shown), true, 'the ended-window note would stay after a recovery');
  p.clear();
  assert.equal(p.staleReadMsg(shown), true, 'after a plain sign-out cleared the flag, the old note would stay (review 4)');
  assert.equal(p.staleReadMsg('Something else entirely'), false, 'CONTROL');
});

test('every banner that wrote the signed-out sentence now asks signedOutLead or signedOutLong (#10200)', () => {
  // The paint sites, by their surviving direct uses: only the definitions and the guarded fallbacks remain.
  // A text scan of lines naming the old sentences: it cannot see a painter split across lines, or a new hard-coded
  // "signed out of your Kosmos" string elsewhere.
  // The helpers' own bodies are taken out first (they are where the fallback lives).
  const rest = SCRIPT.replace(page.lift(SCRIPT, 'signedOutLead'), '').replace(page.lift(SCRIPT, 'signedOutLong'), '');
  // Comments are stripped first (review 6: a trailing "// signedOutLead" must not excuse a direct use).
  const code = (l) => l.replace(/\/\/.*$/, '').replace(/\/\*.*?\*\//g, '');
  const direct = rest.split('\n').map(code).filter((l) => /\b(ORG_)?SIGNED_OUT_SENTENCE\b/.test(l)
    && !/^const (ORG_)?SIGNED_OUT_SENTENCE =/.test(l.trim())
    && !/signedOut(Lead|Long)/.test(l)
    && !/t === SIGNED_OUT_SENTENCE/.test(l));
  assert.deepEqual(direct, [], 'a signed-out sentence painted without the #10200 check');
  // And the sentence's own words typed in anywhere but its definition (review 4: a hard-coded copy in a painter).
  const typed = SCRIPT.split('\n').filter((l) => /signed out of your Kosmos/.test(l)
    && !/^const (ORG_)?SIGNED_OUT_SENTENCE =/.test(l.trim()) && !/^\s*(\/\/|\/?\*)/.test(l));
  assert.deepEqual(typed, [], 'the signed-out sentence typed into a painter');
});

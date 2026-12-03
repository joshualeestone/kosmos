'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* claude-setup#100 (/design-shots): mobile-shots.js refuses a run that would take no shot, and decides it before
 * any browser or board starts, so this needs neither. The phone-only skip at the desktop size is exercised for
 * real by the gate's mobile-shots arm (tools/browser-checks.sh), which runs nav-menu at se and desktop. */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const SCRIPT = path.join(__dirname, 'docs', 'browser-checks', 'mobile-shots.js');

/* MSHOTS_PLAN_ONLY=1 makes the tool stop right after deciding its plan, whatever is installed: no browser, no board. */
function run(args, env = {}) {
  return spawnSync(process.execPath, [SCRIPT, ...args], { env: { ...process.env, MSHOTS_COVER_CONTROL: '', MSHOTS_LEAK_CONTROL: '', MSHOTS_PLAN_ONLY: '1', ...env }, encoding: 'utf8', timeout: 60000 });
}

test('every requested screen phone-only at the desktop size: exit 2, before a browser starts', () => {
  const r = run(['--sizes', 'desktop', '--screens', 'nav-menu', '--themes', 'light', '--engines', 'chromium']);
  assert.equal(r.status, 2, r.stderr);
  assert.match(r.stderr, /no shot would be taken/);
});

test('control: the same run plus one screen that is not phone-only passes the check, with one shot planned', () => {
  const r = run(['--sizes', 'desktop', '--screens', 'nav-menu,home', '--themes', 'light', '--engines', 'chromium']);
  assert.equal(r.status, 0, r.stderr);
  assert.doesNotMatch(r.stderr, /no shot would be taken/);
  assert.match(r.stdout, /planned 1 screen\(s\)/);
});

/* #4594: the mirror, desktopOnly. The consolidated screens exist only at the desktop size. */
test('every requested screen desktop-only at a phone size: exit 2, before a browser starts', () => {
  const r = run(['--sizes', 'se', '--screens', 'cons-agents', '--themes', 'light', '--engines', 'chromium']);
  assert.equal(r.status, 2, r.stderr);
  assert.match(r.stderr, /no shot would be taken: every requested screen is skipped/);
});

test('control: the same desktop-only screen at the desktop size is planned', () => {
  const r = run(['--sizes', 'desktop', '--screens', 'cons-agents', '--themes', 'light', '--engines', 'chromium']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /planned 1 screen\(s\)/);
});

/* #6107: a tablet 960px and up can show the one-screen view, so it plans the desktop-only screens; under 960px it does not. */
test('#6107: a desktop-only screen is planned at a landscape tablet size (960px and up)', () => {
  const r = run(['--sizes', 'ipadminiland', '--screens', 'cons-agents', '--themes', 'light', '--engines', 'chromium']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /planned 1 screen\(s\)/);
});

test('#6107 control: the same desktop-only screen at an upright iPad mini (744px) is skipped, exit 2', () => {
  const r = run(['--sizes', 'ipadmini', '--screens', 'cons-agents', '--themes', 'light', '--engines', 'chromium']);
  assert.equal(r.status, 2, r.stderr);
  assert.match(r.stderr, /no shot would be taken/);
});

/* kosmos#9800: the narrow desktop size (520px, a computer window made narrow). The #burger menu shows there, so
 * nav-menu opts in (narrowDesktop) and is planned. Other phone-only screens are phone states (an on-screen keyboard)
 * and desktop-only screens need 960px, so both are skipped. Each pairs with a control that plans at a size where
 * the screen does exist, so a skip is about the narrow size and not a renamed screen. */
const one = (sizes, screens) => run(['--sizes', sizes, '--screens', screens, '--themes', 'light', '--engines', 'chromium']);
test('#9800: nav-menu (phone-only, narrowDesktop) is planned at the narrow desktop size', () => {
  const r = one('narrow', 'nav-menu');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /planned 1 screen\(s\)/);
});
test('#9800: a phone-only screen without narrowDesktop (room-keyboard-7196) is skipped at the narrow size, exit 2', () => {
  const r = one('narrow', 'room-keyboard-7196');
  assert.equal(r.status, 2, r.stderr);
  assert.match(r.stderr, /no shot would be taken/);
});
test('#9800 control: room-keyboard-7196 is planned at a phone size', () => {
  const r = one('iphone15', 'room-keyboard-7196');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /planned 1 screen\(s\)/);
});
test('#9800: a desktop-only screen (cons-agents) is skipped at the narrow desktop size, exit 2', () => {
  const r = one('narrow', 'cons-agents');
  assert.equal(r.status, 2, r.stderr);
  assert.match(r.stderr, /no shot would be taken/);
});
test('#9800: across the narrow size, nav-menu is the only phone-only screen planned and no desktop-only one is', () => {
  const src = require('node:fs').readFileSync(SCRIPT, 'utf8');
  // Each screen entry's head: from its `{ name: '...'` to its `go:`, so a flag on a later line still counts.
  const heads = src.split(/\{ name: '/).slice(1).map((c) => ({ name: c.slice(0, c.indexOf("'")), head: c.slice(0, c.indexOf('go:')) }));
  // needsAppTabs / needsData screens are skipped at every size without their flag, so they would pass this sweep for a
  // reason that has nothing to do with the narrow rule; they are left out rather than counted as proof.
  const named = (flag) => heads.filter((h) => new RegExp(`\\b${flag}: true`).test(h.head) && !/\bneedsAppTabs: true|\bneedsData: '/.test(h.head)).map((h) => h.name);
  const phone = named('phoneOnly');
  const desk = named('desktopOnly');
  // CONTROL: the scan finds the flags at all, so an empty list cannot pass as "none planned".
  assert.ok(phone.includes('nav-menu') && phone.length > 1, 'phone-only screens found: ' + phone.join(','));
  assert.ok(desk.includes('cons-agents'), 'desktop-only screens found: ' + desk.join(','));
  // Each screen's plan-only run must be a clean plan (exit 0) or the skip refusal (exit 2 and its message), so a crash
  // or a timeout cannot read as "skipped".
  const outcome = (sc) => {
    const r = one('narrow', sc);
    if (r.status === 0 && /planned 1 screen\(s\)/.test(r.stdout)) return 'planned';
    if (r.status === 2 && /no shot would be taken/.test(r.stderr)) return 'skipped';
    return `unexpected (status ${r.status}): ${(r.stderr || '').slice(0, 200)}`;
  };
  const got = Object.fromEntries([...phone, ...desk].map((sc) => [sc, outcome(sc)]));
  const want = Object.fromEntries([...phone, ...desk].map((sc) => [sc, sc === 'nav-menu' ? 'planned' : 'skipped']));
  assert.deepEqual(got, want);
});

/* kosmos#4524: a mistyped cover control would arm nothing and pass, so it is refused before the plan. The correctly
 * spelled name is the control, showing the refusal is about the name. */
test('a mistyped MSHOTS_COVER_CONTROL is refused with exit 2, before a browser starts', () => {
  const r = run(['--sizes', 'se', '--screens', 'allow-card'], { MSHOTS_COVER_CONTROL: 'overlai' });
  assert.equal(r.status, 2, r.stderr);
  assert.match(r.stderr, /MSHOTS_COVER_CONTROL must be overlay or spill, not overlai/);
});

/* #6107: a mistyped sideways-tablet layout is refused the same way; the correct spelling is the control. */
test('#6107: a mistyped MSHOTS_TABLET_LAYOUT is refused with exit 2, before a browser starts', () => {
  const r = run(['--sizes', 'ipadminiland', '--screens', 'home'], { MSHOTS_TABLET_LAYOUT: 'tab' });
  assert.equal(r.status, 2, r.stderr);
  assert.match(r.stderr, /MSHOTS_TABLET_LAYOUT must be tabs or consolidated, not tab/);
});

test('#6107 control: MSHOTS_TABLET_LAYOUT=tabs is accepted and the run is planned', () => {
  const r = run(['--sizes', 'ipadminiland', '--screens', 'home', '--themes', 'light', '--engines', 'chromium'], { MSHOTS_TABLET_LAYOUT: 'tabs' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /planned 1 screen\(s\)/);
});

/* kosmos#4820: the cmnotice control went with the Community notice; asking for it is refused, not armed with nothing. */
test('MSHOTS_COVER_CONTROL=cmnotice is refused now that the notice is gone', () => {
  const r = run(['--sizes', 'se', '--screens', 'home'], { MSHOTS_COVER_CONTROL: 'cmnotice' });
  assert.equal(r.status, 2, r.stderr);
  assert.match(r.stderr, /MSHOTS_COVER_CONTROL must be overlay or spill, not cmnotice/);
});

for (const [name, screen] of [['overlay', 'allow-card'], ['spill', 'allow-card']]) {
  test(`control: MSHOTS_COVER_CONTROL=${name} on ${screen} is accepted and the plan is made`, () => {
    const r = run(['--sizes', 'se', '--screens', screen, '--themes', 'light', '--engines', 'chromium'], { MSHOTS_COVER_CONTROL: name });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /planned 1 screen\(s\)/);
  });
}

/* kosmos#4820: the Community notice is gone (Josh, 2026-09-30: no pop-up for existing users), and with it the
 * COVERED check that read #cmnotice. Pinned here so neither comes back half-way. */
test('#4820: the page no longer builds the Community notice, and mobile-shots no longer looks for it', () => {
  const fs = require('node:fs');
  const html = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
  assert.doesNotMatch(html, /cmnotice|communityNoticeCheck|notice-seen/);
  const shots = fs.readFileSync(path.join(__dirname, 'docs', 'browser-checks', 'mobile-shots.js'), 'utf8');
  assert.doesNotMatch(shots, /#cmnotice|markNoticeSeen|#cn-ok/);
  // CONTROL: the same read finds a string that is there, so the two absences above are not a failed read.
  assert.match(html, /id="fr-s6-community"/);
  assert.match(shots, /MSHOTS_COVER_CONTROL/);
});

test('MSHOTS_COVER_CONTROL=overlay without a screen that plants it is refused: it would plant nothing and pass', () => {
  const r = run(['--sizes', 'se', '--screens', 'home'], { MSHOTS_COVER_CONTROL: 'overlay' });
  assert.equal(r.status, 2, r.stderr);
  // #5800: project-room-held-5800 plants the same layer over its Reopen button.
  assert.match(r.stderr, /MSHOTS_COVER_CONTROL=overlay needs the allow-card or project-room-held-5800 screen/);
});

test('MSHOTS_COVER_CONTROL=spill without the allow-card screen is refused: it would plant nothing and pass', () => {
  const r = run(['--sizes', 'se', '--screens', 'home'], { MSHOTS_COVER_CONTROL: 'spill' });
  assert.equal(r.status, 2, r.stderr);
  assert.match(r.stderr, /MSHOTS_COVER_CONTROL=spill needs the allow-card screen/);
});

test('MSHOTS_COVER_CONTROL=spill at the desktop size only is refused: the long code fits there', () => {
  const r = run(['--sizes', 'desktop', '--screens', 'allow-card'], { MSHOTS_COVER_CONTROL: 'spill' });
  assert.equal(r.status, 2, r.stderr);
  assert.match(r.stderr, /MSHOTS_COVER_CONTROL=spill needs a phone size/);
});

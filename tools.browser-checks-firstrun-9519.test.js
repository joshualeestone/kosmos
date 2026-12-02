'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#9519: a browser check does not look ONCE for the first-run screen after a load. On a slow machine the screen opens
 * after that look and covers every later click. lib-past-firstrun.js waits for the page's own answer instead.
 *
 * The isVisible spelling is gone, and refused. The `$('#firstrun...')` spelling is the same race in the checks listed in
 * LEGACY: the list only shrinks (convert one, delete its line), and a check that is not on it may not use it.
 *
 *   node --test tools.browser-checks-firstrun-9519.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const DIR = path.join(__dirname, 'docs', 'browser-checks');
const FILES = fs.readdirSync(DIR).filter((f) => f.endsWith('.js')).sort();
const read = (f) => fs.readFileSync(path.join(DIR, f), 'utf8');
/* Any isVisible asked of '#firstrun', however it is spelled; only the helper and the check about first run itself may. */
const ONCE = /isVisible\(\s*['"`]#firstrun['"`]|locator\(\s*['"`]#firstrun['"`]\s*\)\.isVisible/;
const MAY = new Set(['lib-past-firstrun.js', 'click-first-run.js']);
const LEGACY_LOOK = /\$\(\s*['"`]#firstrun(?::not\(\[hidden\]\)|\[hidden\])['"`]/;

const LEGACY = [
  'contrast.js',
  'mobile-shots.js',
  'named-controls.js',
  'regress-a-night.js',
  'render-account-problem-3723.js',
  'render-agent-export-5581.js',
  'render-agent-files-3614.js',
  'render-agent-lines.js',
  'render-agent-nav.js',
  'render-agentpage-fullwidth-2012.js',
  'render-allagents-4812.js',
  'render-apptabs-6846.js',
  'render-asknotask-7797.js',
  'render-assigner-live-3595.js',
  'render-assistant-bubble-3034.js',
  'render-assistant-hosted-3660.js',
  'render-avatar-4038.js',
  'render-brief-note-agents.js',
  'render-build-marker-2066.js',
  'render-busy-anim-3421.js',
  'render-chatbox-phone-4108.js',
  'render-chatgpt-green-4064.js',
  'render-checkresults-8464.js',
  'render-chip-filters-3423.js',
  'render-claude-login-green-3997.js',
  'render-community-delete-4313.js',
  'render-community-held-4525.js',
  'render-community-index-7211.js',
  'render-community-industry-4375.js',
  'render-community-ready-5958.js',
  'render-community-switch-4288.js',
  'render-composer-caret-4585.js',
  'render-composer-stroke.js',
  'render-conn-top-3708.js',
  'render-connect-sheet-4637.js',
  'render-connected-here-5786.js',
  'render-connlost-reconnect-3410.js',
  'render-consolidated-layouts.js',
  'render-create-prefs-3081.js',
  'render-detail-header-1841.js',
  'render-detail-ring-1915.js',
  'render-detail-signedout-8662.js',
  'render-device-remove-4824.js',
  'render-dm-badges-2863.js',
  'render-dm-multiline-3208.js',
  'render-engmode-gate-2131.js',
  'render-files-preview-4997.js',
  'render-files-sort-8627.js',
  'render-frame-phone-718.js',
  'render-full-width.js',
  'render-grid-card-width.js',
  'render-gskills-ask-4450.js',
  'render-guide-hidden-3739.js',
  'render-gutter-return-4506.js',
  'render-health-line-5959.js',
  'render-help-tips-3574.js',
  'render-holduntil-7184.js',
  'render-home-phone-718.js',
  'render-inline-field-errors-2606.js',
  'render-instradd-5293.js',
  'render-list-row.js',
  'render-login-expiry-3532.js',
  'render-long-title.js',
  'render-made-before.js',
  'render-member-modal.js',
  'render-membertold-8938.js',
  'render-memory-controls.js',
  'render-mobilenav-4823.js',
  'render-model-change.js',
  'render-newlook-4470.js',
  'render-no-left-bars-3692.js',
  'render-nomodel-8667.js',
  'render-not-running.js',
  'render-occurrences-9142.js',
  'render-offline-note.js',
  'render-onhold-4771.js',
  'render-openai-key-callout-2164.js',
  'render-optout-403-2020.js',
  'render-org-chart.js',
  'render-org-drag.js',
  'render-org-family-6239.js',
  'render-org-first-ring-6196.js',
  'render-org-lanes-4472.js',
  'render-org-reduced-motion.js',
  'render-org-rings-2576.js',
  'render-org-sectors-4434.js',
  'render-orgchart-phone-718.js',
  'render-orgenroll-5531.js',
  'render-otheraccounts-6178.js',
  'render-own-bounds-5154.js',
  'render-owncode-4649.js',
  'render-ownremove-4658.js',
  'render-ownseal-4658.js',
  'render-personal-instr-4446.js',
  'render-phone-offline-718.js',
  'render-phone-taps-5218.js',
  'render-plus-asks-signin-4610.js',
  'render-plus-bar-3837.js',
  'render-plus-bought-4756.js',
  'render-plus-company-5628.js',
  'render-plus-computer-name-5995.js',
  'render-plus-gate-1615.js',
  'render-plus-gutter-4542.js',
  'render-plus-panel-3829.js',
  'render-plus-paused-6666.js',
  'render-plus-signin-3478.js',
  'render-plus-signin-enter-0929.js',
  'render-policy-company-5534.js',
  'render-project-rows.js',
  'render-prompter-label-1843.js',
  'render-push-718.js',
  'render-reassign-update-3050.js',
  'render-reboot-note-5359.js',
  'render-recommender-guards-4545.js',
  'render-recommender-live-3595.js',
  'render-reload-toast.js',
  'render-restart-line-7411.js',
  'render-restart-timedout-2019.js',
  'render-restarting-2019.js',
  'render-runrollup-5643.js',
  'render-settings-403-2047.js',
  'render-settings-nav.js',
  'render-shell-noscroll-4872.js',
  'render-stale-auth-1930.js',
  'render-start-agent-3410.js',
  'render-streak-6160.js',
  'render-stuck-terminal-5154.js',
  'render-subtasks-3861.js',
  'render-survival.js',
  'render-swarm-ui-3564.js',
  'render-switch-claude-5091.js',
  'render-switch-states.js',
  'render-talk-fill-2622.js',
  'render-task-taps-5200.js',
  'render-task-wake-8669.js',
  'render-taskedit-8664.js',
  'render-taskhover-4880.js',
  'render-tasks-view-3559.js',
  'render-teamcreate-4557.js',
  'render-theme-toggle.js',
  'render-title-descender-3438.js',
  'render-typed-allow-6590.js',
  'render-unholdnext-7430.js',
  'render-unsent-draft-6717.js',
  'render-update-win32-manual.js',
  'render-updates-stale.js',
  'render-url-state.js',
  'render-user-menu-3051.js',
  'render-viewtoggle-header-2154.js',
  'render-webhooks-1307.js',
  'render-worlds-switcher-1704.js',
];

const SAY = 'looks once for the first-run screen; use pastFirstRun(page) from lib-past-firstrun.js after each load';

test('CONTROL: both patterns see the shapes, and neither sees the helper\'s call', () => {
  for (const x of ["if (await p.isVisible('#firstrun')) await p.keyboard.press('Escape');", 'const up = await pages[0].isVisible("#firstrun");', "if (x && await p.locator('#firstrun').isVisible()) go();"]) assert.match(x, ONCE);
  for (const x of ["if (await page.$('#firstrun:not([hidden])')) {", "if (!(await pg.$(\"#firstrun[hidden]\"))) {"]) assert.match(x, LEGACY_LOOK);
  for (const re of [ONCE, LEGACY_LOOK]) assert.doesNotMatch('await pastFirstRun(page);', re);
});

test('no check dismisses first run on one isVisible look', () => {
  assert.deepEqual(FILES.filter((f) => !MAY.has(f) && ONCE.test(read(f))), [], SAY);
});

test('the older spelling of the same look is in no check that did not already have it', () => {
  const have = FILES.filter((f) => LEGACY_LOOK.test(read(f)));
  assert.deepEqual(have.filter((f) => !LEGACY.includes(f)), [], SAY);
  assert.deepEqual(LEGACY.filter((f) => !have.includes(f)), [], 'converted: delete its line, so it cannot come back');
  assert.deepEqual(LEGACY, [...new Set(LEGACY)].sort(), 'keep LEGACY sorted, once each');
});

test('the page says when first run has been acted on: in firstRunBoot\'s finally, once', () => {
  const page = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
  assert.match(page, /var FIRST_RUN_ASKED = false;\nasync function firstRunBoot\(/);
  const boot = page.slice(page.indexOf('async function firstRunBoot('), page.indexOf('// Deep-link straight to one agent', page.indexOf('async function firstRunBoot(')));
  assert.match(boot, /frOpen\(\);[\s\S]*\} finally \{[\s\S]{0,400}?FIRST_RUN_ASKED = true;/);
  assert.equal(page.match(/FIRST_RUN_ASKED = true/g).length, 1);
});

test('every check that calls pastFirstRun requires it', () => {
  const bad = FILES.filter((f) => f !== 'lib-past-firstrun.js' && /\bpastFirstRun\(/.test(read(f)) && !/require\('\.\/lib-past-firstrun\.js'\)/.test(read(f)));
  assert.deepEqual(bad, []);
});

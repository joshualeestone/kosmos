'use strict';
// Browser-check-surface: paintUpdateAbort uabort-slot settingsOpenKosmos linuxCopyTable applyPlatformCopy data-linux-copy onCloudMachine
/**
 * kosmos#9903 (seam H), measured on a real Cloud box (cloud-e194fd42, 0.8.45): two places told a Cloud owner, who has
 * no terminal on the machine, to run `kosmos restart` in a terminal over SSH:
 *   1. Settings > Computer > Opening Kosmos (`settingsOpenKosmos`, a data-linux-copy paragraph);
 *   2. the update-abort note (`paintUpdateAbort`, its Linux branch).
 * On a Cloud machine both now end in "nothing to do": the board starts itself again, and the nightly update tries
 * again by itself, at a time said in the viewer's own clock.
 * CONTROLS: a plain Linux board keeps `kosmos restart` in a terminal, and a Mac keeps Quit and reopen and its Dock line.
 * HERMETIC: loads web/index.html over file://, no board. Linux and Cloud are the served metas the board writes.
 *
 *   NODE_PATH=$HOME/work/pw-runtime/node_modules node docs/browser-checks/render-cloud-restart-9903.js
 */
const nodePath = require('path');
const { chromium } = require('playwright');

const PAGE = nodePath.join(__dirname, '..', '..', 'web', 'index.html');
const results = [];
function check(name, pass, detail) {
  results.push({ name, pass: Boolean(pass) });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`);
}

async function arm(browser, kind, ctxOpts) {
  const page = await browser.newPage(Object.assign({ viewport: { width: 1280, height: 1000 } }, ctxOpts || {}));
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => { window.setInterval = () => 0; });
  await page.goto('file://' + PAGE);
  const got = await page.evaluate((k) => {
    const meta = (name, content) => {
      let m = document.querySelector('meta[name="' + name + '"]');
      if (!m) { m = document.createElement('meta'); m.setAttribute('name', name); document.head.appendChild(m); }
      m.setAttribute('content', content);
    };
    // A real cloud machine is a Linux board as well, so the cloud arm is Linux plus the cloud meta.
    if (k === 'linux' || k === 'cloud') meta('kosmos-platform', 'linux');
    if (k === 'cloud') meta('kosmos-cloud-machine', '1');
    if (typeof applyPlatformCopy !== 'function' || typeof paintUpdateAbort !== 'function') return { error: 'applyPlatformCopy / paintUpdateAbort missing' };
    applyPlatformCopy(document);
    const open = document.querySelector('#s-sec-mac [data-linux-copy="settingsOpenKosmos"]');
    const read = (ab) => {
      const slot = document.getElementById('uabort-slot');
      slot.innerHTML = ''; delete slot.dataset.n;
      paintUpdateAbort(ab);
      return slot.textContent.replace(/\s+/g, ' ').trim();
    };
    return {
      open: open ? open.textContent.replace(/\s+/g, ' ').trim() : null,
      busy: read({ count: 2, reason: 'board-would-not-pause', same: 2, port: 16180, ts: '' }),
      held: read({ count: 1, reason: 'port-still-held', same: 1, port: 16180, ts: '' }),
      odd: read({ count: 3, reason: 'a-reason-from-the-future', same: 3, port: 16180, ts: '' }),
      busy1: read({ count: 1, reason: 'board-would-not-pause', same: 1, port: 16180, ts: '' }),
      clean: read(null),
    };
  }, kind);
  await page.close();
  return Object.assign(got, { errors });
}

(async () => {
  const browser = await chromium.launch({ headless: process.env.HEADED !== '1' });
  const c = await arm(browser, 'cloud');
  const l = await arm(browser, 'linux');
  const m = await arm(browser, 'mac');
  const cin = await arm(browser, 'cloud', { timezoneId: 'Asia/Kolkata', locale: 'en-US' });
  const cgb = await arm(browser, 'cloud', { timezoneId: 'Asia/Kolkata', locale: 'en-GB' });
  if (c.error || l.error || m.error) {
    check('the page has the functions this check drives', false, c.error || l.error || m.error);
  } else {
    const TERMINAL = /kosmos restart|terminal|SSH/i;
    check('cloud: Opening Kosmos asks for no terminal', !!c.open && !TERMINAL.test(c.open), c.open);
    check('cloud: Opening Kosmos says it starts again by itself and where to look', /starts again by itself/.test(c.open || '') && /login\.kosmosplus\.com/.test(c.open || ''), c.open);
    for (const [n, t] of [['busy', c.busy], ['held', c.held], ['unknown reason', c.odd]]) {
      check(`cloud abort (${n}): no terminal, no SSH, no kosmos restart`, !!t && !TERMINAL.test(t), t);
      check(`cloud abort (${n}): says when it tries again by itself`, /tries again by itself each night between .+ and .+ your time/.test(t), t);
      const first = /tried to install it once/.test(t);
      check(`cloud abort (${n}): "nothing to do" only on a first stop, after that where to look`,
        first ? /Nothing for you to do\./.test(t) && !/login\.kosmosplus\.com/.test(t)
          : !/Nothing for you to do/.test(t) && /after the next night, sign in at login\.kosmosplus\.com/.test(t), t);
      check(`cloud abort (${n}): keeps the count and the title, said of your cloud machine`, /A new version of Kosmos is ready\./.test(t) && /Your cloud machine has tried to install it (once|\d+ times)/.test(t), t);
    }
    check('cloud abort: a first busy stop says nothing to do', /once and could not/.test(c.busy1) && /Nothing for you to do\./.test(c.busy1), c.busy1);
    // Review 1: hard-coded expectations in a half-hour zone with no DST, so the check cannot agree with the product by
    // sharing its code. 08:00 and 10:00 UTC are 13:30 and 15:30 in Kolkata.
    check('cloud abort, en-US in Kolkata: "between 1:30 PM and 3:30 PM your time" (minutes kept)', /between 1:30 PM and 3:30 PM your time/.test(cin.busy), cin.busy);
    check('cloud abort, en-GB in Kolkata: "between 13:30 and 15:30 your time"', /between 13:30 and 15:30 your time/.test(cgb.busy), cgb.busy);
    check('CONTROL linux: Opening Kosmos keeps kosmos restart in a terminal', /run kosmos restart in a terminal on the computer it is installed on/.test(l.open || ''), l.open);
    check('CONTROL linux: the abort note keeps kosmos restart in a terminal', /This computer has tried/.test(l.busy) && /run kosmos restart in a terminal on the computer running Kosmos/.test(l.busy) && !/Nothing for you to do/.test(l.busy), l.busy);
    check('CONTROL mac: Opening Kosmos keeps the Dock line', /already in your Dock/.test(m.open || ''), m.open);
    check('CONTROL mac: the abort note keeps Quit and reopen', /Quit and reopen Kosmos/.test(m.busy) && !/Nothing for you to do|terminal/.test(m.busy), m.busy);
    check('CONTROL clean: no abort shows nothing on all three', c.clean === '' && l.clean === '' && m.clean === '', JSON.stringify([c.clean, l.clean, m.clean]));
    check('no page errors', c.errors.length + l.errors.length + m.errors.length + cin.errors.length + cgb.errors.length === 0, c.errors.concat(l.errors, m.errors, cin.errors, cgb.errors).join(' | '));
  }
  await browser.close();
  const failed = results.filter((r) => !r.pass);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

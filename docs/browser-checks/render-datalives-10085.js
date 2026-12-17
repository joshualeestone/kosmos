'use strict';
// Browser-check-surface: data-lives plus-data-lives dl-lead data-cloud-only
/**
 * kosmos#10085: Settings > Computer, "Where your data lives".
 * The lead sentence, "We don't store your data", is not true on a Cloud machine, so the page there must never show it,
 * nor the line that says we cannot read what passes through sealed. CONTROL: a person's own computer shows both, so
 * the reading can find them. The Kosmos+ box names the machine it is on, and its link opens this box.
 * HERMETIC: loads web/index.html over file://, no board. Cloud is the served metas the board writes.
 *
 *   NODE_PATH=$HOME/work/pw-runtime/node_modules node docs/browser-checks/render-datalives-10085.js
 */
const nodePath = require('path');
const { chromium } = require('playwright');

const PAGE = nodePath.join(__dirname, '..', '..', 'web', 'index.html');
const results = [];
function check(name, pass, detail) {
  results.push({ name, pass: Boolean(pass) });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${!pass && detail ? '  ' + detail : ''}`);
}

async function arm(browser, cloud) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => { window.setInterval = () => 0; });
  await page.goto('file://' + PAGE);
  const got = await page.evaluate((isCloud) => {
    if (isCloud) {
      for (const [n, v] of [['kosmos-platform', 'linux'], ['kosmos-cloud-machine', '1']]) document.querySelector('meta[name="' + n + '"]').setAttribute('content', v);
    }
    applyPlatformCopy(document);
    showTab('settings'); settingsGo('mac');
    // innerText leaves out what is not shown, but only for an element that is itself drawn.
    const box = document.getElementById('data-lives');
    const folds = [...box.querySelectorAll('details')];
    const closed = box.innerText.replace(/\s+/g, ' ').replace(/’/g, "'");
    const names = folds.filter((d) => d.getClientRects().length > 0).map((d) => d.querySelector('summary').textContent.trim());
    for (const d of folds) d.open = true;
    const text = box.innerText.replace(/\s+/g, ' ').replace(/’/g, "'");
    const drawn = box.getClientRects().length > 0;
    const plusBox = document.querySelector('.plus-privacy');   // this box may not be drawn yet, so drop by hand what this version hides
    const hiddenHere = new Set([...plusBox.querySelectorAll('[data-cloud-hide], [data-cloud-only]')].filter((n) => getComputedStyle(n).display === 'none'));
    const words = (n) => (hiddenHere.has(n) ? '' : n.nodeType === 3 ? n.data : [...n.childNodes].map(words).join(''));
    const plus = words(plusBox);
    settingsGo('plus');
    document.getElementById('plus-data-lives').click();
    const opened = !document.getElementById('s-sec-mac').hidden && document.activeElement === box;
    const groups = {};
    for (const h of box.querySelectorAll('h5')) {
      const list = box.querySelector('ul[aria-labelledby="' + h.id + '"]');
      groups[h.textContent] = [...list.children].map((li) => {
        const shown = getComputedStyle(li).display !== 'none';
        const a = li.querySelector('a[href^="#"]');
        if (!a) return { line: li.querySelector('b').textContent, shown, opens: null };
        const sw = document.querySelector(a.getAttribute('href') + ' button');
        for (let n = sw; n; n = n.parentElement) if (!n.matches('.dsec')) n.hidden = false;   // the board shows it once it has read the setting
        sw.disabled = false;
        settingsGo('mac');
        a.click();
        return { line: li.querySelector('b').textContent, shown, opens: document.activeElement === sw };
      });
    }
    return { text, closed, names, groups, drawn, plus, opened };
  }, cloud);
  await page.close();
  return Object.assign(got, { errors });
}

(async () => {
  const browser = await chromium.launch({ headless: process.env.HEADED !== '1' });
  const own = await arm(browser, false);
  const cloud = await arm(browser, true);
  const STORE = /We don't store your data/i;
  const SEALED = /we can't read them/i;
  const HOSTED = /Your Kosmos is on a machine we run for you/;
  check('both boxes are drawn', own.drawn && cloud.drawn);
  check('CONTROL own computer: the sentence and the sealed line are shown', STORE.test(own.text) && SEALED.test(own.text), own.text);
  check('own computer: Cloud is named as a choice, and it is not told it is one', /Kosmos Cloud is the choice/.test(own.text) && !HOSTED.test(own.text), own.text);
  check('cloud: leads with the machine we run', HOSTED.test(cloud.text), cloud.text);
  check('cloud: never says we do not store the data, or cannot read it', !STORE.test(cloud.text) && !SEALED.test(cloud.text), cloud.text);
  for (const [n, t] of [['own computer', own.text], ['cloud', cloud.text]]) {
    check(`${n}: a company's Kosmos is named`, /the company owns and can see its work chats, projects and files/.test(t), t);
    check(`${n}: the list is shown, all twelve lines (web.datalives-10085.test.js holds it to the senders)`, ['Daily report.', 'Community posts.', 'Your Kosmos+ account.', 'Connection check-ins.', 'Phone notifications.', 'Invites to a project.', 'GIF search.', 'Help before your AI is connected.', 'A start signal.', 'How many agents you have made.', 'Reports for your company or family.', 'Your internet address.'].every((w) => t.includes(w)), t);
  }
  check('both say we see who connects, when and how much', [own.text, cloud.text].every((t) => /we see who connects, when and how much/.test(t)), cloud.text);
  const groupOf = (g, line) => Object.keys(g).find((k) => g[k].some((l) => l.line === line && l.shown));
  check('check-ins: only with Kosmos+ on an own computer, always on a cloud machine', groupOf(own.groups, 'Connection check-ins.') === 'Only if you use it' && groupOf(cloud.groups, 'Connection check-ins.') === 'Always', JSON.stringify([own.groups, cloud.groups]));
  check('cloud: no line calls the machine "this computer"', /this computer/.test(own.text) && !/this computer/.test(cloud.text), cloud.text);
  check('closed: the hard part of a line shows without More, and the rest does not', /it can mention your work/.test(own.closed) && /community is public/.test(own.closed) && /It can't be turned off/.test(own.closed) && !/kind of business/.test(own.closed) && /kind of business/.test(own.text), own.closed);
  check('each More says what it is about, and no two read the same', [own.names, cloud.names].every((l) => l.length > 4 && new Set(l).size === l.length && l.every((n) => /^More about /.test(n))), own.names.join(' | ') + ' || ' + cloud.names.join(' | '));
  const seen = (v, k) => v.groups[k].filter((l) => l.shown);
  const ON = seen(own, 'On until you turn it off'), USE = seen(own, 'Only if you use it'), ALWAYS = seen(own, 'Always');
  check('every line under "On until you turn it off" has a link that opens its switch', ON.length === 3 && ON.every((l) => l.opens === true), JSON.stringify(ON));
  check('no line in the other groups claims a switch', USE.length === 6 && ALWAYS.length === 3 && USE.concat(ALWAYS).every((l) => l.opens === null), JSON.stringify([USE, ALWAYS]));
  check('Kosmos+ box: names this computer, or the cloud machine', /Your work stays on this computer\./.test(own.plus) && /Your work stays on your cloud machine\./.test(cloud.plus), own.plus.slice(0, 90) + ' | ' + cloud.plus.slice(0, 90));
  check('Kosmos+ box: only an own computer is told connections are end-to-end encrypted', /Connections are end-to-end encrypted, and every new device requires approval\./.test(own.plus) && !/Every new device/.test(own.plus) && /Every new device requires approval\./.test(cloud.plus) && !/Connections are end-to-end/.test(cloud.plus), own.plus.slice(0, 170) + ' | ' + cloud.plus.slice(0, 170));
  check('Kosmos+ box: its link opens the list and puts focus on it', own.opened && cloud.opened);
  const touch = await browser.newPage({ viewport: { width: 390, height: 900 }, hasTouch: true, isMobile: true });
  await touch.goto('file://' + PAGE);
  const gaps = await touch.evaluate(() => {
    showTab('settings');
    settingsGo('mac');
    return [...document.querySelectorAll('#data-lives li')].filter((li) => li.querySelector('a[href^="#"]')).map((li) => {
      const a = li.querySelector('a[href^="#"]').getBoundingClientRect(), m = li.querySelector('summary').getBoundingClientRect();
      return { apart: Math.round(Math.max(m.left - a.right, a.left - m.right)), tall: Math.round(Math.min(a.height, m.height)) };
    });
  });
  await touch.close();
  check('on a phone, a switch link and the More beside it do not touch', gaps.length === 3 && gaps.every((g) => g.tall >= 24 && g.apart >= 8), JSON.stringify(gaps));
  check('no page errors', own.errors.length + cloud.errors.length === 0, own.errors.concat(cloud.errors).join(' | '));
  await browser.close();
  const failed = results.filter((r) => !r.pass);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

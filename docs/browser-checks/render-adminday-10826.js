// Browser-check-surface: pol-state create-policy-note create-provider
'use strict';
/**
 * kosmos#10826 (an admin's first day), items 4 and 5, in a real browser. HERMETIC (file://, fetch stubbed): /api/policy
 * and /api/org are stand-ins for a company member whose company's policy allows only OpenAI.
 *   A1  Settings, AI Policies: the company's provider rule shows as a read-only entry set by the company ("Your company
 *       allows only OpenAI for new agents in this Kosmos."), and the page does not say "No policies here yet";
 *   A2  New agent: the same line shows under the provider menu, and the form opens on OpenAI, not on Claude;
 * and the CONTROL, on a fresh page with no provider list: AI Policies says "No policies here yet" with no entry, and New
 * agent shows no line and opens on Claude as before.
 *
 *   NODE_PATH="$HOME/work/pw-runtime/node_modules" HEADED=0 node docs/browser-checks/render-adminday-10826.js
 */
const path = require('node:path');
let chromium;
try { ({ chromium } = require('playwright')); }
catch { console.log('render-adminday-10826: playwright not on NODE_PATH - SKIPPED, not passed.'); process.exit(0); }
const { pastFirstRun } = require('./lib-past-firstrun.js');

const PAGE = 'file://' + path.join(path.resolve(__dirname, '..', '..'), 'web', 'index.html');
const fail = [];
const chk = (ok, label, extra) => {
  console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (extra ? '  ' + extra : ''));
  if (!ok) fail.push(label);
};

const ORG = { enrolled: true, reporting: true, reportingWait: null, wordsNeeded: false, stoppedFor: null, leaveRefused: null,
  org: { name: 'Testville Municipal', slug: 'testville', kind: 'company' }, role: 'member', enrolledAt: '2026-12-11T10:00:00.000Z',
  allowedProviderNames: ['OpenAI'] };
const STATES = {
  company: { org: ORG, policy: { state: 'absent', policies: [], because: null, company: null, providers: { names: ['OpenAI'], ids: ['openai'], kind: 'company' } } },
  control: { org: Object.assign({}, ORG, { allowedProviderNames: undefined }), policy: { state: 'absent', policies: [], because: null, company: null } },
};

async function open(browser, state) {
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.addInitScript((st) => {
    window.setInterval = () => 0;
    const enc = (o) => new Response(JSON.stringify(o), { status: 200, headers: { 'content-type': 'application/json' } });
    window.fetch = async (url) => {
      const u = String(url);
      if (/\/api\/org(\?|$)/.test(u)) return enc(JSON.parse(JSON.stringify(st.org)));
      if (/\/api\/policy(\?|$)/.test(u)) return enc(JSON.parse(JSON.stringify(st.policy)));
      if (/\/api\/first-run(\?|$)/.test(u)) return enc({ done: true });
      // As render-createnav-2190: one menu role keyed 'pm' plus 'own', all the role screen needs to offer a pick.
      if (u.includes('/api/roles')) return enc({ roles: [{ key: 'pm', label: 'Project manager', blurb: 'runs the work', instructions: 'do the work' }],
        models: [], own: { key: 'own', label: 'Your own', blurb: 'you say', instructions: '' } });
      if (u.endsWith('/api/remote')) return enc({ enrolled: true, on: true });
      if (/\/api\/accounts(\?|$)/.test(u)) return enc({ accounts: [] });
      if (/\/api\/accounts\/compat(\?|$)/.test(u)) return enc({ enabled: false, vendors: [] });
      if (/\/api\/runners(\?|$)/.test(u)) return enc({ runners: {} });
      if (/\/api\/antigravity(\?|$)/.test(u)) return enc({ enabled: true, supported: false, installed: false });
      if (u.includes('/api/history')) return enc({ readable: false });
      return enc({});
    };
  }, state);
  await page.goto(PAGE);
  await pastFirstRun(page);
  return { page, errs };
}
const settle = (page, ms = 500) => page.waitForTimeout(ms);

async function policies(page) {
  // As a person does: Settings, then AI Policies in its menu (as render-policy-company-5534 does).
  await page.evaluate(() => showTab('settings'));
  await page.click('#s-nav button[data-go="policy"]');
  await page.waitForFunction(() => { const el = document.getElementById('pol-state'); return el && el.textContent.trim() !== ''; }, null, { timeout: 5000 }).catch(() => {});
  await settle(page);
  return page.evaluate(() => {
    const box = document.getElementById('pol-state');
    const cards = [...box.querySelectorAll('.polcard')].map((c) => ({
      company: c.classList.contains('polcompany'), name: (c.querySelector('.polname') || {}).textContent || '',
      from: (c.querySelector('.polfrom') || {}).textContent || '', rule: (c.querySelector('.polopen') || {}).textContent || '',
      buttons: c.querySelectorAll('button').length, visible: c.getClientRects().length > 0 }));
    return { text: box.textContent, cards };
  });
}
async function newAgent(page) {
  // As render-create-prefs-3081: New agent opens on the three-way choice; Single leads to the role screen, whose Next
  // runs loadCreateExtras (the provider default and the policy line).
  await page.evaluate(() => { showTab('create'); openCreate(); });
  await page.click('#cstep-kind [data-path="single"]');
  await page.waitForSelector('#pick-pm:not([hidden])', { timeout: 8000 });
  await page.click('#pick-pm');
  await page.click('#role-next');
  await page.waitForFunction(() => !document.getElementById('cstep-name').hidden, null, { timeout: 8000 });
  await page.waitForFunction(() => { const el = document.getElementById('create-account'); return el && !/Checking/.test(el.textContent); }, null, { timeout: 5000 }).catch(() => {});
  await settle(page, 800);
  return page.evaluate(() => {
    const note = document.getElementById('create-policy-note');
    return { note: note && !note.hidden ? note.textContent : null, provider: document.getElementById('create-provider').value };
  });
}

(async () => {
  let browser = null;
  try {
    browser = await chromium.launch({ headless: process.env.HEADED === '0' });
    {
      const { page, errs } = await open(browser, STATES.company);
      const pol = await policies(page);
      chk(!/No policies here yet/.test(pol.text), 'A1 AI Policies does not say there are none while the company rule is in force', pol.text.slice(0, 160));
      const c = pol.cards[0];
      chk(pol.cards.length === 1 && !!c && c.company && c.visible && c.name === 'AI providers', 'A1 one read-only company entry, named AI providers, visible', JSON.stringify(pol.cards));
      chk(!!c && c.rule === 'Your company allows only OpenAI for new agents in this Kosmos.', 'A1 it names the rule in Add a provider\'s words', c && c.rule);
      chk(!!c && /^Set by your company in its Kosmos policy\. Only your company can change or remove it\.$/.test(c.from) && c.buttons === 0, 'A1 set by the company, with no button', c && c.from);
      const na = await newAgent(page);
      chk(na.note === 'Your company allows only OpenAI for new agents in this Kosmos.', 'A2 New agent says the rule under its provider menu', String(na.note));
      chk(na.provider === 'openai', 'A2 New agent opens on OpenAI, the provider the company allows', na.provider);
      chk(errs.length === 0, 'company: no page errors', errs.join(' | '));
      await page.close();
    }
    {
      const { page, errs } = await open(browser, STATES.control);
      const pol = await policies(page);
      chk(/No policies here yet/.test(pol.text) && pol.cards.length === 0, 'CONTROL no list: AI Policies says none, with no entry', pol.text.slice(0, 160));
      const na = await newAgent(page);
      chk(na.note === null, 'CONTROL no list: New agent shows no line', String(na.note));
      chk(na.provider === 'anthropic', 'CONTROL no list: New agent opens on Claude as before', na.provider);
      chk(errs.length === 0, 'control: no page errors', errs.join(' | '));
      await page.close();
    }
  } catch (e) {
    console.log('FAIL  render-adminday-10826: the check could not run: ' + ((e && e.message) || e));
    fail.push('the check could not run');
  } finally {
    if (browser) await browser.close();
  }
  console.log(fail.length ? '\nFAIL  render-adminday-10826: ' + fail.length + ' failed' : '\nPASS  render-adminday-10826: all passed');
  process.exit(fail.length ? 1 : 0);
})();

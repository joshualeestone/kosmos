'use strict';
// kosmos#8667 one-off on the served Linux build: the no-model line's link is followed.
const { chromium } = require('playwright');
const cp = require('child_process'); const fs = require('fs'); const path = require('path'); const os = require('os');
const PORT = process.env.KOSMOS_PORT; const BASE = 'http://127.0.0.1:' + PORT;
const tokenFile = cp.execFileSync('find', [os.homedir(), '-name', 'board.token', '-not', '-path', '*/proc/*'], { encoding: 'utf8' }).trim().split('\n').filter(Boolean)[0];
console.log('token file found:', !!tokenFile);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function up() { for (let i = 0; i < 40; i++) { try { const r = await fetch(BASE + '/'); if (r.status < 500) return true; } catch {} await sleep(1000); } return false; }
async function nonce() {
  const t = fs.readFileSync(tokenFile, 'utf8').trim();
  const r = await fetch(BASE + '/api/board-nonce', { method: 'POST', headers: { 'x-kosmos-board-token': t, origin: BASE } });
  const j = await r.json().catch(() => ({})); if (!j.nonce) console.log('nonce answer', r.status, JSON.stringify(j).slice(0, 200)); return j.nonce;
}

const show = (k, v) => console.log('RESULT ' + k + ' ' + JSON.stringify(v));
(async () => {
  await up();
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1400, height: 1000 } }); const page = await ctx.newPage();
  await page.goto(BASE + '/?boot=' + await nonce(), { waitUntil: 'load' }); await sleep(2500);
  const board = async () => { await page.goto(BASE + '/', { waitUntil: 'load' }); await sleep(4000); for (let i = 0; i < 3; i++) { await page.keyboard.press('Escape'); await sleep(300); } };
  await board();
  show('status', await page.evaluate(async () => { const j = await (await fetch('/api/status')).json(); return (j.agents || []).filter((a) => /8667/.test(a.sessionName)).map((a) => ({ n: a.sessionName, st: a.state, modelName: a.modelName, planned: a.plannedModelName, never: a.neverRecorded, ours: a.isNamedOurs, line: typeof modelLine === 'function' ? modelLine(a) : null })); }));
  show('visible lines', await page.evaluate(() => { const t = document.body.innerText; return { noModel: (t.match(/No model recorded: set it in AI Settings/g) || []).length, madeBefore: (t.match(/Made before Kosmos recorded this/g) || []).length, unknown: (t.match(/unknown model/gi) || []).length, opus: (t.match(/Opus/g) || []).length }; }));
  show('links', await page.evaluate(() => [...document.querySelectorAll('a.modelset')].map((a) => ({ for: a.getAttribute('data-ai-settings'), text: a.textContent, href: a.getAttribute('href'), shown: a.offsetParent !== null }))));
  const link = page.locator('a.modelset[data-ai-settings*="ada8667"]:visible').first();
  if (!(await link.count())) { show('link', 'NONE VISIBLE'); process.exit(3); }
  const at = () => page.evaluate(() => { const s = document.getElementById('d-sec-model'); const r = s && s.getBoundingClientRect(); return { url: location.search, detail: !!document.querySelector('#panel-detail:not([hidden])'), secShown: !!s && s.offsetParent !== null, secTop: r ? Math.round(r.top) : null, vh: innerHeight, inert: !!s && s.inert === true, runsOn: (document.getElementById('d-runson') || {}).textContent || null, sec: s ? s.innerText.replace(/\s+/g, ' ').slice(0, 220) : null, heading: ((document.querySelector('#panel-detail h1, #panel-detail h2') || {}).textContent || '').trim().slice(0, 60) }; });
  show('before click', await at());
  await link.click(); await sleep(3000); show('after click', await at());
  // control: the address itself, opened fresh, and a model-named agent's page
  await page.goto(BASE + '/?tab=detail&agent=ada8667&sec=model', { waitUntil: 'load' }); await sleep(3500); show('address opened fresh', await at());
  await page.goto(BASE + '/?tab=detail&agent=mod8667&sec=model', { waitUntil: 'load' }); await sleep(3500); show('control mod8667 page', await at());
  await b.close();
})().catch((e) => { console.log('THREW ' + (e && e.stack || e)); process.exit(2); });

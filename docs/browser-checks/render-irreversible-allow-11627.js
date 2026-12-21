// Browser-check-surface: d-qask d-qask-lab d-qask-held d-qask-held-command d-qask-held-allow d-qask-held-msg heldCommand
'use strict';

/**
 * kosmos#11627 slice 2: when Kosmos holds a command that publishes, sends or pays, the agent asks its person, and the
 * needs-you box shows the exact command with Allow once. The press POSTs /api/irreversible-allow with the agent and the
 * command shown, and nothing else.
 *
 * Through the page's own paintTalk, with a stubbed fetch:
 *   the box, the command and the button show for heldCommand while the agent asks;
 *   CONTROL: the same thread without heldCommand, or no longer asking, shows none of it, so the show arm can fail;
 *   the press sends exactly the command shown, for the agent shown, and its answer reaches the page;
 *   a refusal gives the button back; a press answered after the person moved to another agent does not land there.
 *
 *   NODE_PATH="$HOME/work/pw-runtime/node_modules" HEADED=0 node docs/browser-checks/render-irreversible-allow-11627.js
 */

const nodePath = require('node:path');

let playwright;
try { playwright = require('playwright'); }
catch {
  console.log('render-irreversible-allow-11627: playwright is not on NODE_PATH - SKIPPED, not passed.');
  process.exit(0);
}

const PAGE = 'file://' + nodePath.join(__dirname, '..', '..', 'web', 'index.html');
const ENGINES = (process.env.ENGINES || 'chromium,webkit').split(',').map((s) => s.trim()).filter(Boolean);

const fail = [];
let passes = 0;
const chk = (cond, name, detail) => { if (cond) { passes += 1; console.log('PASS  ' + name); } else { fail.push(name); console.log('FAIL  ' + name + (detail ? '  ' + detail : '')); } };

const CMD = 'git push origin main';

(async () => {
  for (const engine of ENGINES) {
    let browser;
    try { browser = await playwright[engine].launch({ headless: process.env.HEADED === '0' }); }
    catch (err) { console.log(`SKIPPED ${engine}: could not start (${String(err && err.message).split('\n')[0]}), not passed`); continue; }
    const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
    const errs = [];
    page.on('pageerror', (e) => { if (!/access control checks|Failed to fetch|Load failed|ERR_FILE_NOT_FOUND/.test(e.message)) errs.push(e.message); });
    await page.addInitScript(() => { window.setInterval = () => 0; });
    await page.goto(PAGE);
    const t = `[${engine}]`;

    const paint = (thread) => page.evaluate(async (th) => {
      const fr = document.getElementById('firstrun'); if (fr) fr.hidden = true;
      CURRENT = { sessionName: 'sam doe', name: 'Sam' };
      for (let el = document.getElementById('d-qask'); el && el !== document.body; el = el.parentElement) { el.hidden = false; }
      window.fetch = async (url) => {
        if (String(url).indexOf('/thread') !== -1) return new Response(JSON.stringify(th), { status: 200, headers: { 'content-type': 'application/json' } });
        return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
      };
      await paintTalk('sam doe', 'Sam');
      const vis = (id) => { const e = document.getElementById(id); return !!e && !e.hidden && e.getClientRects().length > 0; };
      return {
        box: vis('d-qask'), held: vis('d-qask-held'), button: vis('d-qask-held-allow'), imports: vis('d-qask-imports'),
        label: (document.getElementById('d-qask-lab') || {}).textContent || '',
        command: (document.getElementById('d-qask-held-command') || {}).textContent || '',
        buttonText: (document.getElementById('d-qask-held-allow') || {}).textContent || '',
      };
    }, thread);

    const press = (reply, thenMove) => page.evaluate(async ({ reply, thenMove }) => {
      const sent = [];
      window.fetch = async (url, opts) => {
        sent.push({ url: String(url), method: opts && opts.method, body: opts && opts.body });
        if (thenMove) CURRENT = { sessionName: 'other', name: 'Other' };
        if (reply === 'throw') throw new Error('no network');
        return new Response(JSON.stringify(reply.body), { status: reply.status, headers: { 'content-type': 'application/json' } });
      };
      const msg = document.getElementById('d-qask-held-msg');
      msg.textContent = '';
      document.getElementById('d-qask-held-allow').disabled = false;
      document.getElementById('d-qask-held-allow').click();
      await new Promise((r) => setTimeout(r, 60));
      const out = { sent, msg: msg.textContent, disabled: document.getElementById('d-qask-held-allow').disabled };
      if (thenMove) CURRENT = { sessionName: 'sam doe', name: 'Sam' };
      return out;
    }, { reply, thenMove });

    const base = { messages: [], presence: 'on', asking: true };
    const a = await paint({ ...base, heldCommand: { command: CMD, at: 1 } });
    chk(a.box && a.held && a.button, `${t} the box, the command and Allow once show for a held command`, JSON.stringify(a));
    chk(a.command === CMD, `${t} the exact command is shown`, a.command);
    chk(a.buttonText === 'Allow once', `${t} the button says what it does`, a.buttonText);
    chk(/^Sam wants to run a command that publishes, sends or pays, and cannot be taken back, so Kosmos held it for your yes\./.test(a.label), `${t} the label names the agent and why it was held`, a.label);
    chk(/Allow once lets this exact command run one time in the next 10 minutes\.$/.test(a.label), `${t} the label says what the button does`, a.label);
    chk(a.imports === false, `${t} the imports button stays hidden here`, JSON.stringify(a));

    const c = await paint({ ...base });
    chk(c.held === false && c.box === false, `${t} CONTROL: the same thread without heldCommand shows none of it`, JSON.stringify(c));
    const q = await paint({ ...base, asking: false, heldCommand: { command: CMD, at: 1 } });
    chk(q.held === false && q.box === false, `${t} not asking any more: it does not show`, JSON.stringify(q));

    await paint({ ...base, heldCommand: { command: CMD, at: 1 } });
    const ok = await press({ status: 200, body: { until: 1 } });
    chk(ok.sent.length === 1 && /\/api\/irreversible-allow$/.test(ok.sent[0].url) && ok.sent[0].method === 'POST', `${t} the press POSTs the allow route`, JSON.stringify(ok.sent));
    let body = null; try { body = JSON.parse(ok.sent[0].body); } catch { /* checked below */ }
    chk(body && body.agent === 'sam doe' && body.command === CMD && Object.keys(body).length === 2, `${t} it sends only the agent and the command shown`, String(ok.sent[0] && ok.sent[0].body));
    chk(/^Allowed once, for the next 10 minutes\./.test(ok.msg), `${t} the page says it was allowed`, ok.msg);
    chk(ok.disabled === true, `${t} after a success the button stays off for this command`, String(ok.disabled));
    const no = await press({ status: 403, body: { error: 'only the person, in Kosmos, can allow a held command' } });
    chk(no.msg === 'only the person, in Kosmos, can allow a held command' && no.disabled === false, `${t} a refusal is said and the button comes back`, JSON.stringify(no));
    const thrown = await press('throw');
    chk(/could not reach Kosmos/.test(thrown.msg), `${t} no network is said, not left blank`, thrown.msg);
    const moved = await press({ status: 200, body: { until: 1 } }, true);
    chk(!/^Allowed once/.test(moved.msg), `${t} an answer after moving to another agent does not land under that one`, moved.msg);

    if (process.env.SHOTS) { await paint({ ...base, heldCommand: { command: CMD, at: 1 } }); await page.screenshot({ path: nodePath.join(process.env.SHOTS, `11627-${engine}.png`) }); }
    chk(errs.length === 0, `${t} no page errors`, errs.join(' | '));
    await browser.close();
  }
  if (!passes && !fail.length) { console.log('render-irreversible-allow-11627: nothing ran - SKIPPED, not passed'); process.exit(1); }
  console.log(`\n${passes}/${passes + fail.length} checks passed`);
  process.exit(fail.length ? 1 : 0);
})();

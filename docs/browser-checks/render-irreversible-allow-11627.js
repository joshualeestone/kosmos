// Browser-check-surface: d-qask d-qask-lab d-qask-held d-qask-held-command d-qask-held-allow d-qask-held-no d-qask-held-details d-qask-held-msg d-qask-held-where heldCommand
'use strict';

/**
 * kosmos#11627 slice 2: when Kosmos holds a command that publishes, sends or pays, the agent asks its person, and the
 * needs-you box asks for a yes in plain words, with the exact command under Details, and Allow once or Don't allow.
 * Either press POSTs /api/irreversible-allow with the agent and the command shown, then tells the agent the answer.
 *
 * Through the page's own paintTalk, with a stubbed fetch:
 *   the box, the command and the button show for heldCommand while the agent asks;
 *   CONTROL: the same thread without heldCommand, or no longer asking, shows none of it, so the show arm can fail;
 *   each press sends exactly the command shown, for the agent shown, and then a message telling the agent;
 *   a refusal gives the button back; a press answered after the person moved on does not land under the next agent,
 *   and the agent it was for is still told.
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
        box: vis('d-qask'), held: vis('d-qask-held'), where: vis('d-qask-held-where'), whereText: (document.getElementById('d-qask-held-where') || {}).textContent || '', button: vis('d-qask-held-allow'), no: vis('d-qask-held-no'), imports: vis('d-qask-imports'),
        commandShown: !!(document.getElementById('d-qask-held-details') || {}).open, glyph: ((document.querySelector('#d-qask > .haz, #d-qask > .ask') || {}).className || ''),
        label: (document.getElementById('d-qask-lab') || {}).textContent || '',
        command: (document.getElementById('d-qask-held-command') || {}).textContent || '',
        buttonText: (document.getElementById('d-qask-held-allow') || {}).textContent || '',
        noText: (document.getElementById('d-qask-held-no') || {}).textContent || '',
      };
    }, thread);

    const press = (reply, thenMove, which = 'd-qask-held-allow') => page.evaluate(async ({ reply, thenMove, which }) => {
      const sent = [];
      window.fetch = async (url, opts) => {
        const u = String(url);
        const method = (opts && opts.method) || 'GET';
        sent.push({ url: u, method, body: opts && opts.body });
        /* The answer's message to the agent, and the repaint it triggers: the thread as it was, still asking. */
        if (u.indexOf('/thread') !== -1) {
          /* After an answer the server has cleared the held command, as the real one does. */
          return new Response(JSON.stringify(method === 'GET' ? { messages: [], presence: 'on', asking: true, heldCommand: null } : { delivery: { state: 'placed' }, recorded: true }), { status: 200, headers: { 'content-type': 'application/json' } });
        }
        if (thenMove) CURRENT = { sessionName: 'other', name: 'Other' };
        if (reply === 'throw') throw new Error('no network');
        return new Response(JSON.stringify(reply.body), { status: reply.status, headers: { 'content-type': 'application/json' } });
      };
      const msg = document.getElementById('d-qask-held-msg');
      msg.textContent = '';
      ['d-qask-held-allow', 'd-qask-held-no'].forEach((id) => { document.getElementById(id).disabled = false; });
      document.getElementById(which).click();
      await new Promise((r) => setTimeout(r, 120));
      const out = { sent, msg: msg.textContent, disabled: document.getElementById(which).disabled };
      if (thenMove) CURRENT = { sessionName: 'sam doe', name: 'Sam' };
      return out;
    }, { reply, thenMove, which });

    const base = { messages: [], presence: 'on', asking: true };
    const a = await paint({ ...base, heldCommand: { command: CMD, at: 1 } });
    chk(a.box && a.held && a.button && a.no, `${t} the box, Allow once and Don't allow show for a held command`, JSON.stringify(a));
    chk(a.command === CMD && a.commandShown === false, `${t} the exact command is there, folded under Details`, JSON.stringify(a));
    chk(a.buttonText === 'Allow once' && a.noText === 'Don\u2019t allow', `${t} the buttons say what they do`, a.buttonText + ' / ' + a.noText);
    chk(a.label === 'Sam wants to do something that can\u2019t be undone. It waits for your yes.', `${t} the label is the plain sentence`, a.label);
    chk(a.glyph === 'ask', `${t} the calm question glyph, not the red hazard`, a.glyph);
    chk(a.imports === false, `${t} the imports button stays hidden here`, JSON.stringify(a));
    /* kosmos#11627 slice 3 (Splinter's condition): the first hold names the switch and where it is, in one line. */
    chk(a.where && /Settings, under AI policies/.test(a.whereText), `${t} the first hold names where to turn these questions off`, JSON.stringify({ where: a.where, text: a.whereText }));
    const a2 = await paint({ ...base, heldCommand: { command: CMD, at: 1 } });
    chk(a2.where, `${t} the line stays through a repaint of that same hold`);
    const a3 = await paint({ ...base, heldCommand: { command: CMD, at: 2 } });
    chk(a3.held && !a3.where, `${t} a later hold does not repeat it`, JSON.stringify({ held: a3.held, where: a3.where }));
    await page.evaluate(() => localStorage.removeItem('kosmos.heldWhereFirst'));
    const a4 = await paint({ ...base, heldCommand: { command: CMD, at: 3 } });
    chk(a4.where, `${t} CONTROL: with no first hold remembered, it shows again`);

    const c = await paint({ ...base });
    chk(c.held === false && c.box === false, `${t} CONTROL: the same thread without heldCommand shows none of it`, JSON.stringify(c));
    const q = await paint({ ...base, asking: false, heldCommand: { command: CMD, at: 1 } });
    chk(q.held === false && q.box === false, `${t} not asking any more: it does not show`, JSON.stringify(q));

    await paint({ ...base, heldCommand: { command: CMD, at: 1 } });
    const ok = await press({ status: 200, body: { until: 1 } });
    chk(ok.sent.length >= 1 && /\/api\/irreversible-allow$/.test(ok.sent[0].url) && ok.sent[0].method === 'POST', `${t} the press POSTs the allow route`, JSON.stringify(ok.sent));
    let body = null; try { body = JSON.parse(ok.sent[0].body); } catch { /* checked below */ }
    chk(body && body.agent === 'sam doe' && body.command === CMD && Object.keys(body).length === 2, `${t} it sends only the agent and the command shown`, String(ok.sent[0] && ok.sent[0].body));
    const told = ok.sent.find((x) => /\/api\/agent\/sam%20doe\/thread$/.test(x.url) && x.method === 'POST');
    chk(!!told && /^\{"text":"Yes, go ahead\./.test(String(told.body)), `${t} the agent is told yes in its conversation`, JSON.stringify(ok.sent));
    chk(ok.msg === 'Allowed once. Sam was told.', `${t} the page says it was allowed and the agent told`, ok.msg);
    chk(ok.disabled === true, `${t} after a success the button stays off for this command`, String(ok.disabled));
    await paint({ ...base, heldCommand: null, asking: false });
    const kept = await page.evaluate(() => ({ box: !document.getElementById('d-qask').hidden, held: !document.getElementById('d-qask-held').hidden,
      buttons: !document.getElementById('d-qask-held-buttons').hidden, msg: document.getElementById('d-qask-held-msg').textContent,
      label: document.getElementById('d-qask-lab').textContent }));
    chk(kept.box && kept.held && !kept.buttons && kept.msg === 'Allowed once. Sam was told.' && kept.label === 'You answered Sam.',
      `${t} after the answer clears the hold, the receipt stays on screen without the buttons`, JSON.stringify(kept));
    /* Then a new hold for the same agent, during the receipt: the buttons come back live and the old line goes, from
       the paint alone (no hand re-enable). The same command with a new time counts as new. */
    await paint({ ...base, heldCommand: { command: CMD, at: 5 } });
    const fresh = await page.evaluate(() => ({ allow: document.getElementById('d-qask-held-allow').disabled, no: document.getElementById('d-qask-held-no').disabled,
      buttons: !document.getElementById('d-qask-held-buttons').hidden, msg: document.getElementById('d-qask-held-msg').textContent }));
    chk(fresh.allow === false && fresh.no === false && fresh.buttons && fresh.msg === '', `${t} a new hold after an answer gets live buttons and no old line`, JSON.stringify(fresh));
    await page.evaluate(() => { window.__heldAnswer = null; });
    await paint({ ...base, heldCommand: { command: CMD, at: 2 } });
    const nay = await press({ status: 200, body: { declined: true } }, false, 'd-qask-held-no');
    let nb = null; try { nb = JSON.parse(nay.sent[0].body); } catch { /* checked below */ }
    chk(nb && nb.agent === 'sam doe' && nb.command === CMD && nb.answer === 'no' && Object.keys(nb).length === 3, `${t} Don't allow sends the agent, the command and no`, String(nay.sent[0] && nay.sent[0].body));
    const toldNo = nay.sent.find((x) => /\/thread$/.test(x.url) && x.method === 'POST');
    chk(!!toldNo && /^\{"text":"No, don/.test(String(toldNo.body)), `${t} the agent is told no in its conversation`, JSON.stringify(nay.sent));
    chk(nay.msg === 'Not allowed. Sam was told.', `${t} the page says it was not allowed and the agent told`, nay.msg);
    const no = await press({ status: 403, body: { error: 'only the person, in Kosmos, can allow a held command' } });
    chk(no.msg === 'only the person, in Kosmos, can allow a held command' && no.disabled === false, `${t} a refusal is said and the button comes back`, JSON.stringify(no));
    const thrown = await press('throw');
    chk(/could not reach Kosmos/.test(thrown.msg), `${t} no network is said, not left blank`, thrown.msg);
    const moved = await press({ status: 200, body: { until: 1 } }, true);
    chk(!/^Allowed once/.test(moved.msg), `${t} an answer after moving to another agent does not land under that one`, moved.msg);
    chk(moved.sent.some((x) => /\/api\/agent\/sam%20doe\/thread$/.test(x.url) && x.method === 'POST'), `${t} the agent it was allowed for is still told after the person moved on`, JSON.stringify(moved.sent));

    if (process.env.SHOTS) { await paint({ ...base, heldCommand: { command: CMD, at: 1 } }); await page.screenshot({ path: nodePath.join(process.env.SHOTS, `11627-${engine}.png`) }); }
    chk(errs.length === 0, `${t} no page errors`, errs.join(' | '));
    await browser.close();
  }
  if (!passes && !fail.length) { console.log('render-irreversible-allow-11627: nothing ran - SKIPPED, not passed'); process.exit(1); }
  console.log(`\n${passes}/${passes + fail.length} checks passed`);
  process.exit(fail.length ? 1 : 0);
})();

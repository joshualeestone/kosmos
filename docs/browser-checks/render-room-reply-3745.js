// Browser-check-surface: pj-reply pj-post pj-post-go pj-room rxns rxn-quick rxn-reply msg-replyto msg-flash
'use strict';
/* #3745 replying to a room post, in the real page on a real (sandboxed) board.
 *
 * A project with one agent and two posts. On the first post it hovers, clicks Reply, and checks the
 * "Replying to" strip above the composer; the x cancels it; Reply again, type, Post. Then:
 *   - the new post shows a compact header naming the post it answers;
 *   - clicking the header scrolls to the original and flashes it;
 *   - the agent was TYPED the reference ("answers mK (<who>: "<first words>")"), read from a small
 *     tmux wrapper in this check's sandbox that logs what is pasted;
 *   - a reply whose original is gone says "Original message unavailable".
 * Controls: the second post (not a reply) has no header, and the strip starts hidden.
 *
 *   NODE_PATH=~/work/pw-runtime/node_modules HEADED=0 node docs/browser-checks/render-room-reply-3745.js
 *   SHOT_DIR=<dir> keeps the screenshots.
 */
require('./lib-sandbox-home.js'); // #3675: never read the host Mac's real accounts
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');

const REPO = path.resolve(__dirname, '..', '..');
const freePort = () => Number(require('node:child_process').execFileSync(process.execPath, ['-e', "const s=require('node:net').createServer();s.listen(0,'127.0.0.1',()=>{process.stdout.write(String(s.address().port));s.close()})"], { encoding: 'utf8' }));
const PORT = freePort();
const OUT = process.env.SHOT_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'reply3745-shots-'));

const fail = [];
function chk(ok, label, extra) {
  console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (extra ? '  ' + extra : ''));
  if (!ok) fail.push(label);
}

(async () => {
  const roots = {};
  for (const k of ['DATA', 'WORKERS', 'LAUNCH', 'PROJECTS']) roots[k] = fs.mkdtempSync(path.join(os.tmpdir(), 'rp-' + k.toLowerCase() + '-'));
  fs.writeFileSync(roots.DATA + '/fake-panes', require('../../test-support/fleet').line({ session: 'roomer-discord', claim: 'roomer', title: '✳ idle' }) + '\n');
  fs.writeFileSync(roots.DATA + '/fake-sessions', 'roomer-discord\n');
  fs.writeFileSync(roots.DATA + '/fake-screen', '❯ \n  ⏵⏵ bypass permissions on (shift+tab to cycle)\n');
  // What Kosmos types into the agent: a wrapper that logs set-buffer text, then acts as the fake tmux.
  const typed = path.join(roots.DATA, 'typed.log');
  const wrap = path.join(roots.DATA, 'tmux-wrap.sh');
  fs.writeFileSync(wrap, '#!/bin/sh\n[ "$1" = set-buffer ] && printf \'%s\\n\' "$*" >> "' + typed + '"\nexec "' + path.join(REPO, 'test-support', 'fake-tmux.sh') + '" "$@"\n', { mode: 0o755 });
  const srv = spawn('node', ['server.js'], {
    cwd: REPO,
    env: { ...process.env, PORT: String(PORT), AGENT_WORKFORCE_RELEASE_BASE: 'http://127.0.0.1:9/dist',
      AGENT_WORKFORCE_DATA: roots.DATA, AGENT_WORKFORCE_WORKERS: roots.WORKERS,
      AGENT_WORKFORCE_LAUNCH: roots.LAUNCH, AGENT_WORKFORCE_PROJECTS: roots.PROJECTS,
      AGENT_WORKFORCE_TMUX_BIN: wrap,
      AGENT_WORKFORCE_FAKE_PANES: roots.DATA + '/fake-panes',
      AGENT_WORKFORCE_FAKE_SESSIONS: roots.DATA + '/fake-sessions',
      AGENT_WORKFORCE_FAKE_SCREEN: roots.DATA + '/fake-screen' },
    stdio: 'ignore',
  });
  let browser = null;
  try {
    for (let i = 0; i < 50; i++) {   // wait for the board to answer, not a fixed sleep
      try { if ((await fetch('http://127.0.0.1:' + PORT + '/api/projects')).ok) break; } catch { /* not up yet */ }
      await new Promise((r) => setTimeout(r, 200));
    }
    browser = await chromium.launch({ headless: process.env.HEADED === '0' });
    const p = await browser.newPage({ viewport: { width: 1280, height: 900 }, colorScheme: 'light' });
    const errs = [];
    p.on('pageerror', (e) => errs.push(String(e)));
    await p.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'networkidle' });
    if (await p.isVisible('#firstrun')) await p.keyboard.press('Escape');
    const made = await p.evaluate(async () => {
      const r1 = await fetch('/api/projects', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Reply check' }) });
      if (!r1.ok) return { error: 'project create ' + r1.status };
      const id = (await r1.json()).project.id;
      await fetch('/api/project/' + id + '/agent/roomer', { method: 'POST', headers: { 'content-type': 'application/json' } });
      for (const text of ['The launch moves to Friday.\nDetails follow.', 'Unrelated second post']) {
        const r2 = await fetch('/api/project/' + id + '/room', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }) });
        const j = await r2.json().catch(() => null);
        if (j && j.delivery && j.delivery.state === 'could_not') return { error: 'post refused: ' + j.delivery.because };
      }
      return { id };
    });
    if (made.error) throw new Error(made.error);
    await p.click('[data-tab="projects"]');
    await p.locator('#pj-list').getByText('Reply check', { exact: true }).first().click();
    await p.waitForSelector('#pj-room .rxns .rxn-reply', { state: 'attached', timeout: 15000 });
    chk(await p.locator('#pj-reply').isHidden(), 'CONTROL: the reply strip starts hidden');
    // The Reply button lives in the hover bar: hidden until the post is hovered (the page's own CSS).
    await p.mouse.move(5, 5);
    const restOpacity = await p.evaluate(() => {
      const b = document.querySelector('#pj-room .rxns .rxn-reply');
      const q = b && b.closest('.rxn-quick');
      return q ? Number(getComputedStyle(q).opacity) : null;
    });
    chk(restOpacity === 0, 'the Reply button is in the hover bar, hidden until the post is hovered', String(restOpacity));

    const firstRow = p.locator('#pj-room .msg').filter({ hasText: 'The launch moves to Friday.' }).first();
    await firstRow.hover();
    await firstRow.locator('.rxn-reply').click();
    const strip = (await p.locator('#pj-reply').innerText()).replace(/\s+/g, ' ').trim();
    chk(/^Replying to You: The launch moves to Friday\./.test(strip), 'Reply shows "Replying to <who>: <first line>" above the composer', strip);
    chk(await p.evaluate(() => document.activeElement && document.activeElement.id === 'pj-post'), 'focus moves to the composer');
    await p.locator('#pj-reply .pj-replying-x').click();
    chk(await p.locator('#pj-reply').isHidden(), 'the x cancels the reply');
    await firstRow.hover();
    await firstRow.locator('.rxn-reply').click();
    await p.screenshot({ path: path.join(OUT, 'reply-composing.png') });
    await p.fill('#pj-post', 'Friday works for everyone');
    await p.click('#pj-post-go');
    await p.waitForSelector('#pj-room .msg-replyto[data-jump]', { timeout: 15000 });
    chk(await p.locator('#pj-reply').isHidden(), 'the strip clears once the reply is posted');

    const head = await p.evaluate(() => {
      const rows = [...document.querySelectorAll('#pj-room .msg')];
      const reply = rows.find((r) => r.textContent.includes('Friday works for everyone'));
      const second = rows.find((r) => r.textContent.includes('Unrelated second post'));
      const h = reply && reply.querySelector('.msg-replyto');
      return { text: h ? h.textContent.replace(/\s+/g, ' ').trim() : null, jump: h ? h.getAttribute('data-jump') : null,
        secondHasHead: !!(second && second.querySelector('.msg-replyto')) };
    });
    chk(head.text === 'You The launch moves to Friday.', 'the reply shows a header naming the post it answers', JSON.stringify(head));
    chk(head.secondHasHead === false, 'CONTROL: a post that is not a reply has no header');
    await p.screenshot({ path: path.join(OUT, 'reply-posted.png') });

    await p.locator('#pj-room .msg-replyto[data-jump]').first().click();
    await p.waitForTimeout(250);
    const flashed = await p.evaluate((id) => {
      const box = document.querySelector('#pj-room .rxns[data-post="' + id + '"]');
      const row = box && box.closest('.msg');
      return !!(row && row.classList.contains('msg-flash'));
    }, head.jump);
    chk(flashed, 'clicking the header jumps to the original and highlights it');

    const said = fs.existsSync(typed) ? fs.readFileSync(typed, 'utf8') : '';
    chk(new RegExp('answers ' + head.jump + ' \\(your operator: "The launch moves to Friday\\."\\)').test(said),
      'the agent was typed which post is answered and its first words', said.split('\n').filter((l) => l.includes('Friday works')).join(' ').slice(0, 220));

    // A reply whose original is gone: rendered through the page's own row painter with no such post.
    const gone = await p.evaluate(() => {
      const pr = pjById(PJ_CURRENT);
      const html = pjRoomRow({ kind: 'post', id: 'm999998', from: 'you', operator: true, to: [], text: 'late reply', at: new Date().toISOString(), outcomes: {}, replyTo: 'm999999' }, pr);
      const d = document.createElement('div'); d.innerHTML = html;
      const h = d.querySelector('.msg-replyto');
      return h ? { text: h.textContent.trim(), jump: h.hasAttribute('data-jump') } : null;
    });
    chk(gone && gone.text === 'Original message unavailable' && gone.jump === false, 'a reply whose original is gone says so and does not jump', JSON.stringify(gone));
    chk(errs.length === 0, 'no page errors', errs.join(' | '));
  } finally {
    if (browser) await browser.close();
    srv.kill();
    for (const d of Object.values(roots)) fs.rmSync(d, { recursive: true, force: true });
  }
  console.log(`screenshots: ${OUT}`);
  if (fail.length) { for (const f of fail) console.error('  FAIL  ' + f); }
  console.log(fail.length ? `\n${fail.length} FAILED` : '\nall passed');
  process.exit(fail.length ? 1 : 0);
})().catch((e) => { console.error('FAIL  render-room-reply-3745: ' + (e && e.stack || e)); process.exit(2); });

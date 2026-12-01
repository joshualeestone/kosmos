// kosmos#8219 (never merge): real kosmosplus.com links pasted in a room, drawn by the board's page from the live site.
const { spawn } = require('node:child_process'); const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path'); const { chromium } = require('playwright');
const REPO = path.resolve(__dirname, '..', '..'); const PORT = 17219;
(async () => {
  const roots = {}; for (const k of ['DATA', 'WORKERS', 'LAUNCH', 'PROJECTS']) roots[k] = fs.mkdtempSync(path.join(os.tmpdir(), 'ld-' + k.toLowerCase() + '-'));
  fs.writeFileSync(roots.DATA + '/fake-panes', require('../../test-support/fleet').line({ session: 'roomer-discord', claim: 'roomer', title: '✳ idle' }) + '\n'); fs.writeFileSync(roots.DATA + '/fake-sessions', 'roomer-discord\n'); fs.writeFileSync(roots.DATA + '/fake-screen', '❯ \n  ⏵⏵ bypass permissions on (shift+tab to cycle)\n');
  const srv = spawn('node', ['server.js'], { cwd: REPO, env: { ...process.env, PORT: String(PORT), AGENT_WORKFORCE_RELEASE_BASE: 'http://127.0.0.1:9/dist', AGENT_WORKFORCE_DATA: roots.DATA, AGENT_WORKFORCE_WORKERS: roots.WORKERS, AGENT_WORKFORCE_LAUNCH: roots.LAUNCH, AGENT_WORKFORCE_PROJECTS: roots.PROJECTS, AGENT_WORKFORCE_TMUX_BIN: path.join(REPO, 'test-support', 'fake-tmux.sh'), AGENT_WORKFORCE_FAKE_PANES: roots.DATA + '/fake-panes', AGENT_WORKFORCE_FAKE_SESSIONS: roots.DATA + '/fake-sessions', AGENT_WORKFORCE_FAKE_SCREEN: roots.DATA + '/fake-screen' }, stdio: 'ignore' });
  for (let i = 0; i < 60; i++) { try { if ((await fetch('http://127.0.0.1:' + PORT + '/api/projects')).ok) break; } catch {} await new Promise((r) => setTimeout(r, 300)); }
  const b = await chromium.launch(); fs.mkdirSync('shots', { recursive: true });
  for (const [name, vp] of [['desktop', { width: 1280, height: 1000 }], ['phone', { width: 390, height: 844 }]]) {
    const p = await b.newPage({ viewport: vp }); const u = 'http://127.0.0.1:' + PORT + '/';
    await p.goto(u, { waitUntil: 'networkidle' }); await p.waitForTimeout(2000); if (await p.isVisible('#firstrun')) await p.keyboard.press('Escape');
    console.log('L ' + name + ' ' + JSON.stringify(await p.evaluate(async (nm) => { const h = { 'content-type': 'application/json' }; const r = await fetch('/api/projects', { method: 'POST', headers: h, body: JSON.stringify({ name: 'Links ' + nm }) }); const id = (await r.json()).project.id; await fetch('/api/project/' + id + '/agent/roomer', { method: 'POST', headers: h }); const out = []; for (const text of ['See https://kosmosplus.com/', 'And https://kosmosplus.com/enterprise', 'CONTROL no picture https://example.com/']) { const q = await fetch('/api/project/' + id + '/room', { method: 'POST', headers: h, body: JSON.stringify({ text }) }); const j = await q.json(); out.push(j.delivery && j.delivery.state); } return { id, out }; }, name)));
    await p.goto(u + '#project/links' + name, { waitUntil: 'networkidle' }).catch(() => {}); await p.waitForTimeout(1500);
    if (!(await p.isVisible('#pj-room'))) { await p.evaluate(() => { const t = document.querySelector('[data-tab="projects"]'); if (t) t.click(); }); await p.waitForTimeout(1500); await p.evaluate((t) => { const e = [...document.querySelectorAll('#pj-list *')].find((x) => x.children.length === 0 && x.textContent.trim() === t); if (e) e.click(); }, 'Links ' + name); }
    await p.waitForTimeout(20000);
    console.log('L ' + name + ' room=' + (await p.isVisible('#pj-room')) + ' cards ' + JSON.stringify(await p.evaluate(() => [...document.querySelectorAll('a.lpv')].map((x) => { const i = x.querySelector('.lpv-img img'); const r = i && i.getBoundingClientRect(); return { url: x.href, title: (x.querySelector('.lpv-title') || {}).innerText, natural: i ? i.naturalWidth + 'x' + i.naturalHeight + (i.complete ? '' : ' loading') : null, box: r ? Math.round(r.width) + 'x' + Math.round(r.height) : null }; }))));
    await p.screenshot({ path: 'shots/links-' + name + '.png' }); await p.close();
  }
  await b.close(); srv.kill(); process.exit(0);
})().catch((e) => { console.log('L FAILED ' + e.stack); process.exit(1); });

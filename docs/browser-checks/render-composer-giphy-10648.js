// Browser-check-surface: pj-post pj-post-go pj-room pj-room-msg gif-preview d-say d-send
'use strict';
/* kosmos#10648: `/giphy <words>` in the room composer, in the real page on a real (sandboxed) board.
 *
 * Typing "/giphy high five" and pressing Post posts NOTHING: a preview opens above the box, marked "Only you can see
 * this", with one GIF, "Powered by GIPHY", and Send, Shuffle and Cancel. Shuffle asks for the next result; Send posts
 * the GIF into the room as an ordinary message with its text; Cancel throws the preview away and posts nothing.
 * "/giphy" alone says what to type; "/giphys cat" is ordinary text and posts as typed; a space before the command is ignored.
 * The agent chat takes the same command: the preview opens above its box, and Send goes out through the chat's send.
 *
 * The board's three GIF routes are answered by this check (page.route): the search, the picture and Send's copy.
 * Those routes, and the coordinator and GIPHY behind them, are tested in server.gifs-10648.test.js; here the subject is
 * the page. Send's answer names a REAL attachment uploaded to this board first, so the posted row is the board's own.
 *
 *   NODE_PATH=~/work/pw-runtime/node_modules HEADED=0 node docs/browser-checks/render-composer-giphy-10648.js
 *   SHOT_DIR=<dir> keeps the screenshots.
 */
require('./lib-sandbox-home.js'); // #3675: never read the host Mac's real accounts
const { pastFirstRun } = require('./lib-past-firstrun.js'); // kosmos#9519
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');

const REPO = path.resolve(__dirname, '..', '..');
const freePort = () => Number(require('node:child_process').execFileSync(process.execPath, ['-e', "const s=require('node:net').createServer();s.listen(0,'127.0.0.1',()=>{process.stdout.write(String(s.address().port));s.close();})"]).toString());
const PORT = freePort();
const OUT = process.env.SHOT_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'giphy10648-shots-'));
/* A 1x1 GIF, the smallest real one. */
const GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');

const fail = [];
function chk(ok, label, extra) {
  console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (extra ? '  ' + extra : ''));
  if (!ok) fail.push(label);
}

(async () => {
  const roots = {};
  for (const k of ['DATA', 'WORKERS', 'LAUNCH', 'PROJECTS']) roots[k] = fs.mkdtempSync(path.join(os.tmpdir(), 'gf-' + k.toLowerCase() + '-'));
  fs.writeFileSync(roots.DATA + '/fake-panes', require('../../test-support/fleet').line({ session: 'roomer-discord', claim: 'roomer', title: '✳ idle' }) + '\n');
  fs.writeFileSync(roots.DATA + '/fake-sessions', 'roomer-discord\n');
  fs.writeFileSync(roots.DATA + '/fake-screen', '❯ \n  ⏵⏵ bypass permissions on (shift+tab to cycle)\n');
  const srv = spawn('node', ['server.js'], {
    cwd: REPO,
    env: { ...process.env, PORT: String(PORT), AGENT_WORKFORCE_RELEASE_BASE: 'http://127.0.0.1:9/dist',
      AGENT_WORKFORCE_DATA: roots.DATA, AGENT_WORKFORCE_WORKERS: roots.WORKERS,
      AGENT_WORKFORCE_LAUNCH: roots.LAUNCH, AGENT_WORKFORCE_PROJECTS: roots.PROJECTS,
      AGENT_WORKFORCE_TMUX_BIN: path.join(REPO, 'test-support', 'fake-tmux.sh'),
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
    // The check answers the board's GIF routes itself, and a service worker would carry the picture past page.route.
    const p = await browser.newPage({ viewport: { width: 1280, height: 900 }, colorScheme: 'light', serviceWorkers: 'block' });
    const errs = [];
    p.on('pageerror', (e) => errs.push(String(e)));
    const imageAnswers = [];
    p.on('response', (r) => { if (r.url().includes('/api/gifs/image')) imageAnswers.push(r.status() + ' ' + (r.headers()['content-type'] || '')); });
    await p.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'networkidle' });
    await pastFirstRun(p);
    const made = await p.evaluate(async (gif64) => {
      const r1 = await fetch('/api/projects', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'GIF check' }) });
      if (!r1.ok) return { error: 'project create ' + r1.status };
      const id = (await r1.json()).project.id;
      // A second project, to switch to while a preview is open.
      const r2 = await fetch('/api/projects', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'GIF other' }) });
      if (!r2.ok) return { error: 'project create 2 ' + r2.status };
      await fetch('/api/project/' + id + '/agent/roomer', { method: 'POST', headers: { 'content-type': 'application/json' } });
      const bytes = Uint8Array.from(atob(gif64), (c) => c.charCodeAt(0));
      const up = await fetch('/api/project/' + id + '/attachment', { method: 'PUT', headers: { 'content-type': 'image/gif', 'x-attachment-name': 'giphy-high-five.gif', 'x-attachment-size': String(bytes.length) }, body: bytes });
      const att = await up.json().catch(() => null);
      if (!up.ok || !att) return { error: 'upload ' + up.status };
      return { id, att: att.attachment || att };
    }, GIF.toString('base64'));
    if (made.error) throw new Error(made.error);
    chk(made.att && made.att.id && made.att.kind === 'image', 'CONTROL: a real GIF attachment exists on the board for Send to name', JSON.stringify(made.att).slice(0, 160));

    const searches = [];
    const sends = [];
    let searchDelay = 0;   // set to answer a search late, as a slow coordinator would
    let badPic = '';       // a picture id whose image the board cannot fetch
    await p.route('**/api/gifs/search', async (route) => {
      const body = JSON.parse(route.request().postData() || '{}');
      searches.push(body);
      const n = body.offset;
      const t = body.q === 'broken' ? 'b' : body.q === 'slowpic' ? 's' : 'g';   // its own pictures, never one the page has already drawn and cached
      // A late answer can land after the page closed at teardown (#6022): it is dropped, never a crash.
      try {
        if (searchDelay) await new Promise((r) => setTimeout(r, searchDelay));
        // "nothing" has no result at all.
        if (body.q === 'nothing') { await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, attribution: 'Powered by GIPHY', gif: null }) }); return; }
        // "last" has one result: Shuffle past it finds no more.
        if (body.q === 'last' && n > 0) { await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, attribution: 'Powered by GIPHY', gif: null }) }); return; }
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, attribution: 'Powered by GIPHY', gif: {
          id: t + n, title: 'high five ' + n, user: n === 0 ? 'dancing_cat' : '',   // kosmos#10648: only the first names its creator
          preview: { src: '/api/gifs/image?url=' + encodeURIComponent('https://media1.giphy.com/media/' + t + n + '/200.gif'), width: 200, height: 150 },
          send: { url: 'https://media1.giphy.com/media/' + t + n + '/giphy-downsized.gif', width: 480, height: 360 } } }) });
      } catch { /* the page is gone */ }
    });
    let picGate = null;   // while set, a "slowpic" picture is held until it resolves
    await p.route((u) => u.pathname === '/api/gifs/image', async (route) => {
      try {
        if (picGate && route.request().url().includes(encodeURIComponent('/media/s'))) await picGate;
        if (badPic && route.request().url().includes(encodeURIComponent('/media/' + badPic + '/'))) await route.fulfill({ status: 404, contentType: 'application/json', body: '{"error":"no"}' });
        else await route.fulfill({ status: 200, contentType: 'image/gif', body: GIF });
      } catch { /* the page is gone */ }
    });
    await p.route('**/api/project/*/gif', async (route) => {
      const asked = JSON.parse(route.request().postData() || '{}');
      sends.push(asked);
      // "nope" is refused; "slow" takes its time, so Cancel can be pressed while it copies.
      try {
        if (asked.words === 'nope') { await route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ ok: false, because: 'that GIF is too large to send; Shuffle for another' }) }); return; }
        if (asked.words === 'slow') await new Promise((r) => setTimeout(r, 1500));
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, attachment: made.att, text: 'GIF: high five (Powered by GIPHY)' }) });
      } catch { /* the page is gone */ }
    });

    await p.click('[data-tab="projects"]');
    await p.locator('#pj-list').getByText('GIF check', { exact: true }).first().click();
    await p.waitForSelector('#pj-post', { state: 'visible', timeout: 15000 });
    const rowsNow = () => p.evaluate(() => document.querySelectorAll('#pj-room .msg').length);
    const rows0 = await rowsNow();

    // A bare /giphy: a sentence, no preview, nothing posted.
    await p.fill('#pj-post', '/giphy');
    await p.click('#pj-post-go');
    await p.waitForTimeout(300);
    chk(/Type some words after \/giphy/.test(await p.textContent('#pj-room-msg')) && (await p.locator('.gif-preview').count()) === 0,
      'a bare /giphy says what to type and opens no preview');

    // The command: the preview opens above the box, the box is cleared, nothing is posted.
    await p.fill('#pj-post', '/giphy high five');
    await p.click('#pj-post-go');
    await p.waitForSelector('.gif-preview .gif-preview-pic:not([hidden])', { timeout: 5000 });
    await p.waitForFunction(() => { const i = document.querySelector('.gif-preview-pic'); return i && i.complete; }, null, { timeout: 5000 }).catch(() => { /* read below */ });
    // kosmos#10648: the marks are data: pictures set through innerHTML; let them decode before they are read.
    await p.evaluate(() => Promise.all([...document.querySelectorAll('.gif-preview .gif-mark')].map((m) => m.decode().catch(() => null))));
    const open = await p.evaluate(() => {
      const el = document.querySelector('.gif-preview');
      const box = document.getElementById('pj-post').closest('.composerbox') || document.getElementById('pj-post').parentElement;
      const pic = el.querySelector('.gif-preview-pic');
      const btn = (k) => el.querySelector('[data-gif="' + k + '"]');
      const from = el.querySelector('.gif-preview-from');
      // kosmos#10648: GIPHY's marks, the ones actually drawn (one per theme), and that they loaded.
      const marks = [...el.querySelectorAll('.gif-mark')].filter((m) => getComputedStyle(m).display !== 'none').map((m) => ({ cls: m.className, ok: m.complete && m.naturalWidth > 0 }));
      return { only: el.querySelector('.gif-preview-only').textContent, by: el.querySelector('.gif-preview-by').textContent, marks,
        from: from && !from.hidden && getComputedStyle(from).display !== 'none' ? from.textContent : null,
        above: el.nextElementSibling === box, box: document.getElementById('pj-post').value,
        src: pic.getAttribute('src'), loaded: pic.complete && pic.naturalWidth > 0, alt: pic.alt,
        send: !btn('send').disabled, shuffle: !btn('shuffle').disabled, cancel: !!btn('cancel'),
        focus: document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.gif || null : null,
        // the room's parked draft (PJ_ROOM_DRAFTS, a page global): the command must not be kept to come back
        draft: typeof PJ_ROOM_DRAFTS === 'object' ? (PJ_ROOM_DRAFTS[PJ_CURRENT] || '') : 'no PJ_ROOM_DRAFTS' };
    });
    chk(open.only === 'Only you can see this' && open.by === 'Powered by GIPHY', 'the preview says only you can see it and credits GIPHY', JSON.stringify(open));
    chk(open.marks.length === 1 && /gif-mark-light/.test(open.marks[0].cls) && open.marks[0].ok, 'kosmos#10648: exactly one GIPHY mark is drawn in light, the light-ground one, and it loaded', JSON.stringify(open.marks));
    chk(open.from === 'by dancing_cat', 'kosmos#10648: the GIF\'s creator is credited where GIPHY names one', String(open.from));
    // kosmos#10648: the mark drawn under each theme: system dark, forced light over system dark, forced dark over system light.
    const markIn = async (scheme, forced, plus) => {
      await p.emulateMedia({ colorScheme: scheme });
      const got = await p.evaluate(([f, pl]) => {
        const root = document.documentElement; const was = root.getAttribute('data-theme');
        const plusWas = document.body.classList.contains('plus-active');
        if (f) root.setAttribute('data-theme', f); else root.removeAttribute('data-theme');
        document.body.classList.toggle('plus-active', pl);
        const shown = [...document.querySelectorAll('.gif-preview .gif-mark')].filter((m) => getComputedStyle(m).display !== 'none').map((m) => (/gif-mark-dark/.test(m.className) ? 'dark' : 'light'));
        if (was === null) root.removeAttribute('data-theme'); else root.setAttribute('data-theme', was);
        document.body.classList.toggle('plus-active', plusWas);
        return shown.join(',');
      }, [forced, Boolean(plus)]);
      await p.emulateMedia({ colorScheme: 'light' });   // the scheme this check runs in throughout (set at its start)
      return got;
    };
    const themes = { systemDark: await markIn('dark', null), forcedLight: await markIn('dark', 'light'), forcedDark: await markIn('light', 'dark'),
      // Kosmos+ draws a navy surface in both themes: the dark-ground mark every time.
      plusLight: await markIn('light', null, true), plusForcedLight: await markIn('dark', 'light', true), plusDark: await markIn('dark', null, true) };
    chk(themes.systemDark === 'dark' && themes.forcedLight === 'light' && themes.forcedDark === 'dark', 'kosmos#10648: one mark per theme, the right one (system dark, forced light, forced dark)', JSON.stringify(themes));
    chk(themes.plusLight === 'dark' && themes.plusForcedLight === 'dark' && themes.plusDark === 'dark', 'kosmos#10648: on Kosmos+\'s navy, the dark-ground mark in every theme', JSON.stringify(themes));
    chk(open.above, 'the preview sits right above the composer');
    chk(open.box === '', 'the composer is cleared when the preview opens');
    chk(open.draft === '', 'the command is not kept as the room\'s draft, so it never comes back to the box', JSON.stringify(open.draft));
    chk(open.focus === 'send', 'the first GIF takes the keyboard to Send', String(open.focus));
    chk(/^\/api\/gifs\/image\?url=/.test(open.src) && open.loaded, 'the picture is drawn from the board\'s own address, and it loaded', open.src + ' ' + JSON.stringify(imageAnswers));
    chk(open.alt === 'GIF: high five 0', 'the picture has a text alternative', open.alt);
    // WCAG AA: the preview's small text against what it is drawn on (4.5:1), in light and in dark.
    const measure = () => p.evaluate(() => {
      const rgb = (c) => (c.match(/[\d.]+/g) || []).slice(0, 4).map(Number);
      const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
      const bgOf = (el) => { for (let e = el; e; e = e.parentElement) { const c = rgb(getComputedStyle(e).backgroundColor); if (c.length >= 3 && (c.length < 4 || c[3] > 0)) return c; } return [255, 255, 255]; };
      return [...document.querySelectorAll('.gif-preview-only, .gif-preview-from:not([hidden]), .gif-preview-msg')].map((el) => {
        const a = lum(rgb(getComputedStyle(el).color)), b = lum(bgOf(el));
        return Math.round(((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)) * 100) / 100;
      });
    });
    const contrast = await measure();
    chk(contrast.length === 3 && contrast.every((r) => r >= 4.5), 'the preview\'s small text meets AA contrast (4.5:1) in light', JSON.stringify(contrast));
    await p.emulateMedia({ colorScheme: 'dark' });
    const dark = await measure();
    await p.emulateMedia({ colorScheme: 'light' });
    chk(dark.length === 3 && dark.every((r) => r >= 4.5), 'the preview\'s small text meets AA contrast (4.5:1) in dark', JSON.stringify(dark));
    chk(JSON.stringify(dark) !== JSON.stringify(contrast), 'CONTROL: dark mode really changed the colours measured', JSON.stringify(dark));
    // The same text on Kosmos+'s navy surface (body.plus-active), where the dark-ground GIPHY mark shows, in both themes.
    const navy = {};
    for (const scheme of ['light', 'dark']) {
      await p.emulateMedia({ colorScheme: scheme });
      await p.evaluate(() => document.body.classList.add('plus-active'));
      navy[scheme] = await measure();
      await p.evaluate(() => document.body.classList.remove('plus-active'));
    }
    await p.emulateMedia({ colorScheme: 'light' });
    chk(['light', 'dark'].every((k) => navy[k].length === 3 && navy[k].every((r) => r >= 4.5)), 'the preview\'s small text meets AA contrast (4.5:1) on Kosmos+ navy, light and dark', JSON.stringify(navy));
    chk(JSON.stringify(navy.light) !== JSON.stringify(contrast), 'CONTROL: the navy surface really changed the colours measured', JSON.stringify(navy.light));
    chk(open.send && open.shuffle && open.cancel, 'Send, Shuffle and Cancel are offered');
    chk((await rowsNow()) === rows0, 'opening the preview posted nothing to the room');
    await p.screenshot({ path: path.join(OUT, 'giphy-preview-room.png') });

    // Shuffle twice: the next two results, in order.
    // The first by keyboard: Shuffle is disabled while it searches, and the keyboard must come back to it, not the page.
    for (const want of ['high five 1', 'high five 2']) {
      if (want === 'high five 1') { await p.focus('.gif-preview [data-gif="shuffle"]'); await p.keyboard.press('Enter'); }
      else await p.click('.gif-preview [data-gif="shuffle"]');
      await p.waitForFunction((w) => { const i = document.querySelector('.gif-preview-pic'); return i && i.alt === 'GIF: ' + w; }, want, { timeout: 5000 });
      if (want === 'high five 1') {
        const from = await p.evaluate(() => { const f = document.querySelector('.gif-preview-from'); return f ? (f.hidden ? 'hidden' : f.textContent) : 'missing'; });
        chk(from === 'hidden', 'kosmos#10648: a GIF with no named creator carries no credit from the one before', from);
      }
      if (want === 'high five 1') {
        await p.waitForTimeout(100);
        const f = await p.evaluate(() => (document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.gif || document.activeElement.tagName : 'none'));
        chk(f === 'shuffle', 'Shuffle pressed from the keyboard keeps the keyboard on Shuffle once the next GIF shows', f);
      }
    }
    chk(JSON.stringify(searches.map((s) => s.offset)) === '[0,1,2]' && searches.every((s) => s.q === 'high five'),
      'Shuffle asks for the next result each time, for the same words', JSON.stringify(searches));

    // Send: the shown GIF's address goes to the board, the preview closes, the room gets the message with the picture.
    const keptFrom = Date.now();
    await p.click('.gif-preview [data-gif="send"]');
    await p.waitForFunction((n) => document.querySelectorAll('#pj-room .msg').length > n, rows0, { timeout: 10000 });
    /* kosmos#10870: the first row to appear is the one marked "Sending..."; the board's kept row, with the picture,
       replaces it once the room holds it. A fixed 400ms was enough on this Mac and not on the hosted nightly runner, so
       wait for the kept row's picture itself (up to 10s); the checks below still decide, and fail if it never comes.
       How long it took from the click is printed on the picture check's line, so a slow runner shows it while green. */
    const keptIn = await p.waitForFunction((attId) => {
      const rows = [...document.querySelectorAll('#pj-room .msg')];
      const last = rows[rows.length - 1];
      return !!(last && last.querySelector('img[src*="' + attId + '"]'));
    }, made.att.id, { timeout: 10000 }).then(() => (Date.now() - keptFrom) + 'ms', () => 'not within 10s');
    chk(sends.length === 1 && sends[0].url === 'https://media1.giphy.com/media/g2/giphy-downsized.gif' && sends[0].words === 'high five',
      'Send copies the GIF being shown, not the first one', JSON.stringify(sends));
    chk(sends[0].user === '', 'kosmos#10648: Send carries no creator for a GIF that names none, not the first GIF\'s', JSON.stringify(sends[0]));
    chk((await p.locator('.gif-preview').count()) === 0, 'the preview closes on Send');
    const posted = await p.evaluate((attId) => {
      const rows = [...document.querySelectorAll('#pj-room .msg')];
      const last = rows[rows.length - 1];
      return { text: last ? last.textContent.replace(/\s+/g, ' ') : '', img: !!(last && last.querySelector('img[src*="' + attId + '"]')) };
    }, made.att.id);
    chk(/GIF: high five \(Powered by GIPHY\)/.test(posted.text), 'the room message names the GIF and credits GIPHY', posted.text.slice(0, 160));
    chk(posted.img, 'the room message shows the GIF as a picture', '(kept row after Send: ' + keptIn + ')');
    chk((await p.inputValue('#pj-post')) === '', 'the composer is empty after Send');
    await p.screenshot({ path: path.join(OUT, 'giphy-sent-room.png') });

    // Escape closes it like Cancel and gives the keyboard back to the box.
    await p.fill('#pj-post', '/giphy dog');
    await p.click('#pj-post-go');
    await p.waitForSelector('.gif-preview [data-gif="send"]:not([disabled])', { timeout: 5000 });
    await p.keyboard.press('Escape');
    await p.waitForTimeout(200);
    const esc = await p.evaluate(() => ({ open: !!document.querySelector('.gif-preview'), focus: document.activeElement && document.activeElement.id }));
    chk(!esc.open && esc.focus === 'pj-post' && sends.length === 1, 'Escape closes the preview, posts nothing, and returns to the box', JSON.stringify(esc));

    // Cancel: nothing posted, nothing copied.
    const rows1 = await rowsNow();
    await p.fill('#pj-post', '/giphy cat');
    await p.click('#pj-post-go');
    await p.waitForSelector('.gif-preview', { timeout: 5000 });
    await p.click('.gif-preview [data-gif="cancel"]');
    await p.waitForTimeout(300);
    chk((await p.locator('.gif-preview').count()) === 0 && (await rowsNow()) === rows1 && sends.length === 1, 'Cancel closes the preview and posts nothing');

    // Ordinary text that only looks like the command posts as typed.
    await p.fill('#pj-post', '/giphys are fun');
    await p.click('#pj-post-go');
    await p.waitForFunction((n) => document.querySelectorAll('#pj-room .msg').length > n, rows1, { timeout: 10000 });
    chk((await p.locator('.gif-preview').count()) === 0 && /\/giphys are fun/.test(await p.evaluate(() => { const r = [...document.querySelectorAll('#pj-room .msg')]; return r[r.length - 1].textContent; })),
      '"/giphys are fun" is ordinary text and posts as typed');

    // A space before the command is ignored, as in the agent chat (whose send trims): the preview opens.
    const rowsSpace = await rowsNow();
    await p.fill('#pj-post', '  /giphy wave');
    await p.click('#pj-post-go');
    await p.waitForSelector('.gif-preview', { timeout: 5000 });
    chk(searches.some((x) => x.q === 'wave') && (await rowsNow()) === rowsSpace, 'a space before /giphy still opens the preview, and posts nothing');
    await p.click('.gif-preview [data-gif="cancel"]');

    // Typing while the search is still on its way: the GIF arriving does not take the keys, and a Send afterwards
    // posts the GIF and leaves the person's words in the box.
    searchDelay = 800;
    await p.fill('#pj-post', '/giphy late');
    await p.click('#pj-post-go');
    await p.waitForSelector('.gif-preview', { timeout: 5000 });
    await p.focus('#pj-post');
    await p.keyboard.type('my next message');
    await p.waitForSelector('.gif-preview .gif-preview-pic:not([hidden])', { timeout: 5000 });
    searchDelay = 0;
    const late = await p.evaluate(() => ({ focus: document.activeElement && document.activeElement.id, box: document.getElementById('pj-post').value }));
    chk(late.focus === 'pj-post' && late.box === 'my next message', 'a GIF arriving while the person types leaves the keyboard and their words in the box', JSON.stringify(late));
    const rows2 = await rowsNow();
    await p.click('.gif-preview [data-gif="send"]');
    await p.waitForFunction((n) => document.querySelectorAll('#pj-room .msg').length > n, rows2, { timeout: 10000 });
    await p.waitForTimeout(400);
    chk((await p.inputValue('#pj-post')) === 'my next message' && sends.length === 2, 'Send posts the GIF and the words typed meanwhile stay in the box, unsent', await p.inputValue('#pj-post'));
    chk(sends[1] && sends[1].user === 'dancing_cat', 'kosmos#10648: Send carries the creator of the GIF shown, where GIPHY names one', JSON.stringify(sends[1]));
    await p.fill('#pj-post', '');

    // Moving to another project closes this room's preview, so its Send can never post into the other room.
    await p.fill('#pj-post', '/giphy away');
    await p.click('#pj-post-go');
    await p.waitForSelector('.gif-preview .gif-preview-pic:not([hidden])', { timeout: 5000 });
    await p.click('[data-tab="projects"]');
    await p.locator('#pj-list').getByText('GIF other', { exact: true }).first().click();
    await p.waitForFunction(() => document.querySelector('#pj-post') && document.querySelector('#pj-post').offsetParent !== null, null, { timeout: 10000 });
    await p.waitForTimeout(600);
    chk((await p.locator('.gif-preview').count()) === 0 && sends.length === 2, 'moving to another project closes the preview and copies nothing');
    // CONTROL: the preview really was open before the move (the line above is not true of a preview that never opened).
    chk(searches.some((s) => s.q === 'away'), 'CONTROL: the preview for the move had searched');

    // A picture the board cannot fetch: hidden, Send off, and Shuffle moves past it rather than asking for it again.
    badPic = 'b0';
    await p.fill('#pj-post', '/giphy broken');
    await p.click('#pj-post-go');
    await p.waitForFunction(() => /did not load/.test((document.querySelector('.gif-preview-msg') || {}).textContent || ''), null, { timeout: 5000 });
    const broke = await p.evaluate(() => ({ hidden: document.querySelector('.gif-preview-pic').hidden, send: document.querySelector('.gif-preview [data-gif="send"]').disabled,
      from: document.querySelector('.gif-preview-from').hidden }));
    chk(broke.hidden && broke.send, 'a picture that does not load is hidden and cannot be sent', JSON.stringify(broke));
    // kosmos#10648: b0 names a creator (offset 0), so this fails if the failed picture's credit stays on screen.
    chk(broke.from === true, 'kosmos#10648: a picture that does not load takes its creator credit with it', JSON.stringify(broke));
    await p.click('.gif-preview [data-gif="shuffle"]');
    await p.waitForSelector('.gif-preview .gif-preview-pic:not([hidden])', { timeout: 5000 });
    const broken = searches.filter((s) => s.q === 'broken').map((s) => s.offset);
    chk(JSON.stringify(broken) === '[0,1]', 'Shuffle after a failed picture asks for the next result, not the failed one again', JSON.stringify(broken));
    badPic = '';
    await p.click('.gif-preview [data-gif="cancel"]');

    // A picture still loading: Send stays off, so nothing unseen is sent; it comes on when the picture arrives.
    let letPic; picGate = new Promise((r) => { letPic = r; });
    await p.fill('#pj-post', '/giphy slowpic');
    await p.click('#pj-post-go');
    await p.waitForFunction(() => /Showing a GIF/.test((document.querySelector('.gif-preview-msg') || {}).textContent || ''), null, { timeout: 5000 });
    const sendBefore = await p.evaluate(() => document.querySelector('.gif-preview [data-gif="send"]').disabled);
    letPic(); picGate = null;
    await p.waitForFunction(() => !document.querySelector('.gif-preview [data-gif="send"]').disabled, null, { timeout: 5000 });
    chk(sendBefore === true, 'Send stays off until the picture has loaded, then comes on', String(sendBefore));
    await p.click('.gif-preview [data-gif="cancel"]');
    await p.waitForFunction(() => !document.querySelector('.gif-preview'), null, { timeout: 5000 });

    // Words the search would refuse: the box keeps the whole message and no preview opens.
    const long = '/giphy ' + 'so many words here '.repeat(4);
    await p.fill('#pj-post', long);
    await p.click('#pj-post-go');
    await p.waitForTimeout(300);
    const kept = await p.evaluate(() => ({ box: document.getElementById('pj-post').value, msg: document.getElementById('pj-room-msg').textContent, open: !!document.querySelector('.gif-preview') }));
    chk(kept.box === long && !kept.open && /50 characters or fewer/.test(kept.msg), 'a /giphy message too long to search stays in the box, with a sentence, and opens nothing', JSON.stringify(kept));
    await p.fill('#pj-post', '');

    // No result at all: Shuffle is off, so it cannot ask the same empty search again.
    await p.fill('#pj-post', '/giphy nothing');
    await p.click('#pj-post-go');
    await p.waitForFunction(() => /No GIF found/.test((document.querySelector('.gif-preview-msg') || {}).textContent || ''), null, { timeout: 5000 });
    const empty = await p.evaluate(() => ({ shuffle: document.querySelector('.gif-preview [data-gif="shuffle"]').disabled, send: document.querySelector('.gif-preview [data-gif="send"]').disabled }));
    chk(empty.shuffle && empty.send && searches.filter((s) => s.q === 'nothing').length === 1, 'with no result at all, Shuffle and Send are off and the search ran once', JSON.stringify(empty));
    await p.click('.gif-preview [data-gif="cancel"]');

    // Past the last result: the shown GIF stays and can still be sent, and the sentence says so.
    await p.fill('#pj-post', '/giphy last');
    await p.click('#pj-post-go');
    await p.waitForSelector('.gif-preview .gif-preview-pic:not([hidden])', { timeout: 5000 });
    await p.click('.gif-preview [data-gif="shuffle"]');
    await p.waitForFunction(() => /No more GIFs/.test((document.querySelector('.gif-preview-msg') || {}).textContent || ''), null, { timeout: 5000 });
    const last = await p.evaluate(() => ({ msg: document.querySelector('.gif-preview-msg').textContent, pic: !document.querySelector('.gif-preview-pic').hidden, send: !document.querySelector('.gif-preview [data-gif="send"]').disabled }));
    chk(/You can still send this one/.test(last.msg) && last.pic && last.send, 'past the last result the shown GIF stays sendable and the sentence says so', JSON.stringify(last));
    await p.click('.gif-preview [data-gif="cancel"]');

    // A copy the board refuses: its sentence, the preview stays, Send can be pressed again, nothing is posted.
    const rowsF = await rowsNow();
    await p.fill('#pj-post', '/giphy nope');
    await p.click('#pj-post-go');
    await p.waitForSelector('.gif-preview .gif-preview-pic:not([hidden])', { timeout: 5000 });
    await p.click('.gif-preview [data-gif="send"]');
    await p.waitForFunction(() => /Could not send/.test((document.querySelector('.gif-preview-msg') || {}).textContent || ''), null, { timeout: 5000 });
    const refused = await p.evaluate(() => ({ msg: document.querySelector('.gif-preview-msg').textContent, send: !document.querySelector('.gif-preview [data-gif="send"]').disabled }));
    chk(/Could not send: that GIF is too large to send; Shuffle for another\./.test(refused.msg) && refused.send, 'a refused copy says why, keeps the preview, and Send works again', JSON.stringify(refused));
    chk((await rowsNow()) === rowsF, 'a refused copy posts nothing to the room');
    await p.click('.gif-preview [data-gif="cancel"]');

    // Escape while Send is copying: the preview waits and says so, then the GIF is sent.
    await p.fill('#pj-post', '/giphy slow');
    await p.click('#pj-post-go');
    await p.waitForSelector('.gif-preview .gif-preview-pic:not([hidden])', { timeout: 5000 });
    await p.click('.gif-preview [data-gif="send"]');
    await p.waitForTimeout(300);
    await p.keyboard.press('Escape');
    await p.waitForTimeout(200);
    const waiting = await p.evaluate(() => { const el = document.querySelector('.gif-preview'); return el ? el.querySelector('.gif-preview-msg').textContent : 'closed'; });
    chk(waiting === 'Sending, one moment.', 'Escape during a copy keeps the preview open and says it is sending', waiting);
    await p.waitForFunction((n) => document.querySelectorAll('#pj-room .msg').length > n, rowsF, { timeout: 10000 });
    chk((await p.locator('.gif-preview').count()) === 0, 'the slow copy is then sent and the preview closes');

    // After Reply the box starts with the agent's mention: "/giphy" after it is still the command, and the GIF's line
    // carries the mention and the reply. The room then refuses the post: the GIF's line is not put back in the box.
    const roomPosts = [];
    await p.route('**/api/project/*/room', async (route) => {
      try {
        if (route.request().method() !== 'POST') { await route.fallback(); return; }
        roomPosts.push(JSON.parse(route.request().postData() || '{}'));
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, delivery: { state: 'could_not', because: 'The room is closed for the night.' } }) });
      } catch { /* the page is gone */ }
    });
    await p.evaluate(() => { PJ_REPLY[PJ_CURRENT] = { id: 'reply-check-1', mention: '@roomer ' }; });
    await p.fill('#pj-post', '@roomer /giphy wave');
    await p.click('#pj-post-go');
    await p.waitForSelector('.gif-preview .gif-preview-pic:not([hidden])', { timeout: 5000 });
    chk(roomPosts.length === 0, 'after Reply, "@agent /giphy wave" opens the preview and posts nothing', JSON.stringify(roomPosts));
    await p.click('.gif-preview [data-gif="send"]');
    await p.waitForFunction(() => /closed for the night/.test(document.getElementById('pj-room-msg').textContent || ''), null, { timeout: 5000 });
    const roomSaid = await p.evaluate(() => document.getElementById('pj-room-msg').textContent || '');
    chk(/closed for the night\. To send a GIF again, type \/giphy again\.$/.test(roomSaid), 'a refused room GIF says how to send one again', roomSaid);
    const replied = await p.evaluate(() => ({ box: document.getElementById('pj-post').value, draft: PJ_ROOM_DRAFTS[PJ_CURRENT] || '' }));
    chk(roomPosts.length === 1 && /^@roomer GIF: /.test(roomPosts[0].text) && roomPosts[0].reply_to === 'reply-check-1' && (roomPosts[0].attachments || []).length === 1,
      'the GIF goes as the reply, to that agent, with its picture', JSON.stringify(roomPosts));
    chk(!/GIF:/.test(replied.box) && !/GIF:/.test(replied.draft), 'a refused room post does not put the GIF\'s line back in the box or the draft', JSON.stringify(replied));
    await p.unroute('**/api/project/*/room');
    await p.evaluate(() => { delete PJ_REPLY[PJ_CURRENT]; });


    // The agent chat: the same command, the same preview above its box, and Send goes out through the chat's own send.
    const dmAtt = await p.evaluate(async (gif64) => {
      const bytes = Uint8Array.from(atob(gif64), (c) => c.charCodeAt(0));
      const up = await fetch('/api/agent/roomer/attachment', { method: 'PUT', headers: { 'content-type': 'image/gif', 'x-attachment-name': 'giphy-wave.gif', 'x-attachment-size': String(bytes.length) }, body: bytes });
      const j = await up.json().catch(() => null);
      return up.ok && j ? (j.attachment || j) : { error: up.status };
    }, GIF.toString('base64'));
    chk(dmAtt && dmAtt.kind === 'image', 'CONTROL: a real GIF attachment exists for the agent chat', JSON.stringify(dmAtt).slice(0, 120));
    const dmSends = [];
    const says = [];
    p.on('request', (r) => { if (r.method() === 'POST' && /\/api\/agent\/roomer\/thread$/.test(new URL(r.url()).pathname)) says.push(r.postData() || ''); });
    await p.route('**/api/agent/*/gif', async (route) => {
      dmSends.push(JSON.parse(route.request().postData() || '{}'));
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, attachment: dmAtt, text: 'GIF: wave (Powered by GIPHY)' }) });
    });
    await p.click('[data-tab="agents"]');
    await p.click('.acard[data-agent="roomer"]');
    await p.waitForSelector('#d-say', { state: 'visible', timeout: 10000 });
    await p.fill('#d-say', '/giphy wave');
    await p.click('#d-send');
    await p.waitForSelector('.gif-preview .gif-preview-pic:not([hidden])', { timeout: 5000 });
    const dmOpen = await p.evaluate(() => {
      const el = document.querySelector('.gif-preview');
      return { above: el.nextElementSibling === document.getElementById('d-say').closest('.composerbox'), box: document.getElementById('d-say').value,
        draft: typeof TALK_DRAFTS === 'object' ? (TALK_DRAFTS.roomer || '') : 'no TALK_DRAFTS' };
    });
    chk(dmOpen.above && dmOpen.box === '' && says.length === 0, 'in the agent chat the preview opens above its box, the box is cleared, nothing is sent', JSON.stringify(dmOpen));
    chk(dmOpen.draft === '', 'the command is not kept as the agent chat\'s draft (the 5 s repaint would put it back)', JSON.stringify(dmOpen.draft));
    await p.screenshot({ path: path.join(OUT, 'giphy-preview-agent.png') });
    await p.click('.gif-preview [data-gif="send"]');
    await p.waitForFunction(() => !document.querySelector('.gif-preview'), null, { timeout: 5000 });
    await p.waitForTimeout(600);
    chk(dmSends.length === 1 && dmSends[0].words === 'wave', 'Send in the agent chat copies the GIF for that agent', JSON.stringify(dmSends));
    chk(says.length === 1 && says[0].includes(dmAtt.id) && says[0].includes('GIF: wave (Powered by GIPHY)'),
      'the agent chat sends the GIF with its text, through its own send', says.join(' | ').slice(0, 200));

    // The agent chat's failure sentences for a GIF: a definite failure says to type /giphy again; an unsure one says
    // to look first, never to send it again; neither claims files are still attached.
    let threadAnswer = null;
    await p.route('**/api/agent/roomer/thread', async (route) => {
      try {
        if (route.request().method() !== 'POST' || !threadAnswer) { await route.fallback(); return; }
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(threadAnswer) });
      } catch { /* the page is gone */ }
    });
    for (const [state, want, never] of [['could_not', /type \/giphy again/, /attached|Look at the conversation/], ['unconfirmed', /Look at the conversation before sending that GIF again/, /type \/giphy again|attached/]]) {
      threadAnswer = { ok: true, recorded: false, delivery: { state, because: 'the agent did not answer' } };
      await p.fill('#d-say', '/giphy wave');
      await p.click('#d-send');
      await p.waitForSelector('.gif-preview .gif-preview-pic:not([hidden])', { timeout: 5000 });
      await p.click('.gif-preview [data-gif="send"]');
      await p.waitForFunction(() => /could not/i.test((document.getElementById('d-say-msg') || {}).textContent || ''), null, { timeout: 5000 });
      const line = await p.evaluate(() => document.getElementById('d-say-msg').textContent);
      chk(want.test(line) && !never.test(line), 'a GIF send answered ' + state + ' says what to do next, truthfully', line);
      await p.evaluate(() => { document.getElementById('d-say-msg').textContent = ''; });
    }
    threadAnswer = null;

    // A phone at the iPhone SE size (#10723 design review): the agent chat's box is pinned over the bottom of its list,
    // and the preview, opened just above it, must end up wholly in view (its top line first), and so must its words
    // when there is nothing to show. Controls: the box really is pinned and the list really scrolls, else the geometry
    // below would pass on any layout.
    const phone = await browser.newContext({ viewport: { width: 375, height: 667 }, isMobile: true, hasTouch: true, colorScheme: 'light', serviceWorkers: 'block' });
    const q = await phone.newPage();
    q.on('pageerror', (e) => errs.push('phone: ' + String(e)));
    await q.route('**/api/gifs/search', async (route) => {
      const body = JSON.parse(route.request().postData() || '{}');
      try {
        if (body.q === 'nothing') { await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, attribution: 'Powered by GIPHY', gif: null }) }); return; }
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, attribution: 'Powered by GIPHY', gif: {
          id: 'p' + body.offset, title: 'wave', preview: { src: '/api/gifs/image?url=' + encodeURIComponent('https://media1.giphy.com/media/p' + body.offset + '/200.gif'), width: 200, height: 150 },
          send: { url: 'https://media1.giphy.com/media/p' + body.offset + '/giphy-downsized.gif', width: 480, height: 360 } } }) });
      } catch { /* the page is gone */ }
    });
    await q.route((u) => u.pathname === '/api/gifs/image', (route) => route.fulfill({ status: 200, contentType: 'image/gif', body: GIF }).catch(() => {}));
    await q.goto('http://127.0.0.1:' + PORT + '/?agent=roomer', { waitUntil: 'networkidle' });
    await pastFirstRun(q);
    await q.goto('http://127.0.0.1:' + PORT + '/?agent=roomer', { waitUntil: 'networkidle' });
    await q.locator('#d-nav button[data-go="talk"]').first().click({ timeout: 5000 });
    await q.waitForSelector('#d-say', { state: 'visible', timeout: 10000 });
    const placed = async (part) => q.evaluate((sel) => {
      const el = document.querySelector('.gif-preview'), list = document.getElementById('d-talk-box'), bar = list && list.querySelector('.dmbar');
      if (!el || !list || !bar) return { missing: true };
      const t = el.querySelector(sel).getBoundingClientRect(), top = el.getBoundingClientRect().top;
      return { pinned: getComputedStyle(bar).position === 'sticky', scrolls: list.scrollHeight > list.clientHeight,
        topIn: top >= Math.max(list.getBoundingClientRect().top, 0) - 1, partIn: t.bottom <= bar.getBoundingClientRect().top + 1,
        top: Math.round(top), partBottom: Math.round(t.bottom), barTop: Math.round(bar.getBoundingClientRect().top) };
    }, part);
    // CONTROL: with the placement switched off, the preview opens partly hidden, so the arm after it measures a move.
    await q.evaluate(() => { window.KEEP_IN_VIEW_10723 = window.gifPreviewInView; window.gifPreviewInView = () => {}; });
    await q.fill('#d-say', '/giphy wave');
    await q.click('#d-send');
    await q.waitForSelector('.gif-preview .gif-preview-pic:not([hidden])', { timeout: 5000 });
    await q.waitForTimeout(700);
    const unplaced = await placed('.gif-preview-acts');
    chk(!(unplaced.topIn && unplaced.partIn), 'CONTROL: without the placement the preview opens partly hidden at this size', JSON.stringify(unplaced));
    await q.click('.gif-preview [data-gif="cancel"]');
    await q.waitForFunction(() => !document.querySelector('.gif-preview'), null, { timeout: 5000 });
    await q.evaluate(() => { window.gifPreviewInView = window.KEEP_IN_VIEW_10723; });
    await q.fill('#d-say', '/giphy wave');
    await q.click('#d-send');
    await q.waitForSelector('.gif-preview .gif-preview-pic:not([hidden])', { timeout: 5000 });
    await q.waitForTimeout(700);
    const seen = await placed('.gif-preview-acts');
    chk(seen.pinned && seen.scrolls, 'CONTROL: on a phone the agent chat\'s box is pinned and its list scrolls with a preview open', JSON.stringify(seen));
    chk(seen.topIn && seen.partIn, 'on a phone the whole preview is in view: its top under the list\'s edge, its buttons above the pinned box', JSON.stringify(seen));
    const tall = await q.evaluate(() => [...document.querySelectorAll('.gif-preview-acts .btn')].map((b) => Math.round(b.getBoundingClientRect().height)));
    chk(tall.length === 3 && tall.every((h) => h >= 44), 'on a phone Send, Shuffle and Cancel are at least 44 tall', JSON.stringify(tall));
    await q.click('.gif-preview [data-gif="cancel"]');
    await q.waitForFunction(() => !document.querySelector('.gif-preview'), null, { timeout: 5000 });
    await q.fill('#d-say', '/giphy nothing');
    await q.click('#d-send');
    await q.waitForFunction(() => /No GIF/i.test((document.querySelector('.gif-preview-msg') || {}).textContent || ''), null, { timeout: 5000 });
    await q.waitForTimeout(300);
    const none = await placed('.gif-preview-msg');
    chk(none.topIn && none.partIn, 'on a phone a preview with nothing to show has its words in view above the pinned box', JSON.stringify(none));
    await q.screenshot({ path: path.join(OUT, 'giphy-preview-agent-phone.png') });
    // A taller phone: the picture is its full size (the control), until the keyboard is up, which max-height cannot see.
    await q.click('.gif-preview [data-gif="cancel"]');
    await q.setViewportSize({ width: 375, height: 812 });
    await q.fill('#d-say', '/giphy wave');
    await q.click('#d-send');
    await q.waitForSelector('.gif-preview .gif-preview-pic:not([hidden])', { timeout: 5000 });
    const picH = () => q.evaluate(() => Math.round(document.querySelector('.gif-preview-pic').getBoundingClientRect().height));
    const full = await picH();
    await q.evaluate(() => document.documentElement.classList.add('kosmos-keyboard-up'));
    const keyed = await picH();
    await q.evaluate(() => document.documentElement.classList.remove('kosmos-keyboard-up'));
    chk(full > 96, 'CONTROL: on a taller phone the picture is not capped', String(full));
    chk(keyed <= 96, 'with the phone keyboard up the picture is capped, as on a short screen', String(keyed));
    await phone.close();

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
})().catch((e) => { console.error('FAIL  render-composer-giphy-10648: ' + (e && e.stack || e)); process.exit(2); });

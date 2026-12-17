// Browser-check-surface: fr-note fr-hatch
/**
 * The Linux "way out" on the stuck connect card (#5449), and that card's reason being in view in a short window (#11249, arm 5; an interrupted one, #11253, arm 6; and not while another provider's form is open, arm 7).
 *
 * 🛑 WHAT THIS EXISTS TO CATCH. On a headless Linux server reached from a browser
 * there is no Terminal app to open, yet the stuck card's escape hatch said "open
 * Terminal, type claude" -- the Mac arm caught Linux because the branch was binary
 * (Windows PowerShell, else Mac). The Linux way in is a shell on the server itself
 * (over SSH), then `claude`. The hatch is the only self-serve route past a stuck
 * connect, so a Mac-shaped one is a wall with a sign on it for exactly the person
 * who needs it.
 *
 * 🔑 WHY A SOURCE TEST IS NOT ENOUGH. server.connect.test.js already pins that the
 * painter EMITS the Linux copy. What it cannot see is whether the disclosure renders
 * as a real, closed `<details>` with a clickable summary of real area -- a hatch that
 * renders already-open, or with a zero-area summary, is a different thing from the one
 * the card intends. Arm 1 asserts the rendered shape.
 *
 * ⚠️ ARMS 2 AND 3 ARE THE DISCRIMINATORS. Arm 2 drives a Mac with the same phase and
 * requires the Mac "open Terminal" hatch and NOT the Linux copy, so neither arm leaks
 * into the other. Arm 3 drives Linux with `canRunClaude: false` and requires the hatch
 * to be gone: three of the five stuck causes mean Claude was never installed, so the
 * command would answer `command not found` (#205). A gate loosened to the platform
 * alone passes arm 1 and reds here.
 *
 * ⚠️ HERMETIC: loads web/index.html over file://, boots no server. It drives the
 * page's OWN painter (`frPaintConnect` reads its argument and the DOM, never the
 * network) and asserts rendered text and geometry, so it sits in browser-checks.sh's
 * file:// loop.
 *
 * Run:
 *   NODE_PATH="$HOME/work/pw-runtime/node_modules" node docs/browser-checks/render-connect-linux-stuck-5449.js
 *   (HEADED by default; HEADED=0 on a console-less machine, as run_one sets it.)
 */
'use strict';
const nodePath = require('node:path');

let playwright;
try { playwright = require('playwright'); }
catch {
  console.log('render-connect-linux-stuck-5449: playwright is not on NODE_PATH - SKIPPED, not passed.');
  process.exit(0);
}

const PAGE = nodePath.join(__dirname, '..', '..', 'web', 'index.html');
const ENGINES = ['chromium', 'webkit'];
/* The sentence the engine really produces on Linux when there is no tmux, so this
   drives the painter with what it will actually be handed rather than a stand-in. */
const REFUSAL = 'tmux is not installed, so no agent session could be started';

const results = [];
function check(name, pass, detail) {
  results.push({ name, pass: Boolean(pass), detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`);
}

(async () => {
  for (const engine of ENGINES) {
    const browser = await playwright[engine].launch({ headless: process.env.HEADED === '0' });
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 1000 } });
    const page = await ctx.newPage();
    await page.goto('file://' + PAGE);

    const pre = await page.evaluate(() => {
      const host = document.getElementById('fr-sub');
      if (!host) return { noHost: true };
      if (typeof frPaintConnect !== 'function') return { noConnFn: true };
      /* The first-run pane is hidden on a set-up board and an ancestor carries the
         `hidden` too. Unhide the chain; the area guard below needs real layout, so an
         unhide that failed cannot pass as a rendering result. Ancestors only -- never
         #fr-sub itself, whose own display is styled conditionally. */
      host.removeAttribute('hidden');
      for (let n = host.parentElement; n; n = n.parentElement) {
        n.removeAttribute('hidden');
        if (getComputedStyle(n).display === 'none') n.style.display = 'block';
      }
      return { ok: true };
    });
    if (!pre.ok) {
      check(`${engine}: the connect card is reachable`, false, JSON.stringify(pre));
      await browser.close();
      continue;
    }

    const paint = (st) => page.evaluate((s) => {
      frPaintConnect(s);
      const host = document.getElementById('fr-sub');
      const note = host.querySelector('.fr-note');
      const hatch = host.querySelector('.fr-hatch');
      const summary = hatch ? hatch.querySelector('summary') : null;
      const r = summary ? summary.getBoundingClientRect() : null;
      return {
        noteText: note ? note.textContent.trim() : '',
        hasHatch: Boolean(hatch),
        hatchOpen: hatch ? hatch.hasAttribute('open') : false,
        summaryText: summary ? summary.textContent.trim() : '',
        w: r ? r.width : 0,
        h: r ? r.height : 0,
      };
    }, st);

    // 1. LINUX, Claude is runnable -- the way out is a server shell, rendered as a
    //    real, closed disclosure, and it must NOT tell a headless box to open a Terminal.
    const linux = await paint({ phase: 'stuck', because: REFUSAL, platform: 'linux', canRunClaude: true });
    check(`${engine}: a Linux card shows the server-shell way out, with real area`,
      linux.hasHatch && /Have a shell on the server/.test(linux.summaryText)
        && /connect over SSH/.test(linux.noteText) && /claude/.test(linux.noteText)
        && linux.w > 40 && linux.h > 10,
      `summary ${JSON.stringify(linux.summaryText)}, ${Math.round(linux.w)}x${Math.round(linux.h)}`);
    check(`${engine}: the Linux hatch is closed, not already open`,
      linux.hasHatch && !linux.hatchOpen, `open ${linux.hatchOpen}`);
    check(`${engine}: a headless Linux box is not told to open a Terminal app`,
      !/open Terminal/i.test(linux.noteText), JSON.stringify(linux.noteText.slice(0, 90)));

    // 2. CONTROL: a Mac keeps its own "open Terminal" hatch and shows none of the Linux copy.
    const mac = await paint({ phase: 'stuck', because: 'something else went wrong', platform: 'darwin', canRunClaude: true });
    check(`${engine}: a Mac card keeps open-Terminal and carries no Linux copy`,
      /open Terminal, type/.test(mac.noteText)
        && !/Have a shell on the server|connect over SSH/.test(mac.noteText),
      `note ${JSON.stringify(mac.noteText.slice(0, 80))}`);

    // 3. THE DISCRIMINATOR: Linux, but Claude is not runnable. The hatch must be gone,
    //    so the card does not name a command that answers `command not found`.
    const noRun = await paint({ phase: 'stuck', because: REFUSAL, platform: 'linux', canRunClaude: false });
    check(`${engine}: the Linux hatch is gone when there is nothing to run`,
      !/connect over SSH/.test(noRun.noteText) && /carry on and connect later/i.test(noRun.noteText),
      `note ${JSON.stringify(noRun.noteText.slice(0, 80))}`);

    // 4. #11159: the reason is a sentence that names the button, with no raw-text box; Claude's own screen keeps its box.
    const closed = await page.evaluate(() => {
      const paint = (tail, because) => {
        frPaintConnect({ phase: 'stuck', platform: 'darwin', canRunClaude: true, tail, because });
        const box = document.querySelector('#fr-sub .fr-conn-tail');
        return { text: document.getElementById('fr-sub').innerText, box: box ? box.getBoundingClientRect().height : 0 };
      };
      return { none: paint(null, 'the sign-in closed before Claude finished. Try again to start a new one'),
        screen: paint('Accept the new terms', 'Claude showed a screen we do not recognise') };
    });
    check(`${engine}: a closed sign-in window reads as sentences and draws no raw-text box`,
      /The sign-in closed before Claude finished\. Try again to start a new one\./.test(closed.none.text) && closed.none.box === 0,
      JSON.stringify(closed.none.text.slice(0, 140)));
    check(`${engine}: CONTROL: Claude's own screen is still drawn in its box`, closed.screen.box > 10, `box ${Math.round(closed.screen.box)}`);

    // 5. #11249: in a short window the reason a sign-in failed is in view without scrolling, clear of the body's bottom
    //    fade; a later poll of the same failure leaves the person's own scrolling alone.
    for (const [width, height] of [[1024, 640], [390, 844]]) {
      const wiz = await (await browser.newContext({ viewport: { width, height } })).newPage();
      await wiz.goto('file://' + PAGE);
      await wiz.evaluate(() => { frOpen(); frGo(5); });   // the wizard itself, laid out: the arms above unhide its box by hand
      await wiz.waitForSelector('#fr-pane-5', { state: 'visible', timeout: 5000 });
      const seen = await wiz.evaluate(async () => {
        const st = { phase: 'stuck', platform: 'darwin', canRunClaude: true, tail: null,
          because: 'the sign-in closed before Claude finished. Try again to start a new one' };
        const body = document.querySelector('#firstrun .fr-body');
        const frames = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r))));
        const inView = () => {
          const line = document.querySelector('#fr-sub .fr-cdetail').getBoundingClientRect(), b = body.getBoundingClientRect();
          const fade = body.dataset.edge === 'b' ? 32 : 0;
          return line.height > 0 && line.top >= b.top && line.bottom <= b.bottom - fade;
        };
        const paintFresh = async () => { FR_CONN_LAST = null; frPaintConnect({ phase: 'signin-launching' }); body.scrollTop = 0; await frames(); frPaintConnect(st); await frames(); };
        const real = frConnRevealCode;
        frConnRevealCode = () => {}; await paintFresh(); const without = inView();
        frConnRevealCode = real; await paintFresh(); const withIt = inView();
        body.scrollTop = 0; await frames(); frPaintConnect(st); await frames();
        const afterPoll = body.scrollTop, room = body.scrollHeight - body.clientHeight;
        // Coming back to the step with that failure on record: the page's own arrival path, with the board's answer stood in.
        const realFetch = window.fetch;
        window.fetch = async (u, o) => (String(u) === '/api/connect' ? { ok: true, json: async () => st } : realFetch(u, o));
        frGo(1); document.getElementById('fr-sub').innerHTML = ''; frGo(5); body.scrollTop = 0;
        for (let i = 0; i < 60 && !document.querySelector('#fr-sub .fr-check.attention'); i++) await frames();
        await frames();
        const arrived = { drawn: Boolean(document.querySelector('#fr-sub .fr-check.attention')), scrollTop: body.scrollTop };
        window.fetch = realFetch;
        return { without, withIt, afterPoll, room, arrived };
      });
      check(`${engine} ${width}x${height}: the reason a sign-in failed is in view without scrolling`, seen.withIt, JSON.stringify(seen));
      check(`${engine} ${width}x${height}: CONTROL: without the reveal it is out of view`, !seen.without && seen.room > 50, JSON.stringify(seen));
      check(`${engine} ${width}x${height}: a repeat poll does not scroll a person who moved away`, seen.afterPoll === 0, `scrollTop ${seen.afterPoll}`);
      check(`${engine} ${width}x${height}: coming back to the step with an old failure draws it and leaves the page at its top`,
        seen.arrived.drawn && seen.arrived.scrollTop === 0, JSON.stringify(seen.arrived));
    }

    // 6. #11253: "a connection attempt was interrupted" is brought into view the first time it is met, here by arriving at
    //    the step through the page's own path (frGo, then the board's answer, stood in), and never again for the same one.
    for (const [width, height] of [[1024, 640], [390, 844]]) {
      const wiz = await (await browser.newContext({ viewport: { width, height } })).newPage();
      const open = async () => {
        await wiz.goto('file://' + PAGE);
        await wiz.evaluate(() => {
          const realFetch = window.fetch;
          window.INTERRUPTED = { phase: 'interrupted', platform: 'darwin', before: 'signin-browser-open', interruptedAt: '2026-12-16T01:00:00.000Z' };
          window.fetch = async (u, o) => (String(u) === '/api/connect' ? { ok: true, json: async () => window.INTERRUPTED } : realFetch(u, o));
          frOpen();
        });
      };
      const meet = (quiet) => wiz.evaluate(async (off) => {
        const frames = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r))));
        const real = frConnRevealCode;
        if (off) frConnRevealCode = () => {};
        frGo(1); await frames();   // the other step really shown: WebKit keeps the old scroll if it never was
        document.getElementById('fr-sub').innerHTML = ''; frGo(5);
        const line = () => [...document.querySelectorAll('#fr-sub .fr-cdetail')].find((e) => /Kosmos was closed while/.test(e.textContent));
        for (let i = 0; i < 60 && !line(); i++) await frames();
        await frames();
        frConnRevealCode = real;
        const body = document.querySelector('#firstrun .fr-body'), b = body.getBoundingClientRect(), r = line() && line().getBoundingClientRect();
        return { drawn: Boolean(r), scrollTop: body.scrollTop,
          inView: Boolean(r) && r.height > 0 && r.top >= b.top && r.bottom <= b.bottom - (body.dataset.edge === 'b' ? 32 : 0) };
      }, quiet);
      await open();
      const without = await meet(true);
      await wiz.evaluate(() => { localStorage.clear(); FR_INTERRUPTION_SEEN = null; });
      const first = await meet(false), again = await meet(false);
      await open();
      const reloaded = await meet(false);
      await wiz.evaluate(() => { window.INTERRUPTED = { ...window.INTERRUPTED, interruptedAt: '2026-12-16T02:00:00.000Z' }; });
      const next = await meet(false);
      // Met on the poll while setup is closed, with Claude's own install question left open: shown at the next opening.
      const closed = await wiz.evaluate(async () => {
        window.INTERRUPTED = { ...window.INTERRUPTED, interruptedAt: '2026-12-16T03:00:00.000Z' };
        document.getElementById('fr-claude-confirm').hidden = false;
        document.getElementById('firstrun').hidden = true;
        FR_CONN_LAST = null; frPaintConnect(window.INTERRUPTED);
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const kept = localStorage.getItem(FR_INTERRUPTION_SEEN_KEY);
        document.getElementById('firstrun').hidden = false;
        return { kept };
      });
      const reopened = await meet(false);
      const at = `${engine} ${width}x${height}`;
      check(`${at}: why a connection was interrupted is in view the first time it is met`, first.inView, JSON.stringify(first));
      check(`${at}: CONTROL: without the reveal it is out of view`, without.drawn && !without.inView && without.scrollTop === 0, JSON.stringify(without));
      check(`${at}: the same interruption does not move the page again, coming back or after a reload`,
        again.drawn && again.scrollTop === 0 && reloaded.drawn && reloaded.scrollTop === 0, JSON.stringify({ again, reloaded }));
      check(`${at}: a new interruption is brought into view`, next.inView, JSON.stringify(next));
      check(`${at}: one that came while setup was closed is brought into view when it is opened, past Claude's own question`,
        closed.kept === '2026-12-16T02:00:00.000Z' && reopened.inView, JSON.stringify({ closed, reopened }));
    }

    // 7. #11253: the board's answer about the old interruption comes late, after another provider's form was opened. The page
    //    stays where it is: on a key half typed, and on the reason a key was just refused (a real press of Add, whose button
    //    Safari gives no focus). The interruption is still news once the form is closed.
    //    The box also grows above the form, so without a scroll of its own the page can still push the form out of view. 'low':
    //    with the field or reason at the bottom edge it stays in view, it stays put when the box goes away, the cursor keeps its
    //    field, and a person who scrolled away is left there. What was clear of the fade at the bottom stays clear of it. Its control switches the holding off and the form goes out.
    for (const [width, height] of [[1024, 640], [390, 844]]) {
      for (const [which, pre] of [['google', 'gemini'], ['xai', 'grok']]) {
        for (const refused of [false, true]) {
          // 'low': the field or the reason at the bottom edge of the step, in a browser that does not hold the place itself
          // (WebKit on Linux CI; here switched off). 'low, not held': the same with the page's own holding off, the CONTROL.
          for (const mode of ['guard', 'no guard', 'low', 'low, not held']) {
            const guard = mode !== 'no guard', low = mode.startsWith('low');
            const ctx7 = await browser.newContext({ viewport: { width, height } });
            const wiz = await ctx7.newPage();
            await wiz.goto('file://' + PAGE);
            await wiz.evaluate(([provider, on, how]) => {
              const realFetch = window.fetch;
              const held = new Promise((r) => { window.ANSWER = r; });
              const st = { phase: 'interrupted', platform: 'darwin', before: 'signin-browser-open', interruptedAt: '2026-12-16T01:00:00.000Z' };
              window.fetch = async (u, o) => {
                if (String(u) === '/api/connect') { await held; return { ok: true, json: async () => st }; }
                if (/\/apikey$/.test(String(u))) return { ok: false, json: async () => ({ error: 'That key was refused. Check it and try again.' }) };
                return realFetch(u, o);
              };
              if (!on) frMayMoveToClaude = () => true;
              if (how === 'low, not held') frHoldOpenForm = (paint) => paint();
              if (how.startsWith('low')) {
                const css = document.createElement('style');
                css.textContent = '#firstrun .fr-body, #firstrun .fr-body * { overflow-anchor: none !important; }';
                document.head.append(css);
              }
              frOpen(); frGo(1); frGo(5);
              frKeyedChoose(provider, 'key');
            }, [which, guard, mode]);
            await wiz.locator(`#fr-${pre}-key`).click();
            await wiz.keyboard.type('half-a-k');
            if (refused) {
              await wiz.locator(`#fr-${pre}-go`).click();
              await wiz.waitForFunction((id) => /refused/.test(document.getElementById(id).textContent), `fr-${pre}-msg`);
            }
            const got = await wiz.evaluate(async ([id, keyId, atEdge]) => {
              const frames = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r))));
              await frames(); await frames();
              const body = document.querySelector('#firstrun .fr-body');
              const seen = () => {
                const b = body.getBoundingClientRect(), r = document.getElementById(id).getBoundingClientRect();
                return r.height > 0 && r.top >= b.top && r.bottom <= b.bottom;
              };
              const el = document.getElementById(id);
              // Clear of the fade at the bottom, not only above the edge: a reason inside it is hardly there.
              const clear = () => seen() && el.getBoundingClientRect().bottom <= body.getBoundingClientRect().bottom - (body.dataset.edge === 'b' ? 32 : 0);
              // Low: the field at the very edge, a reason just clear of the fade (where a press of Add leaves it, or lower).
              if (atEdge) { body.scrollTop += el.getBoundingClientRect().bottom - body.getBoundingClientRect().bottom + (id === keyId ? 1 : 33); await frames(); }
              const place = () => el.getBoundingClientRect().top - body.getBoundingClientRect().top, room = () => body.clientHeight;
              const focused = document.activeElement;
              const before = seen(), clear0 = clear(), place0 = place(), room0 = room();
              const key = document.getElementById(keyId).value;
              window.ANSWER();
              const line = () => [...document.querySelectorAll('#fr-sub .fr-cdetail')].find((e) => /Kosmos was closed while/.test(e.textContent));
              for (let i = 0; i < 60 && !line(); i++) await frames();
              await frames(); await frames();
              const past = +(el.getBoundingClientRect().bottom - body.getBoundingClientRect().bottom).toFixed(2);   // px below the edge, exact
              const out = { drawn: Boolean(line()), before, after: seen(), clear0, clear: clear(), past, down: Math.round(place() - place0), lost: Math.round(room0 - room()), typed: document.getElementById(keyId).value === key && key === 'half-a-k' };
              // The box goes away (a real recheck that finds no sign-in): the form stays put then too.
              const fr = FR, seenFetch = window.fetch, put = place();
              window.fetch = async (u, o) => (String(u) === '/api/first-run' ? { ok: true, json: async () => ({ ...(fr || {}), subscription: { state: 'none' } }) } : seenFetch(u, o));
              const tall = document.getElementById('fr-sub').offsetHeight;
              await frRecheck(); await frames(); await frames();
              out.shrank = tall - document.getElementById('fr-sub').offsetHeight; out.slid = Math.round(place() - put);
              window.fetch = seenFetch; FR = fr;
              out.focus = document.activeElement === focused;   // after both redraws
              // The person's own scroll stands: after a paint (the same answer again moves nothing), and before one (form off screen).
              body.scrollTop = 0; const redraw = () => frHoldOpenForm(() => frPaintConnect({ phase: 'interrupted', platform: 'darwin', before: 'signin-browser-open', interruptedAt: '2026-12-16T01:00:00.000Z', arriving: true }));
              redraw(); await frames(); const own = [body.scrollTop];
              FR_CONN_LAST = null; redraw(); await frames(); own.push(body.scrollTop); out.own = own; out.away = !seen();
              // The form closed, then the step met again: now it is brought into view.
              frCollapseProviders(); frGo(1); await frames();
              const real = frConnRevealCode; let moves = 0;
              frConnRevealCode = () => { moves += 1; real(); };
              document.getElementById('fr-sub').innerHTML = ''; frGo(5);
              for (let i = 0; i < 60 && !line(); i++) await frames();
              await frames();
              frConnRevealCode = real;
              return { ...out, later: moves };
            }, [refused ? `fr-${pre}-msg` : `fr-${pre}-key`, `fr-${pre}-key`, low]);
            const at = `${engine} ${width}x${height} ${pre} ${refused ? 'a refused key' : 'a key half typed'}`;
            if (low) {
              if (mode === 'low') check(`${at}: low on the page, in a browser that does not hold the place: it stays in view`, got.drawn && got.before && got.after && got.clear0 === refused && (!refused || got.clear) && got.typed && got.down <= 1, JSON.stringify(got));
              if (mode === 'low') {
                check(`${at}: low on the page: it stays put when Claude's box goes away, and the cursor stays in its field`, got.shrank > 40 && Math.abs(got.slid) <= 1 && got.focus, JSON.stringify(got));
                check(`${at}: a person who scrolled up to Claude's box is left there`, got.away && got.own.every((y) => y === 0), JSON.stringify(got));
              } else check(`${at}: CONTROL: low on the page and not held, it goes out of view`, got.drawn && got.before && !got.after && got.slid < -40, JSON.stringify(got));
            } else if (guard) {
              // A press of Add leaves the reason clear of the fade. A field the person clicked may start inside it (WebKit on Linux
              // scrolls it only just into view); it is asked to stay clear only if it was.
              check(`${at}: a late answer about an old interruption leaves it in view, where it was`, got.drawn && got.before && got.after && (refused ? got.clear0 && got.clear : got.clear || !got.clear0) && got.typed && got.down <= 1 && got.down >= -(got.lost + 45), JSON.stringify(got));
              check(`${at}: it stays put when Claude's box goes away, and the cursor stays in its field`, got.shrank > 40 && Math.abs(got.slid) <= 1 && got.focus, JSON.stringify(got));
              check(`${at}: once the form is closed, the interruption is brought into view`, got.later === 1, JSON.stringify(got));
            } else if (width !== 1024 || which !== 'google' || refused) {
              // (At 1024x640 Gemini's key field is near enough to Claude's box to stay in view either way.)
              check(`${at}: CONTROL: without the guard the page moves off it`, got.drawn && got.before && !got.after, JSON.stringify(got));
            }
            await ctx7.close();
          }
        }
      }
    }

    // 7b. The same holding where the page redraws the box by itself: a poll that paints, ten polls with no answer, a connection
    //     finished, and a recheck that fails. Each starts with the field at the bottom edge and must leave it in view. The
    //     control, without the holding: the box pushes it out on the first three (the fourth is one line of text).
    for (const held of [true, false]) {
      const ctx8 = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const wiz = await ctx8.newPage();
      await wiz.goto('file://' + PAGE);
      const got = await wiz.evaluate(async (on) => {
        const frames = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r))));
        const css = document.createElement('style');
        css.textContent = '#firstrun .fr-body, #firstrun .fr-body * { overflow-anchor: none !important; }';
        document.head.append(css);
        if (!on) frHoldOpenForm = (paint) => paint();
        let answer = () => ({ phase: 'idle' }), tick = null;
        window.fetch = async (u) => { if (String(u) === '/api/connect') return { ok: true, json: async () => answer() }; throw new Error('no board'); };
        const every = window.setInterval;
        frOpen(); frGo(1); frGo(5); await frames();
        frKeyedChoose('google', 'key'); await frames();
        const body = document.querySelector('#firstrun .fr-body'), key = document.getElementById('fr-gemini-key'), sub = document.getElementById('fr-sub');
        const under = () => key.getBoundingClientRect().bottom - body.getBoundingClientRect().bottom;
        const out = {};
        const step = async (name, words, run) => {
          sub.innerHTML = ''; document.getElementById('fr-sub-msg').textContent = ''; FR_CONN_LAST = null; await frames();
          body.scrollTop += under() + 1; await frames();
          const before = under() <= 0;
          window.setInterval = (f, ms) => { tick = f; return every(() => {}, 1e6); };
          frConnStopWatch(); frConnWatch(); window.setInterval = every;
          await run(); await frames();
          out[name] = { before, drawn: words.test(sub.textContent + document.getElementById('fr-sub-msg').textContent), under: +under().toFixed(2), focus: document.activeElement === key };
          frConnStopWatch();
        };
        await step('poll', /Setting Claude up/, async () => { answer = () => ({ phase: 'installing' }); await tick(); });
        await step('silent', /cannot see the connection attempt/, async () => { answer = () => { throw new Error('gone'); }; for (let i = 0; i < 10; i++) await tick(); });
        await step('connected', /Connected/, async () => { answer = () => ({ phase: 'connected' }); await tick(); });
        await step('recheck', /could not check again/, async () => { await frRecheck(); });
        return out;
      }, held);
      for (const [name, r] of Object.entries(got)) {
        if (held) check(`${engine}: the field stays in view when the page redraws Claude's box by itself (${name})`, r.before && r.drawn && r.under <= 0 && r.focus, JSON.stringify(r));
        else if (name !== 'recheck') check(`${engine}: CONTROL: without the holding it goes out of view (${name})`, r.before && r.drawn && r.under > 0, JSON.stringify(r));
      }
      await ctx8.close();
    }

    await browser.close();
  }

  const failed = results.filter((r) => !r.pass);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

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

    // 8. #11324: what Claude's own sign-in does while another provider's form is open with a key half typed: it fails, its code
    //    step comes, its link comes after that, Connect is answered late, and a Cancel is refused. The form stays where it is.
    //    Once the form closes (or the step is left and met again) the box is brought into view, once. CONTROL: with the guard
    //    and the holding off, the page leaves the field.
    const CODE = { phase: 'signin-awaiting-code', platform: 'darwin' }, LINK = { ...CODE, url: 'https://claude.ai/oauth/authorize?x=1' };
    const FAILED = { phase: 'stuck', platform: 'darwin', canRunClaude: true, because: 'The sign-in page closed before it finished.' };
    const OPENED = { phase: 'signin-browser-open', platform: 'darwin' };
    // `live`: the code step is met again on every visit to the step, as before. The page may take the form up by what the footer
    // grew, never more: that is what keeps the field in view.
    const EVENTS = {
      'a failed sign-in': { poll: [FAILED] }, 'the code step': { poll: [LINK], live: true }, 'its link, after the code step': { poll: [CODE, LINK], live: true },
      "Connect's late answer": { start: LINK }, "Connect's late answer, a download first": { start: { needsInstallConfirm: true }, line: true },
      'a refused Cancel': { cancel: OPENED, line: true },
    };
    /* kosmos#11459: its own browser. Section 8 opens 24 contexts (each closed), and after that volume one WebKit browser on the
       Mortals Mac stopped starting page loads at all: the first page.goto on that browser afterwards (8b/8c's) timed out. Bisected
       and measured by Angel (18 Dec): with this section in its own browser the check runs to the end. Which WebKit resource
       runs out is not known. */
    const b8 = await playwright[engine].launch({ headless: process.env.HEADED === '0' });
    for (const [width, height, which, pre] of [[390, 844, 'google', 'gemini'], [1024, 640, 'xai', 'grok']]) {
      for (const [name, ev] of Object.entries(EVENTS)) {
        for (const on of [true, false]) {
          const ctx9 = await b8.newContext({ viewport: { width, height } });
          const wiz = await ctx9.newPage();
          await wiz.goto('file://' + PAGE);
          await wiz.evaluate(async ([provider, e, guarded]) => {
            const css = document.createElement('style');
            css.textContent = '#firstrun .fr-body, #firstrun .fr-body * { overflow-anchor: none !important; }';
            document.head.append(css);
            window.FRAMES = async () => { for (let i = 0; i < 6; i++) await new Promise((r) => requestAnimationFrame(r)); };
            window.NOW = { phase: 'idle' };
            const ok = (body) => ({ ok: true, json: async () => body }), late = new Promise((r) => { window.ANSWER = r; });
            window.fetch = async (u) => {
              if (String(u) === '/api/connect') return ok(window.NOW);
              if (/connect\/(start|cancel)$/.test(String(u))) { await late; return ok(/start$/.test(String(u)) ? e.start : e.cancel); }
              throw new Error('no board');
            };
            // The poll is driven by hand, one look at a time.
            const every = window.setInterval;
            window.setInterval = (f, ms, ...a) => { if (ms === 1000 && /FR_CONN_SEQ/.test(String(f))) { window.LOOK = f; return every(() => {}, 1e6); } return every(f, ms, ...a); };
            if (!guarded) { frMayMoveToClaude = () => true; frHoldOpenForm = (paint) => paint(); }
            const real = frConnRevealCode; window.MOVES = 0;
            frConnRevealCode = () => { window.MOVES += 1; real(); };
            const line = frRevealReason; frRevealReason = (el) => { if (el && el.id === 'fr-sub-msg') window.MOVES += 1; line(el); };
            frOpen(); frGo(1); frGo(5); await window.FRAMES();
            if (e.poll) frConnWatch();
            if (e.start) frConnectStartConfirmed(false);
            if (e.cancel) { frPaintConnect(e.cancel); frConnCancel(); }
            await window.FRAMES();
            frKeyedChoose(provider, 'key');
          }, [which, ev, on]);
          await wiz.locator(`#fr-${pre}-key`).click();
          await wiz.keyboard.type('half-a-k');
          const got = await wiz.evaluate(async ([id, e]) => {
            const body = document.querySelector('#firstrun .fr-body'), el = document.getElementById(id), sub = document.getElementById('fr-sub');
            const sees = (x) => { const b = body.getBoundingClientRect(), r = x.getBoundingClientRect(); return r.height > 0 && r.top >= b.top - 1 && r.bottom <= b.bottom + 1; };
            const place = () => el.getBoundingClientRect().top - body.getBoundingClientRect().top;
            await window.FRAMES();
            body.scrollTop += el.getBoundingClientRect().bottom - body.getBoundingClientRect().bottom + 1; await window.FRAMES();
            const said = () => sub.innerHTML + document.getElementById('fr-sub-msg').textContent;
            const before = sees(el), from = place(), room = body.clientHeight, was = said(); window.MOVES = 0;
            if (e.poll) for (const st of e.poll) { window.NOW = st; await window.LOOK(); await window.FRAMES(); } else { window.ANSWER(); await window.FRAMES(); }
            const out = { before, drawn: said() !== was, after: sees(el), slid: Math.round(place() - from), lost: Math.round(room - body.clientHeight), moves: window.MOVES,
              open: !document.getElementById(id.replace('-key', '-flow')).hidden, typed: el.value === 'half-a-k', focus: document.activeElement === el,
              boxBeside: sees(e.line ? document.getElementById('fr-sub-msg') : sub) };
            frCollapseProviders(); await window.FRAMES();
            out.closed = window.MOVES; out.box = sees(e.line ? document.getElementById('fr-sub-msg') : document.getElementById('fr-conn-code') || sub);
            frGo(1); frGo(5); await window.FRAMES();
            out.again = window.MOVES;
            return out;
          }, [`fr-${pre}-key`, ev]);
          const at = `${engine} ${width}x${height} ${pre} a key half typed, ${name}`;
          if (on) {
            check(`${at}: the form stays where it is`, got.before && got.drawn && got.after && got.slid <= 1 && got.slid >= -(Math.max(0, got.lost) + 1) && got.moves === 0 && got.open && got.typed && got.focus, JSON.stringify(got));
            const want = got.boxBeside ? 0 : 1;
            check(`${at}: ${want ? `${ev.line ? "Claude's line" : "Claude's box"} is brought into view once the form closes${ev.live ? '' : ', and only once'}` : 'nothing is owed afterwards'}`, got.closed === want && (ev.live || got.again === want) && (!want || got.box), JSON.stringify(got));
          } else check(`${at}: CONTROL: without the guard the form does not stay`, got.before && got.drawn && (!got.after || Math.abs(got.slid) > 1 || !got.open), JSON.stringify(got));
          await ctx9.close();
        }
      }
    }
    await b8.close();

    // 8a. #11424: "Use code" pressed in Claude's box while Gemini's form is open, and the code refused. The refusal is the answer to
    //     the person's own press, so the field is in view afterwards, wherever it was in the window. With a press in Gemini's form
    //     since (they went back to it) that form stays where it is, as #11324 keeps it. CONTROL: with the press not counted, the field is lost at some heights.
    //     Its own browser: WebKit's page load timed out twice here when it shared one. As with section 8 (kosmos#11459), one WebKit
    //     browser that has done a lot of work can stop starting page loads.
    const browser8a = await playwright[engine].launch({ headless: process.env.HEADED === '0' });
    for (const [width, height] of [[390, 844], [390, 500]]) {
      for (const mode of ['pressed', 'pressed, not counted', 'a press in the other form']) {
        const ctx8a = await browser8a.newContext({ viewport: { width, height } });
        const wiz = await ctx8a.newPage();
        await wiz.goto('file://' + PAGE);
        await wiz.evaluate(async (counted) => {
          const css = document.createElement('style');
          css.textContent = '#firstrun .fr-body, #firstrun .fr-body * { overflow-anchor: none !important; }';
          document.head.append(css);
          window.FRAMES = async () => { for (let i = 0; i < 6; i++) await new Promise((r) => requestAnimationFrame(r)); };
          window.NOW = { phase: 'signin-awaiting-code', platform: 'darwin', url: 'https://claude.ai/oauth/authorize?x=1' };
          const ok = (body) => ({ ok: true, json: async () => body });
          window.fetch = async (u) => {
            if (String(u) === '/api/connect') return ok(window.NOW);
            if (/connect\/code$/.test(String(u))) return ok({ ok: true });
            throw new Error('no board');
          };
          const every = window.setInterval;
          window.setInterval = (f, ms, ...a) => { if (ms === 1000 && /FR_CONN_SEQ/.test(String(f))) { window.LOOK = f; return every(() => {}, 1e6); } return every(f, ms, ...a); };
          if (!counted) frClaudeOwnCode = () => false;
          frOpen(); frGo(1); frGo(5); await window.FRAMES();
          frConnWatch(); await window.LOOK(); await window.FRAMES();
          frKeyedChoose('google', 'key'); await window.FRAMES();
        }, mode !== 'pressed, not counted');
        // Every height the field can have in the window: the body scrolled a step at a time, the field seen at each one.
        const tops = await wiz.evaluate(async () => {
          const body = document.querySelector('#firstrun .fr-body');
          const out = [];
          for (let y = 0; y <= body.scrollHeight - body.clientHeight; y += 20) {
            body.scrollTop = y; await window.FRAMES();
            const f = document.getElementById('fr-conn-code').getBoundingClientRect(), b = body.getBoundingClientRect();
            if (f.top >= b.top && f.bottom <= b.bottom - 32) out.push(y);
          }
          return out;
        });
        const got = [];
        for (const y of tops) {
          const one = await wiz.evaluate(async ([at, cursorAway]) => {
            const body = document.querySelector('#firstrun .fr-body');
            window.NOW = { phase: 'signin-awaiting-code', platform: 'darwin', url: 'https://claude.ai/oauth/authorize?x=1' };
            FR_CONN_LAST = null; await window.LOOK(); await window.FRAMES();
            body.scrollTop = at; await window.FRAMES();
            document.getElementById('fr-conn-code').value = 'abc-123';
            return { cursorAway };
          }, [y, mode === 'a press in the other form']);
          await wiz.locator('#fr-conn-code-go').click();
          if (one.cursorAway) await wiz.locator('#fr-gemini-key').click();
          const r = await wiz.evaluate(async (n) => {
            const body = document.querySelector('#firstrun .fr-body');
            await window.FRAMES();
            const key = document.getElementById('fr-gemini-key'), place = () => key.getBoundingClientRect().top - body.getBoundingClientRect().top;
            const from = place();
            // As the board does (engine/connect.js): the code step again, unchanged, until the driver has typed the code, then
            // `signin-completing`, then the code step again with a reason.
            window.NOW = { phase: 'signin-awaiting-code', platform: 'darwin', url: 'https://claude.ai/oauth/authorize?x=1' };
            await window.LOOK(); await window.FRAMES();
            window.NOW = { phase: 'signin-completing', platform: 'darwin', url: 'https://claude.ai/oauth/authorize?x=1' };
            await window.LOOK(); await window.FRAMES(); await window.LOOK(); await window.FRAMES();
            window.NOW = { phase: 'signin-awaiting-code', platform: 'darwin', url: 'https://claude.ai/oauth/authorize?x=1', because: 'That code did not work. Try again with a new one. (' + n + ')' };
            await window.LOOK(); await window.FRAMES();
            const f = document.getElementById('fr-conn-code').getBoundingClientRect(), b = body.getBoundingClientRect();
            return { seen: f.height > 0 && f.top >= b.top - 1 && f.bottom <= b.bottom + 1, by: Math.round(Math.max(f.bottom - b.bottom, b.top - f.top, 0)),
              slid: Math.round(place() - from), keySeen: (() => { const k = key.getBoundingClientRect(); return k.height > 0 && k.top >= b.top - 1 && k.bottom <= b.bottom + 1; })(),
              open: !document.getElementById('fr-gemini-flow').hidden };
          }, y);
          got.push(r);
        }
        const lost = got.filter((r) => !r.seen), at = `${engine} ${width}x${height} a refused code with Gemini's form open, ${mode}`;
        const detail = JSON.stringify({ heights: got.length, lost: lost.length, most: Math.max(0, ...lost.map((r) => r.by)), slid: got.filter((r) => Math.abs(r.slid) > 1).length, keyLost: got.filter((r) => !r.keySeen).length });
        if (mode === 'pressed') check(`${at}: the code field is in view at every height`, got.length >= 5 && lost.length === 0 && got.every((r) => r.open), detail);
        else if (mode === 'pressed, not counted') check(`${at}: CONTROL: not counted, the field is lost at some height`, got.length >= 5 && lost.length > 0, detail);
        else check(`${at}: Gemini's form stays where it is`, got.length >= 5 && got.every((r) => Math.abs(r.slid) <= 1 && r.keySeen && r.open), detail);
        await ctx8a.close();
      }
    }
    // 8a2. #11424: the code step comes while Gemini's form is open (held back), then a Cancel is refused (its line is held back
    //      too). Once the form closes, the code step and the line under it are both brought into view, the line last.
    //      CONTROL (no code kept): only the line is brought into view. At 390x500 only: in a taller window the code step and the
    //      line are already in view when they come, so nothing is held back and the case cannot tell the two apart.
    //      The Cancel line is gone once the step is left and met again, as the comment beside frRevealClaudeLine says.
    //      'line seen': the person scrolls to the line while the code field above it is still out of view: that is not the box
    //      seen, so the code step stays owed and comes into view once the form closes.
    for (const [width, height] of [[390, 500]]) {
      for (const kept of [true, false, 'line seen']) {
        const ctx = await browser8a.newContext({ viewport: { width, height } });
        const wiz = await ctx.newPage();
        await wiz.goto('file://' + PAGE);
        const got = await wiz.evaluate(async (keepCode) => {
          const css = document.createElement('style');
          css.textContent = '#firstrun .fr-body, #firstrun .fr-body * { overflow-anchor: none !important; }';
          document.head.append(css);
          const frames = async () => { for (let i = 0; i < 6; i++) await new Promise((r) => requestAnimationFrame(r)); };
          const LINK = { phase: 'signin-awaiting-code', platform: 'darwin', url: 'https://claude.ai/oauth/authorize?x=1' };
          let now = { phase: 'idle' }, look = null;
          const ok = (b) => ({ ok: true, json: async () => b });
          window.fetch = async (u) => { u = String(u); if (u === '/api/connect') return ok(now); if (/connect\/cancel$/.test(u)) return ok(LINK); throw new Error('no board'); };
          const every = window.setInterval;
          window.setInterval = (f, ms, ...a) => { if (ms === 1000 && /FR_CONN_SEQ/.test(String(f))) { look = f; return every(() => {}, 1e6); } return every(f, ms, ...a); };
          if (!keepCode) { const pay = frPayClaude; frPayClaude = () => { FR_CLAUDE_OWED_CODE = null; pay(); }; }
          frOpen(); frGo(1); frGo(5); await frames();
          frConnWatch(); await look(); await frames();
          frKeyedChoose('google', 'key'); await frames();
          const body = document.querySelector('#firstrun .fr-body'), key = document.getElementById('fr-gemini-key');
          body.scrollTop += key.getBoundingClientRect().bottom - body.getBoundingClientRect().bottom + 1; await frames();
          now = LINK; FR_CONN_LAST = null; await look(); await frames();
          const held = FR_CLAUDE_OWED !== null;
          await frConnCancel(); await frames();
          let lineOnly = null;
          if (keepCode === 'line seen') {   // the line at the window's top edge, the code field above it out of view
            const line = document.getElementById('fr-sub-msg');
            body.scrollTop += line.getBoundingClientRect().top - body.getBoundingClientRect().top - 2; await frames();
            const f = document.getElementById('fr-conn-code').getBoundingClientRect(), l = line.getBoundingClientRect(), v = body.getBoundingClientRect();
            lineOnly = l.top >= v.top - 1 && l.bottom <= v.bottom + 1 && f.top < v.top;
          }
          const owedLine = String(FR_CLAUDE_OWED).startsWith('line|');
          const sees = (el) => { const b = el.getBoundingClientRect(), v = body.getBoundingClientRect(); return b.height > 0 && b.top >= v.top - 1 && b.bottom <= v.bottom + 1; };
          const before = [sees(document.getElementById('fr-conn-code')), sees(document.getElementById('fr-sub-msg'))];
          frCollapseProviders(); await frames(); await frames();
          const out = { held, owedLine, lineOnly, before, code: sees(document.getElementById('fr-conn-code')), line: sees(document.getElementById('fr-sub-msg')),
            said: document.getElementById('fr-sub-msg').textContent.slice(0, 40) };
          frGo(1); frGo(5); await frames(); out.back = document.getElementById('fr-sub-msg').textContent;   // gone on coming back
          return out;
        }, kept);
        const at = `${engine} ${width}x${height} a code step held back, then a refused Cancel`;
        if (kept === 'line seen') check(`${at}: the line scrolled into view with the code field still out of view is not the box seen: both come into view once the form closes`, got.lineOnly && got.owedLine && got.code && got.line, JSON.stringify(got));
        else if (kept) check(`${at}: once the form closes, the code field and the Cancel line are both in view`, got.held && got.owedLine && !got.before[0] && got.code && got.line && got.said.length > 0 && got.back === '', JSON.stringify(got));
        else check(`${at}: CONTROL: with the code step not kept, only the line comes into view`, got.held && got.owedLine && got.line && !got.code, JSON.stringify(got));
        await ctx.close();
      }
    }
    // 8a3. #11424: Claude's other line, "We could not start connecting", stays after the step is left and met again (unlike a
    //      refused Cancel's, 8a2), with no form open and with Gemini's form open (held back), as the comment beside frRevealClaudeLine says.
    for (const formOpen of [false, true]) {
      const ctx = await browser8a.newContext({ viewport: { width: 390, height: 500 } });
      const wiz = await ctx.newPage();
      await wiz.goto('file://' + PAGE);
      const got = await wiz.evaluate(async (form) => {
        const frames = async () => { for (let i = 0; i < 6; i++) await new Promise((r) => requestAnimationFrame(r)); };
        const ok = (b) => ({ ok: true, json: async () => b });
        window.fetch = async (u) => { u = String(u); if (u === '/api/connect') return ok({ phase: 'idle', platform: 'darwin' }); if (/connect\/start$/.test(u)) throw new Error('offline'); throw new Error('no board'); };
        frClaudeInstallNeeded = () => false;
        frOpen(); frGo(1); frGo(5); await frames();
        if (form) { frKeyedChoose('google', 'key'); await frames(); }
        await frConnectStartConfirmed(false); await frames();
        const msg = document.getElementById('fr-sub-msg'), said = msg.textContent;
        frGo(1); frGo(5); await frames();
        return { said, back: msg.textContent };
      }, formOpen);
      check(`${engine} "We could not start connecting"${formOpen ? ', with Gemini\'s form open' : ''}: the line is still there on leaving the step and coming back`, /could not start connecting/.test(got.said) && got.back === got.said, JSON.stringify(got));
      await ctx.close();
    }
    await browser8a.close();

    // 8b. #11324: coming back to the step. A failure held back, then the step left with the form still open: brought into view once on
    //     coming back. One already seen (no form open): never again. And a press of Claude's Connect closes the other form.
    // 8c. A slow answer about a key added before must not take the page off Claude's code field, nor off another provider's form.
    const ctx10 = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const back = await ctx10.newPage();
    for (const held of [true, false]) {
      await back.goto('file://' + PAGE);
      const got = await back.evaluate(async ([failed, formOpen]) => {
        const frames = async () => { for (let i = 0; i < 6; i++) await new Promise((r) => requestAnimationFrame(r)); };
        let now = { phase: 'idle' };
        // The board answers after a while, as it does: until then the box is empty, and that must not count as having shown it. `hold`
        // keeps its answer back until the early look is taken, however slow the machine is.
        let hold = null;
        window.fetch = async (u) => { if (/connect(\/start)?$/.test(String(u))) { const st = now; await (hold || new Promise((r) => setTimeout(r, 150))); return { ok: true, json: async () => st }; } throw new Error('no board'); };
        const drawn = async () => { const t = Date.now(); while (!/page closed before/.test(document.getElementById('fr-sub').textContent) && Date.now() - t < 5000) await frames(); await frames(); };
        const real = frConnRevealCode; let moves = 0; frConnRevealCode = () => { moves += 1; real(); };
        frOpen(); frGo(1); frGo(5); await frames();
        if (formOpen) frKeyedChoose('google', 'key');
        await frames(); now = failed; FR_CONN_LAST = null;
        const body = document.querySelector('#firstrun .fr-body'); body.scrollTop = body.scrollHeight; await frames();   // Claude's box is out of view
        frHoldOpenForm(() => frPaintConnect(failed)); await frames();
        const out = { first: moves, owed: FR_CLAUDE_OWED };
        frGo(1); await frames(); out.left = moves; let answer; hold = new Promise((r) => { answer = r; }); frGo(5); await frames(); out.early = moves; hold = null; answer(); await drawn(); out.back = moves;
        frGo(1); await frames(); frGo(5); await frames(); await drawn(); out.twice = moves;
        frKeyedChoose('google', 'key'); await frames(); frClaudeInstallNeeded = () => false;
        frConnectStart(); out.others = Boolean(frOtherOpenForm());
        return out;
      }, [FAILED, held]);
      const want = held ? [0, 0, 1, 1] : [1, 1, 1, 1];
      check(`${engine}: a failure ${held ? 'held back is brought into view once on coming back to the step' : 'already seen never moves the page again'}`,
        got.early === got.left && [got.first, got.left, got.back, got.twice].join() === want.join(), JSON.stringify(got));
      check(`${engine}: a press of Claude's Connect closes another provider's form (${held ? 'held' : 'seen'})`, got.others === false, JSON.stringify(got));
    }
    // 8e. What was held back is forgotten when it no longer stands: the person scrolled up and saw it; or the step was left and the
    //     board says "connected" on coming back, so the same failure later, met on arriving, is an old one. A key half typed in a form
    //     that a press of Claude's Connect closes is still there when the form is opened again.
    for (const how of ['scrolled', 'connected']) {
      await back.goto('file://' + PAGE);
      const got = await back.evaluate(async ([failed, kind]) => {
        const frames = async () => { for (let i = 0; i < 10; i++) await new Promise((r) => requestAnimationFrame(r)); };
        let now = { phase: 'idle' };
        window.fetch = async (u) => { if (/connect(\/start)?$/.test(String(u))) return { ok: true, json: async () => now }; throw new Error('no board'); };
        const real = frConnRevealCode; let moves = 0; frConnRevealCode = () => { moves += 1; real(); };
        const body = document.querySelector('#firstrun .fr-body');
        frOpen(); frGo(1); frGo(5); await frames();
        frKeyedChoose('xai', 'key'); document.getElementById('fr-grok-key').value = 'half-a-k'; await frames();
        body.scrollTop = body.scrollHeight; await frames();
        now = failed; FR_CONN_LAST = null; frHoldOpenForm(() => frPaintConnect(failed)); await frames();
        const out = { owed: FR_CLAUDE_OWED !== null };
        if (kind === 'scrolled') {
          document.getElementById('fr-sub').scrollIntoView({ block: 'nearest' }); body.scrollTop -= 40; await frames();
          out.forgotten = FR_CLAUDE_OWED === null;
          body.scrollTop = body.scrollHeight; await frames(); frCollapseProviders(); await frames();
          frKeyedChoose('xai', 'key'); await frames(); frClaudeInstallNeeded = () => false; now = { phase: 'signin-launching' }; frConnectStart(); await frames();
          out.shut = document.getElementById('fr-grok-flow').hidden; frKeyedChoose('xai', 'key'); out.key = document.getElementById('fr-grok-key').value;
        } else {
          frGo(1); await frames(); now = { phase: 'connected' }; frGo(5); await frames(); out.forgotten = FR_CLAUDE_OWED === null && FR_CLAUDE_OWED_WATCH === null;
          frGo(1); await frames(); now = failed; frGo(5); await frames();
        }
        return { ...out, moves };
      }, [FAILED, how]);
      if (how === 'scrolled') {
        check(`${engine}: a failure held back that the person scrolled to is seen: closing the form does not move the page`, got.owed && got.forgotten && got.moves === 0, JSON.stringify(got));
        check(`${engine}: a key half typed is still there when its form is opened again after Claude's Connect closed it`, got.shut && got.key === 'half-a-k', JSON.stringify(got));
      } else check(`${engine}: a failure held back is forgotten when the board says something else on coming back`, got.owed && got.forgotten && got.moves === 0, JSON.stringify(got));
    }
    // 8f. Every other form counts. Meta's closes on a press of Claude's Connect, so the code step just asked for is shown. Switching
    //     from one provider to another is not a closed form while the next one is on its way. ChatGPT's form, asked for or waiting for
    //     its download before that press, does not open by itself afterwards. But a ChatGPT sign-in under way, or on its way, is left
    //     alone by that press, as it was before #11324: the code step is shown, and the step still says it when ChatGPT is connected.
    for (const how of ['meta', 'switch', 'chatgpt asked', 'chatgpt download', 'meta asked', 'chatgpt key', 'other line', 'chatgpt later', 'meta later', 'chatgpt sign-in refused', 'chatgpt sign-in started', 'chatgpt under way', 'chatgpt starting', 'chatgpt under way, a download first', 'gemini then meta']) {
      await back.goto('file://' + PAGE);
      const got = await back.evaluate(async ([failed, link, kind]) => {
        const frames = async (n = 10) => { for (let i = 0; i < n; i++) await new Promise((r) => requestAnimationFrame(r)); };
        const wait = (ms) => new Promise((r) => setTimeout(r, ms)), hid = (id) => document.getElementById(id).hidden;
        let present = kind !== 'chatgpt download', finished = false, cancels = 0, hold = null, answer = () => {};   // `hold`: a provider's read waits until it is let go
        const keep = () => { hold = new Promise((r) => { answer = () => { hold = null; r(); }; }); };
        window.fetch = async (u) => { u = String(u);
          const ok = (j) => ({ ok: true, json: async () => j });
          if (/subscription\/start$/.test(u)) { await wait(250); return kind === 'chatgpt sign-in refused' ? { ok: false, json: async () => ({ error: 'No.' }) } : ok({ sessionId: 's1', mode: 'browser' }); }
          if (/subscription\/cancel$/.test(u)) { cancels += 1; return ok({}); }
          if (/subscription\/status/.test(u)) return { ...ok(finished ? { state: 'connected', account: { email: 'person@example.com' } } : { state: 'waiting' }), status: 200 };
          if (/\/api\/accounts(\?|$)/.test(u) && finished) return ok({ accounts: [{ provider: 'openai', id: 'x', connected: true, state: 'connected', kind: 'subscription' }] });
          if (/connect\/start$/.test(u)) { if (/later$/.test(kind)) { await wait(100); return ok({ needsInstallConfirm: true }); } return ok(link); }
          if (/^\/api\/connect$/.test(u)) return ok(link);
          if (/^\/api\/runners$/.test(u)) { const p = present; await (hold || wait(250)); return ok({ runners: { openai: { present: p }, google: { present: true }, gemini: { present: true }, xai: { present: true }, grok: { present: true } } }); }
          if (/runners\/openai\/install$/.test(u)) return ok({});
          if (/api\/muse/.test(u)) { await (hold || wait(250)); return ok({ enabled: true, installed: true, signedIn: false }); }
          if (/accounts\/openai$/.test(u)) { await wait(250); return { ok: false, json: async () => ({ error: 'That key was refused.' }) }; }
          throw new Error('no board');
        };
        const real = frConnRevealCode; let moves = 0; frConnRevealCode = () => { moves += 1; real(); };
        frClaudeInstallNeeded = () => false; frConnResume = async () => {};
        frOpen(); frGo(1); frGo(5); await frames(); moves = 0;
        const body = document.querySelector('#firstrun .fr-body'), out = {};
        if (kind === 'meta') {
          document.getElementById('fr-muse-flow').hidden = false; await frames();
          out.open = Boolean(frOtherOpenForm()); await frConnectStart(); await frames();
          out.closed = hid('fr-muse-flow'); out.moves = moves; out.owed = FR_CLAUDE_OWED;
        } else if (kind === 'switch') {
          frKeyedChoose('xai', 'key'); await frames(); body.scrollTop = body.scrollHeight; await frames();
          FR_CONN_LAST = null; frHoldOpenForm(() => frPaintConnect(failed)); await frames();
          keep(); const opening = frKeyedConnect('google'); await frames(); out.between = [Boolean(frOtherOpenForm()), moves, FR_CLAUDE_OWED !== null]; answer();
          await opening; await frames(); out.came = [Boolean(frOtherOpenForm()), moves, FR_CLAUDE_OWED !== null];
          frCollapseProviders(); await frames(); out.moves = moves;
        } else if (kind === 'gemini then meta') {
          // kosmos#11424: Gemini's Connect, then Meta's before Gemini's read answers. Only the later one opens.
          keep(); const gemini = frKeyedConnect('google'); await frames(3); document.getElementById('fr-meta-connect').click(); await frames(3); answer();
          await gemini; await wait(500); await frames();
          out.meta = !hid('fr-muse-flow'); out.gemini = frKeyedOpenNow('google'); out.expanded = document.getElementById('fr-gemini-connect').getAttribute('aria-expanded');
        } else if (kind === 'meta asked') {
          document.getElementById('fr-meta-connect').click(); await wait(400); out.control = !hid('fr-muse-flow'); frMuseCollapse(); await frames();
          document.getElementById('fr-meta-connect').click(); await frConnectStart(); await wait(500); await frames();
          out.open = Boolean(frOtherOpenForm()); out.moves = moves;
        } else if (kind === 'chatgpt key') {
          const flow = document.getElementById('fr-openai-flow'), key = document.getElementById('fr-openai-key'), line = document.getElementById('fr-openai-msg');
          let told = 0; const was = frRevealReason; frRevealReason = (el) => { if (el === line) told += 1; was(el); };
          flow.hidden = false; key.value = 'k'; document.getElementById('fr-openai-go').click(); await wait(400); out.control = told;
          key.value = 'k'; document.getElementById('fr-openai-go').click(); await frConnectStart(); await frames(); const top = body.scrollTop;
          await wait(400); await frames(); out.told = told; out.still = body.scrollTop === top; out.said = line.textContent; out.moves = moves; out.open = Boolean(frOtherOpenForm());
        } else if (/later$/.test(kind)) {
          const id = kind === 'meta later' ? 'fr-meta-connect' : 'fr-openai-connect', form = kind === 'meta later' ? 'fr-muse-flow' : 'fr-openai-pick';
          const line = document.getElementById('fr-sub-msg'), sees = () => { const b = line.getBoundingClientRect(), v = body.getBoundingClientRect(); return b.height > 0 && b.top >= v.top - 1 && b.bottom <= v.bottom + 1; };
          await wait(400); body.scrollTop = body.scrollHeight; await frames();   // the page's own first reads are over; Claude's line is out of view
          keep(); const started = frConnectStart(); document.getElementById(id).click(); await started; await frames(3); out.unseen = !sees();
          out.between = [Boolean(frOtherOpenForm()), hid('fr-claude-confirm'), FR_CLAUDE_OWED !== null]; answer(); await wait(400); await frames();
          out.form = !hid(form); out.expanded = document.getElementById(id).getAttribute('aria-expanded'); out.question = !hid('fr-claude-confirm'); out.said = line.textContent;
          // A form can open low enough that Claude's line is in view beside it: then it has been seen and nothing is owed. Otherwise it is
          // still owed, and comes into view once the form closes.
          out.beside = sees(); out.owed = FR_CLAUDE_OWED !== null;
          if (out.owed) { body.scrollTop = body.scrollHeight; await frames(); } if (kind === 'meta later') frMuseCollapse(); else frCollapseProviders(); await frames(); out.seen = sees();
        } else if (/^chatgpt (under way|starting)/.test(kind)) {
          const step = document.getElementById('fr-openai-sub-step'), line = document.getElementById('fr-openai-msg');
          frOpenaiChoose('sub'); if (/under way/.test(kind)) await wait(400);
          if (/download/.test(kind)) frClaudeInstallNeeded = () => true;   // kosmos#11424: the press opens the download question instead
          out.before = [!step.hidden, ACCT_OPENAI_SUB_SESSION];
          body.scrollTop = body.scrollHeight; await frames(); await frConnectStart(); await wait(400); await frames();
          const field = document.getElementById('fr-conn-code'), view = body.getBoundingClientRect(), code = field && field.getBoundingClientRect();   // no field while the download question is asked
          out.question = !hid('fr-claude-confirm'); out.code = Boolean(code) && code.top >= view.top - 1 && code.bottom <= view.bottom + 1; out.during = [!step.hidden, ACCT_OPENAI_SUB_SESSION];
          finished = true; const t = Date.now(); while (!/ChatGPT is connected/.test(line.textContent) && Date.now() - t < 6000) await frames();
          out.said = line.textContent.trim().slice(0, 60); out.after = [!step.hidden, ACCT_OPENAI_SUB_SESSION]; out.cancels = cancels;
        } else if (/sign-in/.test(kind)) {
          const line = document.getElementById('fr-openai-msg');
          document.getElementById('fr-openai-sub-step').hidden = false; frOpenaiSubStart(); out.starting = line.textContent; frCollapseProviders(); await frames(); const top = body.scrollTop;
          await wait(400); await frames(); out.still = body.scrollTop === top; out.said = line.textContent; out.session = ACCT_OPENAI_SUB_SESSION || null; out.cancels = cancels; out.moves = moves;
        } else if (kind === 'other line') {
          frKeyedChoose('xai', 'key'); await frames(); body.scrollTop = body.scrollHeight; await frames();
          FR_CONN_LAST = null; frHoldOpenForm(() => frPaintConnect(failed)); await frames(); out.owed = FR_CLAUDE_OWED !== null;
          document.getElementById('fr-gemini-msg').textContent = 'Google Gemini is connected'; await frames();
          body.scrollTop = body.scrollHeight; await frames(); frKeyedCollapse('xai'); await frames(); out.moves = moves;
        } else {
          document.getElementById('fr-openai-connect').click();
          if (kind === 'chatgpt download') { await wait(400); out.confirm = !hid('fr-openai-confirm'); document.getElementById('fr-openai-confirm-go').click(); await wait(50); }
          await frConnectStart(); await frames(); present = true; await wait(kind === 'chatgpt download' ? 2700 : 500); await frames();
          out.open = Boolean(frOtherOpenForm()); out.moves = moves; out.expanded = document.getElementById('fr-openai-connect').getAttribute('aria-expanded');
        }
        frConnStopWatch(); return out;
      }, [FAILED, LINK, how]);
      const say = JSON.stringify(got);
      if (how === 'meta') check(`${engine}: a press of Claude's Connect closes Meta's form, and the code step is brought into view`, got.open && got.closed && got.moves > 0 && got.owed === null, say);
      else if (how === 'switch') check(`${engine}: switching from one provider to another does not move the page; closing the second form does, once`, String(got.between) === 'false,0,true' && String(got.came) === 'true,0,true' && got.moves === 1, say);
      else if (how === 'chatgpt key') check(`${engine}: a ChatGPT key refused after a press of Claude's Connect closed its form is said, and does not move the page (CONTROL: with the form open it is brought into view)`, got.control === 1 && got.told === 1 && got.still && got.said === 'That key was refused.' && !got.open && got.moves > 0, say);
      else if (/later$/.test(how)) check(`${engine}: ${how} than Claude's Connect: that form opens, and Claude's late download question is a line, seen beside it or once it closes`, got.unseen && String(got.between) === 'false,true,true' && got.beside === !got.owed && got.seen && got.form && got.expanded === 'true' && !got.question && /needs a download/.test(got.said), say);
      else if (/sign-in/.test(how)) check(`${engine}: ${how} after its form was closed: nothing moves, nothing is left running`, /Starting/.test(got.starting) && got.still && got.said === '' && got.session === null && got.cancels === (how === 'chatgpt sign-in started' ? 1 : 0) && got.moves === 0, say);
      else if (how === 'gemini then meta') check(`${engine}: Gemini's Connect, then Meta's before the first answers: only Meta's form opens`, got.meta && !got.gemini && got.expanded === 'false', say);
      else if (how === 'chatgpt under way, a download first') check(`${engine}: ${how}: the press opens the download question and leaves the sign-in alone, and it ends in "ChatGPT is connected"`, String(got.before) === 'true,s1' && got.question && String(got.during) === 'true,s1' && /ChatGPT is connected/.test(got.said) && got.after[0] === false && got.cancels === 0, say);
      else if (how === 'chatgpt under way' || how === 'chatgpt starting') check(`${engine}: ${how}, then a press of Claude's Connect: the code step is in view, the sign-in is left alone, and it ends in "ChatGPT is connected"`, String(got.before) === (how === 'chatgpt starting' ? 'true,' : 'true,s1') && got.code && String(got.during) === 'true,s1' && /ChatGPT is connected/.test(got.said) && got.after[0] === false && got.cancels === 0, say);
      else if (how === 'other line') check(`${engine}: another provider's line changing meanwhile is not this form being done: Claude's failure is still shown once it closes`, got.owed && got.moves === 1, say);
      else if (how === 'meta asked') check(`${engine}: meta asked before a press of Claude's Connect: its form does not open by itself afterwards (CONTROL: without that press it opens)`, got.control && !got.open && got.moves > 0, say);
      else check(`${engine}: ${how} before a press of Claude's Connect: its form does not open by itself afterwards`, (how === 'chatgpt asked' || got.confirm) && !got.open && got.moves > 0 && got.expanded !== 'true', say);
    }
    // 8d. The other form closes because its key was accepted: the page stays with "Grok is connected", and Claude's failure is shown on
    //     the next visit. And an OpenAI form, which stays open when the step is left, holds it on every visit until it closes.
    for (const how of ['accepted', 'openai']) {
      await back.goto('file://' + PAGE);
      const got = await back.evaluate(async ([failed, kind]) => {
        const frames = async () => { for (let i = 0; i < 10; i++) await new Promise((r) => requestAnimationFrame(r)); };
        const ok = (j) => ({ ok: true, json: async () => j }), row = { provider: 'xai', connection: { state: 'connected' } };
        window.fetch = async (u) => {
          if (/\/apikey$/.test(String(u))) return ok({ account: row });
          if (/^\/api\/accounts/.test(String(u))) return ok({ accounts: [row] });
          if (/^\/api\/connect$/.test(String(u))) return ok(failed);
          throw new Error('no board');
        };
        const real = frConnRevealCode; let moves = 0; frConnRevealCode = () => { moves += 1; real(); };
        const body = document.querySelector('#firstrun .fr-body');
        const sees = (x) => { const b = body.getBoundingClientRect(), r = x.getBoundingClientRect(); return r.height > 0 && r.top >= b.top - 1 && r.bottom <= b.bottom + 1; };
        FR_INTERRUPTION_SEEN = null; frOpen(); frGo(1); frGo(5); await frames(); moves = 0;
        if (kind === 'accepted') frKeyedChoose('xai', 'key'); else { document.getElementById('fr-openai-flow').hidden = false; }
        await frames(); FR_CONN_LAST = null; frHoldOpenForm(() => frPaintConnect(failed)); await frames();
        const out = { held: moves };
        if (kind === 'accepted') {
          document.getElementById('fr-grok-key').value = 'a-whole-key'; document.getElementById('fr-grok-go').click();
          const line = document.getElementById('fr-grok-msg');
          for (let i = 0; i < 100 && !line.classList.contains('fr-connbox'); i++) await frames();
          await frames(); out.said = /is connected/.test(line.textContent); out.seen = sees(line); out.closed = moves;
        }
        frGo(1); await frames(); frGo(5); await frames(); await frames(); out.back = moves;
        if (kind === 'openai') { out.open = !document.getElementById('fr-openai-flow').hidden; frCollapseProviders(); await frames(); out.closed = moves; }
        return out;
      }, [FAILED, how]);
      if (how === 'accepted') check(`${engine}: a key accepted while a failure is held back: its line stays in view, and the failure is shown on the next visit`, got.held === 0 && got.said && got.seen && got.closed === 0 && got.back === 1, JSON.stringify(got));
      else check(`${engine}: an OpenAI form left open holds the failure back on the next visit too, until it closes`, got.held === 0 && got.open && got.back === 0 && got.closed === 1, JSON.stringify(got));
    }
    for (const where of ['code', 'code, no guard', 'other form']) {
      await back.goto('file://' + PAGE);
      const got = await back.evaluate(async ([link, spot]) => {
        const frames = async () => { for (let i = 0; i < 6; i++) await new Promise((r) => requestAnimationFrame(r)); };
        let refuse; const late = new Promise((r) => { refuse = r; });
        window.fetch = async (u) => {
          if (/\/apikey$/.test(String(u))) { await late; return { ok: false, json: async () => ({ error: 'That key was refused. Check it and try again.' }) }; }
          throw new Error('no board');
        };
        frOpen(); frGo(1); frGo(5); frPaintConnect(link); await frames();
        frKeyedChoose('xai', 'key'); await frames();
        document.getElementById('fr-grok-key').value = 'a-whole-key'; document.getElementById('fr-grok-go').click(); await frames();
        if (spot === 'other form') frKeyedConnect('google').catch(() => {});
        await frames(); if (spot === 'other form') { frCollapseProviders('google'); frKeyedChoose('google', 'key'); await frames(); }
        const el = document.getElementById(spot === 'other form' ? 'fr-gemini-key' : 'fr-conn-code');
        el.focus(); el.value = 'half'; await frames();
        // Where the two cannot both be on screen: Claude's field at the bottom edge.
        const body = document.querySelector('#firstrun .fr-body'), edge = () => body.getBoundingClientRect().bottom - el.getBoundingClientRect().bottom;
        if (spot !== 'other form') { body.style.maxHeight = '260px'; await frames(); body.scrollTop -= edge() - 1; await frames(); }
        if (spot === 'code, no guard') el.blur();
        const from = body.scrollTop, msg = document.getElementById('fr-grok-msg'); refuse(); await frames(); await frames();
        return { from, to: body.scrollTop, said: /refused/.test(msg.textContent), shown: msg.getBoundingClientRect().height > 0 };
      }, [LINK, where]);
      if (where === 'code') check(`${engine}: a key refused late does not take the page off Claude's code field`, got.said && got.shown && got.from === got.to, JSON.stringify(got));
      else if (where === 'other form') check(`${engine}: a key refused late does not take the page off another provider's form`, got.from === got.to, JSON.stringify(got));
      else check(`${engine}: CONTROL: with the cursor nowhere, that late answer does move the page`, got.said && got.from !== got.to, JSON.stringify(got));
    }
    await ctx10.close();

    await browser.close();
  }

  const failed = results.filter((r) => !r.pass);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

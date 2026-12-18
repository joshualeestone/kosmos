// Browser-check-surface: teamLiveHtml paintTeamLive TLV_OPEN pj-live pj-live-sw tlv-lane
'use strict';
/**
 * kosmos#11191: a team's project shows its work live. HERMETIC (file://): a project in the shape the board sends is
 * painted by the shipped code, and the drawn lanes are read back. Controls: a hand-made project has no switch, and no
 * open task is missing or shown to the wrong one.
 *
 *   NODE_PATH=~/work/pw-runtime/node_modules node docs/browser-checks/render-teamlive-11191.js
 */
const path = require('node:path');
const pw = require('playwright');
const PAGE = 'file://' + path.join(path.resolve(__dirname, '..', '..'), 'web', 'index.html');
const fail = [];
let passed = 0;
function chk(ok, label, extra) {
  console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (!ok && extra ? '  ' + extra : ''));
  if (ok) passed += 1; else fail.push(label);
}

(async () => {
  let ran = 0;
  for (const eng of (process.env.ENGINES || 'chromium,webkit').split(',')) {
    const browser = await pw[eng].launch();
    for (const [w, h] of [[1280, 900], [390, 844]]) {
      const t = `[${eng} ${w}]`;
      const page = await browser.newPage({ viewport: { width: w, height: h } });
      const errs = [];
      page.on('pageerror', (e) => errs.push(e.message));
      await page.addInitScript(() => {
        window.setInterval = () => 0;
        window.fetch = async () => new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });   // no board behind a file page
      });
      await page.goto(PAGE);
      const r = await page.evaluate(() => {
        frClose();   // the page's own way: it also lets the rest of the page take focus again
        document.documentElement.setAttribute('data-layout', 'tabs');
        const who = (n, o) => ({ sessionName: n, name: n, role: 'Writer', present: true, running: true, isNamedOurs: true, tied: true, state: 'idle',
          hasAvatar: false, avatarVer: 0, context: {}, profile: {}, ...o });
        const ask = who('lead', { state: 'needs_you', stateReportedBy: 'agent', because: 'May I <b>post</b> these?', needsYouHere: 'question' });
        const people = [ask, who('busy', { state: 'working' }), who('free')];
        const task = (n, holder, o) => ({ number: n, sentence: 'Job ' + n, parts: [{ who: holder, closedAt: null }],
          progress: { assigned: holder ? 1 : 0, total: 1, closed: false }, ...o });
        const at = '2026-12-15T10:00:00.000Z';
        const tasks = [task(1, 'busy'), task(2, 'busy', { onHold: true }), task(3, 'busy', { onHold: true, onHoldForPerson: true }),
          task(4, 'busy', { builtAt: at }), task(5, 'busy', { builtAt: at, builtWaitingOn: 'review' }), task(6, null), task(7, 'gone'),
          task(8, 'busy', { progress: { assigned: 1, total: 1, closed: true } }),
          task(10, 'busy', { builtAt: at, onHold: true }), task(11, null, { repeat: { every: 'week' } }),
          task(12, 'busy', { parts: [{ who: 'busy', closedAt: null }, { who: 'free', closedAt: null }] })];
        const proj = (id, team) => ({ id, name: id, parent: null, summary: {}, agents: people, description: '', unread: 0, team, tasks });
        LAST = people;
        PROJECTS = [proj('team', { key: 'month-end-close', label: 'Month-End Close Team', look: null }), proj('hand', null)];
        showTab('projects');
        const sw = document.getElementById('pj-live-sw');
        const box = document.getElementById('pj-live');
        const room = document.getElementById('pj-room');
        const press = (v) => sw.querySelector('[data-live="' + v + '"]').click();
        const shown = (el) => getComputedStyle(el).display !== 'none' && el.parentElement.getClientRects().length > 0;
        const nums = (el) => [...el.querySelectorAll('[data-live-task]')].map((b) => Number(b.dataset.liveTask));
        const read = () => [...box.children].map((el) => ({ who: el.dataset.liveAgent || (el.classList.contains('tlv-you') ? 'YOU' : el.innerText.startsWith('On a schedule') ? 'TIMED' : 'LOOSE'),
          tasks: nums(el), text: el.innerText }));
        const now = () => ({ sw: shown(sw), live: shown(box), room: shown(room) });
        const out = {};
        openProject('hand'); out.hand = now();
        openProject('team'); out.first = now();
        press(1);
        out.lanes = read();
        out.on = { ...now(), composer: shown(document.querySelector('.pjmid > .composer')), search: shown(document.querySelector('.pjmid .pjconvsearch')) };
        // The narrow read-aloud row shows the search with a stronger rule; Work still hides it, and the archive button.
        document.documentElement.classList.add('has-speak', 'conv-on');
        out.speak = { search: shown(document.querySelector('.pjmid .pjconvsearch')), archive: [...document.querySelectorAll('.pjmid .pjmidhead > .dlab')].some((el) => getComputedStyle(el).display !== 'none') };
        document.documentElement.classList.remove('has-speak', 'conv-on');
        out.pressed = [...sw.children].map((b) => b.getAttribute('aria-pressed'));
        out.markup = box.querySelectorAll('.tlv-you b b').length;
        out.sideways = document.documentElement.scrollWidth - innerWidth;
        out.small = [...box.querySelectorAll('button')].filter((b) => b.getBoundingClientRect().height < 44).length;

        // The next read of the board: the busy agent finished its first task and went idle.
        box.querySelector('[data-live-task="2"]').focus();
        tasks[0].progress.closed = true;
        people[1].state = 'idle';
        paintOneProject();
        out.after = read().find((x) => x.who === 'busy');
        out.focus = document.activeElement && document.activeElement.dataset.liveTask;

        // The board's own card disagrees with the project's newer reading: the lane says what the Members row says.
        const keepAsked = [PJ_ASKED_AT, LAST_ASKED_AT];
        LAST = people.map((x) => ({ ...x, state: 'working' })); LAST_ASKED_AT = 1; PJ_ASKED_AT = 1 + ONE_STATE_STALE_MS * 4;
        paintOneProject();
        out.old = read().find((x) => x.who === 'busy').text;
        [PJ_ASKED_AT, LAST_ASKED_AT] = keepAsked; LAST = people;

        // An agent this computer cannot see, a window Kosmos cannot tie to its agent, and one that is quiet on this project.
        const keepPeople = people.slice();
        people.push(who('away', { present: false, running: false, state: 'working' }), who('untied', { isNamedOurs: false, state: 'working' }),
          who('quiet', { state: 'needs_you', needsYouQuiet: true, needsYouHere: null }));
        LAST = people.filter((x) => x.sessionName !== 'away');
        paintOneProject();
        out.odd = read();
        out.red = box.querySelectorAll('[data-live-agent="quiet"] .haz').length;
        people.length = 0; people.push(...keepPeople); LAST = people;

        // A paused project asks for no answers: the task held for the person is only on hold.
        PROJECTS[0].paused = true; paintOneProject();
        out.paused = read();
        PROJECTS[0].paused = false;

        // Messages that arrive while the work shows are not read, and Messages says so.
        const asked = [];
        const realFetch = window.fetch;
        window.fetch = async (u, o) => { asked.push(String(u)); return realFetch(u, o); };
        PROJECTS[0].unread = 2; paintOneProject(); pjMarkSeen('team');
        out.unread = { label: sw.children[0].textContent, seen: asked.filter((u) => /\/seen$/.test(u)).length, left: PROJECTS[0].unread };
        press(0);
        out.read = { label: sw.children[0].textContent, seen: asked.filter((u) => /\/seen$/.test(u)).length, left: PROJECTS[0].unread };

        // The reader's place in the messages survives a look at the work, even when the hidden room is written again.
        const rows = (n) => Array.from({ length: n }, (_, i) => '<p style="height:40px;margin:0">post ' + i + '</p>').join('');
        room.style.cssText = 'height:300px;max-height:300px;overflow-y:auto;display:block';
        const trip = (top, n) => { room.innerHTML = rows(60); room.scrollTop = top; const from = room.scrollTop; press(1); room.innerHTML = rows(n); room.scrollTop = 0; press(0);
          return { from, to: room.scrollTop, floor: room.scrollHeight - room.clientHeight - room.scrollTop }; };
        out.place = trip(700, 62); out.floor = trip(1e6, 62);
        room.style.cssText = ''; room.innerHTML = '';
        press(1);

        openProject('hand'); out.handAfter = now();
        openProject('team'); press(1); document.getElementById('pj-back').click();   // left on Work, out to the list
        const seenBefore = asked.filter((u) => /\/seen$/.test(u)).length;
        openProject('team'); out.back = { ...now(), seen: asked.filter((u) => /\/seen$/.test(u)).length - seenBefore };   // no press: a project opened again starts on its messages, read

        // Nothing to do and nothing waiting says so.
        ask.needsYouHere = null; ask.state = 'idle';
        PROJECTS[0].tasks = [];
        press(1);
        out.quiet = read();

        PROJECTS[0].tasks = [task(9, 'free')];
        paintOneProject();
        box.querySelector('[data-live-task="9"]').click();
        out.opened = { view: shown(document.getElementById('pj-task-view')), title: document.getElementById('tk-title').textContent };
        return out;
      });
      const j = JSON.stringify;
      const lane = (n) => r.lanes.find((x) => x.who === n) || { tasks: [], text: '' };
      const you = lane('YOU');
      const busy = lane('busy');
      chk(!r.hand.sw && !r.hand.live && r.hand.room, `${t} a hand-made project has no switch`, j(r.hand));
      chk(r.first.sw && !r.first.live && r.first.room, `${t} a team's project has the switch and opens on its messages`, j(r.first));
      chk(r.on.live && !r.on.room && !r.on.composer && !r.on.search, `${t} Work takes the place of the messages, their box and their search`, j(r.on));
      chk(j(r.pressed) === '["false","true"]', `${t} the switch says which is showing`, j(r.pressed));
      chk(j(r.lanes.map((x) => x.who)) === '["YOU","lead","busy","free","TIMED","LOOSE"]', `${t} what waits on you, then each agent, then what runs on a schedule, then what nobody here has`, j(r.lanes.map((x) => x.who)));
      chk(j(you.tasks) === '[3,4]', `${t} yours: the task held for you and the one built for you to check`, j(you));
      chk(/lead is asking/.test(you.text) && /May I <b>post<\/b> these\?/.test(you.text) && r.markup === 0, `${t} an agent's question is in its own words, as plain text`, you.text);
      chk(j(busy.tasks) === '[1,2,5,10,12]' && /Working/.test(busy.text), `${t} a busy agent: its state and its open tasks here`, j(busy));
      chk(/Task 5 · built, waiting on a review/.test(busy.text) && /Task 2 · on hold/.test(busy.text) && /Task 10 · on hold/.test(busy.text), `${t} a task on hold, or waiting on a review, says so and is not called yours`, busy.text);
      chk(/No open task here/.test(lane('lead').text), `${t} an agent with nothing open says so`, lane('lead').text);
      chk(j(lane('free').tasks) === '[12]' && /Task 12 · with busy/.test(lane('free').text) && /Task 12 · with free/.test(busy.text), `${t} a task two agents share is with each, and says who else has it`, lane('free').text);
      chk(j(lane('TIMED').tasks) === '[11]', `${t} a repeating task with nobody on it is on a schedule`, j(lane('TIMED')));
      chk(/Idle/.test(r.old) && !/Working/.test(r.old), `${t} an old board reading is not shown as what the agent is doing now`, r.old);
      const odd = (n) => (r.odd.find((x) => x.who === n) || { text: '' }).text;
      chk(/cannot see this agent/.test(odd('away')) && /Not linked to Kosmos/.test(odd('untied')) && !/Working/.test(odd('away') + odd('untied')) && odd('quiet') && !/Needs you/.test(odd('quiet')) && r.red === 0,
        `${t} an agent Kosmos cannot see or place is not called working, and a quiet one is not red`, j([odd('away'), odd('untied'), odd('quiet'), r.red]));
      const pz = (n) => (r.paused.find((x) => x.who === n) || { tasks: [], text: '' });
      chk(j(pz('YOU').tasks) === '[4]' && /Task 3 · on hold/.test(pz('busy').text), `${t} in a paused project a held task does not wait on you`, j(r.paused));
      chk(r.unread.label === 'Messages (2 new)' && r.unread.seen === 0 && r.unread.left === 2, `${t} messages that arrive while the work shows stay unread`, j(r.unread));
      chk(r.read.label === 'Messages' && r.read.seen === 1 && r.read.left === 0, `${t} going back to Messages reads them`, j(r.read));
      chk(r.place.from === 700 && r.place.to === 700 && r.floor.floor <= 1, `${t} the reader's place in the messages is kept`, j([r.place, r.floor]));
      chk(j(lane('LOOSE').tasks) === '[6,7]', `${t} tasks with nobody, or with someone not on the project, are still shown`, j(lane('LOOSE')));
      const all = r.lanes.flatMap((x) => x.tasks).sort((a, b) => a - b);   // 12 twice: two agents share it
      chk(j(all) === '[1,2,3,4,5,6,7,10,11,12,12]', `${t} every open task is with whoever has it, and a finished one in none`, j(all));
      chk(r.sideways <= 0 && r.small === 0, `${t} nothing runs off the side, and every button is 44px tall`, j([r.sideways, r.small]));
      chk(j(r.after.tasks) === '[2,5,10,12]' && /Idle/.test(r.after.text) && !/Working/.test(r.after.text), `${t} it follows the board: a finished task leaves and the state changes`, j(r.after));
      chk(r.focus === '2', `${t} the keyboard stays where it was through that change`, String(r.focus));
      chk(!r.handAfter.sw && !r.handAfter.live && r.handAfter.room, `${t} a hand-made project opened after it shows its messages`, j(r.handAfter));
      chk(!r.back.live && r.back.room && r.back.seen >= 1, `${t} a team project left on Work opens again on its messages, and they are marked read`, j(r.back));
      chk(!r.speak.search && !r.speak.archive, `${t} with read-aloud on, Work hides the messages' search and archive too`, j(r.speak));
      chk(/Nothing is waiting on you here/.test(r.quiet[0].text) && !r.quiet.some((x) => x.who === 'LOOSE'), `${t} nothing waiting says so, with no empty extra row`, j(r.quiet));
      chk(r.opened.view && /Job 9/.test(r.opened.title), `${t} pressing a task opens that task`, j(r.opened));
      chk(!errs.length, `${t} no page errors`, errs.join(' | '));
      ran += 1;
      await page.close();
    }
    await browser.close();
  }
  if (!ran) fail.push('nothing ran');
  console.log(fail.length ? `\n${fail.length} FAILED` : `\nall ${passed} checks passed`);
  process.exit(fail.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

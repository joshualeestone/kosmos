// Browser-check-surface: teamStepScratchLayout teamPickLabel cstep-team-title team-orgchart-opt mk-team-blurb mk-label cstep-market cstep-marketteam mk-list mk-wf-only mk-add mk-back marketRead openMarketplace openMarketTeam paintMarketplace marketIcon MARKET_ON chooseCreatePath create-path-back MARKET_PLUS plusLead mk-team-wf mk-team-msg gs-why gs-later tc-model-who tc-model-lab
'use strict';
/**
 * kosmos#10403 slice B: New Agent > Create a Team of Agents opens the team marketplace while `kosmos marketplace on`.
 *
 * HERMETIC (file://, fetch stubbed, as render-teamsort-5021). The real page, opened the person's way (openCreate, then
 * the Team card). On chromium and webkit:
 *   - switch OFF, and a switch that cannot be read: the Team card opens the Team step exactly as before;
 *   - switch ON: the marketplace, a from-scratch tile first, a Featured row, then one section per heading, every team
 *     once in its section, the "Workflow included" tag on exactly the teams that have a workflow;
 *   - the filter shows only those teams and drops the Featured row;
 *   - an icon or colour name the page has no art for draws the plain square, with no colour class;
 *   - a tile opens the team's detail (members, the workflow's promise); Add hands a workflow team to
 *     guidedSetupOpen(key, onBack) and any other team to openTeamCreate(key); All teams goes back;
 *   - from scratch opens the Team step, whose Back returns to the marketplace; the team step's Back returns to where
 *     Add or Create was pressed; the marketplace's Back returns to the choice on the Team card;
 *   - markup in a team's label, blurb or heading shows as text (catalogue text is untrusted);
 *   - a workflow team on a page without guided setup still adds through the team step;
 *   - a team that comes with Kosmos+ (#10414) says so on its tile; without Kosmos+, Add calls plusLead() and never
 *     guided setup, or, on a page without plusLead, shows the detail's reason and starts nothing; with it (CONTROL),
 *     Add is guided setup; the page's own plusLead opens Settings at Kosmos+; a team whose workflow this board cannot
 *     read still says why without Kosmos+, and with it adds through the team step;
 *   - at phone width nothing is wider than the screen.
 * Controls: the stub's teams all reach the screen (count), and the OFF arm proves the card still reaches the Team step.
 *
 *   NODE_PATH=~/work/pw-runtime/node_modules HEADED=0 node docs/browser-checks/render-marketplace-10403.js
 */
const path = require('node:path');
const { chromium, webkit } = require('playwright');

const PAGE = 'file://' + path.join(path.resolve(__dirname, '..', '..'), 'web', 'index.html');
const fail = [];
function chk(ok, label, extra) {
  console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (extra ? '  ' + extra : ''));
  if (!ok) fail.push(label);
}

const WF = (featured) => ({ promise: 'Keeps your books up to date every week.', featured, questions: 3 });
const TEAMS = [
  { key: 'sales', label: 'Sales Team', kind: 'business', group: 'Marketing and sales', blurb: 'Sells.', count: 4, look: { icon: 'megaphone', colour: 'orange' } },
  { key: 'books', label: 'Bookkeeping Team', kind: 'business', group: 'Money', blurb: 'Keeps the books.', count: 3, look: { icon: 'coins', colour: 'green' }, workflow: WF(true) },
  { key: 'mkt', label: 'Marketing Team', kind: 'business', group: 'Marketing and sales', blurb: 'Markets.', count: 5, look: { icon: 'megaphone', colour: 'orange' }, workflow: WF(false), plus: true },   // #10414: comes with Kosmos+
  { key: 'odd', label: 'Odd Team', kind: 'business', group: 'Strange', blurb: 'Unknown art.', count: 2, look: { icon: 'zzzz', colour: 'nope' } },
  { key: 'home', label: 'Household Team', kind: 'personal', group: 'Home and family', blurb: 'Runs the house.', count: 3 },
  // Catalogue text is untrusted: markup in a label, a blurb or a heading must show as text.
  { key: 'html', label: '<img src=x onerror="window.__xss=1">Tag Team', kind: 'personal', group: '<b>Bold</b> heading', blurb: '<script>window.__xss=2</script>', count: 1, workflow: WF(false) },
];
const DETAIL = {
  books: { team: { key: 'books', label: 'Bookkeeping Team', purpose: 'Your bookkeeping, done.', workflow: { promise: 'Keeps your books up to date every week.', setup: [{ key: 'a' }, { key: 'b' }, { key: 'c', asked: 'later' }] } },
    members: [{ title: 'Bookkeeping Lead' }, { title: 'Accounts Clerk' }, { title: 'Payroll Clerk' }] },
  sales: { team: { key: 'sales', label: 'Sales Team', purpose: 'Sells for you.', workflow: null }, members: [{ title: 'Sales Lead' }] },
  mkt: { team: { key: 'mkt', label: 'Marketing Team', purpose: 'Markets.', workflow: { promise: 'Posts every week.', setup: [{ key: 'a' }] } }, members: [{ title: 'Marketing Lead' }] },
};

/* kosmos#10432: a catalogue module, listed by the board only when the list is asked with ?modules=1. Only the arms that
   pass { modules: true } get it, so every other arm reads the same list as before. */
const MODULES = [
  { key: 'csv-cleaner', label: 'CSV Cleaner', kind: 'module', group: 'Modules', blurb: 'Messy in, clean out.', count: 1, look: { icon: 'chart', colour: 'teal' }, workflow: WF(false), plus: true },
];
DETAIL['csv-cleaner'] = { team: { key: 'csv-cleaner', label: 'CSV Cleaner', purpose: 'Messy in, clean out.', module: true, lead: 'module',
  workflow: { promise: 'Drop in a messy export and get back a tidy copy.', setup: [{ key: 'a' }, { key: 'b' }, { key: 'c', asked: 'later' }] } },
members: [{ slot: 'module', title: 'Data Tidier', name: 'Matilda', role: 'ops', reportsTo: null }] };

async function run(engine, setting, viewport, opts) {
  const browser = await engine.launch({ headless: process.env.HEADED === '0' });
  try {
    const page = await browser.newPage({ viewport: viewport || { width: 1280, height: 900 } });
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    await page.addInitScript(([teams, detail, setting, mods, noTeams]) => {
      if (noTeams) window.__noTeams = true;
      const enc = (o, status) => new Response(JSON.stringify(o), { status: status || 200, headers: { 'content-type': 'application/json' } });
      window.setInterval = () => 0;
      window.__calls = [];
      window.fetch = async (url) => {
        const u = String(url);
        const now = window.__mkSetting || setting;   // an arm can move the switch between opens
        if (u.includes('/api/marketplace-setting')) {
          // 'off-slow' answers off after the Team step is already open; __settingDelay slows a later answer.
          const wait = window.__settingDelay != null ? window.__settingDelay : (setting === 'off-slow' ? 900 : 0);
          if (wait) await new Promise((r) => setTimeout(r, wait));
          return now === 'broken' ? enc({ error: 'x' }, 500) : enc({ on: now === 'on', ok: true });
        }
        const m = u.match(/\/api\/teams\/seeded\/([^?]+)/);
        if (m) {
          const k = decodeURIComponent(m[1]), d = detail[k];
          if (window.__holdDetail && k === 'csv-cleaner') await window.__holdDetail;   // kosmos#10432: an arm reads the step mid-load
          // #10414: an arm sets the Kosmos+ answer the detail carries for the Marketing Team.
          // __badWf: the Marketing Team's workflow block is one this board cannot read: null, as teamseed.detail() sends.
          const team = d && k === 'mkt' && window.__badWf ? { ...d.team, workflow: null } : d && d.team;
          // The server always sends plus for a team the lock covers (the Marketing Team here): have:true unless an arm says otherwise.
          const plus = k === 'mkt' ? { plus: window.__plusDetail || { required: true, have: true } } : {};
          return d ? enc({ ...d, team, ...plus }) : enc({ error: 'no such team' }, 404);
        }
        // one arm: no teams yet (kosmos#10432: the modules still come when asked, in the arms that carry them)
        if (u.includes('/api/teams/seeded') && window.__noTeams) return enc({ teams: mods && u.includes('modules=1') ? mods : [] });
        if (u.includes('/api/teams/seeded') && window.__holdTeams) await window.__holdTeams;   // an arm reads the screen mid-load
        if (u.includes('/api/teams/seeded')) {
          window.__listReads = (window.__listReads || 0) + 1;
          (window.__listUrls = window.__listUrls || []).push(u);
          // kosmos#10432: as the board does, modules only when asked, and only in the arms that carry them.
          return enc({ teams: mods && u.includes('modules=1') ? teams.concat(mods) : teams });
        }
        // The roles answer carries the own entry, so the Team step shows its org chart option by the page's own path.
        if (u.includes('/api/roles') && window.__rolesFail) return enc({ error: 'x' }, 500);   // one arm: roles fail
        if (u.includes('/api/roles')) {
          return enc({ roles: [{ key: 'pm', label: 'Project Manager', blurb: 'Runs the work.', group: 'Running the work' }],
            own: { key: 'own', label: 'Your own', blurb: 'Describe it yourself.' }, models: [], catalogue: { loaded: true } });
        }
        // Settings (the plusLead arm opens it) reads the history count; answer as an unreadable store, which the page handles.
        if (u.includes('/api/history')) return enc({ readable: false });
        return enc({});
      };
    }, [TEAMS, DETAIL, setting, opts && opts.modules ? MODULES : null, Boolean(opts && opts.noTeams)]);
    await page.goto(PAGE);
    await page.evaluate(async () => {
      const fr = document.getElementById('firstrun');
      if (fr) { fr.hidden = true; fr.style.display = 'none'; }
      for (const el of document.querySelectorAll('[inert]')) el.inert = false;
      // Recorded, then the page's own: the team step really opens, so its Back is pressed where a person presses it.
      const realTeamCreate = window.openTeamCreate;
      window.openTeamCreate = (key) => { window.__calls.push(['openTeamCreate', key]); return realTeamCreate(key); };
      openCreate();
      await new Promise((r) => setTimeout(r, 150));
    });
    await page.click('#cstep-kind [data-path="team"]');
    await page.waitForTimeout(300);
    return { page, browser, errs };
  } catch (e) { await browser.close(); throw e; }
}
const shown = (page, id) => page.evaluate((id) => !document.getElementById(id).hidden, id);
const screen = (page) => page.evaluate(() => {
  const sections = [...document.querySelectorAll('#mk-list .mk-section')].map((s) => ({
    head: (s.querySelector('h3') || {}).textContent || '',
    tiles: [...s.querySelectorAll('.mk-tile')].map((t) => ({ name: t.querySelector('.mk-name').textContent, tag: Boolean(t.querySelector('.mk-tag')), scratch: Boolean(t.dataset.scratch) })),
  }));
  return { sections };
});

(async () => {
  let ran = 0;
  for (const [name, engine] of [['chromium', chromium], ['webkit', webkit]]) {
    for (const setting of ['off', 'broken', 'off-slow']) {
      const { page, browser, errs } = await run(engine, setting);
      chk(await shown(page, 'cstep-team'), `${name}: switch ${setting}: the Team card opens the Team step as before`);
      chk(!(await shown(page, 'cstep-market')), `${name}: switch ${setting}: no marketplace`);
      chk((await page.textContent('#create-path-back')).trim() === '\u2190 Choose another kind', `${name}: switch ${setting}: the Team step's Back still says Choose another kind`);
      const lay = await page.evaluate(() => ({
        title: document.getElementById('cstep-team-title').textContent,
        label: document.querySelector('label[for="team-seeded"]').textContent,
        pickFirst: Boolean(document.getElementById('team-seeded-pick').compareDocumentPosition(document.getElementById('team-orgchart-opt')) & Node.DOCUMENT_POSITION_FOLLOWING),
      }));
      chk(lay.title === 'Create a Team of Agents' && lay.label === 'Pick a ready-made team' && lay.pickFirst, `${name}: switch ${setting}: the Team step is laid out as before`, JSON.stringify(lay));
      // The Team step as before: its menu, Create, the real team step and that step's Back. 'off-slow' picks after
      // the switch answer arrives, which must not cost the menu the list it is showing.
      await page.waitForTimeout(setting === 'off-slow' ? 1100 : 100);
      const picked = await page.evaluate(() => {
        const sel = document.getElementById('team-seeded'); sel.value = 'sales'; sel.dispatchEvent(new Event('change'));
        return { desc: document.getElementById('team-seeded-desc').textContent, go: !document.getElementById('team-seeded-go').disabled };
      });
      chk(picked.go && /Sells\./.test(picked.desc), `${name}: switch ${setting}: picking a team describes it and enables Create`, JSON.stringify(picked));
      await page.click('#team-seeded-go');
      await page.waitForTimeout(250);
      chk(await shown(page, 'cstep-teammake'), `${name}: switch ${setting}: Create opens the team step`);
      await page.click('#tc-back');
      await page.waitForTimeout(200);
      chk(await shown(page, 'cstep-team'), `${name}: switch ${setting}: the team step's Back returns to the Team step`);
      if (setting === 'off') {
        // The switch turned on while the Team step is open: the list it shows stays usable, the next open reads anew.
        await page.evaluate(() => { window.__mkSetting = 'on'; window.__settingDelay = 600; openCreate(); });
        await page.waitForTimeout(100);
        await page.click('#cstep-kind [data-path="team"]');
        await page.waitForTimeout(900);
        const late = await page.evaluate(() => {
          const sel = document.getElementById('team-seeded'); sel.value = 'sales'; sel.dispatchEvent(new Event('change'));
          return { desc: document.getElementById('team-seeded-desc').textContent, go: !document.getElementById('team-seeded-go').disabled };
        });
        chk(late.go && /Sells\./.test(late.desc), `${name}: a switch answer that arrives late leaves the Team step's list usable`, JSON.stringify(late));
      }
      chk(errs.length === 0, `${name}: switch ${setting}: no page errors`, errs.join(' | '));
      await browser.close();
    }

    const { page, browser, errs } = await run(engine, 'on');
    chk(await shown(page, 'cstep-market'), `${name}: switch on: the Team card opens the marketplace`);
    chk(!(await shown(page, 'cstep-team')), `${name}: switch on: not the Team step`);
    const s = await screen(page);
    const first = s.sections[0] || { tiles: [] };
    chk(first.head === '' && first.tiles.length === 1 && first.tiles[0].scratch, `${name}: the from-scratch tile comes first`, JSON.stringify(first));
    const feat = s.sections.find((x) => x.head === 'Featured');
    chk(feat && feat.tiles.map((t) => t.name).join() === 'Bookkeeping Team', `${name}: Featured holds the featured workflow team`, JSON.stringify(feat));
    const rest = s.sections.slice(feat ? 2 : 1);
    const all = rest.flatMap((x) => x.tiles.map((t) => t.name)).sort();
    chk(all.join() === TEAMS.map((t) => t.label).sort().join(), `${name}: control: every team once in its section`, all.join());
    chk(rest.map((x) => x.head).join('|') === 'Marketing and sales|Money|Strange|<b>Bold</b> heading|Home and family', `${name}: sections by heading, business first, A to Z`, rest.map((x) => x.head).join('|'));
    const tagged = rest.flatMap((x) => x.tiles.filter((t) => t.tag).map((t) => t.name)).sort().join();
    chk(tagged === '<img src=x onerror="window.__xss=1">Tag Team,Bookkeeping Team,Marketing Team', `${name}: the tag on exactly the workflow teams`, tagged);
    const xss = await page.evaluate(() => ({ ran: window.__xss || 0, tags: document.querySelectorAll('#mk-list img, #mk-list script, #mk-list b').length }));
    chk(xss.ran === 0 && xss.tags === 0, `${name}: markup in catalogue text shows as text, never as elements`, JSON.stringify(xss));
    const odd = await page.evaluate(() => { const i = document.querySelector('#mk-list .mk-tile[data-key="odd"] .mk-icon'); return { cls: i.className, d: i.querySelector('path').getAttribute('d') }; });
    chk(odd.cls === 'mk-icon' && odd.d === 'M5 5h14v14H5z', `${name}: unknown icon and colour names draw the plain square`, JSON.stringify(odd));
    const sales = await page.evaluate(() => document.querySelector('#mk-list .mk-tile[data-key="sales"] .mk-icon').className);
    chk(sales === 'mk-icon mk-c-orange', `${name}: a known colour name gets its colour`, sales);

    await page.check('#mk-wf-only');
    const f = await screen(page);
    const fNames = f.sections.slice(1).flatMap((x) => x.tiles.map((t) => t.name)).sort().join();
    chk(fNames === '<img src=x onerror="window.__xss=1">Tag Team,Bookkeeping Team,Marketing Team' && !f.sections.some((x) => x.head === 'Featured'), `${name}: the filter shows only workflow teams, no Featured row`, fNames);
    // Opened afresh from the Team card, the marketplace starts with every team shown again.
    await page.click('#create-path-back');
    await page.waitForTimeout(100);
    await page.click('#cstep-kind [data-path="team"]');
    await page.waitForTimeout(200);
    chk(!(await page.evaluate(() => document.getElementById('mk-wf-only').checked)) && (await page.$$('#mk-list .mk-tile[data-key="sales"]')).length > 0, `${name}: a fresh open clears the filter`);

    // The board lists workflow teams only while the switch is on, so the team list is read again when it moves.
    const reopen = async () => {
      await page.evaluate(() => { openCreate(); });
      await page.waitForTimeout(150);
      await page.click('#cstep-kind [data-path="team"]');
      await page.waitForTimeout(250);
    };
    const reads = () => page.evaluate(() => window.__listReads || 0);
    const r0 = await reads();
    await reopen();
    chk((await reads()) === r0 && (await shown(page, 'cstep-market')), `${name}: the same switch keeps the team list it read`, `${r0} -> ${await reads()}`);
    await page.evaluate(() => { window.__mkSetting = 'off'; });
    await reopen();
    const r1 = await reads();
    chk(r1 === r0 + 1 && (await shown(page, 'cstep-team')), `${name}: switched off, the Team step reads the list again`, `${r0} -> ${r1}`);
    await page.evaluate(() => { window.__mkSetting = 'on'; });
    await reopen();
    chk((await reads()) === r1 + 1 && (await shown(page, 'cstep-market')), `${name}: switched on again, the marketplace reads the list again`, `${r1} -> ${await reads()}`);

    await page.click('#mk-list .mk-section:not(:first-child) .mk-tile[data-key="books"]');
    await page.waitForTimeout(250);
    chk(await shown(page, 'cstep-marketteam'), `${name}: a tile opens its detail`);
    const det = await page.evaluate(() => ({ title: document.getElementById('mk-team-title').textContent, members: document.querySelectorAll('#mk-team-members li').length, wf: document.getElementById('mk-team-wf').hidden ? '' : document.getElementById('mk-team-wf').textContent }));
    chk(det.title === 'Bookkeeping Team' && det.members === 3 && /Keeps your books/.test(det.wf) && /3 questions set the team up/.test(det.wf), `${name}: detail shows members and the workflow`, JSON.stringify(det));
    const look = await page.evaluate(() => {
      const h = [...document.querySelectorAll('#mk-team-members *')].find((e) => e.textContent.trim() === 'Who is on it');
      const add = document.getElementById('mk-add'), go = document.getElementById('team-seeded-go');
      return { blurbHidden: document.getElementById('mk-team-blurb').hidden, purpose: document.getElementById('mk-team-purpose').textContent,
        label: h ? h.tagName + '.' + h.className : '', addBig: add.classList.contains('big'),
        sameSize: getComputedStyle(add).fontSize === getComputedStyle(go).fontSize && getComputedStyle(add).paddingTop === getComputedStyle(go).paddingTop };
    });
    chk(look.blurbHidden && look.purpose === 'Your bookkeeping, done.', `${name}: the team's description replaces its tile line, said once`, JSON.stringify(look));
    chk(look.label === 'H3.mk-label', `${name}: "Who is on it" is a section label`, JSON.stringify(look));
    chk(!look.addBig && look.sameSize, `${name}: Add this team is the same size as Create this team`, JSON.stringify(look));
    await page.evaluate(() => { window.guidedSetupOpen = (key, onBack) => { window.__calls.push(['guidedSetupOpen', key, typeof onBack]); window.__mkGsBack = onBack; }; });
    await page.click('#mk-add');
    chk(JSON.stringify(await page.evaluate(() => window.__calls)) === JSON.stringify([['guidedSetupOpen', 'books', 'function']]), `${name}: Add on a workflow team opens guided setup with a Back`, JSON.stringify(await page.evaluate(() => window.__calls)));
    // Guided setup's own Back (the closure Add hands it): back to this team's page, on the Team path. guidedSetupOpen opens
    // New Agent afresh, which clears the path, so the closure puts it back (review); the stub clears it the same way here.
    const gsBack = await page.evaluate(() => { CREATE_PATH = null; window.__mkGsBack(); return { path: CREATE_PATH, title: document.getElementById('mk-team-title').textContent }; });
    chk((await shown(page, 'cstep-marketteam')) && gsBack.path === 'team' && gsBack.title === 'Bookkeeping Team', `${name}: guided setup's Back returns to the team's page, on the Team path`, JSON.stringify(gsBack));
    await page.waitForTimeout(250);
    await page.click('#mk-back');
    await page.waitForTimeout(150);
    const focus = await page.evaluate(() => document.activeElement && document.activeElement.dataset.key);
    chk((await shown(page, 'cstep-market')) && focus === 'books', `${name}: All teams goes back, to the tile it came from`, String(focus));
    // The next team's page shows its tile line again: here a team whose detail does not answer, so the line is all.
    await page.click('#mk-list .mk-section:not(:first-child) .mk-tile[data-key="home"]');
    await page.waitForTimeout(250);
    const homeLine = await page.evaluate(() => { const b = document.getElementById('mk-team-blurb'); return { hidden: b.hidden, text: b.textContent }; });
    chk(!homeLine.hidden && homeLine.text === 'Runs the house.', `${name}: after a team with a description, the next team's tile line shows again`, JSON.stringify(homeLine));
    await page.click('#mk-back');
    await page.waitForTimeout(150);

    await page.evaluate(() => { window.__calls = []; });
    await page.click('#mk-list .mk-section:not(:first-child) .mk-tile[data-key="sales"]');
    await page.waitForTimeout(250);
    chk(await page.evaluate(() => document.getElementById('mk-team-wf').hidden), `${name}: no workflow box for a team without one`);
    await page.click('#mk-add');
    chk(JSON.stringify(await page.evaluate(() => window.__calls)) === JSON.stringify([['openTeamCreate', 'sales']]), `${name}: Add on any other team goes to the team step`, JSON.stringify(await page.evaluate(() => window.__calls)));

    // The team step's Back (#tc-back) returns to the team's detail when Add came from it.
    await page.waitForTimeout(250);
    chk(await shown(page, 'cstep-teammake'), `${name}: Add opened the real team step`);
    await page.click('#tc-back');
    await page.waitForTimeout(250);
    chk((await shown(page, 'cstep-marketteam')) && (await page.evaluate(() => document.getElementById('mk-team-title').textContent)) === 'Sales Team', `${name}: the team step's Back returns to the team's detail`);

    // A workflow team on a page without guided setup still adds, through the team step. guidedSetupOpen is declared on
    // the page since #10405, and a declared global cannot be deleted, so the arm sets it to undefined.
    await page.evaluate(() => { window.guidedSetupOpen = undefined; window.__calls = []; });
    await page.click('#mk-back');
    await page.waitForTimeout(150);
    await page.click('#mk-list .mk-section:not(:first-child) .mk-tile[data-key="mkt"]');
    await page.waitForTimeout(250);
    const one = await page.textContent('#mk-team-wf');
    chk(/1 question sets the team up/.test(one) && !/questions/.test(one), `${name}: one setup question is said in the singular`, one);
    chk(await page.evaluate(() => document.getElementById("mk-team-blurb").hidden), `${name}: a team whose description arrives hides its tile line (second team)`);
    await page.click('#mk-add');
    chk(JSON.stringify(await page.evaluate(() => window.__calls)) === JSON.stringify([['openTeamCreate', 'mkt']]), `${name}: a workflow team without guided setup goes to the team step`, JSON.stringify(await page.evaluate(() => window.__calls)));

    // #10414 (Mona, 03:41): a team that comes with Kosmos+. Its tile says so; without Kosmos+, Add leads to Kosmos+
    // (plusLead) before any setup question, or says why on a page without plusLead; with it, Add is guided setup as before.
    const plusTags = await page.evaluate(() => {
      const tagsOf = (k) => [...document.querySelectorAll('#mk-list .mk-section:not(:first-child) .mk-tile[data-key="' + k + '"] .mk-tag')].map((e) => e.textContent);
      return { mkt: tagsOf('mkt'), books: tagsOf('books') };
    });
    chk(plusTags.mkt.includes('Comes with Kosmos+') && !plusTags.books.includes('Comes with Kosmos+'), `${name}: a team that comes with Kosmos+ says so on its tile, and only that team`, JSON.stringify(plusTags));
    const openMkt = async () => {
      if (await shown(page, 'cstep-teammake')) { await page.click('#tc-back'); await page.waitForTimeout(200); }
      await page.click('#mk-back');
      await page.waitForTimeout(150);
      await page.click('#mk-list .mk-section:not(:first-child) .mk-tile[data-key="mkt"]');
      await page.waitForTimeout(250);
    };
    // Markup in the reason: the team's page must show it as text (escaped), so a lost esc() fails the first "says why" arm.
    const BECAUSE = 'Workflow teams come with <b>Kosmos+</b>.';
    // plusLead is the page's own declared function (delete cannot remove one): keep it, and guidedSetupOpen as these
    // arms found it, to put both back at the end.
    await page.evaluate(() => { window.__realPlusLead = window.plusLead; window.__gsBefore = window.guidedSetupOpen; });
    await page.evaluate((b) => { window.__plusDetail = { required: true, have: false, reason: 'not-plus', because: b }; window.__calls = [];
      window.guidedSetupOpen = (key) => { window.__calls.push(['guidedSetupOpen', key]); };
      window.plusLead = () => { window.__calls.push(['plusLead']); }; }, BECAUSE);
    await openMkt();
    chk((await page.textContent('#mk-team-wf')).includes(BECAUSE), `${name}: without Kosmos+, the team's page says why`, await page.textContent('#mk-team-wf'));
    await page.click('#mk-add');
    chk(JSON.stringify(await page.evaluate(() => window.__calls)) === JSON.stringify([['plusLead']]), `${name}: without Kosmos+, Add leads to Kosmos+, never into setup`, JSON.stringify(await page.evaluate(() => window.__calls)));
    await page.evaluate(() => { window.plusLead = undefined; window.__calls = []; });
    await page.click('#mk-add');
    const noLead = await page.evaluate(() => ({ calls: window.__calls, msg: document.getElementById('mk-team-msg').hidden ? '' : document.getElementById('mk-team-msg').textContent }));
    chk(noLead.calls.length === 0 && noLead.msg === BECAUSE, `${name}: without Kosmos+ on a page without plusLead, Add says why and starts nothing`, JSON.stringify(noLead));
    // CONTROL: with Kosmos+, the same team's Add is guided setup, so the arms above are the answer's doing.
    await page.evaluate(() => { window.__plusDetail = { required: true, have: true }; window.__calls = []; window.plusLead = () => { window.__calls.push(['plusLead']); }; });
    await openMkt();
    chk(!(await page.textContent('#mk-team-wf')).includes(BECAUSE), `${name}: with Kosmos+, the team's page does not say it is missing`);
    await page.click('#mk-add');
    chk(JSON.stringify(await page.evaluate(() => window.__calls)) === JSON.stringify([['guidedSetupOpen', 'mkt']]), `${name}: with Kosmos+, Add opens guided setup (control)`, JSON.stringify(await page.evaluate(() => window.__calls)));
    // A workflow block the board cannot read: the list then carries no workflow for the team (teamseed.list() leaves it
    // off, keeping plus: true) and the detail sends null. Without Kosmos+ the box says why, alone; with it the box stays
    // hidden and Add goes to the team step (control, and the detail is shown to have loaded).
    await page.evaluate((b) => { window.__plusDetail = { required: true, have: false, reason: 'not-plus', because: b };
      window.__badWf = true; const t = SEEDED_TEAMS.find((x) => x.key === 'mkt'); window.__mktWf = t.workflow; delete t.workflow; }, BECAUSE);
    await openMkt();
    const badWf = await page.evaluate(() => { const w = document.getElementById('mk-team-wf'); return { hidden: w.hidden, text: w.textContent }; });
    chk(!badWf.hidden && badWf.text === BECAUSE, `${name}: without Kosmos+, a team whose workflow this board cannot read still says why`, JSON.stringify(badWf));
    await page.evaluate(() => { window.__plusDetail = { required: true, have: true }; window.__calls = []; });
    await openMkt();
    const badWfPlus = await page.evaluate(() => ({ hidden: document.getElementById('mk-team-wf').hidden,
      purpose: document.getElementById('mk-team-purpose').textContent, addOn: !document.getElementById('mk-add').disabled }));
    chk(badWfPlus.hidden && badWfPlus.purpose === 'Markets.' && badWfPlus.addOn, `${name}: with Kosmos+ and an unreadable workflow, the detail loads and the box stays hidden (control)`, JSON.stringify(badWfPlus));
    await page.click('#mk-add');
    chk(JSON.stringify(await page.evaluate(() => window.__calls)) === JSON.stringify([['openTeamCreate', 'mkt']]), `${name}: with Kosmos+ and an unreadable workflow, Add goes to the team step`, JSON.stringify(await page.evaluate(() => window.__calls)));
    // The page's own plusLead (#10414): without Kosmos+, Add opens Settings at its Kosmos+ section, Join Kosmos+ shown.
    await page.evaluate((b) => { window.__badWf = false; SEEDED_TEAMS.find((x) => x.key === 'mkt').workflow = window.__mktWf;
      window.__plusDetail = { required: true, have: false, reason: 'not-plus', because: b }; window.plusLead = window.__realPlusLead; window.__calls = []; }, BECAUSE);
    await openMkt();
    const secBefore = await page.evaluate(() => (typeof SETTINGS_SEC === 'string' ? SETTINGS_SEC : null));
    chk(secBefore !== 'plus', `${name}: Settings is not already at Kosmos+ before Add (control for the arm below)`, String(secBefore));
    await page.click('#mk-add');
    await page.waitForTimeout(250);
    const realLead = await page.evaluate(() => { const j = document.getElementById('plus-site-link');
      return { sec: typeof SETTINGS_SEC === 'string' ? SETTINGS_SEC : null, join: Boolean(j && j.offsetParent), calls: window.__calls }; });
    chk(realLead.sec === 'plus' && realLead.join && realLead.calls.length === 0, `${name}: without Kosmos+, the page's own plusLead opens Settings at Kosmos+, Join shown, and no setup`, JSON.stringify(realLead));
    await page.evaluate(() => { delete window.__plusDetail; window.plusLead = window.__realPlusLead; window.guidedSetupOpen = window.__gsBefore; window.__calls = []; showTab('agents'); });
    await page.waitForTimeout(150);

    // Back on the marketplace itself: the three-way choice, on the Team card.
    await page.evaluate(() => { openCreate(); });
    await page.waitForTimeout(150);
    await page.click('#cstep-kind [data-path="team"]');
    await page.waitForTimeout(200);
    await page.click('#create-path-back');
    await page.waitForTimeout(100);
    const kindFocus = await page.evaluate(() => !document.getElementById('cstep-kind').hidden && document.activeElement && document.activeElement.dataset.path);
    chk(kindFocus === 'team', `${name}: the marketplace's Back returns to the choice, on the Team card`, String(kindFocus));

    await page.click('#cstep-kind [data-path="team"]');
    await page.waitForTimeout(200);
    await page.click('#mk-list .mk-scratch');
    chk(await shown(page, 'cstep-team'), `${name}: from scratch opens the Team step`);
    await page.click('#create-path-back');
    await page.waitForTimeout(150);
    chk(await shown(page, 'cstep-market'), `${name}: the Team step's Back returns to the marketplace`);
    // From scratch, a team picked on the Team step: the team step's Back returns to that Team step.
    await page.click('#mk-list .mk-scratch');
    await page.waitForTimeout(200);
    await page.evaluate(() => { window.__calls = []; const sel = document.getElementById('team-seeded'); sel.value = 'sales'; sel.dispatchEvent(new Event('change')); document.getElementById('team-seeded-go').click(); });
    chk(JSON.stringify(await page.evaluate(() => window.__calls)) === JSON.stringify([['openTeamCreate', 'sales']]), `${name}: from scratch, Create still opens the team step`, JSON.stringify(await page.evaluate(() => window.__calls)));
    await page.waitForTimeout(250);
    chk(await shown(page, 'cstep-teammake'), `${name}: from scratch, the real team step is on screen`);
    await page.click('#tc-back');
    await page.waitForTimeout(200);
    chk(await shown(page, 'cstep-team'), `${name}: the team step's Back returns to the Team step it came from`);
    await page.click('#create-path-back');
    await page.waitForTimeout(150);
    chk(await shown(page, 'cstep-market'), `${name}: and that Team step's Back still returns to the marketplace`);
    await page.click('#mk-list .mk-scratch');
    await page.waitForTimeout(200);
    chk((await page.textContent('#create-path-back')).trim() === '\u2190 All teams', `${name}: from scratch, the Team step's Back says All teams`, await page.textContent('#create-path-back'));
    const lay = await page.evaluate(() => ({
      title: document.getElementById('cstep-team-title').textContent,
      label: document.querySelector('label[for="team-seeded"]').textContent,
      chartShown: !document.getElementById('team-orgchart-opt').hidden,
      chartFirst: Boolean(document.getElementById('team-orgchart-opt').compareDocumentPosition(document.getElementById('team-seeded-pick')) & Node.DOCUMENT_POSITION_FOLLOWING),
    }));
    lay.chartLabel = await page.textContent('#team-orgchart-label');
    lay.hint = await page.textContent('#cstep-team-hint');
    chk(lay.hint === 'Upload an org chart of your own people, or pick a team from the list.', `${name}: CONTROL: from scratch with both offered, the line under the title names both`, lay.hint);
    chk(lay.chartShown && lay.chartLabel === 'Upload an org chart of your own people' && lay.title === 'Start from scratch' && lay.label === 'Or pick a team from a list' && lay.chartFirst, `${name}: from scratch, the step leads with the org chart and lists the teams second`, JSON.stringify(lay));
    // While roles load or fail the org chart is hidden: the picker then has no divider above it and no "Or".
    const noChart = await page.evaluate(() => {
      const opt = document.getElementById('team-orgchart-opt'); const was = opt.hidden;
      const read = () => ({ label: document.querySelector('label[for="team-seeded"]').textContent,
        border: getComputedStyle(document.getElementById('team-seeded-pick').parentElement).borderTopWidth });
      opt.hidden = true; teamPickLabel(); const hid = read();
      opt.hidden = false; teamPickLabel(); const shownR = read();
      opt.hidden = was; teamPickLabel(); return { hid, shown: shownR };
    });
    chk(noChart.hid.label === 'Pick a team from a list' && noChart.hid.border === '0px', `${name}: from scratch with the org chart hidden, the list has no "Or" and no divider above it`, JSON.stringify(noChart));
    chk(noChart.shown.label === 'Or pick a team from a list' && noChart.shown.border === '1px', `${name}: CONTROL: with the org chart shown above it, the list says "Or" under a divider`, JSON.stringify(noChart));
    // While the team list loads, its block under the org chart is empty: no divider and no gap there. The page's own
    // load is held open: no list yet, the request answered only after the screen is read.
    await page.click('#create-path-back');
    await page.waitForTimeout(150);
    await page.evaluate(() => { SEEDED_TEAMS = null; window.__holdTeams = new Promise((r) => { window.__releaseTeams = r; }); });
    await page.click('#mk-list .mk-scratch');
    await page.waitForTimeout(200);
    const loading = await page.evaluate(() => {
      const pick = document.getElementById('team-seeded-pick');
      const cs = getComputedStyle(pick.parentElement);
      return { pickHidden: pick.hidden, msgHidden: document.getElementById('team-seeded-msg').hidden,
        hint: document.getElementById('cstep-team-hint').textContent,
        chartShown: !document.getElementById('team-orgchart-opt').hidden, border: cs.borderTopWidth, pad: cs.paddingTop };
    });
    await page.evaluate(() => { window.__releaseTeams(); window.__holdTeams = null; });
    await page.waitForTimeout(250);
    const loadedHint = await page.textContent('#cstep-team-hint');
    chk(loading.pickHidden && loading.msgHidden && loading.chartShown, `${name}: CONTROL: mid-load the list's block is empty under a shown org chart`, JSON.stringify(loading));
    chk(loading.border === '0px' && loading.pad === '0px', `${name}: from scratch while the team list loads, no empty divider under the org chart`, JSON.stringify(loading));
    chk(loading.hint === 'Upload an org chart of your own people.', `${name}: from scratch while the list loads, the line under the title offers only the org chart`, JSON.stringify(loading));
    chk(loadedHint === 'Upload an org chart of your own people, or pick a team from the list.', `${name}: once the held list arrives, the line under the title offers it too`, loadedHint);
    // No teams yet: the list says coming soon, and the line under the title does not offer it.
    await page.click('#create-path-back');
    await page.waitForTimeout(150);
    await page.evaluate(() => { SEEDED_TEAMS = null; window.__noTeams = true; });
    await page.click('#mk-list .mk-scratch');
    await page.waitForTimeout(300);
    const none = await page.evaluate(() => ({ hint: document.getElementById('cstep-team-hint').textContent,
      msg: document.getElementById('team-seeded-msg').hidden ? '' : document.getElementById('team-seeded-msg').textContent,
      chartShown: !document.getElementById('team-orgchart-opt').hidden }));
    await page.evaluate(() => { window.__noTeams = false; SEEDED_TEAMS = null; });
    chk(none.chartShown && /coming soon/.test(none.msg) && none.hint === 'Upload an org chart of your own people.',
      `${name}: from scratch with no teams yet, the line under the title offers only the org chart`, JSON.stringify(none));
    // The roles really fail (the page's own loadRoles, asked again): from scratch the chart is gone, the list has no
    // "Or" and no divider, and the note above it says how to try again.
    await page.click('#create-path-back');
    await page.waitForTimeout(150);
    await page.evaluate(() => { ROLES = null; ROLES_FETCH = null; window.__rolesFail = true; });
    await page.click('#mk-list .mk-scratch');
    await page.waitForTimeout(400);
    const failed = await page.evaluate(() => ({
      chartShown: !document.getElementById('team-orgchart-opt').hidden,
      label: document.querySelector('label[for="team-seeded"]').textContent,
      border: getComputedStyle(document.getElementById('team-seeded-pick').parentElement).borderTopWidth,
      note: document.getElementById('team-orgchart-msg').hidden ? '' : document.getElementById('team-orgchart-msg').textContent,
      hint: document.getElementById('cstep-team-hint').textContent }));
    await page.evaluate(() => { window.__rolesFail = false; ROLES = null; ROLES_FETCH = null; });
    chk(!failed.chartShown && failed.label === 'Pick a team from a list' && failed.border === '0px' && /Go back and try again\./.test(failed.note),
      `${name}: from scratch when the roles fail, no org chart, no "Or", no divider, and the note says try again`, JSON.stringify(failed));
    chk(failed.hint === '', `${name}: from scratch with the roles failed, no line under the title repeating the list's label`, JSON.stringify(failed));
    await page.click('#create-path-back');
    await page.waitForTimeout(150);
    // A workflow team picked on that Team step goes through guided setup too, and its Back returns to the Team step.
    await page.click('#mk-list .mk-scratch');
    await page.waitForTimeout(200);
    await page.evaluate(() => {
      window.__calls = [];
      window.guidedSetupOpen = (key, onBack) => { window.__calls.push(['guidedSetupOpen', key]); window.__gsBack = onBack; };
      const sel = document.getElementById('team-seeded'); sel.value = 'books'; sel.dispatchEvent(new Event('change'));
      document.getElementById('team-seeded-go').click();
    });
    chk(JSON.stringify(await page.evaluate(() => window.__calls)) === JSON.stringify([['guidedSetupOpen', 'books']]), `${name}: from scratch, a workflow team goes through guided setup`, JSON.stringify(await page.evaluate(() => window.__calls)));
    await page.evaluate(() => { window.__gsBack(); window.guidedSetupOpen = undefined; });
    await page.waitForTimeout(200);
    chk(await shown(page, 'cstep-team'), `${name}: guided setup's Back returns to the Team step`);
    // The from-scratch layout moves the org chart up; reaching the Team step the plain way puts it back.
    await page.evaluate(() => { window.__mkSetting = 'off'; });
    await reopen();
    const back = await page.evaluate(() => ({
      title: document.getElementById('cstep-team-title').textContent,
      label: document.querySelector('label[for="team-seeded"]').textContent,
      pickFirst: Boolean(document.getElementById('team-seeded-pick').compareDocumentPosition(document.getElementById('team-orgchart-opt')) & Node.DOCUMENT_POSITION_FOLLOWING),
    }));
    chk(back.title === 'Create a Team of Agents' && back.label === 'Pick a ready-made team' && back.pickFirst, `${name}: after from scratch, the plain Team step is laid out as before`, JSON.stringify(back));
    await page.evaluate(() => { window.__mkSetting = 'on'; });
    await reopen();
    await page.click('#mk-list .mk-scratch');
    await page.waitForTimeout(200);
    await page.click('#create-path-back');
    await page.waitForTimeout(150);
    chk(await shown(page, 'cstep-market'), `${name}: and that Team step's Back returns to the marketplace`);
    chk(errs.length === 0, `${name}: no page errors`, errs.join(' | '));
    await browser.close();

    /* --- kosmos#10432: modules in the marketplace, under their own heading; the Team screen's menu stays teams only --- */
    {
      const md = await run(engine, 'on', null, { modules: true });
      const mp = md.page;
      await mp.waitForTimeout(200);
      const sc = await screen(mp);
      const heads = sc.sections.map((x) => x.head);
      const mod = sc.sections.find((x) => x.head === 'Modules');
      chk(Boolean(mod) && mod.tiles.length === 1 && mod.tiles[0].name === 'CSV Cleaner', `${name}: #10432 a Modules section lists CSV Cleaner`, JSON.stringify(heads));
      chk(heads.indexOf('Modules') === heads.indexOf('Featured') + 1, `${name}: #10432 Modules comes right after Featured`, JSON.stringify(heads));
      chk(sc.sections.filter((x) => x.head !== 'Modules').every((x) => x.tiles.every((t) => t.name !== 'CSV Cleaner')), `${name}: #10432 the module is in no team group`);
      const meta = await mp.evaluate(() => (document.querySelector('#mk-list .mk-modules .mk-tile .mk-meta') || {}).textContent || '');
      chk(/^1 agent/.test(meta) && /Comes with Kosmos\+/.test(meta), `${name}: #10432 its tile says 1 agent and Comes with Kosmos+`, JSON.stringify(meta));
      chk((await mp.evaluate(() => window.__listUrls || [])).some((u) => u.includes('modules=1')), `${name}: #10432 the marketplace asks the board for the modules`);
      await mp.click('#mk-list .mk-modules .mk-tile[data-key="csv-cleaner"]');
      await mp.waitForTimeout(300);
      const det = await mp.evaluate(() => ({ title: document.getElementById('mk-team-title').textContent, add: document.getElementById('mk-add').textContent,
        addOn: !document.getElementById('mk-add').disabled, members: document.getElementById('mk-team-members').textContent, wf: document.getElementById('mk-team-wf').textContent }));
      chk(det.title === 'CSV Cleaner' && det.addOn && /Data Tidier/.test(det.members), `${name}: #10432 its page opens, with its one agent`, JSON.stringify(det));
      chk(det.add === 'Add this agent', `${name}: #10432 Add says agent, not team`, det.add);
      chk(/3 questions set it up/.test(det.wf), `${name}: #10432 the setup line says it, not the team`, JSON.stringify(det.wf));
      await mp.evaluate(() => { window.__gsReal = window.guidedSetupOpen; window.guidedSetupOpen = (k) => { window.__calls.push(['guidedSetupOpen', k]); }; });
      await mp.click('#mk-add');
      await mp.waitForTimeout(150);
      chk((await mp.evaluate(() => JSON.stringify(window.__calls))).includes('["guidedSetupOpen","csv-cleaner"]'), `${name}: #10432 Add opens the module's guided setup`, await mp.evaluate(() => JSON.stringify(window.__calls)));
      /* Review 1: the module stays out of SEEDED_TEAMS, the cache the Team screen's menu is painted from (switching the
         marketplace off would make that screen read the list again, so the menu alone could not show a leak). */
      const caches = await mp.evaluate(() => ({ teamsHaveModule: (SEEDED_TEAMS || []).some((t) => t.kind === 'module' || t.key === 'csv-cleaner'),
        teams: (SEEDED_TEAMS || []).length, modules: (MARKET_MODULES || []).map((t) => t.key) }));
      chk(!caches.teamsHaveModule && caches.teams === 6 && JSON.stringify(caches.modules) === '["csv-cleaner"]', `${name}: #10432 the module is kept apart from the teams the Team screen's menu reads`, JSON.stringify(caches));
      /* The steps after Add speak of one agent: guided setup and the team step say so while they load, and the team
         step's one row does not "lead the team" (kosmos#10432's copy pass). */
      await mp.evaluate(() => { let r; window.__holdDetail = new Promise((res) => { r = res; }); window.__releaseDetail = r; });
      await mp.evaluate(() => { window.__gsOpen = window.__gsReal('csv-cleaner', () => {}); });
      await mp.waitForTimeout(100);
      const gsLoading = await mp.evaluate(() => document.getElementById('gs-title').textContent);
      await mp.evaluate(() => { window.__releaseDetail(); window.__holdDetail = null; });
      await mp.waitForTimeout(300);
      chk(gsLoading === 'Loading the agent\u2026', `${name}: #10432 guided setup says it is loading the agent`, JSON.stringify(gsLoading));
      /* kosmos#10715: the words beside the questions and the model speak of one agent for a module, and of the team for a
         team opened after it. */
      const words = () => mp.evaluate(() => ({ title: document.getElementById('gs-title').textContent, why: document.getElementById('gs-why').textContent,
        later: document.getElementById('gs-later').hidden ? '' : document.getElementById('gs-later').textContent }));
      const modWords = await words();
      chk(modWords.title === 'CSV Cleaner' && !/team|lead/i.test(modWords.why + modWords.later) && /the agent starts with what it needs/.test(modWords.why)
        && modWords.later === 'The agent will ask you one more question once it is working.', `${name}: #10715 a module's questions speak of one agent`, JSON.stringify(modWords));
      await mp.evaluate(() => { let r; window.__holdDetail = new Promise((res) => { r = res; }); window.__releaseDetail = r; openTeamCreate('csv-cleaner'); });
      await mp.waitForTimeout(100);
      const tcLoading = await mp.evaluate(() => document.getElementById('tc-title').textContent);
      await mp.evaluate(() => { window.__releaseDetail(); window.__holdDetail = null; });
      await mp.waitForTimeout(400);
      const tc = await mp.evaluate(() => ({ title: document.getElementById('tc-title').textContent, rows: document.querySelectorAll('#tc-list li').length,
        leads: document.querySelectorAll('#tc-list .tc-leads').length, go: document.getElementById('tc-go').textContent }));
      chk(tcLoading === 'Loading the agent\u2026', `${name}: #10432 the team step says it is loading the agent`, JSON.stringify(tcLoading));
      const model = () => mp.evaluate(() => document.getElementById('tc-model-lab').textContent);
      const modModel = await model();
      chk(modModel === 'Model (you can change this later)', `${name}: #10715 a module's Model line speaks of one agent`, JSON.stringify(modModel));
      chk(tc.title === 'CSV Cleaner' && tc.rows === 1 && tc.leads === 0 && tc.go === 'Create 1 agent', `${name}: #10432 its one row leads nobody, and Create says 1 agent`, JSON.stringify(tc));
      const plural = await mp.evaluate(() => {
        GS = { key: 'csv-cleaner', back: null, answers: {}, workflow: { setup: [{ key: 'a', ask: 'A?' }, { key: 'b', asked: 'later' }, { key: 'c', asked: 'later' }] } };
        gsPaint();
        return document.getElementById('gs-later').textContent;
      });
      chk(plural === 'The agent will ask you 2 more questions once it is working, one at a time.', `${name}: #10715 and says how many when there are more`, JSON.stringify(plural));
      await mp.evaluate(() => { window.__gsReal('books', () => {}); });
      await mp.waitForTimeout(300);
      const teamWords = await words();
      chk(teamWords.title === 'Bookkeeping Team' && teamWords.why === 'A few questions first, so the team starts with what it needs. Your answers are given to the team\'s lead.'
        && teamWords.later === 'The team\'s lead will ask you one more question once the team is working.', `${name}: #10715 a team opened after it speaks of the team and its lead`, JSON.stringify(teamWords));
      await mp.evaluate(() => { openTeamCreate('books'); });
      await mp.waitForTimeout(400);
      const teamModel = await model();
      chk(teamModel === 'Model (for every agent in the team; you can change each later)', `${name}: #10715 and its Model line speaks of every agent`, JSON.stringify(teamModel));
      chk(md.errs.length === 0, `${name}: #10432 no page errors`, md.errs.join(' | '));
      await md.browser.close();
    }

    /* --- kosmos#10432 review 1: modules but no teams: the modules show, and nothing says teams are coming soon --- */
    {
      const nt = await run(engine, 'on', null, { modules: true, noTeams: true });
      await nt.page.waitForTimeout(200);
      const st = await nt.page.evaluate(() => ({ msg: document.getElementById('mk-msg').hidden ? '' : document.getElementById('mk-msg').textContent,
        bar: !document.querySelector('#cstep-market .mk-bar').hidden, tiles: [...document.querySelectorAll('#mk-list .mk-modules .mk-tile')].map((t) => t.dataset.key) }));
      chk(st.msg === '' && st.bar && JSON.stringify(st.tiles) === '["csv-cleaner"]', `${name}: #10432 modules and no teams: the module shows, with its filter and no "coming soon"`, JSON.stringify(st));
      await nt.page.check('#mk-wf-only');
      await nt.page.waitForTimeout(100);
      const wf = await nt.page.evaluate(() => (document.getElementById('mk-msg').hidden ? '' : document.getElementById('mk-msg').textContent));
      chk(wf === '', `${name}: #10432 workflow-only with only a module: no "No team has a workflow" line`, JSON.stringify(wf));
      chk(nt.errs.length === 0, `${name}: #10432 no page errors (no teams)`, nt.errs.join(' | '));
      await nt.browser.close();
    }
    const ph = await run(engine, 'on', { width: 390, height: 844 });
    const wide = await ph.page.evaluate(() => [...document.querySelectorAll('#cstep-market *')].filter((e) => e.getBoundingClientRect().right > window.innerWidth + 1).length);
    chk(wide === 0, `${name}: phone width: nothing wider than the screen`, String(wide));
    await ph.browser.close();
    ran += 1;
  }
  chk(ran === 2, 'precondition: both engines ran', String(ran));
  console.log(fail.length ? `${fail.length} check(s) FAILED` : 'all checks passed');
  process.exit(fail.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });

// Browser-check-surface: mkt-row mkt-toggle mkt-msg marketSettingPaint teamStepScratchLayout teamPickLabel cstep-team-title mk-all team-orgchart-opt mk-team-blurb mk-label cstep-market cstep-marketteam cstep-market-title mk-team-title cstep-role-title cstep-team-title tc-title gs-title mk-list mk-msg mk-msg-act marketSay marketOrder marketDetailStats mkd-stats team-seeded-retry SEEDED_FAILED seededAnswer mk-wf-only mk-sub marketSubline mk-add mk-back marketRead createStart createBacks marketPlace marketSingleCats marketSingles marketRolePage marketOpenRole marketReadRoles mk-switch mk-side mkd-caution mkd-about openMarketplace openMarketTeam paintMarketplace marketIcon MARKET_ON chooseCreatePath create-path-back MARKET_PLUS plusLead mk-team-wf mk-team-msg gs-why gs-later tc-model-who tc-model-lab
'use strict';
/**
 * kosmos#10403 slice B, kosmos#11471: New Agent opens the marketplace, on unless `kosmos marketplace off` (on by default
 * since kosmos#11111).
 *
 * HERMETIC (file://, fetch stubbed, as render-teamsort-5021). The real page, opened the person's way (openCreate).
 * On chromium and webkit:
 *   - switch OFF, and one that was off and then cannot be read: the Team card opens the Team step exactly as before;
 *   - switch ON: the marketplace, a from-scratch tile first, a Featured row, then one section per heading, every team
 *     once in its section, the "Workflow included" tag on exactly the teams that have a workflow;
 *   - the filter shows only those teams and drops the Featured row;
 *   - an icon or colour name the page has no art for draws the plain square, with no colour class;
 *   - a tile opens the team's detail (members, the workflow's promise); Add hands a workflow team to
 *     guidedSetupOpen(key, onBack) and any other team to openTeamCreate(key); its Back names the list it goes to;
 *   - from scratch opens the Team step, whose Back returns to the marketplace; the team step's Back returns to where
 *     Add or Create was pressed; the marketplace's Back leaves New Agent;
 *   - markup in a team's label, blurb or heading shows as text (catalogue text is untrusted);
 *   - a workflow team on a page without guided setup still adds through the team step;
 *   - a team that comes with Kosmos+ (#10414) says so on its tile; without Kosmos+, Add calls plusLead() and never
 *     guided setup, or, on a page without plusLead, shows the detail's reason and starts nothing; with it (CONTROL),
 *     Add is guided setup; the page's own plusLead opens Settings at Kosmos+; a team whose workflow this board cannot
 *     read still says why without Kosmos+, and with it adds through the team step;
 *   - at phone width nothing is wider than the screen;
 *   - no picture shows the pale corners its file was cut with, at any size the store draws it (kosmos#11201);
 *   - Settings > Advanced has the switch (#11207): it draws what the board holds, a press saves it and New Agent then
 *     opens the marketplace, a refused save leaves it where it was and says so, an unread setting draws no switch.
 * Controls: the stub's teams all reach the screen (count), and the OFF arm proves the card still reaches the Team step.
 *
 *   NODE_PATH=~/work/pw-runtime/node_modules HEADED=0 node docs/browser-checks/render-marketplace-10403.js
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium, webkit } = require('playwright');

const ART = path.join(path.resolve(__dirname, '..', '..'), 'web', 'market-art');
const PAGE = 'file://' + path.join(path.resolve(__dirname, '..', '..'), 'web', 'index.html');
const fail = [];
function chk(ok, label, extra) {
  console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (extra ? '  ' + extra : ''));
  if (!ok) fail.push(label);
}

const WF = (featured) => ({ promise: 'Keeps your books up to date every week.', featured, questions: 3 });
const TEAMS = [
  { key: 'sales', label: 'Sales Team', kind: 'business', group: 'Marketing and sales', rank: 1, blurb: 'Sells.', count: 4, look: { icon: 'megaphone', colour: 'orange' } },
  { key: 'books', label: 'Bookkeeping Team', kind: 'business', group: 'Money', blurb: 'Keeps the books.', count: 3, look: { icon: 'coins', colour: 'green' }, workflow: WF(true) },
  { key: 'mkt', label: 'Marketing Team', kind: 'business', group: 'Marketing and sales', rank: 9, blurb: 'Markets.', count: 5, look: { icon: 'megaphone', colour: 'orange' }, workflow: WF(false), plus: true },   // #10414: comes with Kosmos+
  { key: 'odd', label: 'Odd Team', kind: 'business', group: 'Strange', blurb: 'Unknown art.', count: 2, look: { icon: 'zzzz', colour: 'nope' } },
  { key: 'home', label: 'Household Team', kind: 'personal', group: 'Home and family', blurb: 'Runs the house.', count: 3 },
  // Catalogue text is untrusted: markup in a label, a blurb or a heading must show as text.
  { key: 'html', label: '<img src=x onerror="window.__xss=1">Tag Team', kind: 'personal', group: '<b>Bold</b> heading', blurb: '<script>window.__xss=2</script>', count: 1, workflow: WF(false) },
];
const DETAIL = {
  // kosmos#11093: the swim lane is drawn from these focus lines and this order. Each line is here for one rule: a line that
  // only names a third party's approver or a sign-off name is not yours to sign; one that says "not" is still a step; one
  // that starts "Never" is a rule, not a step; a sentence naming you and a sign-off is a gold box.
  books: { team: { key: 'books', label: 'Bookkeeping Team', purpose: 'Your bookkeeping, done.', lead: 'lead', flowOrder: ['clerk', 'payroll', 'lead'],
    workflow: { promise: 'Keeps your books up to date every week.', setup: [
      { key: 'a', ask: 'Which accounting system do you use?', choices: ['QuickBooks Online', 'Xero', 'Other'] },
      { key: 'b', ask: 'How often should the team run?', choices: ['Weekly', 'Monthly'] }, { key: 'c', asked: 'later' }] } },
    members: [
      { slot: 'lead', title: 'Bookkeeping Lead', name: 'Roo', reportsTo: null, focus: ["Brings the month's books to the person. The person approves every change.", 'Never posts anything.'] },
      { slot: 'clerk', title: 'Accounts Clerk', name: 'Pixel', reportsTo: 'lead', focus: ['Matches each bank line to an entry, and notes the rest.',
        'Routes each matched bill to its approver as set at setup and keeps the approval trail.', 'Drafts each entry for the person to post.'] },
      { slot: 'payroll', title: 'Payroll Clerk', name: 'Fig', reportsTo: 'lead', focus: ['Checks each timesheet, but does not change one.', 'Signs each note with the setup sign-off name.'] },
    ] },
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

/* kosmos#11471: ready-made roles in four of the page's sections, and one in a section it does not know. */
const ROLES_11471 = [
  { key: 'books1', label: 'Bookkeeper', blurb: 'Keeps the books', group: 'Numbers', firstAction: 'Tell me your bank.' },
  { key: 'contracts', label: 'Contract Reader', blurb: 'Reads contracts', group: 'Contracts, hiring and suppliers', firstAction: 'Send me a contract.', caution: 'Not a lawyer.' },
  { key: 'sleep', label: 'Sleep Coach', blurb: 'Helps you sleep', group: 'Health and wellbeing', firstAction: 'How did you sleep?' },
  { key: 'newone', label: 'New One', blurb: 'From a newer catalogue', group: 'New section', firstAction: 'Hello.' },
];

async function run(engine, setting, viewport, opts) {
  const browser = await engine.launch({ headless: process.env.HEADED === '0' });
  try {
    const page = await browser.newPage({ viewport: viewport || { width: 1280, height: 900 }, ...(opts && opts.dark ? { colorScheme: 'dark', deviceScaleFactor: opts.dark } : {}) });
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    await page.addInitScript(([teams, detail, setting, mods, noTeams, moreRoles, settingDelay]) => {
      window.__moreRoles = moreRoles;
      if (noTeams) window.__noTeams = true;
      const enc = (o, status) => new Response(JSON.stringify(o), { status: status || 200, headers: { 'content-type': 'application/json' } });
      window.setInterval = () => 0;
      window.__calls = [];
      window.fetch = async (url, init) => {
        const u = String(url);
        // kosmos#11207: the Settings switch saves here; __putFail refuses it.
        if (u.includes('/api/marketplace-setting') && init && init.method === 'PUT') {
          if (window.__putFail) return enc({ error: 'we could not save that setting' }, 400);
          const want = JSON.parse(init.body).on;
          (window.__puts = window.__puts || []).push(want);
          window.__mkSetting = want ? 'on' : 'off';
          return enc({ on: want, ok: true });
        }
        const now = window.__mkSetting || setting;   // an arm can move the switch between opens
        if (u.includes('/api/marketplace-setting')) {
          // 'off-slow' answers off after the Team step is already open; __settingDelay slows a later answer.
          const wait = window.__settingDelay != null ? window.__settingDelay : (setting === 'off-slow' ? 900 : 0);
          if (wait) await new Promise((r) => setTimeout(r, wait));
          // 'off-broken': off when the page started, then not readable (kosmos#11111: never seen off, it would be on).
          return now === 'broken' ? enc({ error: 'x' }, 500) : enc({ on: now === 'on', ok: true });
        }
        const m = u.match(/\/api\/teams\/seeded\/([^?]+)/);
        if (m) {
          const k = decodeURIComponent(m[1]), d = detail[k];
          if (window.__holdDetail && k === 'csv-cleaner') await window.__holdDetail;   // kosmos#10432: an arm reads the step mid-load
          // #10414: an arm sets the Kosmos+ answer the detail carries for the Marketing Team.
          // __badWf: the Marketing Team's workflow block is one this board cannot read: null, as teamseed.detail() sends.
          const team = d && k === 'mkt' && window.__badWf ? { ...d.team, workflow: null }
            // __noOrder: the catalogue gives no order; __steps: the catalogue's person steps (either, or both)
            : (d && k === 'books' && (window.__noOrder || window.__steps)
              ? { ...d.team, ...(window.__noOrder ? { flowOrder: undefined } : {}), ...(window.__steps ? { personSteps: window.__steps } : {}) } : d && d.team);
          // __plain: no line names a sign-off; __named: the lead's line hands the sign-off to whoever the owner names.
          const members = d && k === 'books' && window.__mute ? d.members.map((m) => (m.slot === 'payroll' ? { ...m, focus: ['Never changes a timesheet.'] } : m))
            : d && k === 'books' && window.__plain ? d.members.map((m) => ({ ...m, focus: ['Does the work.'] }))
            : (d && k === 'books' && window.__named ? d.members.map((m) => (m.slot === 'lead'
              ? { ...m, focus: ["Brings the month's books to the person you name.", 'Gives the person, or the approver they named at setup, one clear list of what to approve.'] } : m)) : d && d.members);
          // The server always sends plus for a team the lock covers (the Marketing Team here): have:true unless an arm says otherwise.
          const plus = k === 'mkt' ? { plus: window.__plusDetail || { required: true, have: true } } : {};
          return d ? enc({ ...d, team, members, ...plus }) : enc({ error: 'no such team' }, 404);
        }
        // one arm: no teams yet (kosmos#10432: the modules still come when asked, in the arms that carry them)
        if (u.includes('/api/teams/seeded') && window.__noTeams) return enc({ teams: mods && u.includes('modules=1') ? mods : [] });
        // kosmos#11166: the board's own answer when it holds no catalogue and could not download one, or was refused one.
        if (/\/api\/teams\/seeded(\?|$)/.test(u) && window.__teamsFail) { window.__failReads = (window.__failReads || 0) + 1; return enc({ error: window.__teamsFail }, 503); }
        if (u.includes('/api/teams/seeded') && window.__holdTeams) await window.__holdTeams;   // an arm reads the screen mid-load
        if (u.includes('/api/teams/seeded')) {
          window.__listReads = (window.__listReads || 0) + 1;
          if (window.__rolesPart === 'gap') window.__rolesPart = false;   // kosmos#11471: as the board: this read downloads the catalogue, the roles read waits out ten minutes
          (window.__listUrls = window.__listUrls || []).push(u);
          // kosmos#10432: as the board does, modules only when asked, and only in the arms that carry them.
          return enc({ teams: mods && u.includes('modules=1') ? teams.concat(mods) : teams });
        }
        // The roles answer carries the own entry, so the Team step shows its org chart option by the page's own path.
        if (u.includes('/api/roles') && window.__rolesFail) return enc({ error: 'x' }, 500);   // one arm: roles fail
        if (u.includes('/api/roles')) {
          if (window.__holdRoles) await window.__holdRoles;   // kosmos#11471: an arm reads the store before the roles are in
          return enc({ roles: [{ key: 'pm', label: 'Project Manager', blurb: 'Runs the work.', group: 'Running the work' }].concat(window.__rolesPart ? [] : (window.__moreRoles || [])),
            own: { key: 'own', label: 'Your own', blurb: 'Describe it yourself.' }, models: [], catalogue: { loaded: !window.__rolesPart, refused: window.__rolesPart === 'refused' } });   // __rolesPart: only the built-in roles, the download not in (until 'gap': until the teams read downloads it)
        }
        // Settings (the plusLead arm opens it) reads the history count; answer as an unreadable store, which the page handles.
        if (u.includes('/api/history')) return enc({ readable: false });
        return enc({});
      };
      if (settingDelay) window.__settingDelay = settingDelay;   // kosmos#11111: the first answer arrives after the first list read
    }, [TEAMS, DETAIL, setting, opts && opts.modules ? MODULES : null, Boolean(opts && opts.noTeams), opts && opts.roles ? ROLES_11471 : null, (opts && opts.settingDelay) || 0]);
    // kosmos#11113: opts.tabCreate boots the page on /?tab=create, the deep link that does not go through openCreate.
    await page.goto(opts && opts.tabCreate ? PAGE + '?tab=create' : PAGE);
    if (setting === 'off-broken') { await page.waitForFunction(() => MARKET_SEEN === false); await page.evaluate(() => { window.__mkSetting = 'broken'; }); }
    await page.evaluate(async (tabCreate) => {
      const fr = document.getElementById('firstrun');
      if (fr) { fr.hidden = true; fr.style.display = 'none'; }
      for (const el of document.querySelectorAll('[inert]')) el.inert = false;
      // Recorded, then the page's own: the team step really opens, so its Back is pressed where a person presses it.
      const realTeamCreate = window.openTeamCreate;
      window.openTeamCreate = (key) => { window.__calls.push(['openTeamCreate', key]); return realTeamCreate(key); };
      if (!tabCreate) openCreate();
      await new Promise((r) => setTimeout(r, 150));
    }, Boolean(opts && opts.tabCreate));
    await toTeams(page);
    await page.waitForTimeout(300);
    return { page, browser, errs };
  } catch (e) { await browser.close(); throw e; }
}
/* kosmos#11471: where the marketplace is on, New Agent opens on it; where it is off, the Team card is pressed. */
async function toTeams(page) {
  await page.waitForFunction(() => document.getElementById('cstep-kind').hidden || !document.getElementById('cstep-kind').classList.contains('nak-wait'), null, { timeout: 5000 });
  if (await page.evaluate(() => document.getElementById('cstep-market').hidden)) await page.click('#cstep-kind [data-path="team"]');
}
/* kosmos#11471: the choice is blank until the setting is in, two seconds at most. Waited out first: a click retried every half second could land after the answer. */
const choiceShown = (page) => page.waitForFunction(() => !document.getElementById('cstep-kind').hidden && !document.getElementById('cstep-kind').classList.contains('nak-wait'), null, { timeout: 5000 });
const shown = (page, id) => page.evaluate((id) => !document.getElementById(id).hidden, id);
const screen = (page) => page.evaluate(() => {
  const sections = [...document.querySelectorAll('#mk-list .mk-section')].map((s) => ({
    head: (s.querySelector('h3') || {}).textContent || '',
    shelf: s.dataset.shelf || '',
    // kosmos#11093: a cover has no name under it on the week's carousel, so its name is its label (the full catalogue label).
    tiles: [...s.querySelectorAll('.mk-tile')].map((t) => ({ name: t.querySelector('.mk-name') ? t.querySelector('.mk-name').textContent : t.getAttribute('aria-label'), tag: Boolean(t.querySelector('.mk-tag')), scratch: Boolean(t.dataset.scratch) })),
  }));
  return { sections };
});

(async () => {
  let ran = 0;
  for (const [name, engine] of [['chromium', chromium], ['webkit', webkit]]) {
    for (const setting of ['off', 'off-broken', 'off-slow']) {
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
        await page.evaluate(() => { window.__mkSetting = 'on'; window.__settingDelay = 3500; openCreate(); });
        await choiceShown(page);
        await page.click('#cstep-kind [data-path="team"]');   // the choice shows after two seconds with no answer (kosmos#11471)
        await page.waitForFunction(() => MARKET_ON, null, { timeout: 5000 });
        await page.waitForTimeout(50);
        const late = await page.evaluate(() => {
          const sel = document.getElementById('team-seeded'); sel.value = 'sales'; sel.dispatchEvent(new Event('change'));
          return { desc: document.getElementById('team-seeded-desc').textContent, go: !document.getElementById('team-seeded-go').disabled };
        });
        chk(late.go && /Sells\./.test(late.desc), `${name}: a switch answer that arrives late leaves the Team step's list usable`, JSON.stringify(late));
      }
      chk(errs.length === 0, `${name}: switch ${setting}: no page errors`, errs.join(' | '));
      await browser.close();
    }

    // kosmos#11111: on is the default, so a setting that cannot be read on the very first open still opens the store.
    const unread = await run(engine, 'broken');
    chk(await shown(unread.page, 'cstep-market') && !(await shown(unread.page, 'cstep-kind')), `${name}: #11111 a first open whose setting cannot be read opens the marketplace`);
    await unread.browser.close();
    const { page, browser, errs } = await run(engine, 'on');
    chk(await shown(page, 'cstep-market'), `${name}: switch on: New Agent opens the marketplace itself, with no choice in front of it (#11471)`);
    chk(!(await shown(page, 'cstep-team')), `${name}: switch on: not the Team step`);
    const s = await screen(page);
    /* kosmos#11093: the store. Discover opens on the week's covers, led by the team the catalogue features; editorial
       shelves come next (the stub's teams are on none of them, except the Money top list); then one shelf per heading,
       business first, A to Z, every team once; then Build your own, the from-scratch row, last. */
    const NAME = (t) => t.label.replace(/\s+Team$/, '');
    const week = s.sections[0] || { tiles: [] };
    chk(week.shelf === 'week' && week.tiles.map((t) => t.name).join() === 'Bookkeeping Team', `${name}: the week's covers lead with the team the catalogue features`, JSON.stringify(week));
    const heads = s.sections.filter((x) => x.shelf.startsWith('g:'));
    const all = heads.flatMap((x) => x.tiles.map((t) => t.name)).sort();
    chk(all.join() === TEAMS.map(NAME).sort().join(), `${name}: control: every team once in its heading's shelf`, all.join());
    // kosmos#11102: the Money top list's title counts the rows it shows, so it never promises nine it does not have.
    const money = await page.evaluate(() => { const m = document.querySelector('#mk-list [data-shelf="money"]');
      return m ? { title: m.querySelector('h3').textContent, rows: m.querySelectorAll('.mk-row').length } : null; });
    chk(money && money.rows >= 1 && money.rows <= 9 && money.title === ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'][money.rows] + ' for Finance',
      `${name}: the Finance list's title is the number of rows it shows`, JSON.stringify(money));
    chk(heads.map((x) => x.head).join('|') === 'Marketing|Finance|Strange|<b>Bold</b> heading|Home', `${name}: shelves by heading in one word (#11471), business first`, heads.map((x) => x.head).join('|'));
    const last = s.sections[s.sections.length - 1] || { tiles: [] };
    chk(last.tiles.length === 1 && last.tiles[0].scratch && last.tiles[0].name === 'Start from scratch', `${name}: Build your own, from scratch, comes last`, JSON.stringify(last));
    chk(await page.evaluate(() => Boolean(document.querySelector('#mk-side [data-scratch]'))), `${name}: the sidebar offers Build my own too`);
    const side = await page.evaluate(() => [...document.querySelectorAll('#mk-side h4, #mk-side [data-side]')].map((e) => e.textContent).join('|'));
    chk(side === 'Discover|Business|Marketing|Finance|Strange|Personal|<b>Bold</b> heading|Home', `${name}: the sidebar heads business and personal headings apart`, side);
    // The workflow and Kosmos+ tags are on a heading's own list (its sidebar entry), on exactly the teams that have them.
    const listOf = async (side) => {
      await page.click(`#mk-side [data-side="${side}"]`);
      await page.waitForTimeout(100);
      return page.evaluate(() => [...document.querySelectorAll('#mk-list .mk-catlist .mk-tile')].map((t) => ({ key: t.dataset.key, tags: [...t.querySelectorAll('.mk-tag')].map((e) => e.textContent) })));
    };
    const lists = [];
    for (const g of ['Marketing and sales', 'Money', 'Strange', '<b>Bold</b> heading', 'Home and family']) lists.push(...(await listOf('g:' + g)));
    const tagged = lists.filter((t) => t.tags.includes('Workflow included')).map((t) => t.key).sort().join();
    chk(tagged === 'books,html,mkt', `${name}: the tag on exactly the workflow teams`, tagged);
    const plusOn = lists.filter((t) => t.tags.includes('Comes with Kosmos+')).map((t) => t.key).join();
    chk(plusOn === 'mkt', `${name}: a team that comes with Kosmos+ says so on its list, and only that team`, plusOn);
    await page.click('#mk-side [data-side="discover"]');
    await page.waitForTimeout(100);
    const xss = await page.evaluate(() => ({ ran: window.__xss || 0, tags: document.querySelectorAll('#mk-list img[src="x"], #mk-side img[src="x"], #mk-list script, #mk-side script').length
      + [...document.querySelectorAll('#mk-list b, #mk-side b')].filter((e) => e.textContent === 'Bold').length }));   // the page's own <b> (a cover's name) is fine
    chk(xss.ran === 0 && xss.tags === 0, `${name}: markup in catalogue text shows as text, never as elements`, JSON.stringify(xss));
    const odd = await page.evaluate(() => { const i = document.querySelector('#mk-list .mk-tile[data-key="odd"] .mk-icon'); return { cls: i.className, d: i.querySelector('path').getAttribute('d') }; });
    chk(odd.cls === 'mk-icon' && odd.d === 'M5 5h14v14H5z', `${name}: unknown icon and colour names draw the plain square`, JSON.stringify(odd));
    const sales = await page.evaluate(() => document.querySelector('#mk-list .mk-tile[data-key="sales"] .mk-icon').className);
    chk(sales === 'mk-icon mk-c-orange', `${name}: a known colour name gets its colour`, sales);

    // #11272: "See All" is text a person has to read: AA contrast (4.5) on the page's own ground, in both themes.
    for (const theme of ['light', 'dark']) {
      const all = await page.evaluate((t) => {
        const was = document.documentElement.getAttribute('data-theme');
        document.documentElement.setAttribute('data-theme', t);
        const rgb = (c) => (c.match(/[\d.]+/g) || []).map(Number);
        const lum = (c) => c.slice(0, 3).map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
        // These few teams fill no shelf past its limit, so the page's own shelf is drawn here with its See All.
        const shelf = document.createElement('div');
        shelf.innerHTML = marketShelf('x', 'X', '', '', true);   // eslint-disable-line no-undef
        document.getElementById('mk-list').append(shelf);
        const b = shelf.querySelector('.mk-all');
        let ground = null;
        for (let e = b; e && !ground; e = e.parentElement) { const c = rgb(getComputedStyle(e).backgroundColor); if (c.length === 3 || c[3] === 1) ground = c; }
        const ink = rgb(getComputedStyle(b).color);
        shelf.remove();
        const [hi, lo] = [lum(ink), lum(ground || [255, 255, 255])].sort((x, y) => y - x);
        if (was === null) document.documentElement.removeAttribute('data-theme'); else document.documentElement.setAttribute('data-theme', was);
        return { ratio: (hi + 0.05) / (lo + 0.05), ink, ground };
      }, theme);
      chk(all.ground && all.ratio >= 4.5, `${name}: See All is readable on the ${theme} page`, JSON.stringify(all));
    }

    // kosmos#11102: the line under Discover is true of what it shows: some teams planned, then (filter on) every one.
    const subAll = await page.evaluate(() => document.getElementById('mk-sub').textContent);
    chk(subAll === 'Ready-made teams and agents, some with their work already planned.', `${name}: Discover says some teams come with their work planned`, subAll);
    await page.check('#mk-wf-only');
    const subWf = await page.evaluate(() => document.getElementById('mk-sub').textContent);
    chk(subWf === 'Ready-made teams and agents, with their work already planned.', `${name}: with the workflow filter on, it says they all do`, subWf);
    const f = await screen(page);
    const fNames = f.sections.filter((x) => x.shelf.startsWith('g:')).flatMap((x) => x.tiles.map((t) => t.name)).sort().join();
    chk(fNames === '<img src=x onerror="window.__xss=1">Tag,Bookkeeping,Marketing', `${name}: the filter shows only workflow teams`, fNames);
    // Opened afresh, the marketplace starts with every team shown again.
    await page.evaluate(() => openCreate());
    await page.waitForTimeout(250);
    await toTeams(page);
    chk(!(await page.evaluate(() => document.getElementById('mk-wf-only').checked)) && (await page.$$('#mk-list .mk-tile[data-key="sales"]')).length > 0, `${name}: a fresh open clears the filter`);

    // The board lists workflow teams only while the switch is on, so the team list is read again when it moves.
    const reopen = async () => {
      await page.evaluate(() => { openCreate(); });
      await page.waitForTimeout(150);
      await toTeams(page);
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

    /* kosmos#11111 (Homer's Windows shots): the store's titles are focused by the page, and Chromium drew its notched
       ring round them. After a key (the state in which a browser draws a ring on a focus from code), both engines draw
       a 2px underline under the words and no ring (Mona's ruling: a box round the heading read as a text field):
       without the two rules these arms see the browser's own ring (auto), without the underline nothing. After a click:
       no ring. The click arms are regression guards only: neither engine here draws a
       ring after a click, with or without the :focus rule (measured), so they fail only if a later rule adds one. */
    const ringOf = (id, focus) => page.evaluate(([i, f]) => { const e = document.getElementById(i); if (f) e.focus(); const s = getComputedStyle(e); return { on: document.activeElement === e, style: s.outlineStyle, line: s.textDecorationLine, lw: s.textDecorationThickness, text: e.textContent.trim().length, width: e.getBoundingClientRect().width }; }, [id, focus]);
    // After a key: nothing focused, a real key pressed, then the page's own focus() call, as Enter on a tile does.
    const afterKey = async (id) => { await page.evaluate(() => document.activeElement && document.activeElement.blur()); await page.keyboard.press('Tab'); return ringOf(id, true); };
    // Mona's ruling on PR #11135: an underline under the words, no box round the heading.
    // It must have words to underline and a width on screen, or a computed underline draws nothing.
    const keyed = (r) => r.on && r.style === 'none' && r.line === 'underline' && r.lw === '2px' && r.text > 0 && r.width > 0;
    const clicked = (r) => r.on && r.style === 'none' && r.line === 'none';   // after a click: no ring and no underline
    await page.click('#cstep-market-title');
    const dclick = await ringOf('cstep-market-title', false);
    chk(clicked(dclick), `${name}: regression guard: the store's Discover title, focused after a click, draws no ring and no underline`, JSON.stringify(dclick));
    const dkey = await afterKey('cstep-market-title');
    chk(keyed(dkey), `${name}: the Discover title, focused after a key, is underlined, with no ring round it`, JSON.stringify(dkey));
    await page.click('#mk-list .mk-section:not(:first-child) .mk-tile[data-key="books"]');
    await page.waitForTimeout(250);
    chk(await shown(page, 'cstep-marketteam'), `${name}: a tile opens its detail`);
    // The tile was clicked, and the page moved the focus to the team's title: no ring.
    const tclick = await ringOf('mk-team-title', false);
    chk(clicked(tclick), `${name}: regression guard: a team page's title, focused after a click on its tile, draws no ring and no underline`, JSON.stringify(tclick));
    const tkey = await afterKey('mk-team-title');
    chk(keyed(tkey), `${name}: a team page's title, focused after a key, is underlined, with no ring round it`, JSON.stringify(tkey));
    const det = await page.evaluate(() => ({ title: document.getElementById('mk-team-title').textContent, members: document.querySelectorAll('#mk-team-members li').length, wf: document.getElementById('mk-team-wf').hidden ? '' : document.getElementById('mk-team-wf').textContent }));
    chk(det.title === 'Bookkeeping' && det.members === 3 && /Keeps your books/.test(det.wf) && /You answer 2 questions when you add it\. The team's lead asks one more once the team is working\./.test(det.wf), `${name}: detail shows members and the workflow`, JSON.stringify(det));
    const look = await page.evaluate(() => {
      const h = [...document.querySelectorAll('#mk-team-members *')].find((e) => e.textContent.trim() === 'Meet the 3 agents');
      const add = document.getElementById('mk-add'), go = document.getElementById('team-seeded-go');
      return { blurbHidden: document.getElementById('mk-team-blurb').hidden, purpose: document.getElementById('mk-team-purpose').textContent,
        label: h ? h.tagName + '.' + h.className : '', addBig: add.classList.contains('big'),
        sameSize: getComputedStyle(add).fontSize === getComputedStyle(go).fontSize && getComputedStyle(add).paddingTop === getComputedStyle(go).paddingTop };
    });
    // kosmos#11093: as a store page does, the one-line description stays under the name and the fuller one is under About.
    chk(!look.blurbHidden && look.purpose === 'Your bookkeeping, done.', `${name}: the team's one line under its name, its description under About`, JSON.stringify(look));
    chk(look.label === 'H3.mk-label', `${name}: "Meet the 3 agents" is a section label`, JSON.stringify(look));
    chk(!look.addBig && look.sameSize, `${name}: Add this team is the same size as Create this team`, JSON.stringify(look));
    // kosmos#11093: the swim lane. With the catalogue's order, each agent's first line in that order, plus any later line that
    // waits for you, and a gold box only under a sentence that names you and a sign-off.
    const lane = () => page.evaluate(() => {
      const box = document.querySelector('#mkd-flow .mkf-scroll');
      return { shown: !document.getElementById('mkd-flow').hidden,
        steps: [...document.querySelectorAll('#mkd-flow .mkf-grid .mkf-step.mkf-agent b')].map((b) => b.textContent),
        you: [...document.querySelectorAll('#mkd-flow .mkf-grid .mkf-step.mkf-you')].map((s) => s.textContent),
        phone: document.querySelectorAll('#mkd-flow .mkf-list .mkf-step.mkf-agent').length,
        arrows: box ? JSON.parse(box.dataset.arrows) : [], waits: document.getElementById('mkd-stats').textContent,
        youLane: (document.querySelector('#mkd-flow .mkf-youlane small') || {}).textContent || '', key: (document.querySelector('#mkd-flow .mkf-key') || {}).textContent || '',
        foot: (document.querySelector('#mkd-flow .mkf-foot') || {}).textContent || '',
        works: [...document.querySelectorAll('#mkd-works .mkd-chips span')].map((s) => s.textContent).join('|'),
        youCols: [...document.querySelectorAll('#mkd-flow .mkf-grid .mkf-step.mkf-you')].map((s) => s.style.gridColumn),
        phoneYou: document.querySelectorAll('#mkd-flow .mkf-list .mkf-step.mkf-you').length,
        phoneSteps: [...document.querySelectorAll('#mkd-flow .mkf-list .mkf-step.mkf-agent b')].map((b) => b.textContent) };
    });
    const ln = await lane();
    chk(ln.shown && JSON.stringify(ln.steps) === JSON.stringify(['1. Matches each bank line to an entry, and notes the rest', '2. Drafts each entry for you to post',
      '3. Checks each timesheet, but does not change one', "4. Brings the month's books to you\u2026"]) && ln.phone === 4,
      `${name}: the lane follows the catalogue's order, and a line saying "not" is still a step while one starting "Never" is not`, JSON.stringify(ln));
    chk(JSON.stringify(ln.you) === JSON.stringify(['You postwhat Pixel sends you', 'You approvewhat Roo sends you']) && /Waits for you2steps/.test(ln.waits),
      `${name}: gold boxes only where a sentence names you and a sign-off (not an approver set at setup, not a sign-off name), and the stat counts them`, JSON.stringify(ln));
    // Without an order: each agent's first two lines, the lead last, and each agent hands its last step to the lead's first.
    await page.evaluate(() => { window.__noOrder = true; openMarketTeam('books'); });
    await page.waitForTimeout(250);
    const lf = await lane();
    const hands = lf.arrows.filter((a) => a[2] === 'hand').map((a) => a[0] + '>' + a[1]);
    // Steps are numbered in reading order, left to right, so Fig's first step (column 1) is 2 and Pixel's second is 3, on a phone too.
    chk(lf.steps.length === 5 && lf.steps[1] === '3. Drafts each entry for you to post' && lf.steps[2] === '2. Checks each timesheet, but does not change one'
      && JSON.stringify(lf.phoneSteps) === JSON.stringify([...lf.steps].sort()) && /^5\. Brings the month's books/.test(lf.steps[4]) && hands.includes('s0-1>s2-0') && hands.includes('s1-1>s2-0')
      && JSON.stringify(lf.you) === JSON.stringify(['You postwhat Pixel sends you', 'You approvewhat Roo sends you']) && /Waits for you2steps/.test(lf.waits),
      `${name}: with no order from the catalogue, the lead comes last, each agent hands its work to the lead, and a later sign-off line is kept`, JSON.stringify(lf));
    chk(ln.works === 'QuickBooks Online|Xero', `${name}: Works with lists only the answers to a question about a system or tool`, ln.works);
    // No line names a sign-off: no lane for you, no "Waits for you", and no claim that nothing waits.
    await page.evaluate(() => { window.__noOrder = false; window.__plain = true; openMarketTeam('books'); });
    await page.waitForTimeout(250);
    const lp = await lane();
    chk(lp.shown && lp.you.length === 0 && !lp.youLane && !/Waits for you/.test(lp.key + lp.waits) && /WorkflowIncluded/.test(lp.waits) && !/sign|without you/i.test(lp.foot),
      `${name}: a lane that finds no sign-off draws no lane for you and claims nothing about one`, JSON.stringify(lp));
    // Handed to whoever the owner names: still gold, said as such, and never "you you name".
    await page.evaluate(() => { window.__plain = false; window.__named = true; openMarketTeam('books'); });
    await page.waitForTimeout(250);
    const lw = await lane();
    chk(lw.steps[3] === "4. Brings the month's books to whoever you name" && lw.steps[4] === '5. Gives you, or the approver they named at setup, one clear list of what to approve'
      && JSON.stringify(lw.you) === JSON.stringify(['You postwhat Pixel sends you', 'You approve, or whoever you namewhat Roo sends you']) && lw.youLane === 'post and approve'
      && /goes further without you\.$/.test(lw.foot), `${name}: a sign-off handed to whoever you name is a gold box, and only that box says so`, JSON.stringify(lw));
    // The catalogue's person steps, when present, are the only source of gold boxes: the lines' own sign-off words are not
    // read, an agent with two gets a second column, and "named" says whoever you name.
    await page.evaluate(() => { window.__named = false; window.__steps = [{ from: 'clerk', does: 'post', what: 'each drafted entry' },
      { from: 'clerk', does: 'file', what: "the month's tax return" }, { from: 'lead', does: 'approve', what: "the month's books", named: true }]; openMarketTeam('books'); });
    await page.waitForTimeout(250);
    const ls = await lane();
    chk(ls.steps.length === 3 && ls.steps[0] === '1. Matches each bank line to an entry, and notes the rest'
      && JSON.stringify(ls.you) === JSON.stringify(['You posteach drafted entry', "You filethe month's tax return", "You approve, or whoever you namethe month's books"])
      && new Set(ls.youCols).size === 3 && ls.phoneYou === 3 && ls.youLane === 'post, file and approve' && /goes further without you\.$/.test(ls.foot) && /Waits for you3steps/.test(ls.waits),
      `${name}: the catalogue's person steps are the gold boxes, each in its own column, and nothing else is`, JSON.stringify(ls));
    // Every box named: the lane and the footer say it once, and no box repeats it.
    await page.evaluate(() => { window.__steps = [{ from: 'clerk', does: 'post', what: 'each drafted entry', named: true }, { from: 'lead', does: 'approve', what: "the month's books", named: true }]; openMarketTeam('books'); });
    await page.waitForTimeout(250);
    const la = await lane();
    chk(JSON.stringify(la.you) === JSON.stringify(['You posteach drafted entry', "You approvethe month's books"]) && la.youLane === 'post and approve, or whoever you name'
      && /goes further without you, or whoever you name\.$/.test(la.foot), `${name}: when every box is named, the lane and the footer say so once`, JSON.stringify(la));
    await page.evaluate(() => { window.__steps = [{ from: 'payroll', does: 'sign', what: 'each timesheet' }]; window.__noOrder = true; openMarketTeam('books'); });
    await page.waitForTimeout(250);
    const lsn = await lane();
    chk(JSON.stringify(lsn.you) === JSON.stringify(['You signeach timesheet']) && lsn.youLane === 'sign' && /Waits for you1step/.test(lsn.waits),
      `${name}: with no order too, a person step hangs off its agent's last step`, JSON.stringify(lsn));
    // kosmos#11102: the lane's caption is the steps' own verbs, so it is escaped like every other catalogue word, and the
    // widest lane leaves room before its right edge.
    await page.evaluate(() => { window.__noOrder = false; window.__steps = [{ from: 'clerk', does: '<img src=x onerror="window.__pwned=1">', what: 'each entry' },
      { from: 'lead', does: 'approve', what: 'the books' }, { from: 'lead', does: 'post', what: 'the books' }, { from: 'lead', does: 'pay', what: 'the books' }]; openMarketTeam('books'); });
    await page.waitForTimeout(400);
    const lx = await page.evaluate(() => { const g = document.querySelector('#mkd-flow .mkf-grid'); const sm = document.querySelector('#mkd-flow .mkf-youlane small');
      const right = Math.max(...Array.from(g.querySelectorAll('.mkf-step')).map((e) => e.getBoundingClientRect().right));
      const gr = g.getBoundingClientRect().right;
      const bandGap = Math.max(...Array.from(g.querySelectorAll('.mkf-band')).map((e) => gr - e.getBoundingClientRect().right));
      return { cap: sm ? sm.textContent : '', img: !!(sm && sm.querySelector('img')), pwned: !!window.__pwned, room: gr - right, bandGap }; });
    chk(/^<img src=x/.test(lx.cap) && !lx.img && !lx.pwned, `${name}: the lane's caption is text, never markup`, JSON.stringify(lx));
    chk(lx.room >= 8, `${name}: the lane's last box leaves room before the lane's right edge`, JSON.stringify(lx));
    chk(lx.bandGap <= 1, `${name}: every lane's band runs to the lane's right edge, through that room`, JSON.stringify(lx));
    // "The person" is "you", with the verb that follows it in the form that follows "you".
    const said = await page.evaluate(() => ['Marks the binder as a draft until the person approves it.', 'Reads each posting the person saves, once the person says so.',
      'Notes where the person is and what the person has.', 'Brings it to the person, or the approver they named.', 'The person signs each one.', 'Files the personal budget.'].map((l) => marketFlowSplit(l).head));
    chk(JSON.stringify(said) === JSON.stringify(['Marks the binder as a draft until you approve it', 'Reads each posting you save, once you say so',
      'Notes where you are and what you have', 'Brings it to you, or the approver they named', 'You sign each one', 'Files the personal budget']), `${name}: "the person" reads as "you", verb and all`, JSON.stringify(said));
    // A person step whose agent has no step of its own is drawn by neither path, never under another agent's step.
    for (const noOrder of [false, true]) {
      await page.evaluate((o) => { window.__noOrder = o; window.__mute = true; window.__steps = [{ from: 'payroll', does: 'sign', what: 'each timesheet' }]; openMarketTeam('books'); }, noOrder);
      await page.waitForTimeout(250);
      const lm = await lane();
      chk(lm.shown && lm.you.length === 0 && !lm.youLane && !/Waits for you/.test(lm.waits), `${name}: ${noOrder ? 'with no order, ' : ''}a person step for an agent with no step of its own hangs off no one`, JSON.stringify(lm));
    }
    await page.evaluate(() => { window.__steps = null; window.__noOrder = false; window.__mute = false; });
    await page.evaluate(() => { openMarketTeam('books'); });
    await page.waitForTimeout(250);
    await page.evaluate(() => { window.guidedSetupOpen = (key, onBack) => { window.__calls.push(['guidedSetupOpen', key, typeof onBack]); window.__mkGsBack = onBack; }; });
    await page.click('#mk-add');
    chk(JSON.stringify(await page.evaluate(() => window.__calls)) === JSON.stringify([['guidedSetupOpen', 'books', 'function']]), `${name}: Add on a workflow team opens guided setup with a Back`, JSON.stringify(await page.evaluate(() => window.__calls)));
    // Guided setup's own Back (the closure Add hands it): back to this team's page, on the Team path. guidedSetupOpen opens
    // New Agent afresh, which clears the path, so the closure puts it back (review); the stub clears it the same way here.
    const gsBack = await page.evaluate(() => { CREATE_PATH = null; window.__mkGsBack(); return { path: CREATE_PATH, title: document.getElementById('mk-team-title').textContent }; });
    chk((await shown(page, 'cstep-marketteam')) && gsBack.path === 'team' && gsBack.title === 'Bookkeeping', `${name}: guided setup's Back returns to the team's page, on the Team path`, JSON.stringify(gsBack));
    await page.waitForTimeout(250);
    await page.click('#mk-back');
    await page.waitForTimeout(150);
    chk((await page.textContent('#mk-back')).trim() === '\u2190 Discover', `${name}: opened from Discover, the team page's Back says Discover`);
    const focus = await page.evaluate(() => { const a = document.activeElement; const s = a && a.closest('.mk-section'); return a ? a.dataset.key + (s && s === s.parentElement.firstElementChild ? ' (first shelf)' : '') : ''; });
    chk((await shown(page, 'cstep-market')) && focus === 'books', `${name}: Back goes back, to the tile it came from (not the same team on another shelf)`, String(focus));
    // Opened from a heading's list, Back names that heading (and returns to it).
    await page.evaluate(() => marketGo({ group: 'Money' }));
    await page.waitForTimeout(150);
    chk((await page.textContent('#create-path-back')).trim() === '\u2190 Discover', `${name}: inside a heading's list, the store's Back says Discover`, await page.textContent('#create-path-back'));
    await page.click('#mk-list .mk-tile[data-key="books"]');
    await page.waitForTimeout(250);
    chk((await page.textContent('#mk-back')).trim() === '\u2190 Finance', `${name}: opened from a heading's list, Back names the heading`, await page.textContent('#mk-back'));
    await page.click('#mk-back');
    await page.waitForTimeout(150);
    await page.click('#create-path-back');
    await page.waitForTimeout(150);
    const backs = () => page.evaluate(() => ({ view: MARKET_VIEW, shown: !document.getElementById('cstep-market').hidden,
      path: document.getElementById('create-path-back').hidden, all: document.getElementById('create-back').hidden }));
    const up = await backs();
    chk(up.view === null && up.shown && up.path && !up.all, `${name}: and it returns to Discover, whose one Back is All agents (#11471)`, JSON.stringify(up));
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
    chk((await shown(page, 'cstep-marketteam')) && (await page.evaluate(() => document.getElementById('mk-team-title').textContent)) === 'Sales', `${name}: the team step's Back returns to the team's detail`);

    // A workflow team on a page without guided setup still adds, through the team step. guidedSetupOpen is declared on
    // the page since #10405, and a declared global cannot be deleted, so the arm sets it to undefined.
    await page.evaluate(() => { window.guidedSetupOpen = undefined; window.__calls = []; });
    await page.click('#mk-back');
    await page.waitForTimeout(150);
    await page.click('#mk-list .mk-section:not(:first-child) .mk-tile[data-key="mkt"]');
    await page.waitForTimeout(250);
    const one = await page.textContent('#mk-team-wf');
    chk(/You answer 1 question when you add it\./.test(one) && !/questions/.test(one), `${name}: one setup question is said in the singular`, one);
    chk(await page.evaluate(() => !document.getElementById("mk-team-blurb").hidden && document.getElementById('mk-team-purpose').textContent === 'Markets.'), `${name}: a second team's page shows its own line and description`);
    await page.click('#mk-add');
    chk(JSON.stringify(await page.evaluate(() => window.__calls)) === JSON.stringify([['openTeamCreate', 'mkt']]), `${name}: a workflow team without guided setup goes to the team step`, JSON.stringify(await page.evaluate(() => window.__calls)));

    // #10414 (Mona, 03:41): a team that comes with Kosmos+. Its tile says so; without Kosmos+, Add leads to Kosmos+
    // (plusLead) before any setup question, or says why on a page without plusLead; with it, Add is guided setup as before.
    // #10414's tile tag is checked on the heading lists above (the store's rows carry no tags on Discover).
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

    // kosmos#11471: Back on the marketplace itself leaves New Agent.
    await page.evaluate(() => { openCreate(); });
    await page.waitForTimeout(250);
    await page.click('#create-back');
    await page.waitForTimeout(100);
    chk(await page.evaluate(() => document.getElementById('panel-create').hidden), `${name}: the marketplace's Back leaves New Agent`);
    await page.evaluate(() => { openCreate(); });
    await page.waitForTimeout(250);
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
    chk((await page.textContent('#create-path-back')).trim() === '\u2190 Discover', `${name}: from scratch, the Team step's Back says Discover`, await page.textContent('#create-path-back'));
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
    // kosmos#11111: every heading in New Agent the page focuses takes the same underline. The list is read from the
    // page (each h2 with tabindex -1 in New Agent), so a seventh one added without the focus rule fails here.
    const focusHeads = await page.evaluate(() => [...document.querySelectorAll('#panel-create h2[tabindex="-1"]')].map((e) => e.id).sort().join());
    chk(focusHeads === 'cstep-market-title,cstep-role-title,cstep-team-title,gs-title,mk-team-title,tc-title', `${name}: New Agent's focused headings are the six the focus rule names`, focusHeads);
    for (const [step, id] of [['role', 'cstep-role-title'], ['team', 'cstep-team-title'], ['teammake', 'tc-title'], ['guided', 'gs-title']]) {
      // Team setup and getting started are filled in by code when a team loads; give them their loaded words first.
      await page.evaluate(([s, i]) => { cstep(s); const e = document.getElementById(i); if (!e.textContent.trim()) e.textContent = 'Bookkeeping'; }, [step, id]);
      const r = await afterKey(id);
      chk(keyed(r), `${name}: the ${step} step's title, focused after a key, is underlined, with no ring round it`, JSON.stringify(r));
    }
    chk(errs.length === 0, `${name}: no page errors`, errs.join(' | '));
    await browser.close();

    /* --- kosmos#11471: the Teams | Single agents switch, the agents' categories, an agent's own page, and the ways out --- */
    {
      const sd = await run(engine, 'on', null, { modules: true, roles: true });
      const p = sd.page;
      const col = () => p.evaluate(() => ({ on: [...document.querySelectorAll('#mk-switch [aria-pressed="true"]')].map((b) => b.textContent).join(),
        cats: [...document.querySelectorAll('#mk-side h4, #mk-side [data-side]')].map((e) => e.textContent).join('|'),
        foot: [...document.querySelectorAll('#mk-side .mk-scratch')].map((e) => e.textContent).join('|'),
        title: document.getElementById('cstep-market-title').textContent, focus: (document.activeElement.dataset || {}).mode || document.activeElement.id }));
      const teams = await col();
      chk(teams.on === 'Teams' && teams.foot === 'Build my own team|Import existing agent', `${name}: #11471 New Agent opens on Teams, with Build my own team and Import under it`, JSON.stringify(teams));
      const row = await p.evaluate(() => [...document.querySelectorAll('#mk-list [data-shelf="modules"] .mk-tile')].map((t) => t.dataset.key));
      chk(row[0] === 'csv-cleaner' && row.includes('role:pm') && row.includes('role:contracts'), `${name}: #11471 Discover's Single agents row leads with the faces, and ready-made roles fill it`, row.join());
      await p.click('#mk-switch [data-mode="single"]');
      const single = await col();
      // "New section" is not in the page's table and must still be listed; an empty category is not.
      chk(single.on === 'Single agents' && single.cats === 'Discover|Business|Operations|Finance|Suppliers|Personal|Health|More|New section', `${name}: #11471 the switch lists the agents' categories, one word each, none empty, a new section last`, single.cats);
      chk(single.title === 'Discover' && single.foot === 'Build my own agent|Import existing agent' && single.focus === 'single', `${name}: #11471 Discover stays, the build button is for one agent, and the keyboard stays on the switch`, JSON.stringify(single));
      const open = async (side) => { await p.click('#mk-side [data-side="' + side + '"]'); await p.waitForTimeout(80);
        return p.evaluate(() => ({ title: document.getElementById('cstep-market-title').textContent, sub: document.getElementById('mk-sub').textContent, bar: document.querySelector('#cstep-market .mk-bar').hidden,
          keys: [...document.querySelectorAll('#mk-list .mk-tile')].map((t) => t.dataset.key).join(), msg: document.getElementById('mk-msg').textContent })); };
      const fin = await open('c:Finance');
      chk(fin.title === 'Finance' && fin.keys === 'csv-cleaner,role:books1' && fin.sub === '2 to choose from.' && fin.bar && !fin.msg, `${name}: #11471 a category lists its agents, with no workflow filter`, JSON.stringify(fin));
      // kosmos#11589: a role's menu line ends with a full stop beside the single agents' sentences, and a line that has one keeps one.
      const lines = await p.evaluate(() => [...document.querySelectorAll('#mk-list .mk-tile')].map((x) => { const d = x.querySelector('.mk-desc, i'); return d ? d.textContent : ''; }).join('|'));
      chk(lines === 'Messy in, clean out.|Keeps the books.', `${name}: #11589 a role's line under its name ends with a full stop, as a single agent's does`, lines);
      const fresh = await open('c:New section');
      chk(fresh.keys === 'role:newone', `${name}: #11471 an agent in a section this page does not know is listed`, JSON.stringify(fresh));
      // See All: every agent, by category.
      await p.click('#mk-side [data-side="discover"]'); await p.click('#mk-switch [data-mode="teams"]');
      await p.click('#mk-list [data-shelf="modules"] .mk-all'); await p.waitForTimeout(80);
      const every = await p.evaluate(() => ({ title: document.getElementById('cstep-market-title').textContent, heads: [...document.querySelectorAll('#mk-list h3')].map((h) => h.textContent).join('|') }));
      chk(every.title === 'Single agents' && every.heads === 'Operations|Finance|Suppliers|Health|New section' && (await col()).on === 'Single agents', `${name}: #11471 See All shows every single agent by category`, JSON.stringify(every));
      // An agent's page: what it does, how it starts, its limit before Add.
      const page1 = () => p.evaluate(() => { const v = (i) => { const e = document.getElementById(i); return e.hidden || !e.offsetParent ? null : e.textContent; };
        return { title: v('mk-team-title'), by: v('mkd-by'), blurb: v('mk-team-blurb'), limit: v('mkd-caution'), about: v('mkd-about'), start: v('mk-team-purpose'), add: v('mk-add'), on: !document.getElementById('mk-add').disabled,
          back: v('mk-back'), stats: v('mkd-stats'), wf: v('mk-team-wf'), msg: v('mk-team-msg') }; });
      await open('c:Suppliers');
      await p.click('#mk-list [data-key="role:contracts"]'); await p.waitForTimeout(80);
      const role = await page1();
      chk(role.title === 'Contract Reader' && role.blurb === 'Reads contracts.' && role.limit === 'Not a lawyer.' && role.about === 'How it starts' && role.start === 'Send me a contract.'
        && role.add === 'Add this agent' && role.on && role.back === '\u2190 Suppliers' && role.stats === null && role.wf === null && role.msg === null && /Single agent \u00b7 Suppliers$/.test(role.by),
      `${name}: #11471 an agent's page says what it does, how it starts and what it is not, and Back names its category`, JSON.stringify(role));
      // Add goes straight to its setup, as if picked on the role screen; an open's late roles answer does not undo it.
      await p.click('#mk-add'); await p.waitForTimeout(80);
      const set = () => p.evaluate(() => ({ name: !document.getElementById('cstep-name').hidden, meet: document.getElementById('create-meet').textContent, picked: PICKED, path: CREATE_PATH,
        back: document.getElementById('create-path-back').hidden ? null : document.getElementById('create-path-back').textContent, all: !document.getElementById('create-back').hidden }));
      const setup = await set();
      chk(setup.name && setup.meet === 'Set up your Contract Reader' && setup.picked === 'contracts' && setup.path === 'single' && setup.back === '\u2190 Contract Reader' && !setup.all, `${name}: #11471 Add this agent goes straight to its setup, with one way back`, JSON.stringify(setup));
      await p.click('#create-path-back'); await p.waitForTimeout(80);
      chk((await page1()).title === 'Contract Reader', `${name}: #11471 Back from setup returns to the agent's page`);
      await p.click('#mk-back'); await p.waitForTimeout(120);
      const backAt = await p.evaluate(() => ({ title: document.getElementById('cstep-market-title').textContent, focus: document.activeElement.dataset.key }));
      chk(backAt.title === 'Suppliers' && backAt.focus === 'role:contracts', `${name}: #11471 and Back again to its category, on the agent`, JSON.stringify(backAt));
      // A team opened after an agent shows a team's page again, with nothing left of the agent's.
      await p.evaluate(() => openMarketTeam('books')); await p.waitForTimeout(150);
      const team = await page1();
      chk(team.limit === null && team.about === 'About this team' && team.add === 'Add this team' && team.stats !== null, `${name}: #11471 a team's page after an agent's shows nothing left of it`, JSON.stringify(team));
      await p.click('#mk-back'); await p.waitForTimeout(120);
      // Build my own agent and Import: the screens that exist, and Back names the place it returns to.
      const role2 = () => p.evaluate(() => ({ role: !document.getElementById('cstep-role').hidden, imp: !document.getElementById('importpick').hidden, back: document.getElementById('create-path-back').textContent, all: !document.getElementById('create-back').hidden }));
      await p.click('#mk-side [data-scratch="single"]'); await p.waitForTimeout(120);
      const own = await role2();
      chk(own.role && !own.imp && own.back === '\u2190 Suppliers' && !own.all, `${name}: #11471 Build my own agent opens the role screen`, JSON.stringify(own));
      await p.click('#create-path-back'); await p.waitForTimeout(120);
      await p.click('#mk-side [data-import]'); await p.waitForTimeout(120);
      const imp = await role2();
      chk(imp.role && imp.imp && imp.back === '\u2190 Suppliers', `${name}: #11471 Import existing agent opens the import`, JSON.stringify(imp));
      await p.click('#create-path-back'); await p.waitForTimeout(120);
      chk((await col()).title === 'Suppliers', `${name}: #11471 and its Back returns to the store`);
      // Swarms: only where they are on, only on the Teams side.
      const swarm = await p.evaluate(() => { const was = SWARMS_ON, seen = () => Boolean(document.querySelector('#mk-side [data-swarm]')); const out = [seen()];
        SWARMS_ON = true; MARKET_SIDE = 'teams'; paintMarketplace(); out.push(seen()); MARKET_SIDE = 'single'; paintMarketplace(); out.push(seen()); SWARMS_ON = was; return out.join(); });
      chk(swarm === 'false,true,false', `${name}: #11471 Build a swarm shows only where swarms are on, on the Teams side`, swarm);
      // The choice of three is never seen on a later open, however slow the answer; a fresh open is on Teams and Discover.
      await p.evaluate(() => { window.__settingDelay = 500; openCreate(); });
      const wait = await p.evaluate(() => ({ seen: [...document.querySelectorAll('#cstep-kind > *')].some((e) => getComputedStyle(e).visibility === 'visible') }));
      await p.waitForTimeout(800);
      const again = await col();
      chk(!wait.seen && again.on === 'Teams' && again.title === 'Discover', `${name}: #11471 a later open never shows the choice of three, and starts on Teams`, JSON.stringify([wait, again]));
      // Where it was on last time, a slow or unread setting never brings the old choice back.
      await p.evaluate(() => { MARKET_SEEN = true; window.__settingDelay = 2600; openCreate(); });
      await p.waitForFunction(() => !document.getElementById('cstep-market').hidden, null, { timeout: 2500 }).catch(() => {});
      const slowOn = [await shown(p, 'cstep-market'), await shown(p, 'cstep-kind')].join(); await p.waitForTimeout(800);
      const slowThen = await shown(p, 'cstep-market');
      await p.evaluate(() => { window.__settingDelay = 0; window.__mkWas = window.__mkSetting; window.__mkSetting = 'broken'; openCreate(); }); await p.waitForTimeout(300);
      const unreadOn = [await shown(p, 'cstep-market'), await shown(p, 'cstep-kind')].join();
      await p.evaluate(() => { window.__mkSetting = window.__mkWas; });
      chk(slowOn === 'true,false' && slowThen && unreadOn === 'true,false', `${name}: #11471 with the marketplace on last time, a slow or unread setting still opens it, never the old choice`, [slowOn, slowThen, unreadOn].join(' '));
      await p.evaluate(() => { MARKET_SEEN = null; window.__settingDelay = 2600; openCreate(); });
      await p.waitForTimeout(2200);
      const late = await p.evaluate(() => getComputedStyle(document.getElementById('nak-title')).visibility);
      await p.waitForTimeout(700);
      chk(late === 'visible' && (await shown(p, 'cstep-kind')), `${name}: #11471 with no answer in two seconds the choice shows, and a later answer leaves it`, late);
      // Roles that arrive after the store is drawn join it without moving the keyboard.
      await p.evaluate(() => { window.__settingDelay = 0; ROLES = null; let r; window.__holdRoles = new Promise((res) => { r = res; }); window.__rolesGo = r; openCreate(); });
      await p.waitForTimeout(200);
      await p.click('#mk-switch [data-mode="single"]'); await p.focus('#mk-side [data-scratch]');
      const before = (await col()).cats;
      await p.evaluate(() => { window.__holdRoles = null; window.__rolesGo(); }); await p.waitForTimeout(200);
      const after = await p.evaluate(() => ({ cats: [...document.querySelectorAll('#mk-side [data-side]')].map((e) => e.textContent).join('|'), kept: document.activeElement.dataset.scratch === 'single' }));
      chk(before === 'Discover|Business|Finance' && /Operations\|Finance\|Suppliers/.test(after.cats) && after.kept, `${name}: #11471 roles that arrive late join the column, and the keyboard stays put`, JSON.stringify([before, after]));
      // Review 1. Adding an agent with a face resets the form; Back still finds the switch and the list saying the same.
      await p.evaluate(() => { window.__settingDelay = null; openCreate(); }); await p.waitForTimeout(250);
      await p.click('#mk-switch [data-mode="single"]'); await p.click('#mk-side [data-side="c:Finance"]');
      await p.click('#mk-list [data-key="csv-cleaner"]'); await p.waitForTimeout(250);
      await p.click('#mk-add'); await p.waitForTimeout(400);
      const left = await p.evaluate(() => document.getElementById('cstep-marketteam').hidden);
      await p.evaluate(() => { const b = ['gs-back', 'tc-back'].map((i) => document.getElementById(i)).find((e) => e.offsetParent); b.click(); }); await p.waitForTimeout(300);
      if (await p.evaluate(() => document.getElementById('cstep-market').hidden)) { await p.click('#mk-back'); await p.waitForTimeout(250); }
      const agree = await p.evaluate(() => ({ title: document.getElementById('cstep-market-title').textContent, on: [...document.querySelectorAll('#mk-switch [aria-pressed="true"]')].map((b) => b.dataset.mode).join(),
        cur: [...document.querySelectorAll('#mk-side [aria-current]')].map((b) => b.dataset.side).join() }));
      chk(left && agree.title === 'Finance' && agree.on === 'single' && agree.cur === 'c:Finance', `${name}: #11471 Back from adding an agent with a face: the switch, the column and the list agree`, JSON.stringify([left, agree]));
      // The column is there while the teams are still being read, and the keyboard stays on it when they arrive.
      await p.evaluate(() => { SEEDED_TEAMS = null; MARKET_MODULES = null; window.__holdTeams = new Promise((res) => { window.__releaseTeams = res; }); openCreate(); }); await p.waitForTimeout(250);
      const wait2 = await p.evaluate(() => ({ foot: [...document.querySelectorAll('#mk-side .mk-scratch')].map((e) => e.textContent).join('|'), msg: document.getElementById('mk-msg').textContent, focus: document.activeElement.id }));
      await p.focus('#mk-side [data-import]');
      await p.evaluate(() => { window.__releaseTeams(); window.__holdTeams = null; }); await p.waitForTimeout(250);
      const come = await p.evaluate(() => ({ cats: document.querySelectorAll('#mk-side [data-side^="g:"]').length, kept: document.activeElement.hasAttribute('data-import'), tiles: document.querySelectorAll('#mk-list .mk-tile').length, msg: document.getElementById('mk-msg').textContent }));
      chk(wait2.foot === 'Build my own team|Import existing agent' && wait2.msg === 'Loading the teams...' && wait2.focus === 'cstep-market-title' && come.cats > 1 && come.kept && come.tiles > 3 && !come.msg,
        `${name}: #11471 build and import do not wait for the teams, and the keyboard stays put when they arrive`, JSON.stringify([wait2, come]));
      // Every button at the foot is on screen at a laptop's height; the categories scroll, and hold their place when redrawn.
      const was = p.viewportSize(); await p.setViewportSize({ width: 1280, height: 560 });
      await p.evaluate(() => { const c = []; for (let i = 0; i < 12; i++) c.push({ key: 'x' + i, label: 'X' + i, blurb: 'x', group: 'Extra ' + i, firstAction: 'x' }); ROLES = ROLES.filter((x) => !/^x\d/.test(x.key)).concat(c); MARKET_SIDE = 'single'; paintMarketplace(); window.scrollTo(0, 0); });
      const tall = await p.evaluate(() => { const box = document.querySelector('#mk-side .mk-cats'); box.scrollTop = 120; const at = box.scrollTop, scrolls = box.scrollHeight > box.clientHeight + 50; paintMarketplace();
        return { scrolls, at, kept: document.querySelector('#mk-side .mk-cats').scrollTop, foot: [...document.querySelectorAll('#mk-side .mk-scratch')].map((b) => Math.round(b.getBoundingClientRect().bottom)) }; });
      chk(tall.scrolls && tall.foot.length === 2 && tall.foot.every((b) => b <= 560) && tall.at > 0 && tall.kept === tall.at, `${name}: #11471 on a short window the build and import buttons stay on screen and the categories scroll`, JSON.stringify(tall));
      // See All on a team heading, pressed from the Single agents side, belongs to the Teams column.
      const seeall = await p.evaluate(() => { const held = SEEDED_TEAMS, one = held.find((t) => t.group === 'Money'); SEEDED_TEAMS = held.concat([1, 2, 3, 4, 5, 6, 7].map((i) => ({ ...one, key: 'more' + i, label: 'More ' + i })));
        MARKET_SIDE = 'single'; marketGo(null); const all = document.querySelector('#mk-list .mk-all[data-all="g:Money"]'); if (!all) { SEEDED_TEAMS = held; marketGo(null); return 'no See All'; }
        all.click(); const out = [...document.querySelectorAll('#mk-switch [aria-pressed="true"]')].map((x) => x.dataset.mode).join() + ':' + document.querySelectorAll('#mk-side [aria-current]').length;
        SEEDED_TEAMS = held; MARKET_SIDE = 'single'; marketGo(null); return out; });
      chk(seeall === 'teams:1', `${name}: #11471 See All on teams moves the switch to Teams`, seeall);
      const top0 = await p.evaluate(() => { document.querySelector('#mk-side .mk-cats').scrollTop = 120; document.querySelector('#mk-switch [data-mode="teams"]').click(); const t = document.querySelector('#mk-side .mk-cats').scrollTop; document.querySelector('#mk-switch [data-mode="single"]').click(); return [t, document.querySelector('#mk-side .mk-cats').scrollTop].join(); });
      chk(top0 === '0,0', `${name}: #11471 the other side's categories start at their top`, top0);
      await p.setViewportSize({ width: 390, height: 844 });
      const tops = await p.evaluate(() => [...document.querySelectorAll('#mk-side button')].map((b) => Math.round(b.getBoundingClientRect().top)));
      const left0 = await p.evaluate(() => { const side = document.getElementById('mk-side'); side.scrollLeft = 200; const at = side.scrollLeft; document.querySelector('#mk-switch [data-mode="teams"]').click(); const l = side.scrollLeft; document.querySelector('#mk-switch [data-mode="single"]').click(); return at > 0 && l === 0 && side.scrollLeft === 0; });
      chk(left0, `${name}: #11471 on a phone the other side's row starts at its first`);
      chk(new Set(tops).size === 1 && tops.length > 12, `${name}: #11471 on a phone the categories and the buttons are one straight row`, tops.join());
      await p.setViewportSize(was);
      // Agents that could not be downloaded: said on the Single agents lists, with the way out; nowhere when all are in.
      await p.evaluate(() => { window.__rolesPart = true; ROLES = null; MARKET_ROLES_READING = false; openCreate(); }); await p.waitForTimeout(250);
      const say = () => p.evaluate(() => ({ msg: document.getElementById('mk-msg').textContent, act: document.getElementById('mk-msg-act').hidden ? '' : document.getElementById('mk-msg-act').textContent, rows: document.querySelectorAll('#mk-list .mk-tile').length }));
      const disc = await say();
      await p.click('#mk-switch [data-mode="single"]'); await p.click('#mk-side [data-side="c:Finance"]');
      const part = await say();
      await p.evaluate(() => { window.__rolesPart = false; }); await p.click('#mk-msg-act'); await p.waitForTimeout(250);
      const whole = await say();
      chk(!disc.msg && part.msg === 'Kosmos could not load all the ready-made agents. Check this computer is online, then try again.' && part.act === 'Try again' && !whole.msg && !whole.act && whole.rows > part.rows, `${name}: #11471 agents that did not download are said, and Try again brings them`, JSON.stringify([disc, part, whole]));
      // Review 3. Both lists failed: Try again reads both, so the agents with a face come back too.
      await p.evaluate(() => { window.__settingDelay = null; window.__rolesPart = true; window.__teamsFail = 'x'; ROLES = null; SEEDED_TEAMS = null; MARKET_MODULES = null; openCreate(); }); await p.waitForTimeout(300);
      await p.click('#mk-switch [data-mode="single"]'); await p.evaluate(() => marketGo({ cat: 'Finance' }));
      const lost = await say();
      await p.evaluate(() => { window.__rolesPart = false; window.__teamsFail = ''; }); await p.click('#mk-msg-act'); await p.waitForTimeout(300);
      const found = await p.evaluate(() => ({ msg: document.getElementById('mk-msg').textContent, keys: [...document.querySelectorAll('#mk-list .mk-tile')].map((t) => t.dataset.key).join() }));
      chk(/could not load/.test(lost.msg) && lost.act === 'Try again' && !found.msg && found.keys === 'csv-cleaner,role:books1', `${name}: #11471 Try again brings back the agents with a face as well`, JSON.stringify([lost, found]));
      // Review 4. No agent at all: no category to press, so the Single agents side says so on Discover, and Try again asks for them.
      await p.evaluate(() => { window.__rolesFail = true; ROLES = null; MARKET_ROLES_ASKED = false; MARKET_MODULES = []; openCreate(); }); await p.waitForTimeout(250);
      const dTeams = await say(); await p.click('#mk-switch [data-mode="single"]'); await p.waitForTimeout(50); const dNone = await say();
      const dCats = await p.evaluate(() => document.querySelectorAll('#mk-side [data-side^="c:"]').length);
      await p.evaluate(() => { window.__rolesFail = false; window.__holdRoles = new Promise((res) => { window.__rolesGo = res; }); }); await p.click('#mk-msg-act'); await p.waitForTimeout(50);
      const dWait = await say(); await p.evaluate(() => { window.__holdRoles = null; window.__rolesGo(); }); await p.waitForTimeout(250); const dBack = await say();
      chk(!dTeams.msg && dCats === 0 && /could not load the ready-made agents/.test(dNone.msg) && dNone.act === 'Try again' && dWait.msg === 'Loading the agents...' && !dBack.msg, `${name}: #11471 with no agent at all the Single agents side says so on Discover, and Try again brings them`, JSON.stringify([dTeams, dCats, dNone, dWait, dBack]));
      await p.evaluate(() => { SEEDED_TEAMS = null; MARKET_MODULES = null; });
      // Review 6. The same side tells one story: with the teams read failed, Discover on the Single agents side names the agents, as its lists do.
      await p.evaluate(() => { window.__teamsFail = 'Kosmos could not load the ready-made teams.'; SEEDED_TEAMS = null; MARKET_MODULES = null; openCreate(); }); await p.waitForTimeout(300);
      const said6 = [(await say()).msg]; await p.click('#mk-switch [data-mode="single"]'); await p.waitForTimeout(50); const s6 = await say(); said6.push(s6.msg);
      chk(/teams/.test(said6[0]) && said6[1] === 'Kosmos could not load all the ready-made agents just now.' && s6.act === 'Try again', `${name}: #11471 a failed teams read is told as missing agents on the Single agents side`, JSON.stringify(said6));
      // Review 7. A download the board refused is nobody's internet.
      await p.evaluate(() => { window.__teamsFail = ''; window.__rolesPart = 'refused'; ROLES = null; SEEDED_TEAMS = null; MARKET_MODULES = null; openCreate(); }); await p.waitForTimeout(300);
      await p.click('#mk-switch [data-mode="single"]'); await p.evaluate(() => marketGo({ cat: 'Finance' })); const ref7 = await say();
      chk(ref7.msg === 'Kosmos could not load all the ready-made agents just now.' && ref7.act === 'Try again', `${name}: #11471 a refused download sends nobody to check their internet`, JSON.stringify(ref7));
      // Set up opened from the store, then the marketplace switched off: Back leads to no store.
      await p.evaluate(() => { window.__rolesPart = false; ROLES = null; openCreate(); }); await p.waitForTimeout(300);
      await p.evaluate(() => marketOpenRole('books1')); await p.waitForTimeout(150); const ret7 = await p.evaluate(() => [document.getElementById('cstep-name').hidden, document.getElementById('create-path-back').textContent].join('|'));
      const off7 = await p.evaluate(async () => { const was = window.__mkSetting; window.__mkSetting = 'off'; await marketRead(); window.__mkSetting = was; return [MARKET_RETURN === null, document.getElementById('create-path-back').hidden, document.getElementById('create-back').hidden].join('|'); });
      chk(/^false\|\u2190 ./.test(ret7) && off7 === 'true|true|false', `${name}: #11471 with the marketplace switched off, a kept setup has no Back into the store`, ret7 + ' ' + off7);
      await p.evaluate(() => { window.__teamsFail = 'x'; SEEDED_TEAMS = null; MARKET_MODULES = null; openCreate(); }); await p.waitForTimeout(400); await p.click('#mk-switch [data-mode="single"]'); await p.waitForTimeout(50);
      // Try again held by the keyboard when its message goes: the keyboard lands on the title, not on nothing.
      await p.focus('#mk-msg-act'); const kb6 = await p.evaluate(() => { SEEDED_FAILED = ''; SEEDED_TEAMS = []; MARKET_MODULES = [{ key: 'csv-cleaner', label: 'CSV Cleaner', kind: 'module', group: 'Finance' }]; marketRepaint(); return document.activeElement.id; });
      chk(kb6 === 'cstep-market-title', `${name}: #11471 when the message goes, the keyboard on its button moves to the title`, kb6);
      await p.evaluate(() => { window.__teamsFail = ''; });
      // Review 5. Back online within ten minutes of a failed download: the board fetches for the teams only, so one press of Try again still brings the roles.
      await p.evaluate(() => { window.__rolesPart = true; window.__teamsFail = 'x'; ROLES = null; SEEDED_TEAMS = null; MARKET_MODULES = null; openCreate(); }); await p.waitForTimeout(300);
      await p.click('#mk-switch [data-mode="single"]'); await p.evaluate(() => marketGo({ cat: 'Finance' })); const gapLost = await say();
      await p.evaluate(() => { window.__rolesPart = 'gap'; window.__teamsFail = ''; }); await p.click('#mk-msg-act'); await p.waitForTimeout(400);
      const gapKeys = await p.evaluate(() => [document.getElementById('mk-msg').textContent, [...document.querySelectorAll('#mk-list .mk-tile')].map((t) => t.dataset.key).join()]);
      chk(gapLost.act === 'Try again' && gapKeys[0] === '' && gapKeys[1] === 'csv-cleaner,role:books1', `${name}: #11471 one press of Try again brings the roles the teams read downloaded`, JSON.stringify([gapLost, gapKeys]));
      // The same when the roles answer lands after the teams: asked again then, and only once.
      await p.evaluate(() => { window.__rolesPart = true; window.__teamsFail = 'x'; ROLES = null; SEEDED_TEAMS = null; MARKET_MODULES = null; openCreate(); }); await p.waitForTimeout(300);
      await p.click('#mk-switch [data-mode="single"]'); await p.evaluate(() => marketGo({ cat: 'Finance' }));
      const gapLate = await p.evaluate(async () => { window.__teamsFail = ''; const real = fetchRoles; let n = 0, go; const held = new Promise((res) => { go = res; });
        fetchRoles = async (...x) => { n += 1; if (n === 1) { await held; return; } window.__rolesPart = false; return real(...x); };
        document.getElementById('mk-msg-act').click(); await new Promise((res) => setTimeout(res, 200)); const wait = document.getElementById('mk-msg').textContent; go(); await new Promise((res) => setTimeout(res, 300)); fetchRoles = real;
        return [wait, n, document.getElementById('mk-msg').textContent, document.querySelectorAll('#mk-list .mk-tile').length].join('|'); });
      chk(gapLate === 'Loading the agents...|2||2', `${name}: #11471 a roles answer that lands after the teams is asked for once more`, gapLate);
      // The keyboard outside the store (its Back) is not pulled to the title when the teams arrive.
      await p.evaluate(() => { SEEDED_TEAMS = null; MARKET_MODULES = null; window.__holdTeams = new Promise((res) => { window.__releaseTeams = res; }); openCreate(); }); await p.waitForTimeout(250);
      await p.focus('#create-back'); await p.evaluate(() => { window.__releaseTeams(); window.__holdTeams = null; }); await p.waitForTimeout(250);
      const out5 = await p.evaluate(() => [document.activeElement.id, document.querySelectorAll('#mk-list .mk-tile').length > 3].join());
      chk(out5 === 'create-back,true', `${name}: #11471 teams arriving late leave the keyboard on the page's Back`, out5);
      // A read overtaken while the person was on an agent's page still redraws the list they came back to.
      await p.evaluate(() => { window.__rolesPart = true; ROLES = null; MARKET_ROLES_ASKED = false; openCreate(); }); await p.waitForTimeout(250);
      await p.evaluate(() => { SEEDED_STALE = true; window.__holdTeams = new Promise((res) => { window.__releaseTeams = res; }); MARKET_SIDE = 'single'; marketGo({ cat: 'Finance' }); openMarketplace(); }); await p.waitForTimeout(100);
      await p.click('#mk-list [data-key="csv-cleaner"]'); await p.waitForTimeout(150); await p.click('#mk-back'); await p.waitForTimeout(100); const over1 = await say();
      await p.evaluate(() => { window.__rolesPart = false; window.__releaseTeams(); window.__holdTeams = null; }); await p.waitForTimeout(300); const over2 = await say();
      chk(over1.msg === 'Loading the agents...' && !over2.msg && over2.rows === 2, `${name}: #11471 a list read overtaken meanwhile does not leave Loading on the screen`, JSON.stringify([over1, over2]));
      // A list that arrives late leaves the person in the category they chose meanwhile, and Back names the right place after a build begun there.
      await p.evaluate(() => { SEEDED_TEAMS = null; MARKET_MODULES = null; window.__holdTeams = new Promise((res) => { window.__releaseTeams = res; }); openCreate(); }); await p.waitForTimeout(250);
      await p.click('#mk-switch [data-mode="single"]'); await p.click('#mk-side [data-side="c:Suppliers"]'); await p.focus('#mk-list [data-key="role:contracts"]');
      await p.evaluate(() => { window.__releaseTeams(); window.__holdTeams = null; }); await p.waitForTimeout(250);
      const stay = await p.evaluate(() => document.getElementById('cstep-market-title').textContent + ':' + document.activeElement.dataset.key);
      chk(stay === 'Suppliers:role:contracts', `${name}: #11471 teams arriving late leave the person on the agent they reached`, stay);
      await p.click('#mk-switch [data-mode="teams"]'); await p.click('#mk-side [data-side="g:Money"]'); await p.click('#mk-side [data-scratch="1"]'); await p.waitForTimeout(150);
      await p.click('#create-path-back'); await p.waitForTimeout(200); await p.click('#mk-list [data-key="books"]'); await p.waitForTimeout(150);
      const named = await p.textContent('#mk-back'); await p.click('#mk-back'); await p.waitForTimeout(150);
      chk(named === '\u2190 Discover' && (await col()).title === 'Discover', `${name}: #11471 after a build begun in a category, a team's Back names Discover and goes there`, named);
      // Review 2. Back from a build with agents still arriving: the keyboard stays on the list's own tile, not the column's twin.
      await p.evaluate(() => { openCreate(); }); await p.waitForTimeout(250);
      await p.click('#mk-side [data-scratch="1"]'); await p.waitForTimeout(150);
      await p.evaluate(() => { ROLES = null; MARKET_ROLES_ASKED = false; window.__holdRoles = new Promise((res) => { window.__rolesGo = res; }); document.getElementById('create-path-back').click(); }); await p.waitForTimeout(200);
      const where = () => p.evaluate(() => { const a = document.activeElement; return (a.closest('#mk-list') ? 'list' : (a.closest('#mk-side') ? 'side' : a.id)) + ':' + (a.dataset.scratch || ''); });
      const w1 = await where(); await p.evaluate(() => { window.__holdRoles = null; window.__rolesGo(); }); await p.waitForTimeout(250);
      const w2 = await where();
      chk(w1 === 'list:1' && w2 === 'list:1', `${name}: #11471 agents arriving after Back leave the keyboard on the list's tile`, w1 + ' ' + w2);
      // A swarm begun and left makes no later team a swarm.
      const kinds = await p.evaluate(async () => { const k = () => document.querySelector('input[name="create-kind"]:checked').value; SWARMS_ON = true; paintMarketplace();
        document.querySelector('#mk-side [data-swarm]').click(); const a = k(); await new Promise((r) => setTimeout(r, 150));
        document.getElementById('create-path-back').click(); await new Promise((r) => setTimeout(r, 150)); SWARMS_ON = false; paintMarketplace(); return a + ',' + k() + ',' + !document.getElementById('cstep-market').hidden; });
      chk(kinds === 'swarm,agent,true', `${name}: #11471 Back from Build a swarm returns to the store, no longer making a swarm`, kinds);
      // Team pressed on the choice before the answer is in: Back's words follow the answer.
      await p.evaluate(() => { MARKET_SEEN = false; window.__settingDelay = 400; openCreate(); });
      const off8 = await p.evaluate(() => getComputedStyle(document.getElementById('nak-title')).visibility);
      await p.waitForFunction(() => !document.getElementById('cstep-market').hidden, null, { timeout: 2500 }).catch(() => {});
      chk(off8 === 'hidden' && (await shown(p, 'cstep-market')), `${name}: #11471 switched on since the last open: the choice is not flashed on the way to the store`, off8);
      await p.evaluate(() => { MARKET_SEEN = false; window.__settingDelay = 3500; openCreate(); }); await choiceShown(p); await p.click('#cstep-kind [data-path="team"]');
      const b1 = await p.textContent('#create-path-back'); await p.waitForFunction(() => MARKET_ON, null, { timeout: 4000 }).catch(() => {}); await p.waitForTimeout(50); const b2 = await p.textContent('#create-path-back');
      chk(b1 === '\u2190 Choose another kind' && b2 === '\u2190 Discover', `${name}: #11471 the Team step's Back names the marketplace once it is known to be on`, JSON.stringify([b1, b2]));
      // Opened on the strength of last time, and the answer is off: the choice, not a store that is off.
      await p.evaluate(() => { window.__mkWas = window.__mkSetting; window.__mkSetting = 'off'; MARKET_SEEN = true; window.__settingDelay = 2600; openCreate(); });
      await p.waitForFunction(() => !document.getElementById('cstep-market').hidden, null, { timeout: 3500 }).catch(() => {}); const was8 = await shown(p, 'cstep-market');
      await p.waitForFunction(() => document.getElementById('cstep-market').hidden, null, { timeout: 3000 }).catch(() => {});
      const now8 = await p.evaluate(() => [!document.getElementById('cstep-kind').hidden, getComputedStyle(document.getElementById('nak-title')).visibility, document.activeElement.classList.contains('nak-btn')].join());
      await p.evaluate(() => { window.__mkSetting = window.__mkWas; window.__settingDelay = null; });
      chk(was8 && now8 === 'true,visible,true', `${name}: #11471 a slow answer of off takes the person from the store to the choice`, was8 + ' ' + now8);
      chk(sd.errs.length === 0, `${name}: #11471 no page errors`, sd.errs.join(' | '));
      await sd.browser.close();
    }

    /* --- kosmos#10432: modules in the marketplace, under their own heading; the Team screen's menu stays teams only --- */
    {
      const md = await run(engine, 'on', null, { modules: true });
      const mp = md.page;
      await mp.waitForTimeout(200);
      const sc = await screen(mp);
      const heads = sc.sections.map((x) => x.head);
      const mod = sc.sections.find((x) => x.head === 'Single agents');
      chk(Boolean(mod) && mod.tiles.length === 2 && mod.tiles[1].name === 'Project Manager' && mod.tiles[0].name === 'CSV Cleaner', `${name}: #10432 a Single agents section lists CSV Cleaner`, JSON.stringify(heads));
      const firstHeading = sc.sections.findIndex((x) => x.shelf.startsWith('g:'));
      chk(heads.indexOf('Single agents') > 0 && heads.indexOf('Single agents') < firstHeading, `${name}: #10432 Single agents comes before the teams' headings`, JSON.stringify(heads));
      chk(sc.sections.filter((x) => x.head !== 'Single agents').every((x) => x.tiles.every((t) => t.name !== 'CSV Cleaner')), `${name}: #10432 the module is in no team group`);
      // Its category's list carries the count and the tags.
      await mp.click('#mk-switch [data-mode="single"]');
      await mp.click('#mk-side [data-side="c:Finance"]');
      await mp.waitForTimeout(100);
      const meta = await mp.evaluate(() => (document.querySelector('#mk-list .mk-catlist .mk-tile[data-key="csv-cleaner"] .mk-meta') || {}).textContent || '');
      await mp.click('#mk-side [data-side="discover"]');
      await mp.waitForTimeout(100);
      chk(/^1 agent/.test(meta) && /Comes with Kosmos\+/.test(meta), `${name}: #10432 its tile says 1 agent and Comes with Kosmos+`, JSON.stringify(meta));
      chk((await mp.evaluate(() => window.__listUrls || [])).some((u) => u.includes('modules=1')), `${name}: #10432 the marketplace asks the board for the modules`);
      await mp.click('#mk-list .mk-modules .mk-tile[data-key="csv-cleaner"]');
      await mp.waitForTimeout(300);
      const det = await mp.evaluate(() => ({ title: document.getElementById('mk-team-title').textContent, add: document.getElementById('mk-add').textContent,
        addOn: !document.getElementById('mk-add').disabled, members: document.getElementById('mk-team-members').textContent, wf: document.getElementById('mk-team-wf').textContent }));
      chk(det.title === 'CSV Cleaner' && det.addOn && /Data Tidier/.test(det.members), `${name}: #10432 its page opens, with its one agent`, JSON.stringify(det));
      chk(det.add === 'Add this agent', `${name}: #10432 Add says agent, not team`, det.add);
      chk(/You answer 2 questions when you add it\. The agent asks one more once it is working\./.test(det.wf), `${name}: #10432 the setup line says the agent, not the team`, JSON.stringify(det.wf));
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
      chk(st.msg === '' && st.bar && JSON.stringify(st.tiles) === '["csv-cleaner","role:pm"]', `${name}: #10432 modules and no teams: the module shows, with its filter and no "coming soon"`, JSON.stringify(st));
      await nt.page.check('#mk-wf-only');
      await nt.page.waitForTimeout(100);
      const wf = await nt.page.evaluate(() => (document.getElementById('mk-msg').hidden ? '' : document.getElementById('mk-msg').textContent));
      chk(wf === '', `${name}: #10432 workflow-only with only a module: no "No team has a workflow" line`, JSON.stringify(wf));
      chk(nt.errs.length === 0, `${name}: #10432 no page errors (no teams)`, nt.errs.join(' | '));
      await nt.browser.close();
    }
    /* --- kosmos#11166: the states around the list: a failed read, a filter that leaves nothing, a team with no plan --- */
    for (const at of [null, { width: 390, height: 844 }]) {
      const where = at ? `${name} phone` : name;
      const st = await run(engine, 'on', at, { modules: true });
      const p = st.page;
      const say = () => p.evaluate(() => { const m = document.getElementById('mk-msg'), b = document.getElementById('mk-msg-act');
        return { msg: m.hidden ? '' : m.textContent, act: b.hidden ? '' : b.textContent, h: Math.round(b.getBoundingClientRect().height),
          teams: document.querySelectorAll('#mk-list .mk-tile[data-key]').length, bar: !document.querySelector('#cstep-market .mk-bar').hidden,
          focus: document.activeElement && document.activeElement.id }; });
      const ok0 = await say();
      chk(ok0.msg === '' && ok0.act === '' && ok0.teams > 0, `${where}: #11166 CONTROL: a list that loads shows no message and no button`, JSON.stringify(ok0));
      // A workflow team leads its heading though the catalogue ranks it last, in the list and on Discover.
      const order = await p.evaluate(() => [...document.querySelectorAll('#mk-list [data-shelf="g:Marketing and sales"] .mk-tile')].map((t) => t.dataset.key).join());
      chk(order === 'mkt,sales', `${where}: #11166 under a heading, the team with a workflow comes before a better-ranked one without`, order);
      // The same order in the ranked Money shelf and on a team page's "More in": a plain, better-ranked team is put beside the stub's.
      const places = await p.evaluate(async () => {
        const was = SEEDED_TEAMS;
        SEEDED_TEAMS = [{ key: 'plainmoney', label: 'Plain Team', kind: 'business', group: 'Money', rank: -1, count: 2 }].concat(was);
        paintMarketplace();
        const keys = (sel) => [...document.querySelectorAll(sel + ' .mk-tile')].map((t) => t.dataset.key).join();
        const money = keys('#mk-list [data-shelf="money"]');
        SEEDED_TEAMS = [{ key: 'plainsales', label: 'Plain Team', kind: 'business', group: 'Marketing and sales', rank: -1, count: 2 }].concat(was);
        await openMarketTeam('sales');
        const more = keys('#mkd-more');
        SEEDED_TEAMS = was; await openMarketplace();
        return { money, more };
      });
      chk(places.money === 'books,plainmoney' && places.more === 'mkt,plainsales', `${where}: #11166 the Money list and More in keep the same order`, JSON.stringify(places));
      // The filter leaves a heading empty: the button turns it off, in place.
      await p.evaluate(() => document.querySelector('#mk-side [data-side="g:Home and family"]').click());
      await p.check('#mk-wf-only');
      const empty = await say();
      chk(empty.msg === 'No team here has a workflow included yet.' && empty.act === 'View All Teams Here' && empty.teams === 0 && (!at || empty.h >= 44), `${where}: #11166 an empty filtered heading offers all its teams`, JSON.stringify(empty));
      await p.click('#mk-msg-act');
      const full = await say();
      chk(full.msg === '' && full.act === '' && full.teams === 1 && full.focus === 'cstep-market-title' && !(await p.isChecked('#mk-wf-only')), `${where}: #11166 pressing it clears the filter and shows them`, JSON.stringify(full));
      // Figures: a team with no plan shows only what it has; one with a plan shows all four.
      const stats = async (key) => { await p.evaluate((k) => openMarketTeam(k), key); await p.waitForTimeout(200);
        return p.evaluate(() => [...document.querySelectorAll('#mkd-stats dt')].map((e) => e.textContent).join()); };
      const plain = await stats('sales');
      chk(/^Agents?,Category$/.test(plain), `${where}: #11166 a team without a workflow shows no empty Setup or Workflow figure`, plain);
      const planned = await stats('books');
      chk(/^Agents?,Setup,Category,(Waits for you|Workflow)$/.test(planned), `${where}: #11166 CONTROL: a team with one shows four figures`, planned);
      // The read fails. With no catalogue the board says to check it is online; a refused one is not about the internet.
      const fail = async (why) => { await p.evaluate((w) => { window.__teamsFail = w; SEEDED_TEAMS = null; MARKET_MODULES = null; MARKET_VIEW = null; return openMarketplace(); }, why); return say(); };
      const off = await fail('Kosmos has not downloaded the prebuilt teams to this computer yet. Check it is online and try again');
      chk(off.msg === 'Kosmos could not load the ready-made teams. Check this computer is online, then try again.' && off.act === 'Try again' && !off.bar && off.teams === 1 &&   /* #11471: the one ready-made agent still shows */ (!at || off.h >= 44),
        `${where}: #11166 a failed download says so with Try again, never "coming soon"`, JSON.stringify(off));
      const before = await p.evaluate(() => window.__failReads);
      await p.click('#mk-msg-act'); await p.waitForTimeout(200);
      const again = await say();
      chk((await p.evaluate(() => window.__failReads)) === before + 1 && again.act === 'Try again' && again.focus === 'mk-msg-act', `${where}: #11166 Try again asks the board again and keeps the focus when it fails`, JSON.stringify(again));
      const refused = await fail('Kosmos downloaded the prebuilt teams but could not use them');
      chk(refused.msg === 'Kosmos could not load the ready-made teams just now.', `${where}: #11166 a refused download does not blame the internet`, JSON.stringify(refused));
      // The sidebar repaints while Try again is still reading: it keeps saying so, not the old failure.
      await p.evaluate(() => { window.__teamsFail = ''; window.__holdTeams = new Promise((r) => { window.__releaseTeams = r; }); });
      await p.click('#mk-msg-act');
      await p.evaluate(() => document.querySelector('#mk-side [data-side="discover"]').click());
      const mid = await say();
      chk(mid.msg === 'Loading the teams...' && mid.act === '', `${where}: #11166 repainted mid-read, the store says it is loading`, JSON.stringify(mid));
      await p.evaluate(() => { window.__releaseTeams(); window.__holdTeams = null; }); await p.waitForTimeout(200);
      await fail('not online');
      // The plain Team step says the same, and its button brings the list back.
      await p.evaluate(() => chooseCreatePath('team', 'scratch')); await p.waitForTimeout(300);
      const step = () => p.evaluate(() => ({ msg: document.getElementById('team-seeded-msg').hidden ? '' : document.getElementById('team-seeded-msg').textContent,
        retry: !document.getElementById('team-seeded-retry').hidden, pick: !document.getElementById('team-seeded-pick').hidden }));
      const s1 = await step();
      chk(/could not load/.test(s1.msg) && s1.retry && !s1.pick, `${where}: #11166 the Team step says the read failed too`, JSON.stringify(s1));
      const tall = await p.evaluate(() => document.getElementById('team-seeded-retry').getBoundingClientRect().height);
      chk(!at || tall >= 44, `${where}: #11166 the Team step's Try again is a full-size target on a phone`, String(tall));
      await p.click('#team-seeded-retry'); await p.waitForTimeout(250);
      const s1b = await step();
      chk(s1b.retry && (await p.evaluate(() => document.activeElement.id)) === 'team-seeded-retry', `${where}: #11166 the Team step's Try again keeps the focus when it fails again`, JSON.stringify(s1b));
      // Held open: the press is answered at once, and an org chart opened meanwhile keeps the focus.
      await p.evaluate(() => { window.__teamsFail = ''; window.__holdTeams = new Promise((r) => { window.__releaseTeams = r; }); });
      await p.click('#team-seeded-retry'); await p.waitForTimeout(100);
      const held = await step();
      chk(held.msg === 'Loading the teams...' && !held.retry, `${where}: #11166 pressed, the Team step says it is loading`, JSON.stringify(held));
      await p.click('#team-orgchart-open'); await p.focus('#orgchart-text');
      await p.evaluate(() => { window.__releaseTeams(); window.__holdTeams = null; }); await p.waitForTimeout(250);
      chk((await p.evaluate(() => document.activeElement.id)) === 'orgchart-text', `${where}: #11166 the answer does not take the focus from an org chart being typed`);
      const s2 = await step();
      chk(s2.msg === '' && !s2.retry && s2.pick, `${where}: #11166 its Try again brings the list`, JSON.stringify(s2));
      // And the store recovers the same way.
      await fail('not online'); await p.evaluate(() => { window.__teamsFail = ''; });
      await p.click('#mk-msg-act'); await p.waitForTimeout(250);
      const back = await say();
      chk(back.msg === '' && back.act === '' && back.teams > 0 && back.bar && back.focus === 'cstep-market-title', `${where}: #11166 the store's Try again brings the teams`, JSON.stringify(back));
      // A read nobody waits for any more fails after a newer one brought the list: the list stays, and no failure shows.
      for (const [read, label] of [['openMarketplace', 'store'], ['loadSeededTeams', 'Team step']]) {
        const late = await p.evaluate(async (fn) => {
          const real = window.fetch; let fail;
          SEEDED_TEAMS = null; MARKET_MODULES = null; SEEDED_FAILED = '';
          window.fetch = (u) => (String(u).includes('/api/teams/seeded') ? new Promise((r, x) => { fail = x; }) : real(u));
          const old = window[fn]();
          await new Promise((r) => setTimeout(r, 30));
          window.fetch = real;
          await openMarketplace();
          const held = Boolean(fail), before = (SEEDED_TEAMS || []).length;
          fail(new Error('late')); await old;
          paintMarketplace();
          return { held, before, after: (SEEDED_TEAMS || []).length, failed: SEEDED_FAILED, msg: document.getElementById('mk-msg').hidden };
        }, read);
        chk(late.held && late.before > 0 && late.after === late.before && late.failed === '' && late.msg, `${where}: #11166 a late failure of an older ${label} read leaves the newer list alone`, JSON.stringify(late));
      }
      chk(st.errs.length === 0, `${where}: #11166 no page errors`, st.errs.join(' | '));
      await st.browser.close();
    }
    /* --- kosmos#11113: New Agent reached without openCreate still asks whether the marketplace is on --- */
    {
      const tc = await run(engine, 'on', null, { tabCreate: true });
      chk(await shown(tc.page, 'cstep-market') && !(await shown(tc.page, 'cstep-team')), `${name}: #11113 /?tab=create with the switch on: New Agent opens the marketplace itself, with no choice in front of it (#11471)`);
      chk(tc.errs.length === 0, `${name}: #11113 no page errors (?tab=create, on)`, tc.errs.join(' | '));
      await tc.browser.close();
      const tcOff = await run(engine, 'off', null, { tabCreate: true });
      chk(await shown(tcOff.page, 'cstep-team') && !(await shown(tcOff.page, 'cstep-market')), `${name}: #11113 CONTROL: /?tab=create with the switch off opens the Team step`);
      await tcOff.browser.close();
      // A kept form (createEnter within its window) skips openCreate too: switched on since the last open, it reads on.
      const kf = await run(engine, 'off', null);
      chk(await shown(kf.page, 'cstep-team'), `${name}: #11113 precondition: the first open read off`);
      await kf.page.evaluate(async () => {
        window.__mkSetting = 'on';
        CREATE_KEPT = Date.now();
        createEnter();
        await new Promise((r) => setTimeout(r, 150));
        cstep('kind');   // straight back to the kinds: this arm is about the read createEnter makes, not the way back
      });
      await kf.page.click('#cstep-kind [data-path="team"]');
      await kf.page.waitForTimeout(300);
      chk(await shown(kf.page, 'cstep-market'), `${name}: #11113 a kept form opened again reads the switch again (switched on since: the marketplace)`);
      chk(kf.errs.length === 0, `${name}: #11113 no page errors (kept form)`, kf.errs.join(' | '));
      await kf.browser.close();
    }
    /* kosmos#11471: New Agent leaves the screen when it is pressed, so the focus it held must land on what opened, not
       drop to the page (0.8.68's cut found it from Add an account, render-settings-agy-3874). */
    for (const [setting, step] of [['off', 'cstep-kind'], ['on', 'cstep-market']]) {
      const fo = await run(engine, setting);
      const before = await fo.page.evaluate(async () => {
        showTab('agents'); await new Promise((r) => setTimeout(r, 200));
        const b = document.getElementById('new-agent'); b.focus(); return document.activeElement === b;
      });
      chk(before, `${name}: #11471 control: New Agent holds the focus before it is pressed (${setting})`);
      await fo.page.keyboard.press('Enter');
      await fo.page.waitForTimeout(500);
      const at = await fo.page.evaluate((id) => { const a = document.activeElement; return { open: !document.getElementById(id).hidden, inside: a !== document.body && document.getElementById(id).contains(a), on: a.id || a.className || a.tagName }; }, step);
      chk(at.open && at.inside, `${name}: #11471 New Agent pressed from the keyboard puts the focus in what it opens (${setting})`, JSON.stringify(at));
      chk(fo.errs.length === 0, `${name}: #11471 no page errors (focus, ${setting})`, fo.errs.join(' | '));
      await fo.browser.close();
    }
    /* kosmos#11577: on a slow board the first step is blank until the setting is in. It holds the focus and says its name,
       and hands it on when the answer comes, unless the person has moved it. */
    for (const [setting, moved, again] of [['off', false], ['on', false], ['off', true], ['off', false, true]]) {
      const sl = await run(engine, setting);
      const arm = `(slow, ${setting}${moved ? ', the person moved on' : ''}${again ? ', left and opened again' : ''})`;
      await sl.page.evaluate(async (first) => {
        showTab('agents'); await new Promise((r) => setTimeout(r, 200));
        window.__settingDelay = first; document.getElementById('new-agent').focus();
      }, again ? 600 : 1500);
      await sl.page.keyboard.press('Enter');
      if (again) {
        await sl.page.evaluate(() => { showTab('agents'); window.__settingDelay = 1700; document.getElementById('new-agent').focus(); });
        await sl.page.keyboard.press('Enter');
      }
      await sl.page.waitForTimeout(again ? 900 : 150);   // again: past the first opening's answer, which must not end this wait
      const during = await sl.page.evaluate(() => { const k = document.getElementById('cstep-kind'), a = document.activeElement; return { blank: k.classList.contains('nak-wait'), on: a.id || a.tagName, role: a.getAttribute('role'), name: a.getAttribute('aria-label') }; });
      chk(during.blank && during.on === 'cstep-kind' && during.role === 'group' && during.name === 'New agent', `${name}: #11577 the blank first step holds the focus and is named ${arm}`, JSON.stringify(during));
      if (moved) {
        const inTime = await sl.page.evaluate(() => { document.getElementById('create-back').focus(); return document.getElementById('cstep-kind').classList.contains('nak-wait'); });
        chk(inTime, `${name}: #11577 control: the person moves on before the answer is in ${arm}`);
      }
      await sl.page.waitForFunction(() => !document.getElementById('cstep-kind').classList.contains('nak-wait'), null, { timeout: 6000 }).catch(() => {});   // a step left blank is read below
      await sl.page.waitForTimeout(150);
      const after = await sl.page.evaluate(() => { const k = document.getElementById('cstep-kind'), a = document.activeElement; return { blank: k.classList.contains('nak-wait'), on: a.id || a.dataset.path || a.tagName, left: ['tabindex', 'role', 'aria-label'].filter((x) => k.hasAttribute(x)).join() }; });
      chk(after.on === (moved ? 'create-back' : setting === 'on' ? 'cstep-market-title' : 'single') && after.left === '' && !after.blank, `${name}: #11577 the answer ${moved ? 'leaves the focus where the person put it' : 'moves the focus into what it shows'} ${arm}`, JSON.stringify(after));
      chk(sl.errs.length === 0, `${name}: #11577 no page errors ${arm}`, sl.errs.join(' | '));
      await sl.browser.close();
    }
    /* kosmos#11111: on is the board's default, so a first answer of on that lands after the team list was read must not
       mark that list stale (the board read it switched on). The first answer is slowed past the first list read. */
    {
      const fresh = await run(engine, 'on', null, { settingDelay: 2600 });   // the store opens after two seconds, and reads the list
      await fresh.page.waitForTimeout(1200);
      const first = await fresh.page.evaluate(() => ({ stale: SEEDED_STALE, seen: MARKET_SEEN, reads: window.__listReads || 0 }));
      chk(first.reads === 1 && first.seen === true && first.stale === false, `${name}: a first answer of on keeps the team list read before it`, JSON.stringify(first));
      chk(fresh.errs.length === 0, `${name}: #11111 no page errors (a first answer of on)`, fresh.errs.join(' | '));
      await fresh.browser.close();
    }
    /* kosmos#11207: the same setting from Settings > Advanced. */
    {
      const st = await run(engine, 'off');
      const sw = () => st.page.evaluate(() => {
        const t = document.getElementById('mkt-toggle'), b = t.getBoundingClientRect();
        return { drawn: !t.hidden && b.width > 0 && b.height > 0, aria: t.getAttribute('aria-checked'), msg: document.getElementById('mkt-msg').textContent, puts: window.__puts || [] };
      });
      const openAdvanced = async () => {
        await st.page.evaluate(() => { showTab('settings'); document.querySelector('[data-go="advanced"]').click(); });
        await st.page.waitForTimeout(300);
      };
      const teamCard = async () => {
        await st.page.evaluate(async () => { openCreate(); await new Promise((r) => setTimeout(r, 150)); });
        await toTeams(st.page);
        await st.page.waitForTimeout(300);
      };
      chk(await shown(st.page, 'cstep-team') && !(await shown(st.page, 'cstep-market')), `${name}: #11207 control: off, the Team card opens the Team step`);
      await openAdvanced();
      let s = await sw();
      chk(s.drawn && s.aria === 'false' && s.msg === '', `${name}: #11207 the switch draws what the board holds (off)`, JSON.stringify(s));
      await st.page.evaluate(() => { window.__putFail = true; });
      await st.page.click('#mkt-toggle');
      await st.page.waitForTimeout(150);
      s = await sw();
      chk(s.aria === 'false' && s.msg === 'We could not save that setting.', `${name}: #11207 a refused save leaves the switch and says so`, JSON.stringify(s));
      await st.page.evaluate(() => { window.__putFail = false; });
      await st.page.click('#mkt-toggle');
      await st.page.waitForTimeout(150);
      s = await sw();
      chk(s.aria === 'true' && s.msg === '' && JSON.stringify(s.puts) === '[true]', `${name}: #11207 a press saves on`, JSON.stringify(s));
      await teamCard();
      chk(await shown(st.page, 'cstep-market'), `${name}: #11207 switched on in Settings, New Agent opens the marketplace`);
      await openAdvanced();
      await st.page.click('#mkt-toggle');
      await st.page.waitForTimeout(150);
      // The one read after it is lost: New Agent goes by what was just saved, not by what it last read itself (on).
      await st.page.evaluate(async () => { window.__mkSetting = 'broken'; openCreate(); await new Promise((r) => setTimeout(r, 300)); });
      chk(await shown(st.page, 'cstep-kind') && !(await shown(st.page, 'cstep-market')), `${name}: #11207 switched off in Settings and the next read lost, New Agent does not open the marketplace`);
      await st.page.evaluate(() => { window.__mkSetting = 'off'; });
      await teamCard();
      chk(await shown(st.page, 'cstep-team') && !(await shown(st.page, 'cstep-market')), `${name}: #11207 switched off again, the Team card opens the Team step`);
      await st.page.evaluate(() => { window.__mkSetting = 'broken'; });
      await openAdvanced();
      s = await sw();
      chk(!s.drawn && s.aria === null && /could not read/.test(s.msg), `${name}: #11207 a setting that cannot be read draws no switch and says so`, JSON.stringify(s));
      chk(st.errs.length === 0, `${name}: #11207 no page errors`, st.errs.join(' | '));
      await st.browser.close();
    }
    const ph = await run(engine, 'on', { width: 390, height: 844 });
    /* kosmos#11093: a carousel's later cards sit past the edge inside their own scroller, which is the point of it; what
       must fit is the scroller and everything outside one. */
    const wide = await ph.page.evaluate(() => {
      const inScroller = (e) => { for (let p = e.parentElement; p && p.id !== 'cstep-market'; p = p.parentElement) { const o = getComputedStyle(p).overflowX; if (o === 'auto' || o === 'scroll') return true; } return false; };
      return [...document.querySelectorAll('#cstep-market *')].filter((e) => e.getBoundingClientRect().right > window.innerWidth + 1 && !inScroller(e))
        .map((e) => e.tagName + '.' + String(e.className).split(' ')[0]);
    });
    chk(wide.length === 0, `${name}: phone width: nothing wider than the screen`, wide.slice(0, 8).join(' '));
    const scrollers = await ph.page.evaluate(() => [...document.querySelectorAll('#cstep-market *')].filter((e) => ['auto', 'scroll'].includes(getComputedStyle(e).overflowX)).length);
    chk(scrollers > 0, `${name}: control: the phone layout has a scroller (so the exclusion above is not vacuous)`, String(scrollers));
    await ph.browser.close();
    /* kosmos#11201: every picture the store has, through the page's own markup and styles, on the dark page. A corner
       fails when the file is pale at that corner and, at several points along the curve, something in the last two
       pixels inside the frame is clearly brighter than the picture a little further in. At 2x too, since a thin line a
       person can see falls between whole pixels. */
    for (const dpr of [1, 2]) {   // an ordinary screen and a Retina one: each shows lines the other does not
    const ac = await run(engine, 'on', { width: 1280, height: 900 }, { dark: dpr });
    const art = {};
    for (const f of fs.readdirSync(ART)) if (f.endsWith('.webp')) art[f] = 'data:image/webp;base64,' + fs.readFileSync(path.join(ART, f)).toString('base64');
    // Looked at enlarged: at that size the art itself is bright there (a stripe, a dot, a ring, a word, Family Budget's
    // own rim), not a cut corner. In WebKit at 1x a trace of the cut corner greys that rim at one corner: too faint to see. Named by size, so the same corner is still checked at every size not named.
    const ITSELF = ['row:budget-vs-actual-icon.webp@0', 'row:budget-vs-actual-icon.webp@2', 'under:budget-vs-actual-icon.webp@0',
      'under:budget-vs-actual-icon.webp@2', 'under:refund-desk-icon.webp@1', 'page:budget-vs-actual-icon.webp@0', 'page:budget-vs-actual-icon.webp@2', 'page-phone:budget-vs-actual-icon.webp@0', 'page-phone:budget-vs-actual-icon.webp@2', 'page-phone:family-budget-icon.webp@3',
      'row:family-budget-icon.webp@3', 'page:family-budget-icon.webp@2', 'page:family-budget-icon.webp@3',
      'threes:slide-maker-tile.webp@2', 'threes-phone:slide-maker-tile.webp@2', 'threes-wide:slide-maker-tile.webp@2',
      'threes-phone:month-end-close-tile.webp@3', 'threes:refund-desk-tile.webp@3', 'threes-wide:refund-desk-tile.webp@3', 'shots:refund-desk-tile.webp@3', 'shots-phone:bug-triage-tile.webp@3', 'shots-phone:slide-maker-tile.webp@2'];
    const [arts, icons] = await ac.page.evaluate(() => [Object.keys(MARKET_ART).length, Object.values(MARKET_ART).filter((a) => a.icon).length]);
    for (const size of ['row', 'under', 'page', 'page-phone', 'threes', 'threes-phone', 'threes-wide', 'hero-wide', 'hero', 'hero-phone', 'pair-phone', 'pair', 'shots', 'shots-phone']) {
      let seen = 0; const bad = [];
      for (const part of [0, 1, 2]) {   // a third at a time: all of them at 2x is taller than WebKit on Linux can photograph (32767)
      const boxes = await ac.page.evaluate(async ({ art, size, part }) => {
        const old = document.querySelector('[data-corners]'); if (old) old.remove();
        const host = document.createElement('div');
        host.dataset.corners = '1';
        host.style.cssText = 'position:absolute;left:0;top:0;z-index:99999;width:1240px;display:flex;flex-wrap:wrap;gap:12px;padding:12px;background:#0c0d0f';
        const own = (k) => ({ key: k, label: 'Team', look: null });
        const wrap = { row: ['', 56], under: ['mk-under', 40], page: ['mkd-icon', 128], 'page-phone': ['mkd-icon', 88] };
        const wide = { threes: [322, 'mk-threes', 'tile'], 'threes-phone': [229, 'mk-threes', 'tile'], 'threes-wide': [392, 'mk-threes', 'tile'], 'hero-wide': [1012, 'mk-heroes', 'hero'], 'hero-phone': [315, 'mk-heroes', 'hero'], 'pair-phone': [267, 'mk-pairs', 'hero'],
           hero: [996, 'mk-heroes', 'hero'], pair: [489, 'mk-pairs', 'hero'] };
        let html = '';
        for (const k of Object.keys(MARKET_ART).filter((_, i) => i % 3 === part)) {
          if (wrap[size]) { if (MARKET_ART[k].icon) html += '<div class="' + wrap[size][0] + '">' + marketApp(own(k)) + '</div>'; }
          else if (wide[size]) html += '<div class="' + wide[size][1] + '" style="display:block;width:' + wide[size][0] + 'px"><div class="mk-pic">' + marketArt(own(k), wide[size][2]) + '</div></div>';
          else {
            paintMarketShots(own(k));
            html += document.getElementById('mkd-shots').innerHTML;
          }
        }
        host.innerHTML = html;
        if (size === 'page-phone') host.querySelectorAll('.mk-app').forEach((e) => { e.style.width = '88px'; e.style.height = '88px'; });
        if (size === 'shots-phone') host.querySelectorAll('.mkd-shot').forEach((e) => { e.style.height = '9.5rem'; });
        document.body.appendChild(host);
        const imgs = [...host.querySelectorAll('img')];
        await Promise.all(imgs.map((i) => { const f = i.getAttribute('src').split('/').pop(); i.loading = 'eager'; i.src = art[f]; i.dataset.f = f; return i.decode(); }));
        return imgs.map((i) => {
          const frame = i.parentElement, r = frame.getBoundingClientRect(), b = host.getBoundingClientRect();
          const rad = getComputedStyle(frame).borderTopLeftRadius;
          const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight;
          const g = c.getContext('2d'); g.drawImage(i, 0, 0);
          const at = (x, y) => [...g.getImageData(x, y, 1, 1).data].slice(0, 3);
          const dim = getComputedStyle(i).filter === 'none' ? 1 : 0.8;   // a pale cover is dimmed on a dark page
          return { f: i.dataset.f, x: r.x - b.x, y: r.y - b.y, w: r.width, h: r.height, r: rad.endsWith('%') ? r.width * parseFloat(rad) / 100 : parseFloat(rad),
            corners: [at(0, 0), at(c.width - 1, 0), at(0, c.height - 1), at(c.width - 1, c.height - 1)].map((p) => p.map((v) => v * dim)) };
        });
      }, { art, size, part });
      const shot = (await ac.page.locator('[data-corners]').screenshot()).toString('base64');
      bad.push(...(await ac.page.evaluate(async ({ shot, boxes }) => {
        const im = new Image(); im.src = 'data:image/png;base64,' + shot; await im.decode();
        const c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight;
        const g = c.getContext('2d'); g.drawImage(im, 0, 0);
        const k = im.naturalWidth / document.querySelector('[data-corners]').getBoundingClientRect().width;
        const d = g.getImageData(0, 0, c.width, c.height).data;
        const px = (x, y) => { const i = (Math.round(y * k) * c.width + Math.round(x * k)) * 4; return [d[i], d[i + 1], d[i + 2]]; };
        const lum = (p) => (p[0] * 3 + p[1] * 6 + p[2]) / 10;
        const out = [];
        for (const b of boxes) {
          const R = b.r;
          [[b.x + R, b.y + R, -1, -1], [b.x + b.w - R, b.y + R, 1, -1], [b.x + R, b.y + b.h - R, -1, 1], [b.x + b.w - R, b.y + b.h - R, 1, 1]].forEach(([cx, cy, sx, sy], n) => {
            if (Math.min(...b.corners[n]) < 140) return;   // this corner of the file is not pale
            let hit = 0;
            for (let a = 15; a <= 75; a += 5) {
              const t = a * Math.PI / 180, q = (m) => px(cx + sx * m * Math.cos(t), cy + sy * m * Math.sin(t));
              const inner = lum(q(R - Math.max(4, R * 0.25)));
              if ([0.5, 1, 1.5, 2].some((m) => lum(q(R - m)) - inner > 30)) hit += 1;
            }
            if (hit >= 4) out.push(b.f + '@' + n);
          });
        }
        return out;
      }, { shot, boxes })).filter((b) => !ITSELF.includes(size + ':' + b)));
      seen += boxes.length;
      }
      const want = /^shots/.test(size) ? arts * 2 : ['row', 'under', 'page', 'page-phone'].includes(size) ? icons : arts;
      chk(want > 30 && seen === want && bad.length === 0, `${name} ${dpr}x: #11201 ${size}: no picture shows its file's pale corners (${seen} pictures)`, bad.length + ' ' + bad.slice(0, 8).join(' '));
    }
    await ac.browser.close();
    }
    ran += 1;
  }
  chk(ran === 2, 'precondition: both engines ran', String(ran));
  console.log(fail.length ? `${fail.length} check(s) FAILED` : 'all checks passed');
  process.exit(fail.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });

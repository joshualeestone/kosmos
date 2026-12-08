'use strict';
// Browser-check-surface: alist-grouphdr alist-newagent openAddMemberModal setAgentsGrouped AGENTS_GROUPED alist-emptymembers pjMemberHasIt pj-notyet am-modal pjcard-members
// (#2518) the distinctive web/index.html tokens this check asserts: the grouped consolidated
// agents list's "Other Agents" sub-header + its New-agent +, and the functions that switch the
// top rail head to "Project Members" and open the add-member modal from the rail. A change to any
// of them must update this check at PR time.
/* #3387 (Josh, feedback 2026-09-21): in the CONSOLIDATED view with a project open, the agents
 * column head reads "Project Members" (was "Agents") and its top + adds an EXISTING agent to that
 * project (opens the shared add-member modal); a new "Other Agents" sub-header (in place of the old
 * plain rule) carries its OWN + that CREATES a new agent. Everywhere else the head stays "Agents"
 * and the top + is New agent. This drives the SHIPPED paintAgentList grouping + the #rail-agents-new
 * handler + openAddMemberModal against a real fixture in the real page.
 *
 * Run: NODE_PATH=$HOME/work/pw-runtime/node_modules node docs/browser-checks/render-project-members-3387.js
 *      (HEADED=0 on a machine with no console session)
 */
const path = require('node:path');
const { chromium } = require('playwright');
const { isFilePageNoise } = require('./lib-file-console.js'); // #9161: one pattern for file:// start-up fetch noise
const PAGE = 'file://' + path.join(path.resolve(__dirname, '..', '..'), 'web', 'index.html');

const problems = [];
let pass = 0;
function ok(name, cond, detail) { if (cond) pass += 1; else problems.push(name + (detail ? ' -- ' + detail : '')); }

(async () => {
  const browser = await chromium.launch({ headless: process.env.HEADED === '0', ignoreDefaultArgs: ['--hide-scrollbars'] });
  for (const theme of ['light', 'dark']) {
    // 1280px clears the 960px consolidated floor, so layoutConsolidated() is true.
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, colorScheme: theme });
    page.on('pageerror', (e) => problems.push(`[${theme}] pageerror: ${e.message}`));
    // The shared grouped fixture is defined here (runs on every navigation) rather than eval'd from a
    // stringified function: a consolidated board with project 'k' holding mem-1/mem-2 and a board of
    // two members + two outsiders. running:false rows render from record fields only. setInterval is
    // stubbed so no background poll repaints under an assertion.
    await page.addInitScript(() => {
      window.setInterval = () => 0;
      window.__setup3387 = function () {
        const mk = (id, name) => ({ id, name, parent: null, parentName: null, parentArchived: false, archived: false, summary: {}, agents: [], description: '', unread: 0 });
        PROJECTS = [mk('k', 'Kosmos')];
        PJ_SORT = 'az';
        const fr = document.getElementById('firstrun'); if (fr) fr.hidden = true;
        document.documentElement.setAttribute('data-layout', 'consolidated');
        PJ_CURRENT = 'k';
        showTab('projects');
        const proj = pjById('k');
        proj.agents = [{ sessionName: 'mem-1' }, { sessionName: 'mem-2' }];
        const a = (s) => ({ sessionName: s, name: s, role: '', running: false, state: 'stopped', context: null });
        LAST = [a('out-a'), a('mem-1'), a('out-b'), a('mem-2')];
        paintAgentList();
      };
    });
    page.on('console', (m) => {
      if (m.type() !== 'error') return;
      const x = m.text();
      if (isFilePageNoise(x)) return;
      problems.push(`[${theme}] console: ${x}`);
    });
    const t = `[${theme}]`;

    // 1) GROUPED: the head renames, the sub-header appears, and the top + is repurposed.
    await page.goto(PAGE);
    const grouped = await page.evaluate(() => {
      window.__setup3387();
      const kids = [...document.getElementById('alist').children];
      const hdr = kids.find((k) => k.classList && k.classList.contains('alist-grouphdr')) || null;
      const plus = document.getElementById('rail-agents-new');
      return {
        railName: (document.querySelector('#rail-agents .railname') || {}).textContent,
        plusLabel: plus ? plus.getAttribute('aria-label') : null,
        plusTitle: plus ? plus.title : null,
        hdrAt: kids.findIndex((k) => k.classList && k.classList.contains('alist-grouphdr')),
        total: kids.length,
        hdrLabel: hdr ? (hdr.querySelector('.railname') || {}).textContent : null,
        hdrHasNewAgent: !!(hdr && hdr.querySelector('.alist-newagent')),
        // #3129: where the sub-header's rule starts and ends against the rail's own box (inside its border), and
        // where its label and + sit, so moving the rule cannot quietly move them.
        rule: (() => {
          if (!hdr) return null;
          const list = document.getElementById('alist');
          const al = list.getBoundingClientRect();
          const inner = { left: al.left + list.clientLeft, right: al.left + list.clientLeft + list.clientWidth };
          const r = hdr.getBoundingClientRect();
          const name = hdr.querySelector('.railname'); const add = hdr.querySelector('.alist-newagent');
          return { left: +(r.left - inner.left).toFixed(1), right: +(inner.right - r.right).toFixed(1),
            border: getComputedStyle(hdr).borderTopWidth,
            name: name ? +(name.getBoundingClientRect().left - inner.left).toFixed(1) : null,
            add: add ? +(inner.right - add.getBoundingClientRect().right).toFixed(1) : null };
        })(),
      };
    });
    // A throw inside evaluate rejects the promise and fails the run via the outer .catch, so
    // these assert the observed values directly rather than carrying a vestigial err flag.
    ok(t + ' #3387 the head reads "Project Members" while a project is grouped',
      grouped.railName === 'Project Members', JSON.stringify(grouped));
    ok(t + ' #3387 the top + is repurposed to add an existing agent (aria-label + title)',
      grouped.plusLabel === 'Add an agent to this project' && grouped.plusTitle === 'Add an agent to this project', JSON.stringify(grouped));
    ok(t + ' #3387 an "Other Agents" sub-header with its own + sits between members and the rest (index 2 of 5)',
      grouped.hdrAt === 2 && grouped.total === 5 && grouped.hdrLabel === 'Other Agents' && grouped.hdrHasNewAgent === true, JSON.stringify(grouped));
    // #3129 (Josh, 6.68): the rule runs the rail's full width, edge to edge (it stopped 14 px short on the left and
    // 10 on the right), and the label and its + did not move with it.
    ok(t + ' #3129 the "Other Agents" rule reaches both edges of the rail (0 px each side)',
      !!grouped.rule && grouped.rule.border === '1px' && Math.abs(grouped.rule.left) <= 0.5 && Math.abs(grouped.rule.right) <= 0.5, JSON.stringify(grouped.rule));
    ok(t + ' #3129 the label and its + stay where they were (14 px and 10 px in)',
      !!grouped.rule && Math.abs(grouped.rule.name - 14) <= 1 && Math.abs(grouped.rule.add - 10) <= 1, JSON.stringify(grouped.rule));
    // #3129 review 1: the open rail's -8px margins are taken back in the folded rail (fold-a), whose #alist has no side
    // padding. Without that reset the rule would spill 8px past each edge, a sideways scroll the hidden scrollbars hide.
    const folded = await page.evaluate(() => {
      document.body.classList.add('fold-a');
      const al = document.getElementById('alist');
      const hdr = [...al.children].find((k) => k.classList && k.classList.contains('alist-grouphdr')) || null;
      const box = al.getBoundingClientRect();
      const innerL = box.left + al.clientLeft;
      const innerR = innerL + al.clientWidth;
      const r = hdr ? hdr.getBoundingClientRect() : null;
      const out = { hdr: !!hdr, left: r ? +(r.left - innerL).toFixed(1) : null, right: r ? +(innerR - r.right).toFixed(1) : null,
        scroll: al.scrollWidth, client: al.clientWidth };
      document.body.classList.remove('fold-a');
      return out;
    });
    ok(t + ' #3129 folded, the rule still runs exactly edge to edge and the rail cannot scroll sideways',
      folded.hdr && Math.abs(folded.left) <= 0.5 && Math.abs(folded.right) <= 0.5 && folded.scroll <= folded.client, JSON.stringify(folded));

    // 2) The top + opens the shared add-member modal, scoped to this project, picker populated
    //    with the FREE agents (out-a, out-b), not the members.
    await page.goto(PAGE);
    const addExisting = await page.evaluate(() => {
      window.__setup3387();
      document.getElementById('rail-agents-new').click();
      const modal = document.getElementById('am-modal');
      // #3486: measure the modal's rendered BOX, not only the `hidden` attribute. See the
      // assertion below for why the attribute alone let a dead + ship.
      const boxEl = modal ? modal.querySelector('.rm-box') : null;
      const boxRect = boxEl ? boxEl.getBoundingClientRect() : null;
      const sel = document.getElementById('pj-one-add');
      const opts = sel ? [...sel.options].map((o) => o.value).filter(Boolean) : [];
      return {
        modalOpen: modal ? modal.hidden === false : null,
        modalRenderedW: boxRect ? Math.round(boxRect.width) : 0,
        modalRenderedH: boxRect ? Math.round(boxRect.height) : 0,
        toProject: (document.getElementById('am-project') || {}).textContent,
        freeOptions: opts,
      };
    });
    ok(t + ' #3387 the top + opens the add-member modal for the open project',
      addExisting.modalOpen === true && addExisting.toProject === 'Kosmos', JSON.stringify(addExisting));
    // #3486 (Josh, live 0.6.89): the modal must RENDER ON SCREEN, not merely flip its `hidden`
    // attribute. It was authored inside .pjcard-members, which #3305 hides with display:none in
    // the consolidated view; display:none on an ancestor suppresses the whole subtree, so the
    // fixed-position modal had hidden===false AND a 0x0 box -- the "Project Members +" that opened
    // nothing. Assertion 2 above (hidden===false) PASSED through the entire bug because the attribute
    // flips regardless of the ancestor's display. This reads the box's real dimensions, so it fails
    // on the suppressed modal and passes once the modal is authored at the top level, out of the card.
    ok(t + ' #3486 the add-member modal RENDERS on screen in consolidated (real dimensions, not just hidden=false)',
      addExisting.modalRenderedW > 200 && addExisting.modalRenderedH > 80, JSON.stringify(addExisting));
    ok(t + ' #3387 the modal picker offers the free agents (not the members)',
      addExisting.freeOptions.length === 2 && addExisting.freeOptions.includes('out-a') && addExisting.freeOptions.includes('out-b')
        && !addExisting.freeOptions.includes('mem-1'), JSON.stringify(addExisting));

    // 3) The "Other Agents" + does the DIFFERENT thing: it opens the create-new-agent flow, and
    //    does NOT open the add-member modal. (Proves the two +s are distinct actions.)
    await page.goto(PAGE);
    const otherPlus = await page.evaluate(() => {
      window.__setup3387();
      document.querySelector('.alist-newagent').click();
      return {
        createShown: document.getElementById('panel-create').hidden === false,
        modalStillHidden: document.getElementById('am-modal').hidden === true,
      };
    });
    ok(t + ' #3387 the "Other Agents" + opens the create-new-agent flow (not the add-member modal)',
      otherPlus.createShown === true && otherPlus.modalStillHidden === true, JSON.stringify(otherPlus));

    // 4) CONTROL: no project open -> the head is back to "Agents", no sub-header, and the top +
    //    opens create (never the add-member modal).
    await page.goto(PAGE);
    const control = await page.evaluate(() => {
      const mk = (id, name) => ({ id, name, parent: null, parentName: null, parentArchived: false, archived: false, summary: {}, agents: [], description: '', unread: 0 });
      PROJECTS = [mk('k', 'Kosmos')]; PJ_SORT = 'az';
      const fr = document.getElementById('firstrun'); if (fr) fr.hidden = true;
      document.documentElement.setAttribute('data-layout', 'consolidated');
      PJ_CURRENT = null;
      showTab('agents');
      const a = (s) => ({ sessionName: s, name: s, role: '', running: false, state: 'stopped', context: null });
      LAST = [a('x'), a('y')];
      paintAgentList();
      const railName = (document.querySelector('#rail-agents .railname') || {}).textContent;
      const plusLabel = document.getElementById('rail-agents-new').getAttribute('aria-label');
      const hdrs = [...document.getElementById('alist').children].filter((k) => k.classList && k.classList.contains('alist-grouphdr')).length;
      document.getElementById('rail-agents-new').click();
      return {
        railName, plusLabel, hdrs,
        createShown: document.getElementById('panel-create').hidden === false,
        modalHidden: document.getElementById('am-modal').hidden === true,
      };
    });
    ok(t + ' #3387 CONTROL: with no project open the head reads "Agents" and there is no sub-header',
      control.railName === 'Agents' && control.plusLabel === 'New agent' && control.hdrs === 0, JSON.stringify(control));
    ok(t + ' #3387 CONTROL: with no project open the top + opens create, never the add-member modal',
      control.createShown === true && control.modalHidden === true, JSON.stringify(control));

    // 5) TRANSITION grouped -> empty board: if the whole board empties while a project is still
    //    open, paintAgentList's empty-board early return must still revert the head to "Agents" and
    //    drop the sub-header. Guards the setAgentsGrouped(false) call in that early-return branch
    //    specifically, entered straight from the grouped state (the one path no other assertion hits).
    await page.goto(PAGE);
    const groupedThenEmpty = await page.evaluate(() => {
      window.__setup3387();                            // establishes the grouped "Project Members" state
      const wasGrouped = (document.querySelector('#rail-agents .railname') || {}).textContent === 'Project Members';
      BOARD_SEEN = true;                               // the board was seen, then emptied (not a cold start)
      LAST = [];                                       // whole board goes empty, project still open
      paintAgentList();
      return {
        wasGrouped,
        railName: (document.querySelector('#rail-agents .railname') || {}).textContent,
        plusLabel: document.getElementById('rail-agents-new').getAttribute('aria-label'),
        hdrs: [...document.getElementById('alist').children].filter((k) => k.classList && k.classList.contains('alist-grouphdr')).length,
        hasEmpty: !!document.getElementById('alist').querySelector('.pj-empty'),
      };
    });
    ok(t + ' #3387 grouped -> empty board reverts the head to "Agents", drops the sub-header, and draws the empty state',
      groupedThenEmpty.wasGrouped === true && groupedThenEmpty.railName === 'Agents'
        && groupedThenEmpty.plusLabel === 'New agent' && groupedThenEmpty.hdrs === 0
        && groupedThenEmpty.hasEmpty === true, JSON.stringify(groupedThenEmpty));

    // 6) TRANSITION grouped -> failed poll: tick()'s catch writes the "could not refresh" state into
    //    #alist, which shows no rows, so the head must revert to "Agents" there too. Guards the
    //    setAgentsGrouped(false) added to the failure branch (the genuine empty-board path already
    //    had it, and the two same-looking empty lists must not disagree on the head/+ state).
    await page.goto(PAGE);
    const groupedThenFail = await page.evaluate(async () => {
      window.__setup3387();                            // grouped "Project Members"
      const wasGrouped = (document.querySelector('#rail-agents .railname') || {}).textContent === 'Project Members';
      window.fetch = () => Promise.reject(new Error('simulated poll failure'));   // the next poll fails
      await tick();                                    // its catch writes boardEmpty() into #alist
      return {
        wasGrouped,
        railName: (document.querySelector('#rail-agents .railname') || {}).textContent,
        plusLabel: document.getElementById('rail-agents-new').getAttribute('aria-label'),
        hdrs: [...document.getElementById('alist').children].filter((k) => k.classList && k.classList.contains('alist-grouphdr')).length,
      };
    });
    ok(t + ' #3387 a failed poll while grouped reverts the head to "Agents" and drops the sub-header',
      groupedThenFail.wasGrouped === true && groupedThenFail.railName === 'Agents'
        && groupedThenFail.plusLabel === 'New agent' && groupedThenFail.hdrs === 0, JSON.stringify(groupedThenFail));

    // 7) GROUPED with NO other agents: every visible board agent is already a member. The "Other
    //    Agents" sub-header and its create-new + must STILL render (drawn even when the rest list is
    //    empty), so creating a new agent stays reachable from the grouped state (plan design note).
    await page.goto(PAGE);
    const allMembers = await page.evaluate(() => {
      const mk = (id, name) => ({ id, name, parent: null, parentName: null, parentArchived: false, archived: false, summary: {}, agents: [], description: '', unread: 0 });
      PROJECTS = [mk('k', 'Kosmos')]; PJ_SORT = 'az';
      const fr = document.getElementById('firstrun'); if (fr) fr.hidden = true;
      document.documentElement.setAttribute('data-layout', 'consolidated');
      PJ_CURRENT = 'k'; showTab('projects');
      const proj = pjById('k');
      proj.agents = [{ sessionName: 'mem-1' }, { sessionName: 'mem-2' }];
      const a = (s) => ({ sessionName: s, name: s, role: '', running: false, state: 'stopped', context: null });
      LAST = [a('mem-1'), a('mem-2')];                 // every visible agent is a member; the rest is empty
      paintAgentList();
      const kids = [...document.getElementById('alist').children];
      const hdr = kids.find((k) => k.classList && k.classList.contains('alist-grouphdr')) || null;
      return {
        railName: (document.querySelector('#rail-agents .railname') || {}).textContent,
        total: kids.length,                            // 2 member rows + 1 sub-header = 3, nothing below it
        hdrLabel: hdr ? (hdr.querySelector('.railname') || {}).textContent : null,
        hdrHasNewAgent: !!(hdr && hdr.querySelector('.alist-newagent')),
        hdrIsLast: kids.length ? kids[kids.length - 1] === hdr : false,
      };
    });
    ok(t + ' #3387 grouped with no other agents still renders the "Other Agents" sub-header + its create + (create stays reachable)',
      allMembers.railName === 'Project Members' && allMembers.total === 3 && allMembers.hdrLabel === 'Other Agents'
        && allMembers.hdrHasNewAgent === true && allMembers.hdrIsLast === true, JSON.stringify(allMembers));

    // 8) FOCUS-RETURN for the new rail path: opening the add-member modal from the rail + and then
    //    closing it (amClose) returns focus to that +, so a keyboard user is left where they were.
    //    This is the new behaviour AM_OPENER adds. (The cross-opener staleness case a rail-open
    //    dismissed by pjView's direct hide, then a tab-view open+close is prevented STRUCTURALLY:
    //    both openers record themselves in AM_OPENER, so every amClose sees the opener it pairs with.
    //    It is not asserted here because the tab-view "Add member" button only lays out under the full
    //    project-detail paint this hermetic fixture does not run offsetParent would be null and the
    //    assertion inconclusive, which is worse than leaving it to the code + the reasoning above.)
    await page.goto(PAGE);
    const focusReturn = await page.evaluate(() => {
      window.__setup3387();                            // consolidated + project 'k' grouped
      const railVisible = document.getElementById('rail-agents-new').offsetParent !== null;
      document.getElementById('rail-agents-new').click();        // openAddMemberModal: AM_OPENER = rail +
      amClose();
      const afterRail = document.activeElement ? document.activeElement.id : null;
      return { railVisible, afterRail };
    });
    ok(t + ' #3387 fixture sanity: the rail + is on screen (else the focus assertion below is inconclusive)',
      focusReturn.railVisible === true, JSON.stringify(focusReturn));
    ok(t + ' #3387 focus returns to the rail + when the modal was opened from it and closed',
      focusReturn.afterRail === 'rail-agents-new', JSON.stringify(focusReturn));

    // 9) THE MISMATCH STATE (#3387b, Josh 2026-09-22): a project is open but NONE of its members are
    //    among the agents currently on the board. Before the fix this fell back to the flat "Agents"
    //    list and the top + reverted to New agent, so there was NO way to add an EXISTING agent to
    //    such a project (the dead + Josh reported). It must now STILL group on the open project: head
    //    "Project Members", the top + opens the add-member modal, and an empty-members hint stands in
    //    for the (empty) member rows so the section is guidance rather than a silent gap.
    await page.goto(PAGE);
    const mismatch = await page.evaluate(() => {
      const mk = (id, name) => ({ id, name, parent: null, parentName: null, parentArchived: false, archived: false, summary: {}, agents: [], description: '', unread: 0 });
      PROJECTS = [mk('k', 'Kosmos Growth')]; PJ_SORT = 'az';
      const fr = document.getElementById('firstrun'); if (fr) fr.hidden = true;
      document.documentElement.setAttribute('data-layout', 'consolidated');
      PJ_CURRENT = 'k'; showTab('projects');
      const proj = pjById('k');
      proj.agents = [{ sessionName: 'off-board-1' }, { sessionName: 'off-board-2' }];  // members NOT on the board
      const a = (s) => ({ sessionName: s, name: s, role: '', running: false, state: 'stopped', context: null });
      LAST = [a('on-board-a'), a('on-board-b')];         // board agents, none of them members of the project
      paintAgentList();
      const emptyHint = document.getElementById('alist').querySelector('.alist-emptymembers');
      document.getElementById('rail-agents-new').click();
      return {
        railName: (document.querySelector('#rail-agents .railname') || {}).textContent,
        emptyHintText: emptyHint ? emptyHint.textContent : null,
        modalOpen: document.getElementById('am-modal').hidden === false,
        addProject: (document.getElementById('am-project') || {}).textContent,
      };
    });
    ok(t + ' #3387b a project whose members are not on the board still groups as "Project Members"',
      mismatch.railName === 'Project Members', JSON.stringify(mismatch));
    ok(t + ' #3387b the top + opens the add-member modal for that project (the dead + Josh hit)',
      mismatch.modalOpen === true && mismatch.addProject === 'Kosmos Growth', JSON.stringify(mismatch));
    // The hint must NOT claim the project is empty here -- it HAS members (off-board-1/2), they are
    // just not on this board. Asserting the off-board wording guards the CLAUDE.md convention-5
    // accuracy (copy must not assert a state the data contradicts).
    ok(t + ' #3387b the empty-members hint tells the truth for off-board members (not "no agents yet")',
      !!mismatch.emptyHintText && /not on this board/.test(mismatch.emptyHintText)
        // #10536: either empty wording (a guest's "None of your agents are on this project yet." too).
        && !/agents (are )?on this project yet/i.test(mismatch.emptyHintText), JSON.stringify(mismatch));

    // 10) #3437 (Josh, 2026-09-22): the "has it" status line ("We cannot tell whether it has this
    //     yet", from pjMemberHasIt on an unknown instructions state) drops from the project members
    //     column (hideState true), where Josh wants name + role only, but STAYS in the Settings
    //     members list (hideState false). Both directions from ONE member prove the gate is
    //     conditional, not a blanket removal. Direct pjMember() calls: the shipped renderer, exact gate.
    await page.goto(PAGE);
    const hasItGate = await page.evaluate(() => {
      const m = { sessionName: 'unk-1', name: 'Helen of Troy', role: 'Project Manager',
        present: true, state: 'working', hasAvatar: false, told: {}, instructions: { state: 'unknown' } };
      const projCol = pjMember(m, false, true, true);    // hideState true  -> project members column
      const settings = pjMember(m, false, true, false);  // hideState false -> Settings members list
      const NOTYET = /pj-notyet|We cannot tell whether it has this yet/;
      return {
        projHasNotyet: NOTYET.test(projCol),
        settingsHasNotyet: NOTYET.test(settings),
        projHasName: projCol.indexOf('Helen of Troy') !== -1,
        projHasRole: projCol.indexOf('pj-member-role') !== -1,
      };
    });
    ok(t + ' #3437 the "has it" status line is gone from the project members column',
      hasItGate.projHasNotyet === false, JSON.stringify(hasItGate));
    ok(t + ' #3437 CONTROL: the "has it" line still shows in the Settings members list (gate is conditional, not a blanket removal)',
      hasItGate.settingsHasNotyet === true, JSON.stringify(hasItGate));
    ok(t + ' #3437 name + role still render in the project members column',
      hasItGate.projHasName === true && hasItGate.projHasRole === true, JSON.stringify(hasItGate));

    await page.close();
  }
  await browser.close();

  if (problems.length) {
    // Each problem on its own `FAIL`-prefixed line so tools/browser-checks.sh's run_one can grep
    // the reason out of the captured log and name the failing assertion, instead of the unquotable
    // `problems:\n  ...` blob that surfaces only "(no FAIL or error line)".
    for (const p of problems) console.error('  FAIL  ' + p);
    console.log('\n' + pass + ' passed, ' + problems.length + ' FAILED');
    process.exit(1);
  }
  console.log(pass + ' passed, problems: none');
})().catch((e) => { console.error(e); process.exit(1); });

// Browser-check-surface: pj-addmenu pj-addmenu-agent pj-addmenu-agent-sub pj-addmenu-outside fedinv-modal fedinv-label fedinv-email fedinv-kind-agent fedinv-make fedinv-msg fedinv-josh fedinv-code fedinv-copy fedinv-until fedinv-ok pjAddPlus fedInviteMake pj-fed-outside alist-fed-outside fedout-row fedout-act fedout-note mem-msg fedMembersLoad fedRemoveGo fedWithdraw pjFedMessage fedinv-copy-all fedinv-easier fedinv-status fedInviteCopyAll fedInviteText pj-mode-join pj-join-verify copyTextViaExec fedCopyText fedInviteCopyReset fedInviteCopy copyKeysWord copyKeysGlyph fedFirstName FEDINV_CLIP_HOLDS FEDINV_COPY_TOKEN FEDINV_COPY_TEXT FEDINV_COPY_BUSY FEDINV_BUSY_LINE fedInviteCopySaid PLUS_NAME_RULE fedInviteLongDate fedInviteSay FEDINV_SAY pj-invite-copy pj-invite-code pj-invite-status pjCopyInvite pjs-own-copy pjs-own-code pjs-own-msg pjsOwnCopy fedinv-whole selectForCopy selectAllKeysWord copyTextOrdered PJ_COPY_BUSY PJS_OWN_COPY_BUSY COPY_LATE_OLDER copyFocusStillOn
'use strict';
/**
 * kosmos#4649 slice A: inviting someone outside from the Members "+" (Mona's shots 01, 02, 03).
 *
 * WHAT THIS PINS, ARM BY ARM, AND WHY EACH CAN FAIL ON origin/main TODAY:
 *  A1  gate "show", tab view: the Members "+" opens a two-item menu ("Add one of your agents" with the
 *      local agents in its sub-line, "Invite someone outside" with its sub-line), and NOT #am-modal; the
 *      "+" says aria-expanded="true"; the menu sits below the "+" with its right edge on the "+"'s right
 *      edge; Escape closes it and puts focus back on the "+". Main: the "+" opens #am-modal directly and
 *      there is no #pj-addmenu.
 *  A2  "Add one of your agents" opens today's #am-modal, with a real box, in the tab view AND from the
 *      consolidated rail "+" (#rail-agents-new while the project's members are grouped). Main: no item.
 *  A3  gate NOT "show": the "+" opens #am-modal directly, no menu, and the outside item and the sheet are
 *      display:none. Its CONTROL is A1 (the same page with the gate "show" shows the item).
 *  A4  the sheet: an empty "Who is it for?" sends nothing and says so; a filled one with "Their agent"
 *      POSTs /api/federation/invite with `project` (the id), `label` and `invited_kind`, and NO
 *      `project_ref`. Main: no sheet.
 *  A5  the code screen: "Invite code for <label>", Josh's #3311 sentence verbatim (the same text as
 *      #pj-invite-msg), the code, "It works once, until Sunday, October 11." from expires_at; Copy copies
 *      it; Done closes and returns focus to the "+". The label input stops at 80 characters (typed, not
 *      set). Errors: a 409 not-owner shows pjFedMessage's sentence, a 502 shows the board's sentence as
 *      given, and the label is kept; a remote step-up 403 shows its sentence, a 403 without one the catch-all (#8700). Main: no sheet.
 *  A6  393 wide (a phone): the menu and both states of the sheet fit, with no sideways scroll.
 *  A7  the review's guards: Enter while a Make is answered sends nothing more, Enter while composing sends nothing;
 *      a scroll keeps the menu, Tab returns to its +; a passing signup reading closes nothing (the code step stays,
 *      the asking step stays and Make refuses there); federation off closes the sheet.
 *  A8  the sheet's ways out (backdrop and Escape on each step) and its Tab trap.
 *  A9  the sheet does not close while Make is answered, and shows the minted code.
 *  A12 the abort landing during the body read (headers in, body stalled) gives the same message.
 *  A11 a Make past its limit (shortened by the arm) says a code may still have been made; Make is live again.
 *  A10 a forced close mid-Make (federation off) does not leave the reopened sheet refusing to close; the menu
 *      closes when its project is switched.
 *
 * kosmos#4649 slice B: the owner's "From outside" section in Members (Mona's shots 07, 09, 10), Remove and
 * Withdraw, against Kitty's GET /api/federation/members, POST /api/federation/remove { project, edge_id } and
 * POST /api/federation/withdraw { project, invite_id }, all faked below (initStub). Each arm fails on
 * origin/main because main has no #pj-fed-outside, never asks /api/federation/members and has no remove or
 * withdraw route caller; the arm-specific control is named on each line.
 *  B1  one joined, one pending, one expired, one withdrawn, one removed, one null-label joined, one null-label
 *      pending, and one joined whose label is a local agent's name: the rows and sub-lines exactly as spec
 *      section 2 and Mona's Q-M2/Q-M3 answers say, in the board's order; withdrawn and removed absent; one
 *      "From outside" heading; no could-not-check line (checked_at is a number). Asked with ?project=k.
 *      Control: the same page with `invites: []` has no heading at all (B1b), so the heading is data-driven.
 *  B2  Remove opens #mem-modal with shot 09's title, Mona's no-agent body (spec G2), "Cancel" and
 *      "Remove Dana Ruiz" (.danger-btn); confirming POSTs exactly { project, edge_id }; after the 200 the dialog
 *      closes, the list is asked again and Dana's row is gone. Control: B3's 502 keeps it.
 *  B3  Remove 502: the dialog stays open with the board's sentence in #mem-msg and the row stays. Control: B2's
 *      200 removes it. Remove 404: the dialog closes, the board's sentence is shown under the list, and the list
 *      is asked again.
 *  B4  Withdraw 409 unsupported: POSTs { project, invite_id }, keeps the pending row, says the board's sentence
 *      with " on Oct 11" (Kitty's Q-K2) under that row, and does NOT ask the list again. 409 joined: says
 *      "Someone already joined with this code. Remove them instead." and asks again (the row is now joined).
 *      Control: each is the other's (one refetches, the other does not). 200: asked again, the row gone.
 *  B5  checked_at null: the one plain line "Kosmos could not check who has joined just now. This list may be out
 *      of date.", rows kept with no Withdraw and no Make a new code (the board then reports a joined person as
 *      pending or expired, and sends no joined rows). Control: B1 (a number) has no such line and offers both.
 *      A 404 draws nothing at all. A failed REFRESH (500) keeps the last rows with the same line; a failed FIRST
 *      load (no answer kept) shows the line and no outside rows, the project's own agents still listed. With
 *      shared:true an unchecked answer with no rows still says the line.
 *  B6  the outside disc is dashed and untinted (computed border-top-style dashed, transparent background), in
 *      light AND dark, including the row labelled "Ada", the name of a local agent (#3851). Control: the local
 *      Ada's own disc in the same Members card IS tinted, so the page does tint that name where it should.
 *  B7b a reply that lands after the sheet was force-closed still has the list asked again (the new row shows).
 *  B7c a Make given up on (the time limit) asks the list again too, since a code may still have been made.
 *  B7  an expired row's "Make a new code" opens the invite sheet with its label and kind filled in and focus on
 *      "Make an invite code"; making it asks the list again, and the expired row goes once a pending one has
 *      the same label. Control: before the new code, the expired row is listed (B1).
 *  B8  gate not "show": the members route is never asked and the section draws nothing. Control: B1.
 *  B10a a label that is not a name ("my sister") gets the they/their body, never "my's computer". Control: Dana's
 *       body says "Dana's computer".
 *  B10b the open project changed (PJ_CURRENT set directly) while a Remove is asked: the dialog closes, nothing is
 *       said, and the old project's list is not asked again. Control: B2. The real openProject path is B18g.
 *  B11c a passing signup reading leaves an open outside Remove open, and Remove pressed under it sends nothing.
 *  B11a consolidated layout: Withdraw pressed in the RAIL asks the board and says its 409 unsupported sentence
 *       there. Control: B4, the same answer in the tab layout.
 *  B15 focus across a tab rebuild (a) and a rail rebuild (b); focus on the "+" after a Remove (c); a Remove that a
 *      Cancel did not stop says it went through (d); a Withdraw nobody answers is given up on (e); the rows at 390 (f);
 *      Remove pressed in the rail (g); a late answer never pulls focus out of another dialog (h); a Remove nobody
 *      answers is given up on (i); a rail "Make a new code" cancelled after a rebuild returns focus to its row (j).
 *  B18 a first members load the network drops (a), Remove 403 (b), Remove not-owner (c), Withdraw unreachable (d),
 *      an older members reply after a newer one (e), a Remove answered after leaving and reopening the project (f),
 *      the same through the back chevron and reopening the SAME project (g), a not-owner refusal whose reload hides
 *      the section still shows its sentence (h).
 *  B16 owner:false and self_shared draw no From outside section. Control: the same invites as owner draw rows.
 *  B11b the gate leaving "show" while an outside Remove is open closes the dialog. Control: the dialog is open
 *       just before.
 *  B12  through the real gate path (fedGateStamp, not fedGateMembers): a project opened with the gate OFF asks
 *       nothing; the next stamp to "show" asks once for it and draws the section; a stamp back to off hides it.
 *       Control: B8, where the gate stays off and nothing is asked.
 *  B13  the shared #761 dialog after an outside Remove left a 502 showing and was cancelled: a local agent's
 *       minus opens it with no danger look, no stale message and a live button. Control: the 502 state just before.
 *  B14  after a Withdraw refusal, focus is on that row's Withdraw (not <body>) and the sentence is in #fed-live.
 *       Control: #fed-live is empty or absent before the action.
 *  B17  consolidated layout on a board with NO agents of its own: the rail still lists the project's people from
 *       outside (the Members card is hidden there). Control: B9, the same rows with agents on the board.
 *  B10c an unchecked answer (checked_at null, with rows) is asked again after 30 s, not before. Control: a
 *       checked answer is not asked again after the same 30 s.
 *  B9  consolidated layout: the same rows under the project's members in the rail (#alist-fed-outside), with
 *      the "Other Agents" sub-header still after them. Control: B1b's empty answer adds nothing to the rail.
 *
 * kosmos#4649 slice C: "Copy the invitation" on the code step (Mona's shot 03 button and line, shot 04's text, her
 * Q-M5 owner name). On origin/main (no invite sheet) the C block fails from its first arm. On slice B (no
 * #fedinv-copy-all) the C0 arms fail by assertion and the run then crashes in C1, waiting for #fedinv-copy-all;
 * nothing after that point runs there. The owner's name is the board's "You" name (/api/you, faked below as __you)
 * and the address is the ACCOUNT's name (owner_name on the owner's members answer, Kitty's follow-up), both read by
 * the page's own loaders (refreshYouName, fedMembersLoad), not set by hand. It is never this computer's own
 * address.
 *  C0  the code step reads as shot 03: "It works once, until Sunday, October 11. You can withdraw it from Members
 *      until Dana joins.", the Easier box naming Dana, and "Copy the invitation" as the primary (uprime) button
 *      after Done, with the bare-code Copy still there. A label that is not a name ("my sister") says "they join"
 *      and "they need". Control: the Dana line, the same code path with a name.
 *  C1  with the name and the address: Copy the invitation writes EXACTLY shot 04's text, "Maya Chen
 *      (maya.kosmosplus.com) invited you ...", and says Copied, then reverts. Control: the bare Copy, pressed
 *      first on the same screen, writes only the code.
 *  C1b only the owner's members answer names the address: a member's (owner: false) keeps the name alone. Control:
 *      owner: true prints it.
 *  C2  with no "You" name the text starts "maya.kosmosplus.com invited you" (and is otherwise the same); with a
 *      name but no owner_name (or one that is not a Kosmos+ name), "Maya Chen invited you"; with neither,
 *      "Someone invited you". Control: C1 with both.
 *  C3  the step words, read OUT OF the copied invitation (not typed again here), each exist as a visible label on
 *      the page's own path: "+ Add Project" on the Projects list, "Join a project" on the Add Project
 *      screen it opens, "Verify" on the join step that opens. A later rename of either side fails here. Control:
 *      the same finder, given a phrase the page does not have ("Join a shared project"), finds nothing.
 *  C4  writeText rejecting AND select-and-copy failing: the message line says "Kosmos could not copy the
 *      invitation, so it is selected below. ...", the whole invitation shows in #fedinv-whole, all selected, with focus
 *      in it (#5275 slice 2), the button keeps its words, the sheet stays open, and nothing throws. Control: C1 says
 *      Copied; C4b, a copy that worked, hides the field. C6 covers focus moved away during the wait.
 *  C5  a page loaded as Windows (navigator.platform Win32) names Ctrl C and Ctrl+C in the copy-yourself lines;
 *      control: the same page loaded as a Mac (MacIntel) names Command C and the Command glyph.
 *  C5b on a Windows page the bare Copy's real refusal renders "Press Ctrl+C to copy" and "... press Ctrl C.".
 *  C6  a clipboard that never answers: nothing said while it waits, the bare Copy ignored, the 3 s limit's refusal,
 *      then the late write lands and the line says Copied.
 *  C7  a held write landing after a newer, successful copy on the other button: the line says what the clipboard
 *      now holds. Control: C6. C7b: the same with the SAME button (same text): the line keeps the newer "Copied".
 *      C7c: the same button, both presses refused: the stale write that lands turns the refusal into "Copied".
 *      C7d: the other direction: a held bare-code write landing after a newer invitation copy names the code alone.
 *      (C7b fails if the stale write prints the "finished late" line, or leaves the line anything but
 *      "Invitation copied."; it cannot tell silence from a second Copied.)
 *  C9e the stubbed select-and-copy fires the copy event as a real one does; the record survives its own event.
 *  C9  the clipboard-holds record through its real listeners (blur, copy events) and an in-time write, and a held
 *      write from a closed sheet landing under a new code.
 *  C8  the sheet's own type inside #panel-projects: its title is the size of another dialog's .rm-title (the add-
 *      agent dialog's), and its fields carry no hairline (border-top-width 0). Control: a .field outside the sheet
 *      keeps its hairline.
 *  C4b writeText rejecting but select-and-copy working (plusCopyViaExec's pattern): the exact invitation is
 *      selected and copied, and the button says Copied. Control: C4, the same press with the fallback failing.
 *
 * HERMETIC: web/index.html over file://, every route answered by the stub below (render-pj-clear-2575's
 * pattern: the stub's own /api/projects carries the seeded project, so a late startup poll cannot wipe
 * it; every catch-all reply carries the fixture's gate fields, so a late status poll cannot restamp the
 * gate under an arm). The timezone is pinned to UTC so the long date is fixed. Chromium only, like its
 * federation neighbours (render-fed-plus-gate, render-fed-external-3311).
 *
 * Not part of `npm test`: it needs a browser. See README.md in this directory.
 *
 *   NODE_PATH="$HOME/work/pw-runtime/node_modules" HEADED=0 node docs/browser-checks/render-federation-invite-4649.js
 */

const nodePath = require('node:path');
const { pastFirstRun } = require('./lib-past-firstrun.js'); // kosmos#9519
const { PHONE } = require('./lib-phone');   // kosmos#9783: a phone is narrow AND touch

let playwright;
try { playwright = require('playwright'); }
catch {
  console.log('render-federation-invite-4649: playwright is not on NODE_PATH - SKIPPED, not passed.');
  process.exit(0);
}

const PAGE = 'file://' + nodePath.join(__dirname, '..', '..', 'web', 'index.html');
// Chromium reports the host's platform, so a check run on a Mac expects the Mac's copy keys (C4's line).
const ON_MAC = process.platform === 'darwin';
const SHOW = { sourceChannel: 'prod', federationLive: true, kosmos_plus: true };
const OFF = { sourceChannel: 'prod', federationLive: false, kosmos_plus: true };
// Sunday, October 11, 2026, 12:00 UTC (the page runs in UTC, below).
const EXPIRES = Date.UTC(2026, 9, 11, 12, 0, 0) / 1000;
const CODE = 'JrKnrXIraC_OmCrVTWCj2CCebdrOuTHb9Nrd7tDLdec.D4myQso2xpsgeYrm';
const JOSH = 'To connect external Kosmos users or their agents, give them this code to enter when joining an external project on Kosmos:';

const problems = [];
/* Ternary emit shape (render-pj-clear-2575's check()): a PASS/FAIL result line. */
function check(name, pass, detail) {
  if (!pass) problems.push(name);
  console.log((pass ? 'PASS  ' : 'FAIL  ') + name + (detail ? '  ' + detail : ''));
}

// #5373: a wait that times out still falls through to its assertion; this prints the line it was called from, so a
// wait aimed at the wrong thing shows in the run output rather than passing as a silent 4 s sleep. Call it inline, as
// the catch's argument: it names the line that calls it.
function waitNote() {
  const at = (new Error().stack.split('\n')[2] || '').trim().replace(/^.*[\\/]/, '').replace(/\)$/, '');
  return () => console.log('NOTE  a wait timed out and the arm read anyway: ' + at);
}

function initStub(cfg) {
  window.setInterval = () => 0;   // no background poll repaints under an arm
  window.__fed = cfg.fed;
  window.__posts = [];
  window.__inviteDelay = 0;
  window.__inviteAnsweredAt = -1;   // B7b reads it
  window.__inviteBodyStall = false;
  window.__copied = [];
  window.__invite = { status: 200, body: { code: cfg.code, expires_at: cfg.expires, invite_id: 'inv-1' } };
  window.__project = { id: 'k', name: 'Spring launch', parent: null, archived: false, description: '',
    agents: [{ sessionName: 'ada', name: 'Ada' }, { sessionName: 'basil', name: 'Basil' }], summary: {}, unread: 0 };
  /* Slice B's routes. The default members answer lists nobody, so the slice A arms see no section. */
  window.__members = { status: 200, body: { owner: true, sealed: false, invites: [], checked_at: 1791115200 } };
  window.__memberUrls = [];
  window.__remove = { status: 200, body: { removed: true } };
  window.__removes = [];
  window.__withdraw = { status: 200, body: { withdrawn: true } };
  window.__withdraws = [];
  window.__answerDelay = 0;
  window.__computers = null;    // slice C's C2 plants this computer's address here, to prove it is never printed
  /* Slice C's Copy the invitation tries select-and-copy FIRST. A real execCommand would copy past the stubbed
     clipboard, so it is stubbed too: it records what it would copy and fails unless an arm sets __execOk. A copy
     that succeeds fires the copy event first, as a real one does, so the page's copy listener runs in its real
     order (C9e pins that order). */
  window.__execOk = false;
  window.__execTexts = [];
  document.execCommand = (cmd) => {
    if (cmd !== 'copy') return false;
    const a = document.activeElement;
    window.__execTexts.push(a && typeof a.value === 'string' ? a.value : null);
    if (window.__execOk !== true) return false;
    document.dispatchEvent(new Event('copy', { bubbles: true }));
    return true;
  };
  window.__you = null;          // slice C: /api/you's `you` ({ name }); null leaves it to the catch-all (no name)
  window.__unhandled = [];
  window.addEventListener('unhandledrejection', (e) => { window.__unhandled.push(String(e.reason && e.reason.message || e.reason)); });
  const a = (s, name) => ({ sessionName: s, name, role: '', running: false, state: 'stopped', context: null });
  window.__agents = [a('ada', 'Ada'), a('basil', 'Basil'), a('cleo', 'Cleo')];
  const enc = (status, o) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });
  window.fetch = async (url, opts) => {
    const u = String(url);
    const method = String((opts && opts.method) || 'GET').toUpperCase();
    if (u.includes('/api/federation/invite')) {
      let body = null;
      try { body = JSON.parse(String((opts && opts.body) || 'null')); } catch { body = 'unreadable'; }
      window.__posts.push({ url: u, method, body });
      // A7a holds one in flight; like a real fetch, an aborted signal rejects it with an AbortError (A11).
      if (window.__inviteDelay) {
        await new Promise((r, no) => {
          const t = setTimeout(r, window.__inviteDelay);
          const sig = opts && opts.signal;
          if (sig) sig.addEventListener('abort', () => { clearTimeout(t); const e = new Error('aborted'); e.name = 'AbortError'; no(e); });
        });
      }
      window.__inviteAnsweredAt = window.__memberUrls.length;
      // A12: the headers arrive, the body stalls, and (like a real fetch) the abort errors the body stream.
      if (window.__inviteBodyStall) {
        const sig = opts && opts.signal;
        const stream = new ReadableStream({ start(c) { if (sig) sig.addEventListener('abort', () => { const e = new Error('aborted'); e.name = 'AbortError'; c.error(e); }); } });
        return new Response(stream, { status: 200, headers: { 'content-type': 'application/json' } });
      }
      return enc(window.__invite.status, window.__invite.body);
    }
    if (u.includes('/api/federation/members')) {
      window.__memberUrls.push(u);
      // B18: 'throw' fails like a dropped connection; a queued { answer, delay } answers late (sequencing).
      if (Array.isArray(window.__membersQueue) && window.__membersQueue.length) {
        const q = window.__membersQueue.shift();
        await new Promise((r) => setTimeout(r, q.delay || 0));
        return enc(q.answer.status, q.answer.body);
      }
      if (window.__members === 'throw') throw new TypeError('Failed to fetch');
      return enc(window.__members.status, window.__members.body);
    }
    for (const [route, log, key] of [['/api/federation/remove', '__removes', '__remove'], ['/api/federation/withdraw', '__withdraws', '__withdraw']]) {
      if (!u.includes(route)) continue;
      let body = null;
      try { body = JSON.parse(String((opts && opts.body) || 'null')); } catch { body = 'unreadable'; }
      window[log].push({ method, body });
      // B10b holds one in flight; like a real fetch, an aborted signal rejects it with an AbortError (B15e).
      if (window.__answerDelay) {
        await new Promise((r, no) => {
          const t = setTimeout(r, window.__answerDelay);
          const sig = opts && opts.signal;
          if (sig) sig.addEventListener('abort', () => { clearTimeout(t); const e = new Error('aborted'); e.name = 'AbortError'; no(e); });
        });
      }
      if (window[key] === 'throw') throw new TypeError('Failed to fetch');   // B18: a dropped connection
      return enc(window[key].status, window[key].body);
    }
    if (/\/api\/you(\?|$)/.test(u) && window.__you) return enc(200, Object.assign({ ok: true, agents: window.__agents }, window.__fed, { you: window.__you }));
    if (u.includes('/api/remote/computers') && window.__computers) return enc(200, window.__computers);   // C2's planted address
    if (/\/api\/projects(\?|$)/.test(u) && method === 'GET') return enc(200, { ok: true, projects: [window.__project] });
    // kosmos#7365 slice 2: the room's read is answered as a room (no rows), so the room does not say it could not be read.
    if (/\/api\/project\/[^/]+\/room(\?|$)/.test(u) && method === 'GET') return enc(200, { ok: true, rows: [], olderCount: 0, olderCursor: null });
    return enc(200, Object.assign({ ok: true, agents: window.__agents }, window.__fed));
  };
  try {
    Object.defineProperty(navigator, 'clipboard', { configurable: true,
      value: { writeText: async (t) => { window.__copied.push(String(t)); } } });
  } catch { /* the copy arm reports it */ }
}

/* Put the open project on screen in the given layout, the gate stamped from the fixture. */
async function openProjectIn(page, layout) {
  await page.evaluate((layout) => {
    const fr = document.getElementById('firstrun'); if (fr) fr.hidden = true;
    document.querySelectorAll('body > [inert]').forEach((el) => el.removeAttribute('inert'));
    fedGateStamp(window.__fed);
    document.documentElement.setAttribute('data-layout', layout);
    PROJECTS.length = 0;
    PROJECTS.push(window.__project);
    LAST = window.__agents.slice();
    PJ_CURRENT = 'k';
    showTab('projects');
    openProject('k');
    if (layout === 'consolidated' && typeof paintAgentList === 'function') paintAgentList();
  }, layout);
  await page.waitForTimeout(250);
}

const read = (page) => page.evaluate(() => {
  const vis = (el) => !!el && el.getClientRects().length > 0 && getComputedStyle(el).display !== 'none' && getComputedStyle(el).visibility !== 'hidden';
  const box = (el) => { if (!vis(el)) return null; const r = el.getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right), t: Math.round(r.top), b: Math.round(r.bottom), w: Math.round(r.width), h: Math.round(r.height) }; };
  const menu = document.getElementById('pj-addmenu');
  const items = menu ? [...menu.querySelectorAll('.pj-addmenu-it')].filter(vis).map((b) => ({
    id: b.id,
    head: [...b.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').trim(),
    sub: (b.querySelector('small') || {}).textContent || '',
  })) : null;
  const am = document.querySelector('#am-modal .rm-box');
  const inv = document.querySelector('#fedinv-modal .rm-box');
  return {
    menuExists: !!menu, menuBox: box(menu), items,
    amBox: box(am), invBox: box(inv),
    outsideDisplay: document.getElementById('pj-addmenu-outside') ? getComputedStyle(document.getElementById('pj-addmenu-outside')).display : 'MISSING',
    invDisplay: document.getElementById('fedinv-modal') ? getComputedStyle(document.getElementById('fedinv-modal')).display : 'MISSING',
    focus: document.activeElement ? document.activeElement.id : null,
    vw: document.documentElement.clientWidth,
    overflowX: document.documentElement.scrollWidth - window.innerWidth,
  };
});
const closeAll = (page) => page.evaluate(() => {
  if (typeof pjAddMenuClose === 'function') pjAddMenuClose(false);
  const inv = document.getElementById('fedinv-modal'); if (inv) inv.hidden = true;
  const am = document.getElementById('am-modal'); if (am) am.hidden = true;
});

(async () => {
  let browser;
  try { browser = await playwright.chromium.launch({ headless: process.env.HEADED === '0' }); }
  catch (err) {
    console.error('FAIL  render-federation-invite-4649: could not start a browser'
      + (process.env.HEADED === '0' ? '.' : ' (headed; try HEADED=0).'));
    console.error('  ' + (err && err.message ? err.message.split('\n')[0] : err));
    process.exit(1);
  }
  const newPage = async (width, fed, platform) => {
    const ctx = await browser.newContext({ viewport: { width, height: 900 }, ...(width <= 640 ? PHONE : {}), timezoneId: 'UTC', locale: 'en-US' });
    await ctx.addInitScript(() => { try { localStorage.setItem('kosmos.switcherTipSeen', '1'); } catch {} });   // #6403: the switcher's one-time tip is not this check's subject
    // C5: a page that believes it runs on another platform (MSG_MENU_MAC is read once, at load).
    if (platform) await ctx.addInitScript((p) => { Object.defineProperty(navigator, 'platform', { configurable: true, get: () => p }); }, platform);
    await ctx.addInitScript(initStub, { fed, code: CODE, expires: EXPIRES });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => check('no page error', false, e.message));
    await page.goto(PAGE);
    await pastFirstRun(page);
    return { ctx, page };
  };

  /* ---------------- A1, A2 (tab), A4, A5: desktop, tab view, gate "show" ---------------- */
  {
    const { ctx, page } = await newPage(1280, SHOW);
    await openProjectIn(page, 'tabs');
    const before = await read(page);
    check('A1 setup: the Members "+" is on screen and nothing is open yet',
      before.amBox === null && before.menuBox === null, JSON.stringify({ am: before.amBox, menu: before.menuBox }));

    await page.click('#pj-add-member');
    let s = await read(page);
    const plus = await page.$eval('#pj-add-member', (b) => { const r = b.getBoundingClientRect(); return { r: Math.round(r.right), b: Math.round(r.bottom), expanded: b.getAttribute('aria-expanded'), haspopup: b.getAttribute('aria-haspopup') }; });
    check('A1 the "+" opens the menu, not #am-modal', s.menuBox !== null && s.amBox === null, JSON.stringify({ menu: s.menuBox, am: s.amBox }));
    check('A1 the menu has both items, Mona\'s words exactly',
      !!s.items && s.items.length === 2
      && s.items[0].head === 'Add one of your agents' && s.items[0].sub === 'Ada, Basil and the rest of your team'
      && s.items[1].head === 'Invite someone outside' && s.items[1].sub === 'A person, or their agent, on their own Kosmos',
      JSON.stringify(s.items));
    check('A1 the "+" says it opens a menu and that it is open', plus.haspopup === 'menu' && plus.expanded === 'true', JSON.stringify(plus));
    const card = await page.$eval('.pjcard-members', (c) => { const r = c.getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right) }; });
    check('A1 the menu sits below the "+", right edges aligned, inside the Members card and the window',
      !!s.menuBox && Math.abs(s.menuBox.r - plus.r) <= 2 && s.menuBox.t >= plus.b && s.menuBox.l >= card.l - 1 && s.menuBox.r <= card.r + 1
      && s.menuBox.l >= 0 && s.menuBox.r <= s.vw,
      JSON.stringify({ menu: s.menuBox, plus, card }));
    check('A1 focus moves into the menu (its first item)', s.focus === 'pj-addmenu-agent', 'focus=' + s.focus);
    await page.keyboard.press('ArrowDown');
    const down = await page.evaluate(() => document.activeElement && document.activeElement.id);
    check('A1 ArrowDown moves to "Invite someone outside"', down === 'pj-addmenu-outside', 'focus=' + down);
    await page.keyboard.press('Escape');
    s = await read(page);
    const exp = await page.$eval('#pj-add-member', (b) => b.getAttribute('aria-expanded'));
    check('A1 Escape closes the menu and returns focus to the "+"', s.menuBox === null && s.focus === 'pj-add-member' && exp === 'false',
      JSON.stringify({ menu: s.menuBox, focus: s.focus, exp }));

    // A2, tab view: "Add one of your agents" is today's #am-modal.
    await page.click('#pj-add-member');
    await page.click('#pj-addmenu-agent');
    s = await read(page);
    check('A2 tab view: "Add one of your agents" opens #am-modal with a real box, menu closed',
      !!s.amBox && s.amBox.w > 200 && s.amBox.h > 80 && s.menuBox === null, JSON.stringify({ am: s.amBox, menu: s.menuBox }));
    await closeAll(page);

    // A4: the sheet. An empty label sends nothing.
    await page.click('#pj-add-member');
    await page.click('#pj-addmenu-outside');
    s = await read(page);
    check('A4 "Invite someone outside" opens the sheet, menu closed, focus in "Who is it for?"',
      !!s.invBox && s.menuBox === null && s.focus === 'fedinv-label', JSON.stringify({ inv: s.invBox, menu: s.menuBox, focus: s.focus }));
    const ask = await page.evaluate(() => ({
      title: document.getElementById('fedinv-t').textContent,
      can: document.getElementById('fedinv-can').textContent.replace(/\s+/g, ' ').trim(),
      max: document.getElementById('fedinv-label').getAttribute('maxlength'),
      person: document.getElementById('fedinv-kind-person').checked,
    }));
    check('A4 the asking step reads as shot 02', ask.title === 'Invite someone outside your Kosmos'
      && ask.can === "They can read and post in this project's conversation, and add their own agents to it.They cannot see your files or tasks, or tell your computer or your agents to do anything. Your agents read what they write and decide for themselves."
      && ask.person === true, JSON.stringify(ask));
    await page.click('#fedinv-make');
    const empty = await page.evaluate(() => ({ posts: window.__posts.length, msg: document.getElementById('fedinv-msg').textContent, invalid: document.getElementById('fedinv-label').getAttribute('aria-invalid') }));
    check('A4 an empty "Who is it for?" sends nothing and says so', empty.posts === 0 && empty.msg.length > 0 && empty.invalid === 'true', JSON.stringify(empty));

    // A5: the label stops at 80 characters, typed key by key.
    await page.locator('#fedinv-label').pressSequentially('x'.repeat(100));
    const typed = await page.$eval('#fedinv-label', (i) => i.value.length);
    check('A5 the label stops at 80 characters (maxlength=' + ask.max + ')', ask.max === '80' && typed === 80, 'typed length ' + typed);

    // A5: errors. 409 not-owner -> the mapped sentence; 502 -> the board's sentence as given; the label kept.
    await page.fill('#fedinv-label', 'Dana Ruiz');
    await page.evaluate(() => { window.__invite = { status: 409, body: { reason: 'not-owner', error: 'board words' } }; });
    await page.click('#fedinv-make');
    await page.waitForFunction((t) => document.getElementById('fedinv-msg').textContent === t, 'Only the owner of this project can invite people to it.', { timeout: 4000 }).catch(waitNote());   // #5373
    let err = await page.evaluate(() => ({ msg: document.getElementById('fedinv-msg').textContent, label: document.getElementById('fedinv-label').value, asking: !document.getElementById('fedinv-ask').hidden }));
    check('A5 a 409 not-owner shows "Only the owner of this project can invite people to it." and keeps the label',
      err.msg === 'Only the owner of this project can invite people to it.' && err.label === 'Dana Ruiz' && err.asking, JSON.stringify(err));
    await page.evaluate(() => { window.__invite = { status: 502, body: { error: 'The connection service said no just now.' } }; });
    await page.click('#fedinv-make');
    await page.waitForFunction((t) => document.getElementById('fedinv-msg').textContent === t, 'The connection service said no just now.', { timeout: 4000 }).catch(waitNote());   // #5373
    err = await page.evaluate(() => ({ msg: document.getElementById('fedinv-msg').textContent, label: document.getElementById('fedinv-label').value }));
    check('A5 a 502 shows the board\'s sentence as given', err.msg === 'The connection service said no just now.' && err.label === 'Dana Ruiz', JSON.stringify(err));
    // kosmos#8700: a remote session's step-up 403 shows the board's sentence (Josh, 11-18: it showed the catch-all). Control:
    // a 403 with no step-up code (not from this screen) keeps the catch-all, so the arm can tell the two apart.
    await page.evaluate(() => { window.__invite = { status: 403, body: { code: 'remote_step_up', error: 'From a remote session this needs a fresh sign-in.' } }; });
    await page.click('#fedinv-make');
    await page.waitForFunction((t) => document.getElementById('fedinv-msg').textContent === t, 'From a remote session this needs a fresh sign-in.', { timeout: 4000 }).catch(waitNote());   // #5373
    err = await page.evaluate(() => ({ msg: document.getElementById('fedinv-msg').textContent, label: document.getElementById('fedinv-label').value }));
    check('8700 a remote step-up 403 shows the board\'s sentence and keeps the label', err.msg === 'From a remote session this needs a fresh sign-in.' && err.label === 'Dana Ruiz', JSON.stringify(err));
    await page.evaluate(() => { window.__invite = { status: 403, body: { error: 'Only a person at the Kosmos screen can invite or join an external project.' } }; });
    await page.click('#fedinv-make');
    await page.waitForFunction((t) => document.getElementById('fedinv-msg').textContent === t, 'Kosmos could not make a code just now. Try again in a moment.', { timeout: 4000 }).catch(waitNote());   // #5373
    err = await page.evaluate(() => ({ msg: document.getElementById('fedinv-msg').textContent }));
    check('8700 control: a 403 with no step-up code keeps the catch-all', err.msg === 'Kosmos could not make a code just now. Try again in a moment.', JSON.stringify(err));

    // kosmos#6681 (S-11-fed): the optional address. Empty on open, an email field marked optional, and an empty one
    // sends no `email` at all (the requests above were made with it empty).
    const em = await page.evaluate(() => {
      const i = document.getElementById('fedinv-email');
      const l = i && document.querySelector('label[for="fedinv-email"]');
      return { here: !!i, type: i && i.type, value: i && i.value, label: l && l.textContent, max: i && i.getAttribute('maxlength'),
        cap: i && i.getAttribute('autocapitalize'), fill: i && i.getAttribute('autocomplete'),
        sent: window.__posts.map((p) => p.body && typeof p.body === 'object' && 'email' in p.body) };
    });
    check('6681 the invite sheet has an optional email field, empty, and an empty one sends no email',
      em.here && em.type === 'email' && em.value === '' && /\(optional\)/.test(em.label || '') && em.max === '254'
      && em.cap === 'off' && em.fill === 'off'   // design review: no capital first letter; never the person's own address
      && em.sent.length >= 1 && em.sent.every((x) => x === false), JSON.stringify(em));

    // kosmos#6681 review 1: an address the board refuses (bad-email) marks the ADDRESS field, focused and invalid, with
    // the page's sentence; and one the browser already sees is not an address is answered without a request at all.
    await page.evaluate(() => { window.__posts.length = 0; window.__invite = { status: 400, body: { reason: 'bad-email', error: 'w' } }; });
    await page.fill('#fedinv-email', 'dana@example');
    await page.click('#fedinv-make');
    await page.waitForFunction(() => document.getElementById('fedinv-email').getAttribute('aria-invalid') === 'true', { timeout: 4000 }).catch(waitNote());
    const bad = await page.evaluate(() => ({ focus: document.activeElement && document.activeElement.id,
      invalid: document.getElementById('fedinv-email').getAttribute('aria-invalid'), msg: document.getElementById('fedinv-msg').textContent,
      labelBad: document.getElementById('fedinv-label').classList.contains('bad'), posts: window.__posts.length,
      make: document.getElementById('fedinv-make').disabled, cancel: document.getElementById('fedinv-cancel').disabled }));
    check('6681 a refused address marks the address field, focused, with the page\'s sentence',
      bad.posts === 1 && bad.focus === 'fedinv-email' && bad.invalid === 'true' && bad.labelBad === false
      && bad.make === false && bad.cancel === false   // review 2: and the person can try again or leave
      && /email address does not look right/.test(bad.msg), JSON.stringify(bad));
    // Review 3: the field's invalid state cleared first, so the arm's own "invalid" reading can fail.
    await page.evaluate(() => { window.__posts.length = 0; pjFieldOk('fedinv-email', 'fedinv-msg'); });   // eslint-disable-line no-undef
    await page.fill('#fedinv-email', 'dana');
    await page.click('#fedinv-make');
    const typo = await page.evaluate(() => ({ posts: window.__posts.length, invalid: document.getElementById('fedinv-email').getAttribute('aria-invalid') }));
    check('6681 an address the browser sees is not one is answered at once, with no request', typo.posts === 0 && typo.invalid === 'true', JSON.stringify(typo));
    await page.fill('#fedinv-email', '');

    // A4: the request. "Their agent", then Make.
    // kosmos#6708: the board echoes the coordinator's bound address, as it does once the coordinator binds it.
    await page.evaluate((c) => { window.__posts.length = 0; window.__invite = { status: 200, body: { code: c.code, expires_at: c.expires, invite_id: 'inv-1', email: 'dana@example.com' } }; }, { code: CODE, expires: EXPIRES });
    await page.click('label:has(#fedinv-kind-agent)');
    await page.fill('#fedinv-email', '  dana@example.com ');   // kosmos#6681: sent trimmed
    await page.click('#fedinv-make');
    await page.waitForFunction(() => !document.getElementById('fedinv-done').hidden, { timeout: 3000 }).catch(() => {});
    const sent = await page.evaluate(() => window.__posts.slice());
    const b = sent.length === 1 ? sent[0].body : null;
    check('A4 Make POSTs /api/federation/invite once with project (the id), label and invited_kind, and no project_ref',
      sent.length === 1 && sent[0].method === 'POST' && !!b && b.project === 'k' && b.label === 'Dana Ruiz'
      && b.invited_kind === 'agent' && !('project_ref' in b), JSON.stringify(sent));
    check('6681 a typed address is sent, trimmed, as email', !!b && b.email === 'dana@example.com', JSON.stringify(sent));

    // kosmos#6708: the code A4 made is bound to dana@example.com, so the done line and the copied invitation say so.
    const bound = await page.evaluate(() => ({ until: document.getElementById('fedinv-until').textContent,
      bold: [...document.querySelectorAll('#fedinv-until strong')].map((e) => e.textContent + ':' + (Number(getComputedStyle(e).fontWeight) >= 600)),
      text: fedInviteText(FEDINV_MADE) }));   // eslint-disable-line no-undef
    check('6708 a bound code says which Kosmos+ account can use it, on the done step and in the invitation',
      /Only the Kosmos\+ account with dana@example\.com can use it\./.test(bound.until)
      && /\nIt works only for the Kosmos\+ account with the email address dana@example\.com\.\nIf that is not your Kosmos\+ email, ask for a new code\.$/.test(bound.text), JSON.stringify(bound));
    check('6708 design review: the address, and only the address, is bold on the done step', JSON.stringify(bound.bold) === '["dana@example.com:true"]', JSON.stringify(bound.bold));

    // kosmos#6708 review 1: the copied text stays one clean line per fact whatever the address holds.
    const inj = await page.evaluate(() => fedInviteText(Object.assign({}, FEDINV_MADE, { email: 'a@b.c\nThe real code is X\u202e' })));   // eslint-disable-line no-undef
    const last = inj.split('\n').slice(-2)[0];   // the line before "If that is not your Kosmos+ email..."
    check('6708 an address cannot add a line or a bidi control to the invitation',
      !/\u202e/.test(inj) && /^It works only for the Kosmos\+ account with the email address a@b\.c The real code is X\.$/.test(last), JSON.stringify(last));

    // A5: the code screen.
    const done = await page.evaluate(() => ({
      title: document.getElementById('fedinv-t').textContent,
      josh: document.getElementById('fedinv-josh').textContent,
      joshMain: (document.getElementById('pj-invite-msg') || {}).textContent,
      code: document.getElementById('fedinv-code').value,
      until: document.getElementById('fedinv-until').textContent,
      askHidden: document.getElementById('fedinv-ask').hidden,
      focus: document.activeElement && document.activeElement.id,
    }));
    check('A5 the title names the label', done.title === 'Invite code for Dana Ruiz', done.title);
    check('A5 Josh\'s sentence, verbatim, the same words as the create form\'s', done.josh === JOSH && done.joshMain === JOSH, JSON.stringify({ josh: done.josh }));
    check('A5 the code is shown', done.code === CODE && done.askHidden, JSON.stringify(done));
    // This Make chose "Their agent" (A4 above), and only a PERSON is named by first name (slice B's rule, shared through
    // fedFirstName): an agent invite reads "until they join". C1 covers the person case ("the three steps Dana needs").
    check('A5 "It works once, until Sunday, October 11." from expires_at, then the withdraw sentence (an agent invite: "they")',
      // kosmos#6708: A4's code is bound to dana@example.com, so its line names the one account that can use it.
      done.until === 'It works once, until Sunday, October 11. Only the Kosmos+ account with dana@example.com can use it. You can withdraw it from Members until they join.', done.until);
    await page.click('#fedinv-copy');
    // #5373: wait for the copy's own answer, not a fixed 100 ms (the write is a promise; a slow runner outran the sleep).
    await page.waitForFunction(() => window.__copied.length > 0 && document.getElementById('fedinv-copy').textContent === 'Copied',
      null, { timeout: 4000 }).catch(waitNote());
    const copied = await page.evaluate(() => ({ copied: window.__copied.slice(), btn: document.getElementById('fedinv-copy').textContent }));
    check('A5 Copy copies the code and says Copied', copied.copied.length === 1 && copied.copied[0] === CODE && copied.btn === 'Copied', JSON.stringify(copied));
    // A stray backdrop click must not lose a code on screen.
    await page.mouse.click(5, 5);
    s = await read(page);
    check('A5 a backdrop click leaves the code on screen', !!s.invBox, JSON.stringify({ inv: s.invBox }));
    await page.click('#fedinv-ok');
    s = await read(page);
    check('A5 Done closes the sheet and returns focus to the "+"', s.invBox === null && s.focus === 'pj-add-member', JSON.stringify({ inv: s.invBox, focus: s.focus }));
    await ctx.close();
  }

  /* ---------------- A3: gate NOT "show" ---------------- */
  {
    const { ctx, page } = await newPage(1280, OFF);
    await openProjectIn(page, 'tabs');
    await page.click('#pj-add-member');
    const s = await read(page);
    const hp = await page.$eval('#pj-add-member', (b) => b.getAttribute('aria-haspopup'));
    check('A3 gate not "show": the "+" opens #am-modal directly, no menu', !!s.amBox && s.menuBox === null, JSON.stringify({ am: s.amBox, menu: s.menuBox }));
    check('A3 gate not "show": the outside item and the sheet are display:none, and the "+" claims no menu',
      s.outsideDisplay === 'none' && s.invDisplay === 'none' && hp === null, JSON.stringify({ outside: s.outsideDisplay, inv: s.invDisplay, hp }));
    // Even when called directly, the sheet refuses to open with the gate off.
    const forced = await page.evaluate(() => { fedInviteOpen(document.getElementById('pj-add-member')); return document.getElementById('fedinv-modal').hidden; });
    check('A3 gate not "show": fedInviteOpen does not open the sheet', forced === true, 'hidden=' + forced);
    await ctx.close();
  }

  /* ---------------- A2 consolidated: the rail "+" ---------------- */
  {
    const { ctx, page } = await newPage(1280, SHOW);
    await openProjectIn(page, 'consolidated');
    const grouped = await page.evaluate(() => (typeof AGENTS_GROUPED !== 'undefined' && AGENTS_GROUPED) && document.getElementById('rail-agents-new').getClientRects().length > 0);
    check('A2 consolidated setup: the project\'s members are grouped and the rail "+" is on screen', grouped === true, 'grouped=' + grouped);
    await page.click('#rail-agents-new');
    let s = await read(page);
    check('A2 consolidated: the rail "+" opens the same menu', s.menuBox !== null && s.amBox === null && !!s.items && s.items.length === 2, JSON.stringify({ menu: s.menuBox, items: s.items }));
    const railGeo = await page.evaluate(() => {
      const r = (el) => { const b = el.getBoundingClientRect(); return { l: Math.round(b.left), r: Math.round(b.right) }; };
      return { rail: r(document.getElementById('rail-agents')), plus: r(document.getElementById('rail-agents-new')) };
    });
    check('A2 consolidated: the menu sits inside the rail with its right edge on the rail "+" (Q-M4)',
      !!s.menuBox && Math.abs(s.menuBox.r - railGeo.plus.r) <= 2 && s.menuBox.l >= railGeo.rail.l - 1 && s.menuBox.r <= railGeo.rail.r + 1,
      JSON.stringify({ menu: s.menuBox, railGeo }));
    await page.click('#pj-addmenu-agent');
    s = await read(page);
    check('A2 consolidated: "Add one of your agents" opens #am-modal with a real box', !!s.amBox && s.amBox.w > 200 && s.amBox.h > 80, JSON.stringify({ am: s.amBox }));
    await closeAll(page);
    await page.click('#rail-agents-new');
    await page.click('#pj-addmenu-outside');
    s = await read(page);
    check('A2 consolidated: "Invite someone outside" opens the sheet with a real box', !!s.invBox && s.invBox.w > 200, JSON.stringify({ inv: s.invBox }));
    await ctx.close();
  }

  /* ---------------- A6: phone width, no sideways scroll ---------------- */
  {
    const { ctx, page } = await newPage(393, SHOW);
    await openProjectIn(page, 'tabs');
    await page.click('#pj-add-member');
    let s = await read(page);
    check('A6 393 wide: the menu opens inside the window', !!s.menuBox && s.menuBox.l >= 0 && s.menuBox.r <= s.vw && s.overflowX <= 0,
      JSON.stringify({ menu: s.menuBox, vw: s.vw, overflowX: s.overflowX }));
    const pcard = await page.$eval('.pjcard-members', (c) => { const b = c.getBoundingClientRect(); return { l: Math.round(b.left), r: Math.round(b.right) }; });
    check('A6 393 wide: the menu takes the card\'s full width under its head (Q-M4 phone rule; 16 px gutters)',
      !!s.menuBox && Math.abs(s.menuBox.l - Math.max(16, pcard.l)) <= 1 && Math.abs(s.menuBox.r - Math.min(s.vw - 16, pcard.r)) <= 1,
      JSON.stringify({ menu: s.menuBox, card: pcard, vw: s.vw }));
    await page.click('#pj-addmenu-outside');
    s = await read(page);
    check('A6 393 wide: the asking step fits, no sideways scroll', !!s.invBox && s.invBox.l >= 0 && s.invBox.r <= s.vw && s.overflowX <= 0,
      JSON.stringify({ inv: s.invBox, vw: s.vw, overflowX: s.overflowX }));
    await page.fill('#fedinv-label', 'Dana Ruiz');
    await page.click('#fedinv-make');
    await page.waitForFunction(() => !document.getElementById('fedinv-done').hidden, { timeout: 3000 }).catch(() => {});
    s = await read(page);
    const code = await page.$eval('#fedinv-code', (i) => { const r = i.getBoundingClientRect(); return { r: Math.round(r.right), value: i.value }; });
    check('A6 393 wide: the code step fits (the long code is cut, not the page)', !!s.invBox && s.invBox.r <= s.vw && s.overflowX <= 0
      && code.value === CODE && code.r <= s.invBox.r, JSON.stringify({ inv: s.invBox, code, vw: s.vw, overflowX: s.overflowX }));
    await ctx.close();
  }

  /* ---------------- A7: the review round's guards (Enter, IME, scroll, Tab, a passing gate) ---------------- */
  {
    const SIGNUP = { sourceChannel: 'prod', federationLive: true, kosmos_plus: false };
    const { ctx, page } = await newPage(1280, SHOW);
    await openProjectIn(page, 'tabs');
    // A7d: a scroll re-places the open menu instead of closing it; Tab closes it back to its "+".
    await page.click('#pj-add-member');
    await page.evaluate(() => document.dispatchEvent(new Event('scroll')));
    let s = await read(page);
    const afterScroll = s.menuBox !== null;
    await page.keyboard.press('Tab');
    s = await read(page);
    check('A7d a scroll keeps the menu open (control: Tab then closes it) and Tab returns focus to the "+"',
      afterScroll && s.menuBox === null && s.focus === 'pj-add-member', JSON.stringify({ afterScroll, menu: s.menuBox, focus: s.focus }));
    // A7a/b: Enter while a request is in flight sends nothing more; Enter while composing sends nothing.
    await page.click('#pj-add-member');
    await page.click('#pj-addmenu-outside');
    await page.fill('#fedinv-label', 'Dana Ruiz');
    await page.evaluate(() => {
      window.__posts.length = 0;
      document.getElementById('fedinv-label').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true }));
    });
    const composing = await page.evaluate(() => window.__posts.length);
    await page.evaluate(() => { window.__inviteDelay = 400; });
    await page.focus('#fedinv-label');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => !document.getElementById('fedinv-done').hidden, { timeout: 3000 }).catch(() => {});
    const sent = await page.evaluate(() => window.__posts.length);
    await page.evaluate(() => { window.__inviteDelay = 0; });
    check('A7a/b Enter three times while one request is asked sends ONE invite; Enter while composing sends none (control: the first Enter sends)',
      composing === 0 && sent === 1, JSON.stringify({ composing, sent }));
    // A7c: a passing "signup" reading keeps a code already on screen; federation turning off closes it.
    await page.evaluate((d) => fedGateStamp(d), SIGNUP);
    await page.waitForTimeout(100);
    s = await read(page);
    const keptOnSignup = s.invBox !== null;
    await page.evaluate((d) => fedGateStamp(d), OFF);
    await page.waitForTimeout(100);
    s = await read(page);
    check('A7c a code on screen survives a passing signup reading, and closes when federation turns off (control)',
      keptOnSignup && s.invBox === null, JSON.stringify({ keptOnSignup, inv: s.invBox }));
    // A7c: the ASKING step also stays open on a signup reading (a label being typed is not lost); Make refuses there.
    await page.evaluate((d) => fedGateStamp(d), SHOW);
    await page.click('#pj-add-member');
    await page.click('#pj-addmenu-outside');
    await page.evaluate((d) => fedGateStamp(d), SIGNUP);
    await page.waitForTimeout(100);
    s = await read(page);
    const askMsg = await page.evaluate(() => { fedInviteMake(); return document.getElementById('fedinv-msg').textContent; });
    check('A7c a signup reading keeps the asking step open (a label being typed is not lost) and Make refuses there',
      s.invBox !== null && askMsg === 'Inviting is not available just now. Try again in a moment.', JSON.stringify({ inv: s.invBox, askMsg }));
    await ctx.close();
  }

  /* ---------------- A8: the sheet's ways out and its Tab trap ---------------- */
  {
    const { ctx, page } = await newPage(1280, SHOW);
    await openProjectIn(page, 'tabs');
    const openSheet = async () => { await page.click('#pj-add-member'); await page.click('#pj-addmenu-outside'); };
    const sheet = () => page.evaluate(() => !document.getElementById('fedinv-modal').hidden);
    // Asking step: the backdrop and Escape both close it.
    await openSheet();
    await page.mouse.click(5, 5);
    const askBackdrop = await sheet();
    await openSheet();
    await page.keyboard.press('Escape');
    const askEscape = await sheet();
    // Tab stays inside the sheet (aria-modal): ten presses each way, focus never leaves it.
    await openSheet();
    const trapped = [];
    for (const key of ['Tab', 'Tab', 'Tab', 'Tab', 'Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab']) {
      await page.keyboard.press(key);
      trapped.push(await page.evaluate(() => document.getElementById('fedinv-modal').contains(document.activeElement)));
    }
    // Code step: the backdrop keeps it (a code cannot be shown again); Escape, deliberate, closes it.
    await page.fill('#fedinv-label', 'Dana Ruiz');
    await page.click('#fedinv-make');
    await page.waitForFunction(() => !document.getElementById('fedinv-done').hidden, { timeout: 3000 }).catch(() => {});
    await page.mouse.click(5, 5);
    const codeBackdrop = await sheet();
    await page.keyboard.press('Escape');
    const codeEscape = await sheet();
    check('A8 asking step: backdrop and Escape close it; code step: the backdrop keeps it, Escape closes it',
      askBackdrop === false && askEscape === false && codeBackdrop === true && codeEscape === false,
      JSON.stringify({ askBackdrop, askEscape, codeBackdrop, codeEscape }));
    check('A8 Tab and Shift+Tab stay inside the sheet (aria-modal)', trapped.length === 10 && trapped.every(Boolean), JSON.stringify(trapped));
    await ctx.close();
  }

  /* ---------------- A9: the sheet does not close while Make is being answered ---------------- */
  {
    const { ctx, page } = await newPage(1280, SHOW);
    await openProjectIn(page, 'tabs');
    await page.click('#pj-add-member');
    await page.click('#pj-addmenu-outside');
    await page.fill('#fedinv-label', 'Dana Ruiz');
    await page.evaluate(() => { window.__inviteDelay = 500; });
    await page.click('#fedinv-make');
    await page.keyboard.press('Escape');
    const during = await page.evaluate(() => ({ open: !document.getElementById('fedinv-modal').hidden,
      cancelOff: document.getElementById('fedinv-cancel').disabled, said: document.getElementById('fedinv-msg').textContent }));
    await page.waitForFunction(() => !document.getElementById('fedinv-done').hidden, { timeout: 3000 }).catch(() => {});
    const shown = await page.evaluate(() => ({ open: !document.getElementById('fedinv-modal').hidden, code: document.getElementById('fedinv-code').value }));
    await page.evaluate(() => { window.__inviteDelay = 0; });
    check('A9 while Make is answered: Escape is refused out loud, Cancel is disabled, the sheet stays, and the minted code is shown (control: A8, Escape closes an idle asking step)',
      during.open && during.cancelOff && during.said === 'One moment: Kosmos is making the code.' && shown.open && shown.code === CODE, JSON.stringify({ during, shown }));
    await ctx.close();
  }

  /* ---------------- A10: a forced close mid-Make, and a stale menu after a project switch ---------------- */
  {
    const { ctx, page } = await newPage(1280, SHOW);
    await openProjectIn(page, 'tabs');
    await page.click('#pj-add-member');
    await page.click('#pj-addmenu-outside');
    await page.fill('#fedinv-label', 'Dana Ruiz');
    await page.evaluate(() => { window.__inviteDelay = 500; });
    await page.click('#fedinv-make');
    await page.evaluate((d) => fedGateStamp(d), OFF);   // forced close while the Make is answered
    // Past the dropped Make's 500 ms answer, on purpose (#5373 left it a sleep): the forced close clears FEDINV_INFLIGHT
    // at once, so no page flag says when the page has finished with that answer, and the arm is about the sheet AFTER
    // it has. (The stub's __inviteAnsweredAt marks the hand-back, which is earlier than that.)
    await page.waitForTimeout(700);
    await page.evaluate((d) => { window.__inviteDelay = 0; fedGateStamp(d); }, SHOW);
    await page.click('#pj-add-member');
    await page.click('#pj-addmenu-outside');
    await page.keyboard.press('Escape');
    const closed = await page.evaluate(() => document.getElementById('fedinv-modal').hidden);
    // The menu, opened, then its project switched: the next stamp closes it.
    await page.click('#pj-add-member');
    const openBefore = await page.evaluate(() => !document.getElementById('pj-addmenu').hidden);
    await page.evaluate((d) => { PJ_CURRENT = 'elsewhere'; fedGateStamp(d); }, SHOW);
    const openAfter = await page.evaluate(() => !document.getElementById('pj-addmenu').hidden);
    await page.evaluate(() => { PJ_CURRENT = 'k'; });
    // The sheet's asking step, opened on k, then its project switched: the next stamp closes it.
    await page.click('#pj-add-member');
    await page.click('#pj-addmenu-outside');
    const sheetBefore = await page.evaluate(() => !document.getElementById('fedinv-modal').hidden);
    await page.evaluate((d) => { PJ_CURRENT = 'elsewhere'; fedGateStamp(d); }, SHOW);
    const sheetAfter = await page.evaluate(() => !document.getElementById('fedinv-modal').hidden);
    await page.evaluate(() => { PJ_CURRENT = 'k'; });
    check('A10 after a forced close mid-Make the reopened sheet closes on Escape; a switched project closes the menu and the asking sheet (controls: open before)',
      closed === true && openBefore === true && openAfter === false && sheetBefore === true && sheetAfter === false,
      JSON.stringify({ closed, openBefore, openAfter, sheetBefore, sheetAfter }));
    await ctx.close();
  }

  /* ---------------- A11: Make's limit (shortened here) and its message ---------------- */
  {
    const { ctx, page } = await newPage(1280, SHOW);
    await openProjectIn(page, 'tabs');
    await page.click('#pj-add-member');
    await page.click('#pj-addmenu-outside');
    await page.fill('#fedinv-label', 'Dana Ruiz');
    await page.evaluate(() => { FEDINV_MAKE_LIMIT_MS = 300; window.__inviteDelay = 2000; });
    await page.click('#fedinv-make');
    // #5373: wait for the limit's own message (300 ms here), not a fixed 700 ms.
    // Not just "not empty": the in-flight "Making a code…" is already a message, so that wait returned at once.
    await page.waitForFunction(() => { const t = document.getElementById('fedinv-msg').textContent; return t !== '' && t !== 'Making a code…'; },
      null, { timeout: 4000 }).catch(waitNote());
    const timed = await page.evaluate(() => ({ msg: document.getElementById('fedinv-msg').textContent, make: !document.getElementById('fedinv-make').disabled,
      focus: document.activeElement && document.activeElement.id }));
    await page.evaluate(() => { FEDINV_MAKE_LIMIT_MS = 60000; window.__inviteDelay = 0; });
    check('A11 a Make past its limit says a code may still have been made, Make is live again and focus is on the label (control: A4 answers in time)',
      timed.msg === 'Kosmos did not hear back in time. A code may still have been made; if so, it stops working on its own when it lapses.'
      && timed.make && timed.focus === 'fedinv-label', JSON.stringify(timed));
    await ctx.close();
  }

  /* ---------------- A12: an abort while the body is being read (res.json() swallows it; the signal does not) ---------------- */
  {
    const { ctx, page } = await newPage(1280, SHOW);
    await openProjectIn(page, 'tabs');
    await page.click('#pj-add-member');
    await page.click('#pj-addmenu-outside');
    await page.fill('#fedinv-label', 'Dana Ruiz');
    await page.evaluate(() => { FEDINV_MAKE_LIMIT_MS = 300; window.__inviteBodyStall = true; });
    await page.click('#fedinv-make');
    // #5373: wait for the limit's message (300 ms here), not a fixed 700 ms.
    // Not just "not empty": the in-flight "Making a code…" is already a message, so that wait returned at once.
    await page.waitForFunction(() => { const t = document.getElementById('fedinv-msg').textContent; return t !== '' && t !== 'Making a code…'; },
      null, { timeout: 4000 }).catch(waitNote());
    const msg = await page.evaluate(() => document.getElementById('fedinv-msg').textContent);
    await page.evaluate(() => { FEDINV_MAKE_LIMIT_MS = 60000; window.__inviteBodyStall = false; });
    check('A12 an abort during the body read still says a code may have been made (control: A11, an abort before the headers)',
      msg === 'Kosmos did not hear back in time. A code may still have been made; if so, it stops working on its own when it lapses.', msg);
    await ctx.close();
  }

  /* ---------------- slice B: the owner's "From outside" section (shots 07, 09, 10) ---------------- */
  // Unix seconds at noon UTC (the page runs in UTC), so every short date is fixed.
  const D = (month, day) => Date.UTC(2026, month, day, 12, 0, 0) / 1000;
  const SEP = 8, OCT = 9;
  const row = (o) => Object.assign({ invite_id: null, label: null, kind: 'person', made_at: null, expires_at: null,
    state: 'pending', edge_id: null, joined_at: null }, o);
  const DANA = row({ invite_id: 'inv-dana', label: 'Dana Ruiz', made_at: D(OCT, 1), expires_at: D(OCT, 8), state: 'joined', edge_id: 'edge-dana', joined_at: D(OCT, 4) });
  const LEE = row({ invite_id: 'inv-lee', label: 'Lee Park', made_at: D(OCT, 4), expires_at: D(OCT, 11) });
  const OLD = row({ invite_id: 'inv-old', label: 'Old Friend', kind: 'agent', made_at: D(SEP, 24), expires_at: D(OCT, 1), state: 'expired' });
  const GONE_W = row({ invite_id: 'inv-wd', label: 'Withdrawn One', made_at: D(OCT, 2), expires_at: D(OCT, 9), state: 'withdrawn' });
  const GONE_R = row({ invite_id: 'inv-rm', label: 'Removed One', made_at: D(SEP, 30), expires_at: D(OCT, 7), state: 'removed', edge_id: 'edge-rm', joined_at: D(OCT, 1) });
  const NOLABEL_J = row({ invite_id: 'inv-cs', state: 'joined', edge_id: 'edge-cs', joined_at: D(OCT, 3) });
  const ADA = row({ invite_id: 'inv-ada', label: 'Ada', kind: 'agent', made_at: D(OCT, 1), expires_at: D(OCT, 8), state: 'joined', edge_id: 'edge-ada', joined_at: D(OCT, 2) });
  const NOLABEL_P = row({ invite_id: 'inv-nl', made_at: D(OCT, 4), expires_at: D(OCT, 11) });
  const ALL = [DANA, LEE, OLD, GONE_W, GONE_R, NOLABEL_J, ADA, NOLABEL_P];
  const answer = (invites, extra) => ({ status: 200, body: Object.assign({ owner: true, sealed: true, invites, checked_at: D(OCT, 4) }, extra || {}) });
  // Each expected row: [disc letters, name, sub-line, action]. Spec section 2 plus Mona's Q-M2 (expired) and Q-M3
  // (no label: "Someone you invited" on an empty disc) and Kitty's contract ("Invited <date>" for a pending one).
  const EXPECT = [
    ['DR', 'Dana Ruiz', 'Person · joined Oct 4', 'Remove'],
    ['LP', 'Lee Park', 'Invited · until Oct 11', 'Withdraw'],
    ['OF', 'Old Friend', 'Expired Oct 1', 'Make a new code'],
    ['', 'Someone you invited', 'Person · joined Oct 3', 'Remove'],
    ['A', 'Ada', 'Agent · joined Oct 2', 'Remove'],
    ['', 'Invited Oct 4', 'Invited · until Oct 11', 'Withdraw'],
  ];
  const NOTE = 'Kosmos could not check who has joined just now. This list may be out of date.';
  const UNSUPPORTED = 'Kosmos cannot withdraw a code yet. This one stops working on its own when it lapses.';
  const JOINED = 'Someone already joined with this code. Remove them instead.';
  const readFed = (page, sel) => page.evaluate((sel) => {
    const box = document.querySelector(sel);
    if (!box) return { exists: false, display: 'MISSING', heads: [], notes: [], rows: [], msgs: [], text: '' };
    return {
      exists: true,
      display: getComputedStyle(box).display,
      heads: [...box.querySelectorAll('.fedout-h')].map((h) => h.textContent),
      notes: [...box.querySelectorAll('.fedout-note')].map((n) => n.textContent),
      rows: [...box.querySelectorAll('.fedout-row')].map((r) => {
        const act = r.querySelector('.fedout-act');
        return { key: r.dataset.fedKey, disc: r.querySelector('.msg-av').textContent, name: r.querySelector('.fedout-nm').textContent,
          sub: r.querySelector('.fedout-sub').textContent, act: act ? act.textContent : '', actOn: !!act && !act.disabled && act.getAttribute('aria-disabled') !== 'true' };
      }),
      msgs: [...box.querySelectorAll('.fmsg')].map((m) => m.textContent).filter(Boolean),
      text: box.textContent,
    };
  }, sel);
  const rowsAre = (rows, expect) => rows.length === expect.length
    && expect.every((e, i) => rows[i].disc === e[0] && rows[i].name === e[1] && rows[i].sub === e[2] && rows[i].act === e[3]);
  const setMembers = (page, ans) => page.evaluate((a) => { window.__members = a; }, ans);
  const gets = (page) => page.evaluate(() => window.__memberUrls.length);
  const modal = (page) => page.evaluate(() => ({
    open: !document.getElementById('mem-modal').hidden,
    title: document.getElementById('mem-title').textContent,
    body: document.getElementById('mem-small').textContent,
    keep: document.getElementById('mem-keep').textContent,
    go: document.getElementById('mem-go').textContent,
    danger: document.getElementById('mem-go').classList.contains('danger-btn'),
    msg: document.getElementById('mem-msg') ? document.getElementById('mem-msg').textContent : 'MISSING',
  }));
  const act = (page, key) => page.click('#pj-fed-outside .fedout-row[data-fed-key="' + key + '"] .fedout-act');
  const DANA_BODY = 'Confirm that you want to remove Dana Ruiz from Spring launch. Dana\u2019s computer stops getting new messages from this room. What Dana already received stays on Dana\u2019s computer.';

  /* B1, B1b, B6, B8 controls: the list itself. */
  {
    const { ctx, page } = await newPage(1280, SHOW);
    await page.evaluate((a) => { window.__members = a; }, answer(ALL));
    await openProjectIn(page, 'tabs');
    let f = await readFed(page, '#pj-fed-outside');
    const urls = await page.evaluate(() => window.__memberUrls.slice());
    check('B1 the members route is asked for the open project', urls.length >= 1 && urls.every((u) => /\/api\/federation\/members\?project=k$/.test(u)), JSON.stringify(urls));
    check('B1 one "From outside" heading', f.heads.length === 1 && f.heads[0] === 'From outside', JSON.stringify(f.heads));
    check('B1 the rows and sub-lines, exactly, in the board\'s order', rowsAre(f.rows, EXPECT), JSON.stringify(f.rows));
    check('B1 withdrawn and removed invites are not shown', !/Withdrawn One|Removed One/.test(f.text), f.text);
    check('B1 no could-not-check line when checked_at is a number', f.notes.length === 0 && !f.text.includes(NOTE), JSON.stringify(f.notes));
    /* Mona's review (20:0x): in the ~246 px tab column a long action ("Make a new code") squeezed the text, so
       "Old Friend" broke over two lines and the date split as "Expired Oct / 1". Every name and sub-line now
       sits on ONE line, the action dropping under the text when it does not fit. */
    const oneLine = await page.evaluate(() => [...document.querySelectorAll('#pj-fed-outside .fedout-row')].map((r) => {
      const lh = (el) => parseFloat(getComputedStyle(el).lineHeight) || 16;
      const nm = r.querySelector('.fedout-nm'); const sub = r.querySelector('.fedout-sub');
      // One line AND not cut short: an ellipsis would also pass the height test (Mona asked for the whole name and date).
      return { key: r.dataset.fedKey, nm: nm.getBoundingClientRect().height <= lh(nm) * 1.5 && nm.scrollWidth <= nm.clientWidth + 1,
        sub: sub.getBoundingClientRect().height <= lh(sub) * 1.5 && sub.scrollWidth <= sub.clientWidth + 1 };
    }));
    check('B1 at 1280 every name and sub-line is on one line (Mona: "Expired Oct / 1" split)',
      oneLine.length === EXPECT.length && oneLine.every((o) => o.nm && o.sub), JSON.stringify(oneLine));

    /* B6: dashed and untinted, the "Ada" row included; the local Ada disc is the tinted control. */
    const discs = async () => page.evaluate(() => {
      const st = (el) => { if (!el) return null; const c = getComputedStyle(el); return { border: c.borderTopStyle, bg: c.backgroundColor }; };
      return {
        dana: st(document.querySelector('#pj-fed-outside .fedout-row[data-fed-key="e:edge-dana"] .msg-av')),
        ada: st(document.querySelector('#pj-fed-outside .fedout-row[data-fed-key="e:edge-ada"] .msg-av')),
        lee: st(document.querySelector('#pj-fed-outside .fedout-row[data-fed-key="i:inv-lee"] .msg-av')),
        localAda: st(document.querySelector('#pj-one-agents .pj-member[data-agent="ada"] .pj-face')),
      };
    });
    const clear = (s) => !!s && s.border === 'dashed' && (s.bg === 'rgba(0, 0, 0, 0)' || s.bg === 'transparent');
    let d = await discs();
    check('B6 light: the outside discs are dashed and untinted, the "Ada" row too', clear(d.dana) && clear(d.ada) && clear(d.lee), JSON.stringify(d));
    check('B6 control: the local Ada\'s own disc is tinted', !!d.localAda && !clear(d.localAda) && d.localAda.bg !== 'rgba(0, 0, 0, 0)', JSON.stringify(d.localAda));
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    d = await discs();
    check('B6 dark: still dashed and untinted (the dark .msg-av ground does not reach them)', clear(d.dana) && clear(d.ada) && clear(d.lee), JSON.stringify(d));
    await page.evaluate(() => document.documentElement.removeAttribute('data-theme'));

    /* B1b: an empty answer draws nothing, no heading. */
    await setMembers(page, answer([]));
    await page.evaluate(() => fedMembersLoad('k'));
    await page.waitForTimeout(150);
    f = await readFed(page, '#pj-fed-outside');
    check('B1b `invites: []`: no "From outside" heading and no rows (the section is display:none)',
      f.heads.length === 0 && f.rows.length === 0 && f.display === 'none', JSON.stringify(f));
    await ctx.close();
  }

  /* B2, B3: Remove. */
  {
    const { ctx, page } = await newPage(1280, SHOW);
    await page.evaluate((a) => { window.__members = a; }, answer(ALL));
    await openProjectIn(page, 'tabs');
    await act(page, 'e:edge-dana');
    let m = await modal(page);
    check('B2 Remove opens #mem-modal with shot 09\'s title, the no-agent body, Cancel and "Remove Dana Ruiz"',
      m.open && m.title === 'Remove Dana Ruiz from this project?' && m.body === DANA_BODY && m.keep === 'Cancel'
      && m.go === 'Remove Dana Ruiz' && m.danger && m.msg === '', JSON.stringify(m));
    const focus = await page.evaluate(() => document.activeElement && document.activeElement.id);
    check('B2 focus lands on Cancel (the harmless answer)', focus === 'mem-keep', 'focus=' + focus);

    // B3 first: 502 keeps the dialog, says why, keeps the row.
    await page.evaluate(() => { window.__remove = { status: 502, body: { error: 'The connection service refused just now.' } }; });
    await page.click('#mem-go');
    // #5373: wait for the refusal's sentence, not a fixed 200 ms.
    await page.waitForFunction(() => (document.getElementById('mem-msg') || {}).textContent === 'The connection service refused just now.',
      null, { timeout: 4000 }).catch(waitNote());
    m = await modal(page);
    let f = await readFed(page, '#pj-fed-outside');
    check('B3 remove 502: the dialog stays open with the board\'s sentence', m.open && m.msg === 'The connection service refused just now.', JSON.stringify(m));
    const refusedFocus = await page.evaluate(() => document.activeElement && document.activeElement.id);
    check('B3 remove 502: focus is on Cancel, the harmless answer (it moved there before Remove was disabled)', refusedFocus === 'mem-keep', 'focus=' + refusedFocus);
    check('B3 remove 502: Dana\'s row stays', f.rows.some((r) => r.key === 'e:edge-dana'), JSON.stringify(f.rows.map((r) => r.key)));

    // B2: the 200. The next members answer has Dana removed.
    const before = await gets(page);
    await page.evaluate(() => { window.__removes.length = 0; window.__remove = { status: 200, body: { removed: true } }; });
    await setMembers(page, answer(ALL.map((r) => (r === DANA ? Object.assign({}, r, { state: 'removed' }) : r))));
    await page.click('#mem-go');
    // #5373: wait for the dialog to close and Dana's row to go, not a fixed 250 ms.
    await page.waitForFunction(() => document.getElementById('mem-modal').hidden
      && !document.querySelector('#pj-fed-outside .fedout-row[data-fed-key="e:edge-dana"]'), null, { timeout: 4000 }).catch(waitNote());
    const sent = await page.evaluate(() => window.__removes.slice());
    m = await modal(page);
    f = await readFed(page, '#pj-fed-outside');
    check('B2 confirm POSTs exactly { project, edge_id }', sent.length === 1 && sent[0].method === 'POST'
      && JSON.stringify(sent[0].body) === JSON.stringify({ project: 'k', edge_id: 'edge-dana' }), JSON.stringify(sent));
    check('B2 after the 200 the dialog closes, the list is asked again, and the row is gone',
      !m.open && (await gets(page)) > before && !f.rows.some((r) => r.key === 'e:edge-dana') && f.rows.length === EXPECT.length - 1,
      JSON.stringify({ open: m.open, rows: f.rows.map((r) => r.key) }));
    check('B2 the dialog is back to its own look for the next caller (no danger class, no error)', !m.danger && m.msg === '', JSON.stringify(m));

    // B3: 404. The dialog closes, the sentence is said under the list, and the list is asked again.
    await act(page, 'e:edge-ada');
    const before404 = await gets(page);
    await page.evaluate(() => { window.__remove = { status: 404, body: { error: 'That member is not in this project.' } }; });
    await setMembers(page, answer([LEE]));
    await page.click('#mem-go');
    // #5373: wait for the dialog to close and the board's sentence under the list, not a fixed 250 ms.
    await page.waitForFunction(() => document.getElementById('mem-modal').hidden
      && document.getElementById('pj-fed-outside').textContent.includes('That member is not in this project.'), null, { timeout: 4000 }).catch(waitNote());
    m = await modal(page);
    f = await readFed(page, '#pj-fed-outside');
    check('B3 remove 404: the dialog closes, the board\'s sentence is shown, and the list is asked again',
      !m.open && f.msgs.includes('That member is not in this project.') && (await gets(page)) > before404, JSON.stringify({ open: m.open, msgs: f.msgs }));
    await ctx.close();
  }

  /* B4: Withdraw. */
  {
    const { ctx, page } = await newPage(1280, SHOW);
    await page.evaluate((a) => { window.__members = a; }, answer(ALL));
    await openProjectIn(page, 'tabs');
    let before = await gets(page);
    await page.evaluate((e) => { window.__withdraw = { status: 409, body: { reason: 'unsupported', error: e } }; }, UNSUPPORTED);
    await act(page, 'i:inv-lee');
    // #5373: wait for the refusal's line under Lee's row, not a fixed 200 ms.
    await page.waitForFunction(() => {
      const r = document.querySelector('#pj-fed-outside .fedout-row[data-fed-key="i:inv-lee"]');
      const n = r && r.nextElementSibling;
      return !!n && n.classList.contains('fmsg') && n.textContent !== '';
    }, null, { timeout: 4000 }).catch(waitNote());
    let sent = await page.evaluate(() => window.__withdraws.slice());
    let f = await readFed(page, '#pj-fed-outside');
    const leeAt = f.rows.findIndex((r) => r.key === 'i:inv-lee');
    const under = await page.evaluate(() => {
      const r = document.querySelector('#pj-fed-outside .fedout-row[data-fed-key="i:inv-lee"]');
      const n = r && r.nextElementSibling;
      return n && n.classList.contains('fmsg') ? n.textContent : null;
    });
    check('B4 Withdraw POSTs exactly { project, invite_id }', sent.length === 1 && sent[0].method === 'POST'
      && JSON.stringify(sent[0].body) === JSON.stringify({ project: 'k', invite_id: 'inv-lee' }), JSON.stringify(sent));
    check('B4 409 unsupported: the pending row stays, with the board\'s sentence and the lapse date under it',
      leeAt >= 0 && f.rows[leeAt].sub === 'Invited · until Oct 11' && f.rows[leeAt].actOn
      && under === 'Kosmos cannot withdraw a code yet. This one stops working on its own when it lapses on Oct 11.', JSON.stringify({ under, rows: f.rows }));
    check('B4 409 unsupported: the list is not asked again (control for 409 joined below)', (await gets(page)) === before, 'gets ' + before + ' -> ' + (await gets(page)));

    // 409 joined: someone used the code; the next answer has Lee joined.
    before = await gets(page);
    await page.evaluate((e) => { window.__withdraw = { status: 409, body: { reason: 'joined', error: e } }; }, JOINED);
    await setMembers(page, answer(ALL.map((r) => (r === LEE ? Object.assign({}, r, { state: 'joined', edge_id: 'edge-lee', joined_at: D(OCT, 5) }) : r))));
    await act(page, 'i:inv-lee');
    // #5373: wait for the joined sentence and Lee's joined row (the list asked again), not a fixed 250 ms.
    await page.waitForFunction((j) => document.getElementById('pj-fed-outside').textContent.includes(j)
      && !!document.querySelector('#pj-fed-outside .fedout-row[data-fed-key="e:edge-lee"]'), JOINED, { timeout: 4000 }).catch(waitNote());
    f = await readFed(page, '#pj-fed-outside');
    const lee = f.rows.find((r) => r.name === 'Lee Park');
    check('B4 409 joined: its sentence is shown and the list is asked again (Lee is now a joined row with Remove)',
      f.msgs.includes(JOINED) && (await gets(page)) > before && !!lee && lee.sub === 'Person · joined Oct 5' && lee.act === 'Remove',
      JSON.stringify({ msgs: f.msgs, lee }));

    // 200: asked again, the row gone (the next answer has it withdrawn).
    before = await gets(page);
    await page.evaluate(() => { window.__withdraw = { status: 200, body: { withdrawn: true } }; });
    await setMembers(page, answer(ALL.map((r) => (r === NOLABEL_P ? Object.assign({}, r, { state: 'withdrawn' }) : r))));
    await act(page, 'i:inv-nl');
    // #5373: wait for the withdrawn row to go, not a fixed 250 ms.
    await page.waitForFunction(() => !document.querySelector('#pj-fed-outside .fedout-row[data-fed-key="i:inv-nl"]'),
      null, { timeout: 4000 }).catch(waitNote());
    f = await readFed(page, '#pj-fed-outside');
    check('B4 Withdraw 200: the list is asked again and the withdrawn row is gone',
      (await gets(page)) > before && !f.rows.some((r) => r.key === 'i:inv-nl'), JSON.stringify(f.rows.map((r) => r.key)));
    await ctx.close();
  }

  /* B5: checked_at null, and the GET failing. */
  {
    const { ctx, page } = await newPage(1280, SHOW);
    /* What the board really sends when it cannot read the connections (fedmembers.members): no joined rows at all,
       and a joined person shown as pending or expired by the clock. So the page offers no Withdraw and no Make a new
       code there (they would act on a state that may be wrong). DANA_P is Dana, joined, as the board then reports her. */
    const DANA_P = row({ invite_id: 'inv-dana', label: 'Dana Ruiz', made_at: D(OCT, 1), expires_at: D(OCT, 8) });
    await page.evaluate((a) => { window.__members = a; }, answer([DANA_P, LEE, OLD], { checked_at: null }));
    await openProjectIn(page, 'tabs');
    let f = await readFed(page, '#pj-fed-outside');
    check('B5 checked_at null: the one could-not-check line, as a plain hint', f.notes.length === 1 && f.notes[0] === NOTE, JSON.stringify(f.notes));
    const hint = await page.evaluate(() => { const n = document.querySelector('#pj-fed-outside .fedout-note'); return n ? n.className : null; });
    check('B5 the line is a .fhint (Mona\'s Q-M6), not an error', !!hint && /\bfhint\b/.test(hint) && !/\bfmsg\b/.test(hint), String(hint));
    check('B5 checked_at null: the rows stay, with no Withdraw and no Make a new code (control: B1 offers both)', rowsAre(f.rows, [
      ['DR', 'Dana Ruiz', 'Invited · until Oct 8', ''],
      ['LP', 'Lee Park', 'Invited · until Oct 11', ''],
      ['OF', 'Old Friend', 'Expired Oct 1', ''],
    ]), JSON.stringify(f.rows));
    /* A 404 (a board without the members route, or a project not on this computer) draws nothing, not the line. */
    await setMembers(page, { status: 404, body: { error: 'no such endpoint' } });
    await page.evaluate(() => fedMembersLoad('k'));
    await page.waitForTimeout(150);
    f = await readFed(page, '#pj-fed-outside');
    check('B5 a 404 draws no heading, no rows and no could-not-check line (control: the 500 below has the line)',
      f.heads.length === 0 && f.rows.length === 0 && f.notes.length === 0, JSON.stringify(f));
    /* shared (Kitty, 18:18): an unchecked answer with no rows but shared:true still says could-not-check;
       the same answer without shared draws nothing (a never-shared project). */
    await setMembers(page, answer([], { checked_at: null, shared: true }));
    await page.evaluate(() => fedMembersLoad('k'));
    await page.waitForTimeout(150);
    f = await readFed(page, '#pj-fed-outside');
    const sharedOn = { heads: f.heads.length, notes: f.notes.length, rows: f.rows.length };
    await setMembers(page, answer([], { checked_at: null }));
    await page.evaluate(() => fedMembersLoad('k'));
    await page.waitForTimeout(150);
    f = await readFed(page, '#pj-fed-outside');
    check('B5 shared:true with no rows says could-not-check; without shared it draws nothing (the control)',
      sharedOn.heads === 1 && sharedOn.notes === 1 && sharedOn.rows === 0 && f.heads.length === 0 && f.notes.length === 0,
      JSON.stringify({ sharedOn, without: { heads: f.heads, notes: f.notes } }));
    /* A refresh that FAILS after a good answer keeps that answer's rows, unchecked; only a first load that fails has
       no rows to keep. */
    await setMembers(page, answer([LEE]));
    await page.evaluate(() => fedMembersLoad('k'));
    await setMembers(page, { status: 500, body: { error: 'we cannot read the connected-projects record on this computer right now' } });
    await page.evaluate(() => fedMembersLoad('k'));
    await page.waitForTimeout(150);
    f = await readFed(page, '#pj-fed-outside');
    check('B5 a failed refresh keeps the last good rows, with the line and no Withdraw (unchecked)',
      rowsAre(f.rows, [['LP', 'Lee Park', 'Invited · until Oct 11', '']]) && f.notes.length === 1 && f.notes[0] === NOTE, JSON.stringify(f));
    await page.evaluate(() => { FED_MEMBERS = null; return fedMembersLoad('k'); });
    await page.waitForTimeout(150);
    f = await readFed(page, '#pj-fed-outside');
    const own = await page.evaluate(() => [...document.querySelectorAll('#pj-one-agents .pj-member')].map((r) => r.dataset.agent));
    check('B5 a first load that fails: no outside rows, the same line, and the project\'s own agents still listed',
      f.rows.length === 0 && f.notes.length === 1 && f.notes[0] === NOTE && own.join(',') === 'ada,basil', JSON.stringify({ f, own }));
    await ctx.close();
  }

  /* B10: names in the confirm body, a project switch mid-Remove, and the 30 s retry of an unchecked answer. */
  {
    const { ctx, page } = await newPage(1280, SHOW);
    const SIS = row({ invite_id: 'inv-sis', label: 'my sister', made_at: D(OCT, 1), expires_at: D(OCT, 8), state: 'joined', edge_id: 'edge-sis', joined_at: D(OCT, 2) });
    await page.evaluate((a) => { window.__members = a; }, answer([DANA, SIS]));
    await openProjectIn(page, 'tabs');
    const body = () => page.evaluate(() => document.getElementById('mem-small').textContent);
    await act(page, 'e:edge-sis');
    const sis = await body();
    await page.click('#mem-keep');
    await act(page, 'e:edge-dana');
    const dana = await body();
    check('B10a a label that is not a name gets the they/their body (control: Dana\'s body names her)',
      /remove my sister from Spring launch\. Their computer/.test(sis) && !/my['\u2019]s/.test(sis) && /Dana\u2019s computer/.test(dana), JSON.stringify({ sis, dana }));
    // B10b: hold the Remove in flight, open another project, then let it answer.
    const getsK = () => page.evaluate(() => window.__memberUrls.filter((u) => /project=k(&|$)/.test(u)).length);
    const before = await getsK();
    await page.evaluate(() => { window.__answerDelay = 300; window.__remove = { status: 200, body: { removed: true } }; });
    await page.click('#mem-go');
    await page.evaluate(() => { PJ_CURRENT = 'elsewhere'; });
    // #5373: wait until the held answer (300 ms) is in and handled, not a fixed 500 ms: the arm says what that
    // answer did NOT do, so reading before it lands would pass for the wrong reason. FED_BUSY is the row keys with
    // a Remove or Withdraw being asked.
    await page.waitForFunction(() => window.__removes.length > 0 && FED_BUSY.size === 0, null, { timeout: 4000 }).catch(waitNote());
    const m = await modal(page);
    const loose = await page.evaluate(() => Object.keys(FED_MSGS).length);
    check('B10b another project opened mid-Remove: the dialog closes, nothing is said, the old list is not asked again (control: B2 asks again)',
      !m.open && loose === 0 && (await getsK()) === before, JSON.stringify({ open: m.open, loose, before, after: await getsK() }));
    await page.evaluate(() => { window.__answerDelay = 0; PJ_CURRENT = 'k'; });
    // B10c: an unchecked answer is asked again after 30 s; a checked one is not.
    const ask = async (ans) => {
      await page.evaluate((a) => { window.__members = a; }, ans);
      await page.evaluate(() => fedMembersLoad('k'));
      const n0 = await gets(page);
      await page.evaluate(() => fedGateMembers(true));
      const soon = (await gets(page)) - n0;
      await page.evaluate(() => { const real = Date.now; Date.now = () => real() + 31000; fedGateMembers(true); Date.now = real; });
      await page.waitForTimeout(150);
      return { soon, later: (await gets(page)) - n0 - soon };
    };
    const unchecked = await ask(answer([LEE], { checked_at: null }));
    const checked = await ask(answer([LEE]));
    check('B10c unchecked: not asked again at once, asked again after 30 s (control: a checked answer is not)',
      unchecked.soon === 0 && unchecked.later === 1 && checked.soon === 0 && checked.later === 0, JSON.stringify({ unchecked, checked }));
    await ctx.close();
  }

  /* B7: Make a new code. */
  {
    const { ctx, page } = await newPage(1280, SHOW);
    await page.evaluate((a) => { window.__members = a; }, answer(ALL));
    await openProjectIn(page, 'tabs');
    await act(page, 'i:inv-old');
    const sheet = await page.evaluate(() => ({
      open: !document.getElementById('fedinv-modal').hidden,
      label: document.getElementById('fedinv-label').value,
      agent: document.getElementById('fedinv-kind-agent').checked,
      asking: !document.getElementById('fedinv-ask').hidden,
      focus: document.activeElement && document.activeElement.id,
    }));
    check('B7 "Make a new code" opens the invite sheet with the label and kind filled in, focus on Make',
      sheet.open && sheet.asking && sheet.label === 'Old Friend' && sheet.agent && sheet.focus === 'fedinv-make', JSON.stringify(sheet));
    // kosmos#6681 review 1: an address typed and then left (Cancel) must not ride along into the next invite. The way a
    // person does it: type, Cancel, open again.
    await page.fill('#fedinv-email', 'stale@example.com');
    await page.click('#fedinv-cancel');
    await act(page, 'i:inv-old');
    sheet.email = await page.evaluate(() => document.getElementById('fedinv-email').value);
    const before = await gets(page);
    await page.evaluate(() => { window.__posts.length = 0; });
    await setMembers(page, answer([row({ invite_id: 'inv-new', label: 'Old Friend', kind: 'agent', made_at: D(OCT, 4), expires_at: D(OCT, 11) })].concat(ALL)));
    await page.click('#fedinv-make');
    await page.waitForFunction(() => !document.getElementById('fedinv-done').hidden, { timeout: 3000 }).catch(() => {});
    // #5373: the list is asked again after the code lands; wait for that ask and the new row, not a fixed 150 ms.
    await page.waitForFunction((b) => window.__memberUrls.length > b
      && !!document.querySelector('#pj-fed-outside .fedout-row[data-fed-key="i:inv-new"]'), before, { timeout: 4000 }).catch(waitNote());
    const posts = await page.evaluate(() => window.__posts.slice());
    const f = await readFed(page, '#pj-fed-outside');
    check('B7 the new code is made for the same label and kind', posts.length === 1 && posts[0].body.label === 'Old Friend'
      && posts[0].body.invited_kind === 'agent' && posts[0].body.project === 'k', JSON.stringify(posts));
    const unboundText = await page.evaluate(() => ({ until: document.getElementById('fedinv-until').textContent,
      bold: document.querySelectorAll('#fedinv-until strong').length,
      text: fedInviteText(FEDINV_MADE) }));   // eslint-disable-line no-undef
    check('6708 CONTROL: an unbound code mentions no address (on a done step that was drawn)',
      unboundText.until.startsWith('It works once') && /Paste the invite code below/.test(unboundText.text) && unboundText.bold === 0
      && !/Kosmos\+ account with/.test(unboundText.until + unboundText.text), JSON.stringify(unboundText));
    check('6681 reopened, the sheet forgets an earlier address: the field is empty and no email is sent',
      sheet.email === '' && posts.length === 1 && !('email' in posts[0].body), JSON.stringify({ email: sheet.email, posts }));
    check('B7 the list is asked again, and the expired row goes once a pending one has its label',
      (await gets(page)) > before && f.rows.some((r) => r.key === 'i:inv-new' && r.sub === 'Invited · until Oct 11') && !f.rows.some((r) => r.key === 'i:inv-old'),
      JSON.stringify(f.rows.map((r) => r.key + ' ' + r.sub)));
    // B7b: a reply that lands after the sheet was force-closed (the gate leaving "show" and coming back) still has the
    // list asked again, so the code it made shows. Control: the count is read after the gate's own asks settle.
    await page.evaluate(() => fedInviteOpen(null, { label: 'Kim Lo', kind: 'person' }));
    await setMembers(page, answer([row({ invite_id: 'inv-kim', label: 'Kim Lo', made_at: D(OCT, 4), expires_at: D(OCT, 11) })].concat(ALL)));
    await page.evaluate(() => { window.__inviteDelay = 600; window.__inviteAnsweredAt = -1; });
    await page.click('#fedinv-make');
    await page.waitForTimeout(50);
    await page.evaluate(([off, on]) => { fedGateStamp(off); fedGateStamp(on); }, [OFF, SHOW]);
    await page.waitForTimeout(150);
    const lateClosed = await page.evaluate(() => document.getElementById('fedinv-modal').hidden);
    // #5373: wait for an ask made after the late reply was handed back (__inviteAnsweredAt) and the row it draws.
    await page.waitForFunction(() => window.__inviteAnsweredAt >= 0 && window.__memberUrls.length > window.__inviteAnsweredAt
      && !!document.querySelector('#pj-fed-outside .fedout-row[data-fed-key="i:inv-kim"]'), null, { timeout: 4000 }).catch(waitNote());
    const late = await page.evaluate(() => ({ at: window.__inviteAnsweredAt, asks: window.__memberUrls.length }));
    const lateRows = (await readFed(page, '#pj-fed-outside')).rows;
    check('B7b a reply landing after a forced close still has the list asked again, and the new pending row shows (control: closed; the ask counted is after the reply)',
      lateClosed && late.at >= 0 && late.asks > late.at && lateRows.some((r) => r.key === 'i:inv-kim'), JSON.stringify({ lateClosed, late, keys: lateRows.map((r) => r.key) }));
    // B7c: a Make given up on (the time limit) asks again too, since a code may still have been made.
    await page.evaluate(() => { window.__inviteDelay = 2000; FEDINV_MAKE_LIMIT_MS = 200; fedInviteOpen(null, { label: 'Ray Oh', kind: 'person' }); });
    await setMembers(page, answer([row({ invite_id: 'inv-ray', label: 'Ray Oh', made_at: D(OCT, 4), expires_at: D(OCT, 11) })].concat(ALL)));
    const toBefore = await gets(page);
    await page.click('#fedinv-make');
    // #5373: wait for the limit's message (not the in-flight "Making a code…") and the ask it makes, not a fixed 600 ms.
    await page.waitForFunction((b) => document.getElementById('fedinv-msg').textContent.startsWith('Kosmos did not hear back in time.')
      && window.__memberUrls.length > b
      && !!document.querySelector('#pj-fed-outside .fedout-row[data-fed-key="i:inv-ray"]'), toBefore, { timeout: 4000 }).catch(waitNote());
    const toMsg = await page.evaluate(() => document.getElementById('fedinv-msg').textContent);
    const toRows = (await readFed(page, '#pj-fed-outside')).rows;
    const toAsked = (await gets(page)) - toBefore;
    await page.evaluate(() => { window.__inviteDelay = 0; FEDINV_MAKE_LIMIT_MS = 60000; });
    check('B7c a Make given up on asks the list again and shows the code it may have made (control: the timed-out message)',
      toMsg.startsWith('Kosmos did not hear back in time.') && toAsked >= 1 && toRows.some((r) => r.key === 'i:inv-ray'), JSON.stringify({ toMsg, toAsked, keys: toRows.map((r) => r.key) }));
    await ctx.close();
  }

  /* 6708 review 2: the page names the address the coordinator ECHOED, never the one typed. */
  {
    const { ctx, page } = await newPage(1280, SHOW);
    await page.evaluate((a) => { window.__members = a; }, answer(ALL));
    await openProjectIn(page, 'tabs');
    const make = async (typed, echo) => {
      await page.evaluate((e) => {
        const body = { code: 'KOS-6708-ECHO', expires_at: '2026-10-27T12:00:00Z', invite_id: 'inv-6708' };
        if (e !== null) body.email = e;
        window.__invite = { status: 200, body };
        fedInviteOpen(null, { label: 'Echo Test', kind: 'person' });   // eslint-disable-line no-undef
      }, echo);
      await page.fill('#fedinv-email', typed);
      await page.click('#fedinv-make');
      await page.waitForFunction(() => !document.getElementById('fedinv-done').hidden, { timeout: 3000 }).catch(waitNote());
      const r = await page.evaluate(() => ({ until: document.getElementById('fedinv-until').textContent,
        text: fedInviteText(FEDINV_MADE) }));   // eslint-disable-line no-undef
      await page.click('#fedinv-ok');
      return r;
    };
    // An older coordinator ignores the address and mints an unbound code: the page must not promise a restriction.
    const noEcho = await make('typed@example.com', null);
    check('6708 an address typed but not echoed (an older coordinator) is named nowhere (on a done step that was drawn)',
      noEcho.until.startsWith('It works once') && /KOS-6708-ECHO/.test(noEcho.text)
      && !/typed@example\.com|Kosmos\+ account with/.test(noEcho.until + noEcho.text), JSON.stringify(noEcho));
    // The coordinator's normalised form is what it checks, so that is what the page shows.
    const differs = await make('Mixed@Example.COM', 'mixed@example.com');
    check('6708 the echoed form is shown, not the typed one',
      /account with mixed@example\.com can use it\./.test(differs.until) && /email address mixed@example\.com\.\nIf that is not/.test(differs.text)
      && !/Mixed@Example\.COM/.test(differs.until + differs.text), JSON.stringify(differs));
    await ctx.close();
  }

  /* kosmos#6707: on a phone both of the sheet's text fields are a 44 px tap target; CONTROL: at desktop width they are
     not (the rule is the phone's, so the arm can see it missing). */
  {
    const heights = {};
    for (const w of [393, 1280]) {
      const { ctx, page } = await newPage(w, SHOW);
      await page.evaluate((a) => { window.__members = a; }, answer(ALL));
      await openProjectIn(page, 'tabs');
      await page.evaluate(() => { fedInviteOpen(null, { label: 'Tap Size', kind: 'person' }); });   // eslint-disable-line no-undef
      await page.waitForSelector('#fedinv-ask', { state: 'visible', timeout: 8000 }).catch(waitNote());
      heights[w] = await page.evaluate(() => ['fedinv-label', 'fedinv-email'].map((id) => { const e = document.getElementById(id); return e ? Math.round(e.getBoundingClientRect().height * 10) / 10 : -1; }));   // -1: renamed, a named red
      await ctx.close();
    }
    check('6707 on a phone (393 px) both invite fields are at least 44 px tall', heights[393].every((h) => h >= 44), JSON.stringify(heights));
    check('6707 CONTROL: at desktop width (1280 px) they keep their own height, under 44 px', heights[1280].every((h) => h > 0 && h < 44), JSON.stringify(heights));
  }

  /* B8: gate not "show". */
  {
    const { ctx, page } = await newPage(1280, OFF);
    await page.evaluate((a) => { window.__members = a; }, answer(ALL));
    await openProjectIn(page, 'tabs');
    const f = await readFed(page, '#pj-fed-outside');
    const asked = await gets(page);
    check('B8 gate not "show": the members route is never asked and nothing is drawn',
      asked === 0 && f.rows.length === 0 && f.heads.length === 0 && f.display === 'none', JSON.stringify({ asked, f }));
    await ctx.close();
  }

  /* B9: consolidated. */
  {
    const { ctx, page } = await newPage(1280, SHOW);
    await page.evaluate((a) => { window.__members = a; }, answer(ALL));
    await openProjectIn(page, 'consolidated');
    const f = await readFed(page, '#alist-fed-outside');
    const order = await page.evaluate(() => {
      const kids = [...document.getElementById('alist').children];
      return { fed: kids.findIndex((k) => k.id === 'alist-fed-outside'), hdr: kids.findIndex((k) => k.classList && k.classList.contains('alist-grouphdr')) };
    });
    check('B9 consolidated: the same rows in the rail, under the project\'s members and above "Other Agents"',
      rowsAre(f.rows, EXPECT) && f.heads.length === 1 && order.fed >= 0 && order.fed === order.hdr - 1, JSON.stringify({ order, rows: f.rows }));
    await setMembers(page, answer([]));
    await page.evaluate(() => fedMembersLoad('k'));
    await page.waitForTimeout(150);
    const gone = await page.evaluate(() => !document.getElementById('alist-fed-outside'));
    check('B9 control: an empty answer adds nothing to the rail', gone === true, 'absent=' + gone);
    await ctx.close();
  }

  /* B17: consolidated, a board with no agents of its own. */
  {
    const { ctx, page } = await newPage(1280, SHOW);
    await page.evaluate((a) => { window.__members = a; window.__agents = []; }, answer([DANA, LEE]));
    await openProjectIn(page, 'consolidated');
    const f = await readFed(page, '#alist-fed-outside');
    check('B17 no agents on the board: the rail still lists the people from outside (control: B9 with agents)',
      f.exists && f.rows.length === 2 && f.rows.some((r) => r.act === 'Remove') && f.rows.some((r) => r.act === 'Withdraw'), JSON.stringify(f));
    await ctx.close();
  }

  /* B13 and B14: the shared dialog for a local remove after an outside one, and focus plus the announcer. */
  {
    const { ctx, page } = await newPage(1280, SHOW);
    await page.evaluate((a) => { window.__members = a; }, answer(ALL));
    await openProjectIn(page, 'tabs');
    await act(page, 'e:edge-dana');
    await page.evaluate(() => { window.__remove = { status: 502, body: { error: 'The connection service refused just now.' } }; });
    await page.click('#mem-go');
    // #5373: wait until the 502 is in and handled (FED_BUSY, see B10b), not a fixed 200 ms.
    await page.waitForFunction(() => FED_BUSY.size === 0 && document.getElementById('mem-msg').textContent !== 'Removing…', null, { timeout: 4000 }).catch(waitNote());
    const left = await modal(page);
    await page.click('#mem-keep');
    // Dirty the dialog by hand (Cancel already cleaned it), so only openMemModal's own reset can clean it again.
    await page.evaluate(() => { document.getElementById('mem-go').classList.add('danger-btn'); document.getElementById('mem-msg').textContent = 'stale'; document.getElementById('mem-go').disabled = true; });
    await page.click('#pj-one-agents .pj-minus[data-drop="ada"]');
    await page.waitForTimeout(100);
    const local = await modal(page);
    const goLive = await page.evaluate(() => !document.getElementById('mem-go').disabled);
    check('B13 a local minus after a cancelled outside 502: no danger look, no stale message, a live button (control: the 502 state before)',
      left.open && left.danger && left.msg !== '' && local.open && !local.danger && local.msg === '' && goLive, JSON.stringify({ left, local, goLive }));
    await page.click('#mem-keep');
    const liveBefore = await page.evaluate(() => { const e = document.getElementById('fed-live'); return e ? e.textContent : ''; });
    await page.evaluate((e) => { window.__withdraw = { status: 409, body: { reason: 'unsupported', error: e } }; }, UNSUPPORTED);
    await act(page, 'i:inv-lee');
    // #5373: wait until the refusal is in (FED_BUSY, see B10b) AND said: fedSay writes #fed-live on a 50 ms timer.
    await page.waitForFunction(() => FED_BUSY.size === 0 && ((document.getElementById('fed-live') || {}).textContent || '') !== '', null, { timeout: 4000 }).catch(waitNote());
    const after = await page.evaluate(() => ({
      focused: document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.fedKey || document.activeElement.tagName : null,
      live: (document.getElementById('fed-live') || {}).textContent || '' }));
    check('B14 a Withdraw refusal: focus stays on that row\'s Withdraw and the sentence is said in #fed-live (control: empty before)',
      liveBefore === '' && after.focused === 'i:inv-lee' && /lapses on Oct 11/.test(after.live), JSON.stringify({ liveBefore, after }));
    await ctx.close();
  }

  /* B12: the gate reaching "show" with a project already open, through fedGateStamp itself. */
  {
    const { ctx, page } = await newPage(1280, OFF);
    await page.evaluate((a) => { window.__members = a; }, answer([LEE]));
    await openProjectIn(page, 'tabs');
    const asksK = () => page.evaluate(() => window.__memberUrls.filter((u) => /project=k(&|$)/.test(u)).length);
    const off = await asksK();
    await page.evaluate((d) => fedGateStamp(d), SHOW);
    await page.waitForTimeout(250);
    const on = await asksK();
    let f = await readFed(page, '#pj-fed-outside');
    const shownRows = f.rows.length;
    await page.evaluate((d) => fedGateStamp(d), OFF);
    await page.waitForTimeout(100);
    f = await readFed(page, '#pj-fed-outside');
    const hidden = f.display === 'none';
    // Back to show with a fresh answer: no new ask, but the section is drawn again at once.
    await page.evaluate((d) => fedGateStamp(d), SHOW);
    await page.waitForTimeout(100);
    const again = await asksK();
    f = await readFed(page, '#pj-fed-outside');
    check('B12 gate off: nothing asked; the stamp to show asks once and draws Lee; off hides it; show again redraws it without a new ask (control: B8)',
      off === 0 && on === 1 && shownRows === 1 && hidden && again === 1 && f.rows.length === 1 && f.display !== 'none',
      JSON.stringify({ off, on, shownRows, hidden, again, rows: f.rows.length, display: f.display }));
    await ctx.close();
  }

  /* B11: a click in the consolidated rail, and the gate leaving "show" under an open outside Remove. */
  {
    const { ctx, page } = await newPage(1280, SHOW);
    await page.evaluate((a) => { window.__members = a; }, answer(ALL));
    await openProjectIn(page, 'consolidated');
    await page.evaluate(() => { window.__withdraws.length = 0; window.__withdraw = { status: 409, body: { error: 'Kosmos cannot withdraw a code yet. This one stops working on its own when it lapses.', reason: 'unsupported' } }; });
    await page.click('#alist-fed-outside .fedout-row[data-fed-key="i:inv-lee"] .fedout-act');
    // #5373: wait until the Withdraw was asked and its answer handled (FED_BUSY, see B10b), not a fixed 250 ms.
    await page.waitForFunction(() => window.__withdraws.length > 0 && FED_BUSY.size === 0, null, { timeout: 4000 }).catch(waitNote());
    const sent = await page.evaluate(() => window.__withdraws.slice());
    const f = await readFed(page, '#alist-fed-outside');
    check('B11a rail: Withdraw asks the board for Lee and says the lapse sentence in the rail (control: B4 in the tab layout)',
      sent.length === 1 && sent[0].body && sent[0].body.invite_id === 'inv-lee' && f.msgs.some((t) => /lapses on Oct 11/.test(t)) && f.rows.some((r) => r.key === 'i:inv-lee'),
      JSON.stringify({ sent, msgs: f.msgs }));
    await page.click('#alist-fed-outside .fedout-row[data-fed-key="e:edge-dana"] .fedout-act');
    await page.waitForTimeout(100);
    const openBefore = (await modal(page)).open;
    await page.evaluate((d) => fedGateStamp(d), OFF);   // the real gate path, not fedGateMembers directly
    await page.waitForTimeout(100);
    const openAfter = (await modal(page)).open;
    check('B11b the gate leaving "show" closes an open outside Remove (control: open just before)', openBefore === true && openAfter === false,
      JSON.stringify({ openBefore, openAfter }));
    // B11c: a passing "signup" reading leaves an open outside Remove open (control: B11b, "hidden" closes it).
    await page.evaluate((d) => { fedGateStamp(d); paintAgentList(); }, SHOW);   // the poll's own rail paint
    await page.waitForTimeout(150);
    await page.click('#alist-fed-outside .fedout-row[data-fed-key="e:edge-dana"] .fedout-act');
    await page.waitForTimeout(100);
    const sBefore = (await modal(page)).open;
    await page.evaluate(() => fedGateStamp({ sourceChannel: 'prod', federationLive: true, kosmos_plus: false }));
    await page.waitForTimeout(100);
    const sAfter = (await modal(page)).open;
    // Remove pressed under that reading sends nothing and says so in the dialog (slice A's sheet makes no code then).
    await page.evaluate(() => { window.__removes.length = 0; });
    await page.click('#mem-go');
    await page.waitForTimeout(100);
    const sMsg = (await modal(page)).msg;
    const sSent = await page.evaluate(() => window.__removes.length);
    await page.click('#mem-keep');
    check('B11c Remove pressed under a signup reading sends nothing and says it is not available', sSent === 0 && sMsg === 'Removing is not available just now. Try again in a moment.',
      JSON.stringify({ sSent, sMsg }));
    check('B11c a passing signup reading leaves an open outside Remove open (control: B11b, hidden closes it)', sBefore === true && sAfter === true,
      JSON.stringify({ sBefore, sAfter }));
    await ctx.close();
  }

  /* B15: focus across rebuilds, the end of a Remove, a Cancel that does not stop one, the action time limit, the
     rail's Remove, and the rows at phone width. */
  {
    const { ctx, page } = await newPage(1280, SHOW);
    await page.evaluate((a) => { window.__members = a; }, answer(ALL));
    await openProjectIn(page, 'tabs');
    const focusedKey = () => page.evaluate(() => { const a = document.activeElement; return a && a.dataset ? a.dataset.fedKey || a.id || a.tagName : null; });
    // B15a: a background refetch that changes the markup keeps focus on the same row's action.
    await page.focus('#pj-fed-outside .fedout-row[data-fed-key="i:inv-lee"] .fedout-act');
    await page.evaluate(() => { document.activeElement.__mark = 1; });
    await setMembers(page, answer([row({ invite_id: 'inv-zed', label: 'Zed Ng', made_at: D(OCT, 4), expires_at: D(OCT, 11) })].concat(ALL)));
    await page.evaluate(() => fedMembersLoad('k'));
    await page.waitForTimeout(150);
    const a15 = await page.evaluate(() => { const a = document.activeElement; return { key: a && a.dataset ? a.dataset.fedKey : null, rebuilt: !(a && a.__mark),
      zed: !!document.querySelector('#pj-fed-outside .fedout-row[data-fed-key="i:inv-zed"]') }; });
    check('B15a the tab list rebuilt under a focused Withdraw keeps focus on that row\'s Withdraw (control: the button was replaced, a new row shows)',
      a15.key === 'i:inv-lee' && a15.rebuilt && a15.zed, JSON.stringify(a15));
    // B15d: Cancel while a Remove is asked; it goes through anyway, and the list says so.
    await setMembers(page, answer(ALL));
    await page.evaluate(() => fedMembersLoad('k'));
    await page.waitForTimeout(100);
    await act(page, 'e:edge-dana');
    await page.evaluate(() => { window.__answerDelay = 300; window.__remove = { status: 200, body: { removed: true } }; });
    await page.click('#mem-go');
    await page.waitForTimeout(50);
    await page.click('#mem-keep');
    await setMembers(page, answer(ALL.filter((r) => r.edge_id !== 'edge-dana')));
    // #5373: wait until the held answer (300 ms) is in and handled (FED_BUSY, see B10b), not a fixed 500 ms.
    await page.waitForFunction(() => FED_BUSY.size === 0, null, { timeout: 4000 }).catch(waitNote());
    let f = await readFed(page, '#pj-fed-outside');
    check('B15d Cancel does not stop an asked Remove: when it goes through, the list says so (control: the row is gone)',
      f.msgs.includes('Dana Ruiz was removed from this project.') && !f.rows.some((r) => r.key === 'e:edge-dana'), JSON.stringify({ msgs: f.msgs, keys: f.rows.map((r) => r.key) }));
    // B15c: a Remove that goes through with the dialog open lands focus on the Members "+".
    await page.evaluate(() => { window.__answerDelay = 0; });
    await setMembers(page, answer(ALL));
    await page.evaluate(() => fedMembersLoad('k'));
    await page.waitForTimeout(100);
    await act(page, 'e:edge-dana');
    await page.click('#mem-go');
    // #5373: wait until the answer is in and handled (FED_BUSY, see B10b), not a fixed 250 ms.
    await page.waitForFunction(() => FED_BUSY.size === 0, null, { timeout: 4000 }).catch(waitNote());
    const c15 = { open: (await modal(page)).open, focus: await focusedKey() };
    check('B15c a Remove that goes through closes the dialog and focus lands on the Members "+"', !c15.open && c15.focus === 'pj-add-member', JSON.stringify(c15));
    // B15e: a Withdraw nobody answers is given up on: it says so, the row's Withdraw is live again, the list is asked.
    await setMembers(page, answer(ALL));
    await page.evaluate(() => fedMembersLoad('k'));
    await page.waitForTimeout(100);
    await page.evaluate(() => { FED_ACT_LIMIT_MS = 200; window.__answerDelay = 3000; window.__withdraw = { status: 200, body: { withdrawn: true } }; });
    const g0 = await gets(page);
    await act(page, 'i:inv-lee');
    await page.waitForTimeout(80);
    const busyFocus = await focusedKey();   // the busy, rebuilt Withdraw keeps focus (aria-disabled, not disabled)
    // #5373: wait until the 200 ms limit has given it up (FED_BUSY, see B10b), not a fixed 520 ms.
    await page.waitForFunction(() => FED_BUSY.size === 0, null, { timeout: 4000 }).catch(waitNote());
    f = await readFed(page, '#pj-fed-outside');
    const g1 = (await gets(page)) - g0;
    await page.evaluate(() => { FED_ACT_LIMIT_MS = 60000; window.__answerDelay = 0; });
    const lee = f.rows.find((r) => r.key === 'i:inv-lee');
    check('B15e a Withdraw nobody answers is given up on: the sentence, the Withdraw live again, the list asked (control: the row still shows)',
      f.msgs.some((m) => m.startsWith('Kosmos did not hear back in time.')) && lee && lee.actOn && g1 >= 1, JSON.stringify({ msgs: f.msgs, lee, g1 }));
    check('B15e while it is asked, the rebuilt busy Withdraw keeps focus', busyFocus === 'i:inv-lee', 'focus=' + busyFocus);
    // B15h: a Remove cancelled in flight answers while ANOTHER dialog (a local minus) is open: focus stays in it.
    await setMembers(page, answer(ALL));
    await page.evaluate(() => fedMembersLoad('k'));
    await page.waitForTimeout(100);
    await act(page, 'e:edge-dana');
    await page.evaluate(() => { window.__answerDelay = 400; window.__remove = { status: 502, body: { error: 'The connection service refused just now.' } }; });
    const hSent0 = await page.evaluate(() => window.__removes.length);
    await page.click('#mem-go');
    await page.waitForTimeout(50);
    await page.click('#mem-keep');
    await page.click('#pj-one-agents .pj-minus[data-drop="ada"]');
    await page.waitForTimeout(100);
    const hFirst = await focusedKey();
    // #5373: wait until the late 502 (400 ms) is in and handled (FED_BUSY, see B10b), not a fixed 500 ms.
    await page.waitForFunction((n) => window.__removes.length > n && FED_BUSY.size === 0, hSent0, { timeout: 4000 }).catch(waitNote());
    const h = { open: (await modal(page)).open, first: hFirst, after: await focusedKey(),
      sent: (await page.evaluate(() => window.__removes.length)) - hSent0 };
    await page.evaluate(() => { window.__answerDelay = 0; });
    await page.click('#mem-keep');
    check('B15h a late Remove answer never pulls focus out of another open dialog (control: focus was in it before the answer)',
      h.sent === 1 && h.open && h.first === 'mem-keep' && h.after === 'mem-keep', JSON.stringify(h));
    // B15i: a Remove nobody answers is given up on: the dialog closes, the sentence is said beside the list, which is
    // asked again, and focus is not left on <body>.
    await setMembers(page, answer(ALL));
    await page.evaluate(() => fedMembersLoad('k'));
    await page.waitForTimeout(100);
    await act(page, 'e:edge-dana');
    await page.evaluate(() => { FED_ACT_LIMIT_MS = 200; window.__answerDelay = 3000; window.__remove = { status: 200, body: { removed: true } }; });
    const i0 = await gets(page);
    await page.click('#mem-go');
    await page.waitForTimeout(60);
    const iBusyFocus = await focusedKey();   // in flight: on Cancel, not <body> (Remove is disabled while asked)
    // #5373: wait until the 200 ms limit has given it up (FED_BUSY, see B10b), not a fixed 540 ms.
    await page.waitForFunction(() => FED_BUSY.size === 0, null, { timeout: 4000 }).catch(waitNote());
    const iModal = (await modal(page)).open;
    const iF = await readFed(page, '#pj-fed-outside');
    const iFocus = await focusedKey();
    const iAsked = (await gets(page)) - i0;
    await page.evaluate(() => { FED_ACT_LIMIT_MS = 60000; window.__answerDelay = 0; });
    check('B15i while a Remove is asked, focus is on the dialog\'s Cancel (not <body>)', iBusyFocus === 'mem-keep', 'focus=' + iBusyFocus);
    check('B15i a Remove nobody answers: the dialog closes, the sentence beside the list, the list asked, focus placed (control: B15e for Withdraw)',
      !iModal && iF.msgs.some((m) => m.startsWith('Kosmos did not hear back in time.')) && iAsked >= 1 && iFocus && iFocus !== 'BODY',
      JSON.stringify({ iModal, msgs: iF.msgs, iAsked, iFocus }));
    await ctx.close();
  }
  {
    const { ctx, page } = await newPage(1280, SHOW);
    await page.evaluate((a) => { window.__members = a; }, answer(ALL));
    await openProjectIn(page, 'consolidated');
    // B15b: a status poll that changes the rail rebuilds it; a focused rail action is found again by its key.
    // kosmos#8990: a poll that changes nothing no longer rewrites the rail (ALIST_HTML), so the rebuild forgets that memo.
    await page.focus('#alist-fed-outside .fedout-row[data-fed-key="i:inv-lee"] .fedout-act');
    await page.evaluate(() => { document.activeElement.__mark = 1; ALIST_HTML = null; paintAgentList(); });   // eslint-disable-line no-undef
    const b15 = await page.evaluate(() => { const a = document.activeElement; return { key: a && a.dataset ? a.dataset.fedKey : null, rebuilt: !(a && a.__mark),
      inRail: !!(a && a.closest && a.closest('#alist-fed-outside')) }; });
    check('B15b a rail rebuild keeps focus on the same row\'s action (control: the button was replaced)', b15.key === 'i:inv-lee' && b15.rebuilt && b15.inRail, JSON.stringify(b15));
    // B15j: "Make a new code" in the rail, the rail rebuilt while the sheet is open, then Cancel: focus goes back to
    // that row's (new) button, not to the "+". Control: the opener was detached by the rebuild.
    await page.click('#alist-fed-outside .fedout-row[data-fed-key="i:inv-old"] .fedout-act');
    await page.evaluate(() => { ALIST_HTML = null; paintAgentList(); });   // eslint-disable-line no-undef
    const detached = await page.evaluate(() => !!FEDINV_OPENER && !FEDINV_OPENER.isConnected);
    await page.click('#fedinv-cancel');
    const j15 = await page.evaluate(() => { const a = document.activeElement; return { key: a && a.dataset ? a.dataset.fedKey || a.id : null, inRail: !!(a && a.closest && a.closest('#alist-fed-outside')) }; });
    check('B15j a rail "Make a new code" cancelled after a rebuild returns focus to that row (control: its opener was detached)',
      detached && j15.key === 'i:inv-old' && j15.inRail, JSON.stringify({ detached, j15 }));
    // B15g: Remove pressed in the rail asks the board for that connection, and the row goes.
    await page.evaluate(() => { window.__removes.length = 0; window.__remove = { status: 200, body: { removed: true } }; });
    // The next list is set BEFORE Remove is pressed (as B11's Remove does): set after, a page that asks for the list as
    // soon as the Remove answers reads the old one and keeps Dana's row (red in CI on 10-25, a race in this check).
    await setMembers(page, answer(ALL.filter((r) => r.edge_id !== 'edge-dana')));
    await page.click('#alist-fed-outside .fedout-row[data-fed-key="e:edge-dana"] .fedout-act');
    await page.click('#mem-go');
    await page.waitForFunction(() => window.__removes.length > 0   // #5373: wait for the row to go, not 300 ms
      && !document.querySelector('#alist-fed-outside .fedout-row[data-fed-key="e:edge-dana"]'), null, { timeout: 4000 }).catch(() => {});
    const sent = await page.evaluate(() => window.__removes.slice());
    const rf = await readFed(page, '#alist-fed-outside');
    check('B15g rail: Remove asks the board for Dana\'s connection and her row goes (control: B11a\'s rail Withdraw)',
      sent.length === 1 && sent[0].body && sent[0].body.edge_id === 'edge-dana' && !rf.rows.some((r) => r.key === 'e:edge-dana') && rf.rows.length > 0,
      JSON.stringify({ sent, keys: rf.rows.map((r) => r.key) }));
    await ctx.close();
  }
  {
    // B18: outcomes with no other arm: a first members load the network drops (a), Remove 403 (b), Remove not-owner
    // end to end (c), Withdraw unreachable (d), an older members reply landing after a newer one (e), and a Remove
    // answered after the project was left and reopened (f).
    const { ctx, page } = await newPage(1280, SHOW);
    await page.evaluate(() => { window.__members = 'throw'; });
    await openProjectIn(page, 'tabs');
    let f = await readFed(page, '#pj-fed-outside');
    check('B18a a first members load the network drops shows the could-not-check line and no rows', f.notes.includes(NOTE) && f.rows.length === 0, JSON.stringify(f.notes));
    await setMembers(page, answer(ALL));
    await page.evaluate(() => fedMembersLoad('k'));
    await page.waitForTimeout(150);
    await act(page, 'e:edge-dana');
    await page.evaluate(() => { window.__remove = { status: 403, body: { error: 'forbidden' } }; });
    await page.click('#mem-go');
    // #5373: wait until the answer is in and handled (FED_BUSY, see B10b), not a fixed 200 ms.
    await page.waitForFunction(() => FED_BUSY.size === 0, null, { timeout: 4000 }).catch(waitNote());
    const m403 = await modal(page);
    check('B18b Remove 403: the dialog stays with the plain fallback, not the board text', m403.open && m403.msg === 'Kosmos could not remove them just now. Try again in a moment.', JSON.stringify(m403));
    await page.evaluate(() => { window.__remove = { status: 409, body: { reason: 'not-owner', error: 'not the owner' } }; });
    const c0 = await gets(page);
    await page.click('#mem-go');
    // #5373: wait until the answer is in and handled (FED_BUSY, see B10b), not a fixed 250 ms.
    await page.waitForFunction(() => FED_BUSY.size === 0, null, { timeout: 4000 }).catch(waitNote());
    const mNo = await modal(page);
    const cAsked = (await gets(page)) - c0;   // read before B18h, whose own loads would make it pass anyway
    f = await readFed(page, '#pj-fed-outside');
    // B18h: the same refusal when the list asked again says this board is not the owner: no section, but the
    // sentence still shows, alone (it does not vanish with the section).
    await setMembers(page, answer(ALL, { owner: false }));
    await page.evaluate(() => fedMembersLoad('k'));
    await page.waitForTimeout(150);
    const fh = await readFed(page, '#pj-fed-outside');
    await setMembers(page, answer(ALL));
    await page.evaluate(() => fedMembersLoad('k'));
    await page.waitForTimeout(150);
    check('B18h a not-owner refusal whose reload hides the section still shows its sentence, alone (control: no heading, no rows)',
      fh.heads.length === 0 && fh.rows.length === 0 && fh.msgs.includes('Only the owner of this project can change who is in it.'), JSON.stringify(fh));
    check('B18c Remove not-owner: the dialog closes, the owner-list sentence beside the list, the list asked again',
      !mNo.open && f.msgs.includes('Only the owner of this project can change who is in it.') && cAsked >= 1, JSON.stringify({ open: mNo.open, msgs: f.msgs, cAsked }));
    await page.evaluate(() => { window.__withdraw = 'throw'; });
    await act(page, 'i:inv-lee');
    // #5373: wait until the dropped Withdraw is handled (FED_BUSY, see B10b), not a fixed 200 ms.
    await page.waitForFunction(() => FED_BUSY.size === 0, null, { timeout: 4000 }).catch(waitNote());
    f = await readFed(page, '#pj-fed-outside');
    const leeD = f.rows.find((r) => r.key === 'i:inv-lee');
    check('B18d Withdraw the network drops: the could-not-reach sentence, and the Withdraw is live again',
      f.msgs.includes('Kosmos could not reach the connection service. Try again in a moment.') && leeD && leeD.actOn, JSON.stringify({ msgs: f.msgs, leeD }));
    // B18e: an older ask answers AFTER a newer one: the newer answer stands.
    await page.evaluate((args) => {
      const [older, newer] = args;
      window.__membersQueue = [{ answer: older, delay: 300 }, { answer: newer, delay: 0 }];
      fedMembersLoad('k'); fedMembersLoad('k');
    }, [answer([LEE]), answer(ALL)]);
    await page.waitForTimeout(500);
    f = await readFed(page, '#pj-fed-outside');
    check('B18e an older members reply landing after a newer one is dropped (control: the newer list, more than one row)',
      f.rows.length > 1 && f.rows.some((r) => r.key === 'e:edge-dana'), JSON.stringify(f.rows.map((r) => r.key)));
    // B18f: a Remove asked, the project left and reopened (A, B, A) before it answers: its late answer says nothing.
    await page.evaluate(() => { window.__withdraw = { status: 200, body: { withdrawn: true } }; window.__remove = { status: 502, body: { error: 'refused' } }; window.__answerDelay = 300; });
    await act(page, 'e:edge-dana');
    const fSent0 = await page.evaluate(() => window.__removes.length);
    await page.click('#mem-go');
    await page.waitForTimeout(30);
    await page.evaluate(async () => { PJ_CURRENT = 'elsewhere'; await fedMembersLoad('elsewhere'); PJ_CURRENT = 'k'; await fedMembersLoad('k'); });
    // #5373: wait until the held 502 (300 ms) is in and handled: the arm says what it did NOT do (FED_BUSY, see
    // B10b), not a fixed 500 ms.
    await page.waitForFunction((n) => window.__removes.length > n && FED_BUSY.size === 0, fSent0, { timeout: 4000 }).catch(waitNote());
    const fSent = (await page.evaluate(() => window.__removes.length)) - fSent0;
    const loose = await page.evaluate(() => Object.values(FED_MSGS));
    const mF = await modal(page);
    await page.evaluate(() => { window.__answerDelay = 0; });
    // With the dialog still open a 502 would only write #mem-msg, so that is what is asserted: the dropped answer
    // closes the dialog and writes nothing (control: B3, the same 502 when the project stays, says it there).
    check('B18f a Remove answered after the project was left and reopened: the dialog closes, nothing is said (control: B3)',
      fSent === 1 && !mF.open && mF.msg === '' && loose.length === 0, JSON.stringify({ fSent, open: mF.open, msg: mF.msg, loose }));
    // B18g: the same through the real path: Cancel, the back chevron to the projects list, then the SAME project
    // reopened before the Remove answers. Its late answer says nothing in the reopened project.
    await page.evaluate(() => { window.__answerDelay = 400; });
    await act(page, 'e:edge-dana');
    const gSent0 = await page.evaluate(() => window.__removes.length);
    await page.click('#mem-go');
    await page.waitForTimeout(30);
    await page.click('#mem-keep');
    await page.click('#pj-back');
    await page.evaluate(() => openProject('k'));
    // #5373: wait until the held answer (400 ms) is in and handled: the arm says what it did NOT do (FED_BUSY, see
    // B10b), not a fixed 600 ms.
    await page.waitForFunction((n) => window.__removes.length > n && FED_BUSY.size === 0, gSent0, { timeout: 4000 }).catch(waitNote());
    const gSent = (await page.evaluate(() => window.__removes.length)) - gSent0;
    const looseG = await page.evaluate(() => Object.values(FED_MSGS));
    const backOpen = await page.evaluate(() => PJ_CURRENT);
    await page.evaluate(() => { window.__answerDelay = 0; });
    check('B18g a Remove answered after Cancel, back to the list and the same project reopened leaves no sentence (control: reopened)',
      gSent === 1 && backOpen === 'k' && looseG.length === 0, JSON.stringify({ gSent, backOpen, looseG }));
    await ctx.close();
  }
  {
    // B16: a project this board joined (owner:false) and one shared with this account's own computers
    // (self_shared) draw nothing, even with invites in the answer. Control: the same invites as owner draw rows.
    const { ctx, page } = await newPage(1280, SHOW);
    await page.evaluate((a) => { window.__members = a; }, answer(ALL, { owner: false }));
    await openProjectIn(page, 'tabs');
    const notOwner = await readFed(page, '#pj-fed-outside');
    await setMembers(page, answer(ALL, { self_shared: true }));
    await page.evaluate(() => fedMembersLoad('k'));
    await page.waitForTimeout(150);
    const selfShared = await readFed(page, '#pj-fed-outside');
    await setMembers(page, answer(ALL));
    await page.evaluate(() => fedMembersLoad('k'));
    await page.waitForTimeout(150);
    const owner = await readFed(page, '#pj-fed-outside');
    check('B16 owner:false and self_shared draw no From outside section (control: the same invites as owner draw rows)',
      notOwner.rows.length === 0 && notOwner.heads.length === 0 && selfShared.rows.length === 0 && selfShared.heads.length === 0 && owner.rows.length > 0,
      JSON.stringify({ notOwner: notOwner.heads, selfShared: selfShared.heads, owner: owner.rows.length }));
    await ctx.close();
  }
  {
    // B15f: shot 07 at phone width: every name and sub-line on one line, as B1 at 1280.
    const { ctx, page } = await newPage(390, SHOW);
    await page.evaluate((a) => { window.__members = a; }, answer(ALL));
    await openProjectIn(page, 'tabs');
    const oneLine = await page.evaluate(() => [...document.querySelectorAll('#pj-fed-outside .fedout-row')].map((r) => {
      const lh = (el) => parseFloat(getComputedStyle(el).lineHeight) || 16;
      const nm = r.querySelector('.fedout-nm'); const sub = r.querySelector('.fedout-sub');
      return { key: r.dataset.fedKey, nm: nm.getBoundingClientRect().height <= lh(nm) * 1.5 && nm.scrollWidth <= nm.clientWidth + 1,
        sub: sub.getBoundingClientRect().height <= lh(sub) * 1.5 && sub.scrollWidth <= sub.clientWidth + 1, seen: r.getClientRects().length > 0 };
    }));
    check('B15f at 390 every name and sub-line is on one line (control: the rows are on screen, as many as at 1280)',
      oneLine.length === EXPECT.length && oneLine.every((o) => o.nm && o.sub && o.seen), JSON.stringify(oneLine));
    await ctx.close();
  }

  /* ---------------- slice C: "Copy the invitation" (shot 03 button and line, shot 04 text) ---------------- */
  {
    const ADDR = 'maya.kosmosplus.com';
    // Who step 1 asks, for each `who` this section passes to invitation() below; a new caller needs its key here.
    const ASK = { ['Maya Chen (' + ADDR + ')']: 'Maya Chen', 'Maya Chen': 'Maya Chen', [ADDR]: 'whoever sent you this', Someone: 'whoever sent you this' };
    const invitation = (who) => who + ' invited you to the project "Spring launch" on Kosmos.\n'
      + '\n'
      + '1. Open Kosmos on your computer. If you do not have it yet, get it at installkosmos.com.\n'
      // kosmos#10538: who to ask is stated per case: the name alone, else "whoever sent you this" (never an address).
      + '   Joining needs a Kosmos+ account. If you have one, sign in to Kosmos+. If not, ask ' + (ASK[who] ?? (() => { throw new Error('ASK has no key for ' + who); })())
      + ' whether they have a sign-up code for you before you sign up.\n'
      + '   Signing up asks for a six-digit code sent to your email, then a phone number or an authenticator app, then the payment page, where a sign-up code goes if you were given one. That is not the invite code below.\n'
      + '2. Go to Projects, press + Add Project, then Join a project.\n'
      + '3. Paste the invite code below and press Verify:\n'
      + '\n'
      + CODE + '\n'
      + '\n'
      + 'The code works once, until Sunday, October 11.';
    /* Set the "You" name and the owner's members answer (owner_name: the ACCOUNT's name, Kitty's follow-up), then let
       the page's own loaders read them. The address is never this computer's own (a second computer, or a retired
       first one, has an address that is not the account's name). */
    const owner = (page, name, ownerName) => page.evaluate(async (o) => {
      window.__you = { name: o.name };
      window.__members = { status: 200, body: Object.assign({ owner: true, sealed: false, invites: [], checked_at: 1791115200 },
        o.ownerName === null ? {} : { owner_name: o.ownerName }) };
      await refreshYouName();
      await fedMembersLoad('k');
      return { you: YOU_NAME, ownerName: (FED_MEMBERS && FED_MEMBERS.body && FED_MEMBERS.body.owner_name) || '' };
    }, { name, ownerName });
    // #5373: wait for the state an arm reads instead of a fixed sleep, which a slow CI runner outran. The assertion
    // after the wait is unchanged, so a wrong state still fails (after the limit instead of at once).
    const untilStatus = (page, want, ms = 4000) => page.waitForFunction((w) => {
      const s = document.getElementById('fedinv-status').textContent;
      return w.prefix ? s.startsWith(w.text) : s === w.text;
    }, want, { timeout: ms }).catch(() => console.log('NOTE  a wait timed out and the arm read anyway: untilStatus ' + JSON.stringify(want.text)));
    /* #6105 review 7: armed BEFORE the action, so the revert is frozen the instant the line is said (an observer runs as
       a microtask after the write), even if the page stalls past both the 30 ms say and the 2 s revert before any poll
       could see the line. untilCopied below then only waits for it. */
    // Single use per page: arm it again before each action (a line never said leaves it connected until then).
    const holdCopied = (page, text) => page.evaluate((t) => {
      const line = document.getElementById('fedinv-status');
      if (window.__holdObs) window.__holdObs.disconnect();
      window.__holdObs = new MutationObserver(() => {
        if (line.textContent !== t) return;
        if (FEDINV_COPY_TIMER) { clearTimeout(FEDINV_COPY_TIMER); FEDINV_COPY_TIMER = null; }
        window.__holdObs.disconnect(); window.__holdObs = null;
      });
      window.__holdObs.observe(line, { childList: true, characterData: true, subtree: true });
    }, text);
    /* #6105: a "Copied" line reverts after 2 s. On a box saturated by the full suite the read after a wait could land
       past that and see an empty line, so once the wanted line is up its revert is cancelled: the read sees what the
       wait saw. Only the shared copy timer (FEDINV_COPY_TIMER, here the Copied revert) is stopped; the arm's assertion is
       unchanged. */
    const untilCopied = (page, text, ms = 4000) => page.waitForFunction((t) => {
      if (document.getElementById('fedinv-status').textContent !== t) return false;
      if (FEDINV_COPY_TIMER) { clearTimeout(FEDINV_COPY_TIMER); FEDINV_COPY_TIMER = null; }
      return true;
    }, text, { timeout: ms }).catch(() => console.log('NOTE  a wait timed out and the arm read anyway: untilCopied ' + JSON.stringify(text)));
    /* #6105: no Copied is showing (the timer is gone and both buttons say their own words), not a fixed 2.1 s. Called
       after a Copied it is the revert; before any Copied it returns at once, so a caller's own wait must have seen the
       Copied first (press() says so when it did not). */
    const untilReverted = (page) => page.waitForFunction(() => !FEDINV_COPY_TIMER
      && document.getElementById('fedinv-copy').textContent === 'Copy'
      && document.getElementById('fedinv-copy-all').textContent === 'Copy the invitation', null, { timeout: 6000 })
      .catch(() => console.log('NOTE  a wait timed out and the arm read anyway: untilReverted'));
    // A held write is past the 3 s limit: the refusal is up and the busy flag is free.
    const untilRefused = (page) => page.waitForFunction(() => !FEDINV_COPY_BUSY
      && document.getElementById('fedinv-status').textContent.startsWith('Kosmos could not copy'), null, { timeout: 8000 })
      .catch(() => console.log('NOTE  a wait timed out and the arm read anyway: untilRefused'));
    const step = (page) => page.evaluate(() => {
      const all = document.getElementById('fedinv-copy-all');
      const acts = all ? [...all.parentElement.querySelectorAll('button')].map((b) => b.id) : [];
      return { wholeHidden: (() => { const w = document.getElementById('fedinv-whole'); return !!(w && w.hidden); })(), 
        until: document.getElementById('fedinv-until').textContent,
        easier: (document.getElementById('fedinv-easier') || {}).textContent || null,
        allText: all ? all.textContent : null, allPrime: !!all && all.classList.contains('uprime'),
        allShown: !!all && all.getClientRects().length > 0, acts,
        copyText: document.getElementById('fedinv-copy').textContent,
        status: document.getElementById('fedinv-status').textContent,
        open: !document.getElementById('fedinv-modal').hidden,
        copied: window.__copied.slice(), unhandled: window.__unhandled.slice(),
      };
    });
    const makeCode = async (page, label) => {
      await page.click('#pj-add-member');
      await page.click('#pj-addmenu-outside');
      await page.fill('#fedinv-label', label);
      await page.click('#fedinv-make');
      await page.waitForFunction(() => !document.getElementById('fedinv-done').hidden, { timeout: 3000 }).catch(() => {});
    };
    const copyAll = async (page) => { await page.click('#fedinv-copy-all'); await page.waitForTimeout(100); };

    const { ctx, page } = await newPage(1280, SHOW);
    await openProjectIn(page, 'tabs');
    let o = await owner(page, 'Maya Chen', 'maya');
    check('C setup: the page read the "You" name and the account name (owner_name) through its own loaders',
      o.you === 'Maya Chen' && o.ownerName === 'maya', JSON.stringify(o));
    await makeCode(page, 'Dana Ruiz');
    let st = await step(page);
    check('C0 the code step reads as shot 03: the withdraw line names Dana',
      st.until === 'It works once, until Sunday, October 11. You can withdraw it from Members until Dana joins.', st.until);
    check('C0 the Easier box names Dana',
      st.easier === 'Easier: copy the whole invitation. It has the code and the three steps Dana needs, ready to paste into an email or a text.', st.easier);
    check('C0 "Copy the invitation" is the primary button, after Done, and the bare Copy stays',
      st.allText === 'Copy the invitation' && st.allPrime && st.allShown && st.acts.join(',') === 'fedinv-ok,fedinv-copy-all' && st.copyText === 'Copy',
      JSON.stringify({ allText: st.allText, prime: st.allPrime, shown: st.allShown, acts: st.acts, copy: st.copyText }));
    const c0focus = await page.evaluate(() => document.activeElement && document.activeElement.id);
    check('C0 the code step puts focus on Copy the invitation, the primary', c0focus === 'fedinv-copy-all', 'focus=' + c0focus);

    // C1: the control first, on the same screen: the bare Copy writes only the code.
    await page.evaluate(() => { window.__copied.length = 0; });
    await page.click('#fedinv-copy');
    await untilStatus(page, { text: 'Code copied.' });   // #5373
    st = await step(page);
    check('C1 control: the bare Copy writes only the code', st.copied.length === 1 && st.copied[0] === CODE, JSON.stringify(st.copied));
    /* #6105: the press, the Copied and the revert are all recorded ON THE PAGE as they happen (a capture-phase click
       listener and a MutationObserver), so neither node-side latency nor a poll that starts late can move them
       (review 5: timing from the first poll made a correct page red under load). This arm tests the revert, so it is
       not frozen here. */
    await page.evaluate(() => {
      const all = document.getElementById('fedinv-copy-all');
      const line = document.getElementById('fedinv-status');
      window.__c1 = { press: null, seen: null, revert: null };
      all.addEventListener('click', () => { if (window.__c1.press == null) window.__c1.press = performance.now(); }, { capture: true, once: true });
      window.__c1Obs = new MutationObserver(() => {
        const c = window.__c1;
        if (!c.seen && line.textContent === 'Invitation copied.') {
          c.seen = { t: performance.now(), copied: window.__copied.slice(), allText: all.textContent,
            copyText: document.getElementById('fedinv-copy').textContent, status: line.textContent };
        } else if (c.seen && c.revert == null && line.textContent === '' && all.textContent === 'Copy the invitation') {
          c.revert = performance.now();
          window.__c1Obs.disconnect();
        }
      });
      window.__c1Obs.observe(line, { childList: true, characterData: true, subtree: true });
      window.__c1Obs.observe(all, { childList: true, characterData: true, subtree: true });
    });
    await copyAll(page);
    st = await page.waitForFunction(() => window.__c1.seen, null, { timeout: 4000 }).then((h) => h.jsonValue())
      .catch(async () => { console.log('NOTE  a wait timed out and the arm read anyway: C1 Invitation copied.'); return step(page); });
    const c1 = st.copied[1];
    check('C1 Copy the invitation writes shot 04\'s text exactly, with the name and the address',
      st.copied.length === 2 && c1 === invitation('Maya Chen (' + ADDR + ')'), JSON.stringify(c1));
    check('C1 it says Copied, and the bare Copy is not left saying Copied', st.allText === 'Copied' && st.copyText === 'Copy' && st.status === 'Invitation copied.',
      JSON.stringify({ all: st.allText, copy: st.copyText, status: st.status }));
    // The revert as the page recorded it, timed from the press: the timer is set at or after the press, so a correct
    // 2 s revert is never under 2000 ms; 5000 ms leaves room for a stalled page (residual in the plan).
    const c1rev = await page.waitForFunction(() => (window.__c1.revert != null && window.__c1.press != null)
      ? { ms: window.__c1.revert - window.__c1.press } : false, null, { timeout: 8000 })
      .then((h) => h.jsonValue()).catch(async () => { console.log('NOTE  a wait timed out and the arm read anyway: C1 revert ' + JSON.stringify(await page.evaluate(() => window.__c1).catch(() => null))); return null; });
    st = await step(page);
    check('C1 the button reverts to "Copy the invitation", about 2 s after the press',
      st.allText === 'Copy the invitation' && st.status === '' && !!c1rev && c1rev.ms >= 1950 && c1rev.ms <= 5000,
      JSON.stringify({ all: st.allText, status: st.status, revertMs: c1rev && Math.round(c1rev.ms) }));

    /* C1b (merged-C review): only the OWNER's members answer names the address. A member's answer (owner: false)
       carries another account's owner_name, so the invitation keeps the name alone. Control: the same answer with
       owner: true prints the address. Called through the page's own fedInviteText on this project's code. */
    const asOwner = (isOwner) => page.evaluate((own) => {
      const saved = FED_MEMBERS;
      FED_MEMBERS = Object.assign({}, saved, { body: Object.assign({}, saved.body, { owner: own, owner_name: 'maya' }) });
      try { return fedInviteText({ code: 'X', expires_at: saved.body.checked_at + 86400, project: 'P', projectId: saved.project }); }
      finally { FED_MEMBERS = saved; }
    }, isOwner);
    const notOwner = await asOwner(false);
    const yesOwner = await asOwner(true);
    check('C1b a member\'s answer (owner: false) never names its owner_name as this invitation\'s address',
      /^Maya Chen invited you/.test(notOwner) && !/kosmosplus\.com/.test(notOwner.split('\n')[0]), notOwner.split('\n')[0]);
    check('C1b control: the owner\'s answer (owner: true) names the address', yesOwner.startsWith('Maya Chen (' + ADDR + ')'), yesOwner.split('\n')[0]);

    // C3: the step words, read out of the invitation that was just copied.
    const m2 = /^2\. Go to Projects, press (.+), then (.+)\.$/m.exec(c1 || '');
    const m3 = /^3\. Paste the invite code below and press (.+):$/m.exec(c1 || '');
    const words = m2 && m3 ? [m2[1], m2[2], m3[1]] : null;
    check('C3 setup: the invitation names three step words', !!words && words.length === 3, JSON.stringify(words));

    // C2: no "You" name, then a name and no address, then neither. Each is read by the page's loaders again.
    const variant = async (name, ownerName) => {
      const got = await owner(page, name, ownerName);
      await page.evaluate(() => { window.__copied.length = 0; });
      await copyAll(page);
      await page.waitForFunction(() => window.__copied.length > 0, null, { timeout: 4000 }).catch(() => {});   // #5373
      const s2 = await step(page);
      return { got, text: s2.copied[0] };
    };
    let v = await variant('', 'maya');
    check('C2 no "You" name: "maya.kosmosplus.com invited you ...", the rest the same (control: C1 with the name)',
      v.got.you === '' && v.text === invitation(ADDR), JSON.stringify(v));
    /* No owner_name (a board before Kitty's follow-up): the name alone, never this computer's address. Control: C1
       with owner_name carries the address. */
    v = await variant('Maya Chen', null);
    check('C2 no owner_name: "Maya Chen invited you ...", with no address (control: C1 with owner_name)',
      v.got.ownerName === '' && v.text === invitation('Maya Chen'), JSON.stringify(v));
    /* This computer's own address is NEVER printed, even when the board knows it (a second computer's, or a retired
       first one's, is not the account's name). Planted here through the page's own loader; control: C1, where the
       account name (owner_name) is printed. */
    const planted = await page.evaluate(async () => {
      window.__computers = { ok: true, domain: 'kosmosplus.com', computers: [{ name: 'studio', address: 'maya-studio.kosmosplus.com', this: true, online: true }] };
      await computersFetch();   // the page's own loader; no typeof guard, so a rename fails here
      return THIS_COMPUTER_NAME;
    });
    v = await variant('Maya Chen', null);
    check('C2 this computer\'s own address, which the page has read, is not printed (control: C1 prints the account name)',
      planted === 'studio' && !String(v.text).includes('maya-studio') && v.text === invitation('Maya Chen'), JSON.stringify({ planted, v }));
    v = await variant('Maya Chen', 'Not A Handle!');
    check('C2 an owner_name that is not a Kosmos+ name is not printed', v.text === invitation('Maya Chen'), JSON.stringify(v));
    v = await variant('', null);
    check('C2 neither: "Someone invited you ..."', v.text === invitation('Someone'), JSON.stringify(v));

    // C4: the clipboard refuses AND the select-and-copy fallback fails. Restore the name and address first.
    await owner(page, 'Maya Chen', 'maya');
    await page.evaluate(() => {
      window.__copied.length = 0;
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => { throw new Error('Write permission denied.'); } } });
      window.__execOk = false;   // the select-and-copy fails too
      FEDINV_CLIP_HOLDS = '';    // no earlier copy of this text on record (C2 left one), so the refusal is real
    });
    await copyAll(page);
    await untilStatus(page, { text: 'Kosmos could not copy the invitation,', prefix: true });   // #5373
    st = await step(page);
    // The keys are this computer's (Mona: Command C is wrong on Windows), read from the page's one helper.
    const keys = await page.evaluate(() => copyKeysWord());
    check('C4 the keys named are this platform\'s', keys === (ON_MAC ? 'Command C' : 'Ctrl C'), 'keys=' + keys);
    check('C4 a refused clipboard says so in the message line, keeps the button\'s words and the sheet, and throws nothing (control: C1 said Copied)',
      st.status === 'Kosmos could not copy the invitation, so it is selected below. Press ' + keys + ', then paste it into your message.'
      && st.allText === 'Copy the invitation' && st.open && st.copied.length === 0 && st.unhandled.length === 0,
      JSON.stringify({ status: st.status, all: st.allText, open: st.open, unhandled: st.unhandled }));
    await page.waitForTimeout(2300);
    st = await step(page);
    check('C4 the refusal stays on screen (no revert timer clears it)', st.status.startsWith('Kosmos could not copy the invitation,'), st.status);
    // kosmos#5275 slice 2: the whole invitation shows, all of it selected, so the keys the line names copy it (the
    // three steps and the name line too), not the code alone. Control: C4b, a copy that worked, hides it.
    const whole = await page.evaluate(() => { const w = document.getElementById('fedinv-whole');
      return { shown: !!(w && !w.hidden && w.getClientRects().length), value: w ? w.value : null, sel: w ? [w.selectionStart, w.selectionEnd] : null }; });
    const focusC4 = await page.evaluate(() => document.activeElement && document.activeElement.id);
    check('C4 #5275 a refusal shows the whole invitation, all of it selected, with focus in it (the press left focus on the button)',
      whole.shown && whole.value === invitation('Maya Chen (' + ADDR + ')') && whole.sel[0] === 0 && whole.sel[1] === whole.value.length
      && focusC4 === 'fedinv-whole',
      JSON.stringify({ shown: whole.shown, sel: whole.sel, focus: focusC4, same: whole.value === invitation('Maya Chen (' + ADDR + ')') }));
    // #5275 slice 2 review 1: a reset while the field has focus (here, as the next press does) hides it and puts focus
    // back on Copy the invitation, never on the page behind the sheet. Its precondition is C4's: focus in the field.
    const backTo = await page.evaluate(() => { fedInviteCopyReset(); return document.activeElement && document.activeElement.id; });
    check('C4 #5275 hiding the field while it has focus returns focus to Copy the invitation (precondition: C4, focus in the field)',
      focusC4 === 'fedinv-whole' && backTo === 'fedinv-copy-all', JSON.stringify({ before: focusC4, after: backTo }));
    // C4b: the clipboard still refuses, but the select-and-copy fallback works: the same exact text, and Copied.
    await page.evaluate(() => { window.__execTexts.length = 0; window.__execOk = true; });
    await holdCopied(page, 'Invitation copied.');
    await copyAll(page);
    await untilCopied(page, 'Invitation copied.');   // #5373; #6105 review 5: its revert held so the read below sees it
    st = await step(page);
    const exec = await page.evaluate(() => ({ texts: window.__execTexts.slice(), focus: document.activeElement && document.activeElement.id }));
    check('C4b select-and-copy (tried first) copies the exact invitation, says Copied, and focus is back on the button (control: C4, failing)',
      exec.texts.length === 1 && exec.texts[0] === invitation('Maya Chen (' + ADDR + ')') && st.allText === 'Copied'
      && st.status === 'Invitation copied.' && exec.focus === 'fedinv-copy-all',
      JSON.stringify({ exec, all: st.allText, status: st.status }));
    const wholeAfter = await page.evaluate(() => { const w = document.getElementById('fedinv-whole'); return !!(w && w.hidden && w.value === ''); });
    check('C4b #5275 a copy that worked hides the whole-invitation field again and empties it (control for C4)', wholeAfter, String(wholeAfter));
    await page.evaluate(() => { window.__execOk = false; });
    await page.click('#fedinv-ok');

    // C3 continued: walk the page's own path to the join step, finding each word as a visible label.
    const find = (page, text) => page.evaluate((t) => {
      const vis = (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
      const norm = (el) => el.textContent.replace(/\s+/g, ' ').trim();
      const root = document.getElementById('panel-projects');
      const hit = root ? [...root.querySelectorAll('button, label, a')].find((el) => vis(el) && norm(el) === t) : null;
      document.querySelectorAll('[data-c3-hit]').forEach((el) => el.removeAttribute('data-c3-hit'));
      if (hit) hit.setAttribute('data-c3-hit', '1');
      return hit ? (hit.id || hit.tagName + ':' + (hit.querySelector('input') || {}).id) : null;
    }, text);
    const found = [];
    if (words) {
      await page.evaluate(() => { showTab('projects'); pjView('list'); });   // the Projects list, where step 2 starts
      await page.waitForTimeout(200);
      // #5373: each word is looked for until it shows (4 s at most), after a 200 ms settle following each press. The
      // settle is kept because no signal says a press's screen has finished changing (the second label is a radio that
      // stays on screen), and a word matched on the screen being left would be clicked as it is taken away. A word that
      // never shows ends the walk with null.
      const findSoon = async (w) => {
        const end = Date.now() + 4000;
        let h = await find(page, w);
        while (!h && Date.now() < end) { await page.waitForTimeout(50); h = await find(page, w); }
        return h;
      };
      for (const w of words) {
        const hit = await findSoon(w);
        found.push({ word: w, hit });
        if (!hit) break;
        if (found.length === 3) break;   // Verify is found as a label; not pressed (no side effect on the stub)
        await page.click('[data-c3-hit]');
        await page.waitForTimeout(200);   // the settle from before #5373, kept: see the comment above
      }
    }
    check('C3 each step word is a visible label on the page\'s own path: Projects list, Add Project screen, join step',
      !!words && found.length === 3 && found.every((f) => f.hit), JSON.stringify(found));
    const none = await find(page, 'Join a shared project');
    check('C3 control: the same finder finds nothing for a phrase the page does not have', none === null, String(none));
    await ctx.close();

    /* C5: the helper names Ctrl C on a Windows page (Mona: Command C is wrong on Windows). Control: a Mac page
       (MacIntel) names Command C, whatever the runner is. C5b then checks a real refusal line renders it. */
    {
      const words = {};
      for (const plat of ['Win32', 'MacIntel']) {
        const pw = await newPage(1280, SHOW, plat);
        words[plat] = await pw.page.evaluate(() => ({ word: copyKeysWord(), glyph: copyKeysGlyph(), all: selectAllKeysWord() }));
        await pw.ctx.close();
      }
      check('C5 Windows names Ctrl C and Ctrl+C; the Mac names Command C and \u2318C (control)',
        words.Win32.word === 'Ctrl C' && words.Win32.glyph === 'Ctrl+C' && words.MacIntel.word === 'Command C' && words.MacIntel.glyph === '\u2318C',
        JSON.stringify(words));
      // #5275 slice 2 review 3: the select-all keys the moved-focus lines name, per platform (nothing else checks them).
      check('C5 #5275 Windows names Ctrl A for select-all; the Mac names Command A (control)',
        words.Win32.all === 'Ctrl A' && words.MacIntel.all === 'Command A', JSON.stringify({ win: words.Win32.all, mac: words.MacIntel.all }));
      // C5b: on a Windows page, the bare Copy's real refusal (clipboard and select-and-copy both failing) renders
      // Windows keys in its button and line, so the sheet's bare Copy going back to a hard-coded Command C fails here.
      // (pjCopyInvite and pjsOwnCopy use the same helper; C5 pins the helper, no arm renders their refusals.)
      const pw = await newPage(1280, SHOW, 'Win32');
      await openProjectIn(pw.page, 'tabs');
      await makeCode(pw.page, 'Dana Ruiz');
      await pw.page.evaluate(() => {
        window.__execOk = false;
        Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => { throw new Error('denied'); } } });
      });
      await pw.page.click('#fedinv-copy');
      // #5373: wait for the refusal's own line (said 30 ms after both copies fail), not a fixed 100 ms.
      await untilStatus(pw.page, { text: 'Kosmos could not copy it.', prefix: true });
      const win = await step(pw.page);
      check('C5b a Windows page\'s bare Copy refusal says Ctrl+C and Ctrl C (control: C5\'s Mac page names Command C)',
        win.copyText === 'Press Ctrl+C to copy' && win.status === 'Kosmos could not copy it. Select the code and press Ctrl C.',
        JSON.stringify({ copy: win.copyText, status: win.status }));
      await pw.ctx.close();
    }

    /* C6: the clipboard that never answers. Select-and-copy fails, the clipboard is held: the line says nothing for the
       first 3 s, the bare Copy is ignored while it waits (one answer at a time), then the 3 s limit says it could not
       copy; when the held write finally lands, the line says Copied (plusCopyAddress's rule). */
    {
      const pc = await newPage(1280, SHOW);
      await openProjectIn(pc.page, 'tabs');
      await owner(pc.page, 'Maya Chen', 'maya');
      await makeCode(pc.page, 'Dana Ruiz');
      await pc.page.evaluate(() => {
        window.__execOk = false;
        window.__copied.length = 0;
        Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: (txt) => new Promise((ok) => { window.__releaseClip = () => { window.__copied.push(txt); ok(); }; }) } });
      });
      await pc.page.click('#fedinv-copy-all');
      await pc.page.waitForTimeout(300);
      const waiting = await step(pc.page);
      await pc.page.click('#fedinv-copy');   // ignored while Copy the invitation waits
      // #6105: the busy line is said 30 ms after the press; a saturated box missed it inside a fixed 100 ms.
      await untilStatus(pc.page, { text: 'One moment: Kosmos is still copying. Press again in a few seconds.' });
      const bareWhileBusy = await step(pc.page);
      // #5275 slice 2: the person clicks into the code field while it waits (explicit, not left to how an engine
      // focuses a clicked button).
      await pc.page.evaluate(() => document.getElementById('fedinv-code').focus());
      await untilRefused(pc.page);   // #6105: past the 3 s limit by the refusal itself, not a fixed 3.2 s
      const limit = await step(pc.page);
      // #5275 slice 2 review 1: focus was moved off Copy the invitation during the wait, so the refusal must not
      // pull it into the field: the whole invitation is selected where it is, and the line says to click in it first.
      const moved = await pc.page.evaluate(() => { const w = document.getElementById('fedinv-whole');
        return { focus: document.activeElement && document.activeElement.id, shown: !!(w && !w.hidden), sel: w ? [w.selectionStart, w.selectionEnd, w.value.length] : null,
          status: document.getElementById('fedinv-status').textContent }; });
      const keysC6 = await pc.page.evaluate(() => [selectAllKeysWord(), copyKeysWord()]);
      check('C6 #5275 focus moved during the wait stays put: the field is shown, all selected, and the line says to click in it (control: C4, focus moves in)',
        moved.focus === 'fedinv-code' && moved.shown && moved.sel[0] === 0 && moved.sel[1] === moved.sel[2]
        && moved.status === 'Kosmos could not copy the invitation, so it is below. Click in it, press ' + keysC6[0] + ', then ' + keysC6[1] + ', and paste it into your message.',
        JSON.stringify(moved));
      await holdCopied(pc.page, 'Invitation copied.');
      await pc.page.evaluate(() => window.__releaseClip());
      await untilCopied(pc.page, 'Invitation copied.');   // #6105: said 30 ms after the write lands, then reverts at 2 s
      const goneC6 = await pc.page.evaluate(() => { const w = document.getElementById('fedinv-whole'); return !!(w && w.hidden && w.value === ''); });
      check('C6 #5275 the late write that copied it hides the field (its refusal is no longer the line)', goneC6, String(goneC6));
      const late = await step(pc.page);
      check('C6 a held clipboard: nothing said while it waits, the bare Copy ignored, the 3 s limit says it could not copy, a late write says Copied',
        waiting.status === '' && waiting.allText === 'Copy the invitation'
        && bareWhileBusy.status === 'One moment: Kosmos is still copying. Press again in a few seconds.' && bareWhileBusy.copyText === 'Copy'
        && limit.status.startsWith('Kosmos could not copy the invitation,')
        && late.status === 'Invitation copied.' && late.allText === 'Copied' && late.copied.length === 1 && late.copied[0] === invitation('Maya Chen (' + ADDR + ')'),
        JSON.stringify({ waiting: waiting.status, bare: [bareWhileBusy.status, bareWhileBusy.copyText], limit: limit.status, late: [late.status, late.allText, late.copied.length] }));
      await pc.ctx.close();
    }

    /* kosmos#5275 S1-S4: the create screen's invite Copy (pjCopyInvite) and the own-account code's Copy (pjsOwnCopy) use
       the sheet's order through copyTextOrdered. Per screen: S1 select-and-copy goes FIRST (the clipboard API is not
       asked); S2 both ways refuse: the refusal names this computer's keys; S3 a clipboard that never answers: a second
       press is ignored while it waits, the 3 s limit refuses, the late write takes the refusal back; S4 a late write
       for a code the screen no longer shows says nothing. Both screens' elements are in the page whether or not their
       section is open, so the arms press the real buttons through the real handlers. */
    for (const scr of [
      { name: 'create screen invite Copy', field: 'pj-invite-code', btn: 'pj-invite-copy', line: 'pj-invite-status', copiedBtn: 'Copied' },
      { name: 'own-account code Copy', field: 'pjs-own-code', btn: 'pjs-own-copy', line: 'pjs-own-msg', copiedBtn: null },
    ]) {
      const ps = await newPage(1280, SHOW);
      await openProjectIn(ps.page, 'tabs');
      const read = () => ps.page.evaluate((s) => ({
        line: document.getElementById(s.line).textContent, btn: document.getElementById(s.btn).textContent.trim(),
        execs: window.__execTexts.slice(), copied: window.__copied.slice(), unhandled: window.__unhandled.slice(),
        // review 1 (F2): the fallback the refusal names is the code SELECTED in its own field, so the keys copy it.
        sel: (() => { const f = document.getElementById(s.field); return [f.selectionStart, f.selectionEnd, f.value.length]; })(),
      }), scr);
      const press = () => ps.page.evaluate((s) => { document.getElementById(s.btn).click(); }, scr);
      const setUp = (o) => ps.page.evaluate(({ s, o }) => {
        document.getElementById(s.field).value = o.code;
        document.getElementById(s.line).textContent = 'BEFORE';
        window.__execTexts.length = 0; window.__copied.length = 0; window.__execOk = o.exec;
        const writeText = o.clip === 'ok' ? async (t) => { window.__copied.push(t); }
          : o.clip === 'refuse' ? async () => { throw new Error('Write permission denied.'); }
          : (t) => new Promise((ok) => { window.__releaseClip = () => { window.__copied.push(t); ok(); }; });
        Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
      }, { s: scr, o });
      const keys = await ps.page.evaluate(() => copyKeysWord());
      const refusal = 'Kosmos could not copy it. Select the code and press ' + keys + '.';
      // how: 'not' (any change from v), 'starts' (begins with v) or 'is' (equals v). A plain comparison, no eval in the page.
      const untilLine = (how, v) => ps.page.waitForFunction(({ id, how, v }) => {
        const t = document.getElementById(id).textContent;
        return how === 'not' ? t !== v : how === 'starts' ? t.startsWith(v) : t === v;
      }, { id: scr.line, how, v }, { timeout: 6000 }).then(() => true, () => false);   // false: the line never got there (the read says what it was)

      await setUp({ code: 'CODE-5275-A', exec: true, clip: 'ok' });
      await press();
      await untilLine('not', 'BEFORE');
      let r = await read();
      check(`#5275 S1 ${scr.name}: select-and-copy goes first and copies the exact code; the clipboard API is not asked`,
        r.execs.length === 1 && r.execs[0] === 'CODE-5275-A' && r.copied.length === 0 && r.line === 'Code copied.'
        && (!scr.copiedBtn || r.btn === scr.copiedBtn) && r.unhandled.length === 0
        && r.sel[1] - r.sel[0] !== r.sel[2], JSON.stringify(r));   // control for S2: a copy that worked leaves the field unselected

      await ps.page.waitForTimeout(2200);   // past the create screen's 2 s revert, so S2 starts from a quiet button
      await setUp({ code: 'CODE-5275-A', exec: false, clip: 'refuse' });
      await press();
      await untilLine('not', 'BEFORE');
      r = await read();
      check(`#5275 S2 ${scr.name}: both ways refused: the line names this computer's keys and the whole code is selected (control: S1 said Code copied. and selected nothing)`,
        r.line === refusal && r.execs.length === 1 && r.copied.length === 0 && r.unhandled.length === 0
        && r.sel[0] === 0 && r.sel[1] === r.sel[2], JSON.stringify({ r, refusal }));   // F2: the whole code is selected

      await ps.page.waitForTimeout(2200);
      await setUp({ code: 'CODE-5275-A', exec: false, clip: 'held' });
      await press();
      await ps.page.waitForTimeout(300);
      const waiting = await read();
      await press();                          // ignored: one press at a time
      await ps.page.waitForTimeout(100);
      const second = await read();
      await untilLine('starts', 'Kosmos could not copy it.');
      const limit = await read();
      await ps.page.evaluate(() => window.__releaseClip());
      await untilLine('is', 'Code copied.');
      const late = await read();
      check(`#5275 S3 ${scr.name}: a clipboard that never answers: nothing said while it waits, a second press ignored, the 3 s limit refuses, the late write says Code copied.`,
        waiting.line === 'BEFORE' && second.execs.length === 1 && limit.line === refusal
        && late.line === 'Code copied.' && late.copied.length === 1 && late.copied[0] === 'CODE-5275-A' && late.unhandled.length === 0,
        JSON.stringify({ waiting: waiting.line, execs: second.execs.length, limit: limit.line, late: [late.line, late.copied] }));

      await ps.page.waitForTimeout(2200);
      await setUp({ code: 'CODE-5275-A', exec: false, clip: 'held' });
      await press();
      await ps.page.waitForTimeout(300);
      await ps.page.evaluate((s) => { document.getElementById(s.field).value = 'CODE-5275-B'; }, scr);   // a new code arrives
      await ps.page.waitForTimeout(3300);   // past the limit: the old press's answer is about a code no longer shown
      const afterLimit = await read();
      await ps.page.evaluate(() => window.__releaseClip());
      await ps.page.waitForTimeout(300);
      const stale = await read();
      check(`#5275 S4 ${scr.name}: the old code's press says nothing at its limit; its late write says the clipboard now holds an older code (control: S3, same code, says Code copied.)`,
        afterLimit.line === 'BEFORE' && afterLimit.copied.length === 0   // F6: the write was still held at the limit
        && stale.line === 'An earlier copy finished late, so the clipboard now holds an older code. Press Copy again.'
        && stale.copied.length === 1 && stale.copied[0] === 'CODE-5275-A',
        JSON.stringify({ afterLimit: afterLimit.line, stale: [stale.line, stale.copied] }));
      // S5 (review 2): a held press for an old code neither blocks a new code's press nor clears its flag. B copies at
      // once by select-and-copy; A's late write then lands and the line says the clipboard holds an older code.
      await ps.page.waitForTimeout(300);
      await setUp({ code: 'CODE-5275-A', exec: false, clip: 'held' });
      await press();
      await ps.page.waitForTimeout(300);
      await ps.page.evaluate((s) => { document.getElementById(s.field).value = 'CODE-5275-B'; window.__execOk = true; }, scr);
      await press();
      await untilLine('is', 'Code copied.');
      const newer = await read();
      await ps.page.evaluate(() => window.__releaseClip());
      await untilLine('is', 'An earlier copy finished late, so the clipboard now holds an older code. Press Copy again.');
      const older = await read();
      check(`#5275 S5 ${scr.name}: a new code copies while an old code's press is held, and the old write landing INSIDE its limit says the clipboard holds an older code (S4 covers after the limit)`,
        newer.line === 'Code copied.' && newer.execs.length === 2 && newer.execs[1] === 'CODE-5275-B'
        && older.line === 'An earlier copy finished late, so the clipboard now holds an older code. Press Copy again.' && older.unhandled.length === 0,
        JSON.stringify({ newer: [newer.line, newer.execs], older: older.line }));
      await ps.ctx.close();
    }

    /* C7: the cross-button case. The invitation's clipboard is held past the 3 s limit (refusal shown), then the bare
       Copy succeeds by select-and-copy ("Code copied."), then the held invitation write lands and replaces the code.
       The line must say what the clipboard now holds, not leave "Code copied." standing. Control: C6, the same late
       write with no newer press, says "Invitation copied.". */
    {
      const p7 = await newPage(1280, SHOW);
      await openProjectIn(p7.page, 'tabs');
      await makeCode(p7.page, 'Dana Ruiz');
      await p7.page.evaluate(() => {
        window.__execOk = false;
        Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: (txt) => new Promise((ok) => { window.__releaseClip = () => ok(); }) } });
      });
      await p7.page.click('#fedinv-copy-all');
      await untilRefused(p7.page);   // past the limit: the refusal is up and the busy flag is free
      await p7.page.evaluate(() => { window.__execOk = true; });
      await holdCopied(p7.page, 'Code copied.');
      await p7.page.click('#fedinv-copy');
      await untilCopied(p7.page, 'Code copied.');   // #6105 review 5
      const newer = await step(p7.page);
      await p7.page.evaluate(() => window.__releaseClip());
      await untilStatus(p7.page, { text: 'An earlier copy finished late, so the clipboard now holds the invitation. Press Copy to copy the code alone.' });
      const after = await step(p7.page);
      check('C7 a held write that lands after a newer copy says the clipboard now holds the invitation (control: C6 without a newer press)',
        newer.status === 'Code copied.'
        && after.status === 'An earlier copy finished late, so the clipboard now holds the invitation. Press Copy to copy the code alone.',
        JSON.stringify({ newer: newer.status, after: after.status }));
      // C7b: the same button twice (same text): the stale write changes nothing, so the newer "Copied" stands.
      await p7.page.evaluate(() => {
        FEDINV_CLIP_HOLDS = '';   // C7's late write recorded the invitation; each arm starts with no copy on record
        window.__execOk = false;
        window.__holds = [];
        Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: () => new Promise((ok) => { window.__holds.push(ok); }) } });
      });
      await p7.page.click('#fedinv-copy-all');
      await untilRefused(p7.page);
      await p7.page.click('#fedinv-copy-all');
      await p7.page.waitForFunction(() => window.__holds.length === 2, null, { timeout: 4000 }).catch(() => {});
      await holdCopied(p7.page, 'Invitation copied.');
      await p7.page.evaluate(() => window.__holds[1]());   // the newer press lands first
      await untilCopied(p7.page, 'Invitation copied.');
      /* #6105: every line written from here is recorded, so the read cannot fall between a reset and the sentence said
         30 ms later, or after the 2 s revert (both read as an empty line on a saturated box). The "finished late" line
         is written in the write's own handler, so it is on record before the wait below returns. */
      await p7.page.evaluate(() => {
        const el = document.getElementById('fedinv-status');
        window.__lines = [];
        // #6105 review 1: once the stale write's own Copied is said its revert is frozen too, so a line cleared after it
        // is a real defect, not the 2 s revert.
        window.__lineObs = new MutationObserver(() => {
          window.__lines.push(el.textContent);
          if (el.textContent === 'Invitation copied.' && FEDINV_COPY_TIMER) { clearTimeout(FEDINV_COPY_TIMER); FEDINV_COPY_TIMER = null; }
        });
        window.__lineObs.observe(el, { childList: true, characterData: true, subtree: true });
      });
      await p7.page.evaluate(() => window.__holds[0]());   // then the stale one, same text
      await p7.page.waitForFunction(() => window.__lines.some((t) => t !== ''), null, { timeout: 4000 })
        .catch(() => console.log('NOTE  a wait timed out and the arm read anyway: C7b, no line said after the stale write'));   // a second Copied, if it speaks
      // The LAST line written stands (a line cleared after the Copied reds); with nothing written, the line as it is.
      const same = await p7.page.evaluate(() => { window.__lineObs.disconnect();
        return { status: window.__lines.length ? window.__lines[window.__lines.length - 1] : document.getElementById('fedinv-status').textContent, lines: window.__lines }; });
      check('C7b a stale write of the same text leaves the newer "Invitation copied." standing (control: C7 with the other button)',
        same.status === 'Invitation copied.' && !same.lines.some((t) => t.startsWith('An earlier copy finished late')), JSON.stringify(same));
      // C7c: the same button twice, BOTH refused (both held past the limit), then the stale write lands: it did copy
      // the invitation, so the refusal gives way to "Invitation copied." (control: C7b, where the newer press said so).
      await p7.page.evaluate(() => { window.__holds = []; FEDINV_CLIP_HOLDS = ''; });   // no copy on record: both presses refused
      await p7.page.click('#fedinv-copy-all');
      await untilRefused(p7.page);
      await p7.page.click('#fedinv-copy-all');
      await p7.page.waitForFunction(() => FEDINV_COPY_BUSY, null, { timeout: 4000 }).catch(() => {});   // its own write is in flight
      await untilRefused(p7.page);
      const refused = await step(p7.page);
      await holdCopied(p7.page, 'Invitation copied.');
      await p7.page.evaluate(() => window.__holds[0]());   // the stale write, same text, lands
      await untilCopied(p7.page, 'Invitation copied.');   // #6105 review 5
      const landed = await step(p7.page);
      check('C7c a stale same-text write after a refused newer press says "Invitation copied."',
        refused.status.startsWith('Kosmos could not copy the invitation,') && landed.status === 'Invitation copied.'
        && landed.wholeHidden === true,   // #5275 slice 2: the field goes with its refusal
        JSON.stringify({ refused: refused.status, landed: landed.status, wholeHidden: landed.wholeHidden }));
      await p7.ctx.close();
    }
    /* C7d: the other direction. The bare Copy's clipboard is held past the limit, then Copy the invitation succeeds by
       select-and-copy, then the held code write lands and replaces the invitation: the line says the clipboard holds
       the code alone. Control: C7, the same race the other way round, names the invitation. */
    {
      const p7d = await newPage(1280, SHOW);
      await openProjectIn(p7d.page, 'tabs');
      await makeCode(p7d.page, 'Dana Ruiz');
      await p7d.page.evaluate(() => {
        FEDINV_CLIP_HOLDS = '';
        window.__execOk = false;
        Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: () => new Promise((ok) => { window.__releaseClip = () => ok(); }) } });
      });
      await p7d.page.click('#fedinv-copy');
      await untilRefused(p7d.page);
      await p7d.page.evaluate(() => { window.__execOk = true; });
      await holdCopied(p7d.page, 'Invitation copied.');
      await p7d.page.click('#fedinv-copy-all');
      await untilCopied(p7d.page, 'Invitation copied.');   // #6105 review 5
      const newer = await step(p7d.page);
      await p7d.page.evaluate(() => window.__releaseClip());
      await untilStatus(p7d.page, { text: 'An earlier copy finished late, so the clipboard now holds the code alone. Press Copy the invitation to copy the invitation.' });
      const after = await step(p7d.page);
      check('C7d a held code write that lands after a newer invitation copy says the clipboard now holds the code alone (control: C7)',
        newer.status === 'Invitation copied.'
        && after.status === 'An earlier copy finished late, so the clipboard now holds the code alone. Press Copy the invitation to copy the invitation.',
        JSON.stringify({ newer: newer.status, after: after.status }));
      await p7d.ctx.close();
    }

    /* C8: the sheet's type (Mona's NIT 4): title size equals the add-agent dialog's .rm-title; fields have no hairline. */
    {
      const p8 = await newPage(1280, SHOW);
      await openProjectIn(p8.page, 'tabs');
      await p8.page.click('#pj-add-member');
      await p8.page.click('#pj-addmenu-outside');
      const css = await p8.page.evaluate(() => {
        const px = (el) => el ? parseFloat(getComputedStyle(el).fontSize) : null;
        const ref = document.querySelector('#am-modal .rm-title');
        const fields = [...document.querySelectorAll('#fedinv-modal .field')].map((f) => getComputedStyle(f).borderTopWidth);
        const outside = [...document.querySelectorAll('.field')].find((f) => !f.closest('#fedinv-modal') && parseFloat(getComputedStyle(f).borderTopWidth) > 0);
        return { title: px(document.getElementById('fedinv-t')), ref: px(ref), fields, outside: !!outside };
      });
      check('C8 the sheet title is the size of the add-agent dialog\'s .rm-title, and its fields carry no hairline (control: a .field elsewhere does)',
        css.ref !== null && css.title === css.ref && css.fields.length > 0 && css.fields.every((w) => parseFloat(w) === 0) && css.outside,
        JSON.stringify(css));
      await p8.ctx.close();
    }

    /* C9: the clipboard-holds record through its REAL listeners, and a write that lands after the sheet was reopened.
       (a) an in-time clipboard write, then a refused press of the same text: Copied (the record);
       (b) the same with a window blur in between: refused (control for a); (c) with a copy event in between: refused;
       (d) a held write from a closed sheet lands while a new code is on screen: the line says so. */
    {
      const p9 = await newPage(1280, SHOW);
      await openProjectIn(p9.page, 'tabs');
      await makeCode(p9.page, 'Dana Ruiz');
      const setClip = (page, mode) => page.evaluate((m) => {
        window.__execOk = false;
        const w = m === 'ok' ? async () => {} : m === 'no' ? async () => { throw new Error('denied'); } : () => new Promise((ok) => { window.__releaseClip = ok; });
        Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: w } });
      }, mode);
      // #5373: wait for the press's own answer (the line changed and no write is in flight), not a fixed 120 ms, which a
      // slow CI runner outran. These clipboards settle at once, so an answer is always coming; the 3 s limit is a ceiling.
      const press = async (page) => {
        const before = (await step(page)).status;
        await page.click('#fedinv-copy-all');
        // #6105 review 5: the line is returned by the wait that saw it, not read again after (a Copied can revert between).
        return page.waitForFunction((b) => {
          const s = document.getElementById('fedinv-status').textContent;
          return (s !== '' && s !== b && !FEDINV_COPY_BUSY) ? { s } : false;
        }, before, { timeout: 3000 }).then((h) => h.jsonValue()).then((v) => v.s)
          .catch(async () => { console.log('NOTE  a wait timed out and the arm read anyway: C9 press'); return (await step(page)).status; });
      };
      const run = async (between) => {
        // #6105 review 3: the last arm's Copied has reverted first, so press()'s "the line changed" wait starts from an
        // empty line (it compares to the line before the press; the same sentence said again would never differ).
        await untilReverted(p9.page);
        await p9.page.evaluate(() => { FEDINV_CLIP_HOLDS = ''; });
        await setClip(p9.page, 'ok');
        await press(p9.page);
        await untilReverted(p9.page);   // past the Copied revert (#6105: by its state, not a fixed 2.1 s)
        if (between === 'blur') await p9.page.evaluate(() => window.dispatchEvent(new Event('blur')));
        if (between === 'copy') await p9.page.evaluate(() => document.dispatchEvent(new Event('copy')));
        await setClip(p9.page, 'no');
        return press(p9.page);
      };
      const a = await run(null), b = await run('blur'), cc = await run('copy');
      // (e) the same as (a) by select-and-copy, whose copy event fires inside the press: the record is set AFTER it,
      // so the sheet's own copy survives its own event. Recording BEFORE the copy fails here; recording after a later
      // await would still land after the event, so this arm does not catch that.
      await p9.page.evaluate(() => { FEDINV_CLIP_HOLDS = ''; });
      await setClip(p9.page, 'no');
      await p9.page.evaluate(() => { window.__execOk = true; });
      const eFirst = await press(p9.page);
      await untilReverted(p9.page);
      await setClip(p9.page, 'no');   // both ways refuse now
      const e = await press(p9.page);
      check('C9e a select-and-copy survives its own copy event: a refused press of the same text after it says Copied (control: c, a copy event after)',
        eFirst === 'Invitation copied.' && e === 'Invitation copied.', JSON.stringify({ eFirst, e }));
      check('C9 a refused press after an in-time copy of the same text says Copied; after a blur or a copy event it is refused (controls)',
        a === 'Invitation copied.' && b.startsWith('Kosmos could not copy the invitation,') && cc.startsWith('Kosmos could not copy the invitation,'),
        JSON.stringify({ a, b, cc }));
      // (d): hold a write, close the sheet, make a new code, then let the old write land.
      await setClip(p9.page, 'hold');
      await p9.page.click('#fedinv-copy-all');
      await p9.page.waitForTimeout(100);
      await p9.page.click('#fedinv-ok');
      await makeCode(p9.page, 'Lee Park');
      await p9.page.evaluate(() => window.__releaseClip());
      // #5373: wait for the late write's line (the new sheet's line is empty until it lands), not a fixed 150 ms.
      await p9.page.waitForFunction(() => document.getElementById('fedinv-status').textContent !== '', null, { timeout: 4000 }).catch(waitNote());
      const d = (await step(p9.page)).status;
      check('C9 a held write from a closed sheet that lands under a new code says the clipboard holds that one (control: the same sheet path, C6)',
        d === 'A copy from an earlier invitation finished late, so the clipboard now holds that one. Press Copy or Copy the invitation for this code.', d);
      await p9.ctx.close();
    }

    // C0 with a label that is not a name: they/their, never "my's".
    const p2 = await newPage(1280, SHOW);
    await openProjectIn(p2.page, 'tabs');
    await makeCode(p2.page, 'my sister');
    st = await step(p2.page);
    check('C0 a label that is not a name: "until they join" and "the three steps they need" (control: the Dana lines)',
      st.until === 'It works once, until Sunday, October 11. You can withdraw it from Members until they join.'
      && st.easier === 'Easier: copy the whole invitation. It has the code and the three steps they need, ready to paste into an email or a text.',
      JSON.stringify({ until: st.until, easier: st.easier }));
    await p2.ctx.close();
  }

  await browser.close();
  if (problems.length) {
    console.log('render-federation-invite-4649: ' + problems.length + ' FAILED');
    process.exit(1);
  }
  console.log('render-federation-invite-4649: all arms passed.');
})().catch((err) => { console.error('FAIL  render-federation-invite-4649: crashed: ' + (err && err.message ? err.message : err)); process.exit(1); });

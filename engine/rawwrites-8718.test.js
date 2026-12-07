'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#8718: the census of raw in-place writes, as a ratchet.
 *
 * A raw fs.writeFileSync onto a store is the write a crash can leave empty or all zero bytes (#5431). #5434 moved about
 * 80 stores to a flushed temp-then-rename save (store.saveFlushed, securewrite.writeSecret). What was missing is a
 * guard that notices a NEW one, so the class cannot grow back. This counts writeFileSync( outside comments in server.js
 * and each engine/*.js (tests aside) and compares each file to the number below. It does not see fs.writeFile,
 * fs.promises.writeFile, writeSync or a write stream, nor files outside engine/ and server.js: it is a ratchet on the
 * one form the census of #5434 worked through, not a proof that no other raw write exists.
 *
 * A count that went UP: a new raw write. Save it with store.saveFlushed (or securewrite.writeSecret) instead. If it
 * truly must be raw (a pid file, a marker whose bytes do not matter, a temp that is flushed by hand before its rename),
 * raise the number here, in the same change, with a line in the commit saying why.
 * A count that went DOWN: thank you; lower the number to match, so the ratchet holds there.
 *
 * Not every counted write is a hazard: many already write a temp and rename it, or write a file nobody parses. The
 * ratchet does not judge them one by one (135 in 79 files on 11-18); it stops the number growing unseen. The
 * start-up store check (engine/storecheck.js, #7248) names what a crash does to the ones still here.
 *
 *   node --test engine/rawwrites-8718.test.js
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const PATTERN = /writeFileSync\(/g;

const BASELINE = {
  "engine/activity.js": 1,
  "engine/agentbrowser.js": 2,
  "engine/agentevents.js": 2,
  "engine/agysignin.js": 1,
  "engine/agystatus.js": 1,
  "engine/agyusage.js": 1,
  "engine/attachments.js": 2,
  "engine/attachtext.js": 1,
  "engine/autobalance-sweep.js": 1,
  "engine/blockedmembers.js": 1,
  "engine/boardauth.js": 2,
  "engine/cert-watch.js": 2,
  "engine/chat.js": 1,
  "engine/codexlimits.js": 1,
  "engine/codexupdate.js": 1,
  "engine/communitysend.js": 1,
  "engine/create.js": 3,
  "engine/dailylog.js": 1,
  "engine/delete-leftover.js": 1,
  "engine/discover.js": 2,
  "engine/disruption.js": 2,
  "engine/feedbacknudge.js": 1,
  "engine/filelock.js": 1,
  "engine/filepreview.js": 2,
  "engine/geminiaccounts.js": 1,
  "engine/githubdevice.js": 1,
  "engine/grokaccounts.js": 1,
  "engine/groklimits.js": 1,
  "engine/instructions.js": 2,
  "engine/invitestep.js": 1,
  "engine/kosmos-report-hook.js": 10,   // kosmos#9422: the lost turn-end mark, a one-line best-effort note in the throttle folder (a torn one is read as text and deleted); kosmos#9601: the missed-greeting mark, read only for whether it exists; kosmos#10422: the reporting-off mark, holding a session id (a torn one reads as no id, and that session is simply told) kosmos#10627: line 3 of the reporting-off mark, written to a temp beside it and renamed over it (a torn one reads as no session, so the card keeps Not reporting).
  "engine/kosmos-statusline.js": 1,
  "engine/linuxboard.js": 5,   // kosmos#8786: the Cloud nightly service and timer unit files, written as the pause check's are
  "engine/linuxjob.js": 1,
  "engine/liveness.js": 1,
  "engine/messages.js": 1,
  "engine/musefront.js": 2,
  "engine/needsyouack.js": 1,
  "engine/openaiaccounts.js": 1,
  "engine/orgchartcodex.js": 3,
  "engine/orgenroll.js": 1,
  "engine/orgpolicy.js": 1,
  "engine/pdfpreview.js": 1,
  "engine/personalbackup.js": 4,
  "engine/projects.js": 4,
  "engine/promptrequest.js": 1,
  "engine/qwenaccounts.js": 1,
  "engine/receipt.js": 1,
  "engine/register.js": 1,
  "engine/remote.js": 1,   // kosmos#6590 (c6): the board-v2 marker, an EMPTY file whose bytes nobody reads (only its presence); written to a temp with wx and renamed. securewrite would sweep temps in the tunnel's own state folder.
  "engine/restorekey.js": 1,   // kosmos#11288: into a file opened 'wx' just above (it never overwrites one), flushed, its folder too
  "engine/restoresink.js": 1,
  "engine/restoreworld.js": 5,
  "engine/runners.js": 11,   // kosmos#5953: Muse Code's verified marker, and its put-back of the old one (a torn marker fails JSON.parse in museWin32Verified, which reads as not installed); slice 4: Muse's swap lock, as Codex's (waitForSwap reads its mtime, not its text)
  "engine/securewrite.js": 1,
  "engine/sendertoken.js": 3,
  "engine/setup-assistant.js": 7,
  "engine/skills.js": 1,
  "engine/stalereport-nudge.js": 1,
  "engine/store.js": 1,
  "engine/summarydue-nudge.js": 1,
  "engine/taskseen.js": 1,
  "engine/undo.js": 2,
  "engine/unsentdrafts.js": 1,
  "engine/update.js": 2,
  "engine/usagecap.js": 1,
  "engine/usagepoll.js": 1,
  "engine/win32agy.js": 1,
  "engine/win32board.js": 4,
  "engine/win32boardwatch.js": 2,
  "engine/win32channel.js": 1,
  "engine/win32connectupdate.js": 1,
  "engine/win32handoff.js": 1,
  "engine/win32job.js": 1,
  "engine/win32keyed.js": 1,
  "engine/win32relocate.js": 1,
  "engine/win32rootacl.js": 2,   // kosmos#8439: the board's probe file (bytes do not matter, removed at once) and the marker, flushed by hand with fsync
  "engine/win32uninstall.js": 1,
  "engine/win32update.js": 3,
  "engine/win32zip.js": 1,
  "engine/worldimport.js": 4,
  "engine/worlds.js": 1,
  "engine/you.js": 1,
};

/* The source with its comments taken out, so rewording an ordinary comment does not change the count. Block comments,
   then line comments not preceded by a colon, a quote, a backtick or a backslash (a URL in a string keeps its text). Crude by design: a slash
   and star, or two slashes, inside a string can fool it. It is the same on every run, which is all a ratchet needs. */
function codeOnly(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:\\'"`])\/\/.*$/gm, "$1");
}

function census() {
  const files = ["server.js", ...fs.readdirSync(path.join(ROOT, "engine")).filter((f) => f.endsWith(".js") && !f.endsWith(".test.js")).map((f) => "engine/" + f)];
  const out = {};
  for (const f of files) {
    const n = (codeOnly(fs.readFileSync(path.join(ROOT, f), "utf8")).match(PATTERN) || []).length;
    if (n) out[f] = n;
  }
  return out;
}

test("no file gained a raw writeFileSync, and every fall is recorded", () => {
  const now = census();
  const rose = [];
  const fell = [];
  for (const f of new Set([...Object.keys(now), ...Object.keys(BASELINE)])) {
    const was = BASELINE[f] || 0;
    const is = now[f] || 0;
    if (is > was) rose.push(f + ": " + was + " -> " + is);
    else if (is < was) fell.push(f + ": " + was + " -> " + is);
  }
  assert.deepEqual(rose, [], "a new raw in-place write; save it with store.saveFlushed, or raise its number here with the reason");
  assert.deepEqual(fell, [], "fewer raw writes than recorded; lower the number in BASELINE to match");
});

test("control: the census sees a raw write when one is there", () => {
  assert.ok(census()["engine/activity.js"] >= 1, "engine/activity.js writes raw today; a census that cannot see it is blind");
  assert.equal((codeOnly("x fs.writeFileSync(a, b); fs.writeFileSync(c, d)").match(PATTERN) || []).length, 2);
  assert.equal((codeOnly("// fs.writeFileSync(a)\n/* fs.writeFileSync(b) */ fs.writeFileSync(c) // writeFileSync(d)").match(PATTERN) || []).length, 1, "comments are not counted");
});

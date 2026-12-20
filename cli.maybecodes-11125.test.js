'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#11125, the Mac half: one set of curl codes after which a WRITE may have reached the board (8, 18, 28, 52, 55,
 * 56, 92), read by _write_maybe_rc, and fail_write exits 3 for those (a maybe: do not send it again) and 1 for a write
 * that sent nothing. The functions are run from install/kosmos itself (sourced, as cli.busy-health-4466.test.js does).
 * A source guard holds every write verb's case list to the same set, so a verb cannot drift back to its own list.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const CLI = path.join(__dirname, 'install', 'kosmos');
const SKIP_POSIX_BASH = require('./test-support/skip-on-win32').skipOnWin32('it sources install/kosmos with /bin/bash, which Windows cannot run');
const MAYBE = [8, 18, 28, 52, 55, 56, 92];
const NOT_SENT = [0, 6, 7, 35, 96, 97, 98, 130];

function run(script) {
  try {
    const stdout = execFileSync('/bin/bash', ['-c', `source "${CLI}"; _lsof_present() { return 1; }; ${script}`], { encoding: 'utf8', env: { PATH: process.env.PATH, HOME: process.env.HOME, KOSMOS_PORT: '1' } });
    return { code: 0, stdout };
  } catch (e) {
    if (typeof e.status !== 'number') throw e;
    return { code: e.status, stdout: String(e.stdout || '') };
  }
}

test('#11125 _write_maybe_rc: the maybe set, and the codes that sent nothing', { skip: SKIP_POSIX_BASH }, () => {
  const r = run(`for c in ${[...MAYBE, ...NOT_SENT].join(' ')}; do _write_maybe_rc "$c" && echo "$c maybe" || echo "$c no"; done`);
  for (const c of MAYBE) assert.match(r.stdout, new RegExp(`^${c} maybe$`, 'm'), r.stdout);
  for (const c of NOT_SENT) assert.match(r.stdout, new RegExp(`^${c} no$`, 'm'), r.stdout);
});

test('#11125 fail_write: a send that failed partway (55) may have happened: exit 3 and never "Is it running?"', { skip: SKIP_POSIX_BASH }, () => {
  const r = run('fail_write "record that" 55');
  assert.equal(r.code, 3, r.stdout);
  assert.match(r.stdout, /It may still have happened: check before doing it again\./);
  assert.doesNotMatch(r.stdout, /Is it running/);
});

test('#11125 fail_write CONTROL: a refused connection (7) sent nothing: exit 1, "nothing was sent"', { skip: SKIP_POSIX_BASH }, () => {
  const r = run('fail_write "record that" 7');
  assert.equal(r.code, 1, r.stdout);
  assert.match(r.stdout, /nothing was sent/);
  assert.doesNotMatch(r.stdout, /may still have happened/);
});

test('#11125 every write case list in install/kosmos carries the whole maybe set (reads marked as such are excepted)', () => {
  const src = fs.readFileSync(CLI, 'utf8').split('\n');
  const lists = [];
  const exempt = [];
  src.forEach((line, i) => {
    // The health probe (8 there means not our board) and a read marked on its own line keep their old lists. Counted
    // below, so a marker copied onto a write line is seen.
    if (/_health_|# a read: not the write set/.test(line)) { if (/52\|56/.test(line)) exempt.push(i + 1); return; }
    for (const m of line.matchAll(/(?:^|[\s(:])((?:\*:|1:)?\d+(?:\|(?:\*:|1:)?\d+)+)\)/g)) {
      const codes = m[1].split('|').map((c) => Number(c.replace(/^(\*:|1:)/, '')));
      if (codes.includes(52) && codes.includes(56)) lists.push({ line: i + 1, codes });
    }
  });
  assert.ok(lists.length >= 20, 'the guard found only ' + lists.length + ' lists: its pattern no longer reads the file');
  assert.equal(exempt.length, 3, 'exempt read lists (the two health probes, cmd_room): ' + exempt.join(', '));
  for (const { line, codes } of lists) {
    for (const c of [8, 18, 52, 55, 56, 92]) assert.ok(codes.includes(c), `install/kosmos:${line} lists ${codes.join('|')} without ${c}`);
  }
});

// _fb_ask runs only with an agent token (_fb_board=1), so the stub sets one.
test('#11125 _fb_ask: a feedback WRITE cut off (52) returns 10, which its callers turn into exit 3; refused (7) returns 9 (exit 1)', { skip: SKIP_POSIX_BASH }, () => {
  const stub = (rc) => `NODE="$(command -v node)"; KOSMOS_HOME=/nonexistent; URL=http://127.0.0.1:1; KOSMOS_AGENT_TOKEN=abc123; kosmos_curl() { return ${rc}; }; KOSMOS_FEEDBACK_BODY=hi _fb_ask write "save that report" || echo "rc=$?"`;   // || as its callers: the script runs under set -e
  const cut = run(stub(52));
  assert.match(cut.stdout, /^rc=10$/m, cut.stdout);
  const refused = run(stub(7));
  assert.match(refused.stdout, /^rc=9$/m, refused.stdout);
  const read = run(`NODE="$(command -v node)"; KOSMOS_HOME=/nonexistent; URL=http://127.0.0.1:1; KOSMOS_AGENT_TOKEN=abc123; kosmos_curl() { return 52; }; _fb_ask show "read your report" || echo "rc=$?"`);
  assert.match(read.stdout, /^rc=9$/m, 'CONTROL: a read that was cut changed nothing: ' + read.stdout);
});

test('#11125 CONTROL: a READ cut with 8, 55 or 92 keeps its old words (8 is not HTTP, so "running" is not claimed)', { skip: SKIP_POSIX_BASH }, () => {
  for (const c of [8, 55, 92]) {
    const r = run(`say_unreached "read that" ${c}`);
    assert.match(r.stdout, /We could not reach Kosmos to read that\. Is it running/, c + ': ' + r.stdout);
  }
  const busy = run('say_unreached "read that" 52');
  assert.match(busy.stdout, /Kosmos is running but did not answer in time, so we could not read that\. Wait a minute/, busy.stdout);
});

test('#11125 each _fb_ask write caller turns its 10 (a maybe) into exit 3', () => {
  const src = fs.readFileSync(CLI, 'utf8');
  assert.equal((src.match(/\[ "\$fb_rc" -eq 10 \]; then exit 3; fi/g) || []).length, 3, 'feedback write, note and withdraw');
  assert.equal((src.match(/_fb_ask daynote [^\n]*\[ "\$_fb_rc" -ne 10 \] \|\| _fb_rc=3;/g) || []).length, 1, 'feedback day note');
});

test('#11125 a WRITE cut with 8, 55 or 92 is a maybe whose words claim neither "running" nor "in time"', { skip: SKIP_POSIX_BASH }, () => {
  for (const c of [8, 55, 92]) {
    const r = run(`fail_write "record that" ${c}`);
    assert.equal(r.code, 3, c + ': ' + r.stdout);
    assert.match(r.stdout, /Kosmos did not finish answering, so we could not record that\. It may still have happened/, c + ': ' + r.stdout);
  }
  const slow = run('fail_write "record that" 28');
  assert.match(slow.stdout, /Kosmos is running but did not answer in time, so we could not record that\./, 'CONTROL 28: ' + slow.stdout);
});

test('#11125 the three writes that had no write argument now go through the maybe set (found, connect, agent check)', () => {
  const src = fs.readFileSync(CLI, 'utf8');
  assert.match(src, /then fail_write "record that" "\$_frc"; fi/, 'connections found');
  assert.match(src, /if _write_maybe_rc "\$rc"; then say "Kosmos did not finish answering\. It may have connected; check with: kosmos connections"; exit 3; fi/, 'connect');
  assert.match(src, /then fail_write "start the check" "\$rc"; fi/, 'agent check');
  assert.doesNotMatch(src, /say_unreached "(record that|start the check)" "\$_?f?rc"; exit 1/, 'no old form left at those sites');
});

test('#11125 the many-task close: its nothing-sent list and the maybe set never share a code', () => {
  const src = fs.readFileSync(CLI, 'utf8');
  const m = /\n\s*([0-9|]+)\) say_unreached "close task \$_stop" "\$_stoprc" write ;;/.exec(src);
  assert.ok(m, 'the close-many nothing-sent list was not found');
  const notSent = m[1].split('|').map(Number);
  for (const c of MAYBE) assert.ok(!notSent.includes(c), `close-many calls ${c} nothing-sent, the maybe set calls it a maybe`);
  for (const c of [7, 96, 97, 98]) assert.ok(notSent.includes(c), `CONTROL: ${c} sent nothing and must be in the list`);
  // review 7: the in-loop "not tried" list must be the same list, or a stopped task drops out of "Not tried".
  const inLoop = /case "\$_r" in ([0-9|]+)\) _left="\$_n" ;; esac/.exec(src);
  assert.ok(inLoop, 'the close-many in-loop nothing-sent list was not found');
  assert.deepEqual(inLoop[1].split('|').map(Number), notSent, 'the two close-many nothing-sent lists differ');
});

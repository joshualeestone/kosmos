'use strict';
/**
 * kosmos#9465: turn the shards' JSON (tools/windows-rest.js) into one card. Run by .github/workflows/windows-rest.yml.
 * Red and no open card: file one. Red and an open card: comment, leading with what is NEW. Green: close it, with a
 * comment. A shard that gave no result is red, so a night that did not finish is never green.
 * WINDOWS_REST_DIR: the folder of JSON files. WINDOWS_REST_SHARDS: how many there must be. WINDOWS_REST_JOBS: the shard
 * jobs' result. GH_TOKEN, RUN_URL and GitHub's own GITHUB_* as the workflow has them.
 */
const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');

const LABEL = 'nightly-windows-rest-red';
const TITLE = 'Nightly Windows run of the unselected test files is not green on main';
const MARK = 'Red files: ';
const BOT = /^(app\/)?github-actions(\[bot\])?$/;

function readResults(dir) {
  const out = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith('.json')) { try { out.push(JSON.parse(fs.readFileSync(p, 'utf8'))); } catch { /* unreadable: its shard counts as missing */ } }
    }
  };
  if (fs.existsSync(dir)) walk(dir);
  return out;
}

/* { red: [names], lines: [detail], flaky: [names], ran }. `jobs` is the shard jobs' result: not success with no red
   named is red too (an older attempt's JSON can stand in for a shard that then died). */
function verdict(results, shards, jobs = 'success') {
  const red = []; const lines = []; const flaky = []; let ran = 0;
  const usable = (x, k) => x && x.shard === k && x.shards === shards && Array.isArray(x.red) && (x.ran > 0 || x.red.length)
    && x.red.every((f) => f && typeof f.file === 'string');
  for (let k = 1; k <= shards; k += 1) {
    const r = results.find((x) => usable(x, k));
    if (!r) { red.push(`shard ${k} of ${shards}`); lines.push(`- shard ${k} of ${shards}: no result (see the run)`); continue; }
    ran += r.ran;
    flaky.push(...(r.flaky || []));
    for (const f of r.red) {
      red.push(f.file);
      const names = (f.failing || []).slice(0, 2).map((n) => '`' + String(n).replace(/`/g, "'").slice(0, 120) + '`');
      lines.push(`- ${f.file} (${f.why})${names.length ? ': ' + names.join('; ') : ''}`);
    }
  }
  if (!red.length && jobs !== 'success') { red.push('the shard jobs'); lines.push(`- the shard jobs ended "${jobs}" though no file was named red (see the run)`); }
  return { red, lines, flaky, ran };
}

/* The red names in the last report among `texts`, oldest first. null when there is none. */
function lastRed(texts) {
  let last = null;
  for (const t of texts) for (const l of String(t || '').split(/\r?\n/)) if (l.startsWith(MARK)) last = l.slice(MARK.length).split(' | ').filter((n) => n && !n.startsWith('+'));
  return last;
}

const some = (list, max, join) => list.slice(0, max).join(join) + (list.length > max ? `${join}+${list.length - max} more` : '');

/* Capped throughout: GitHub refuses a body over 65,536 characters. */
function body(v, { ref, sha, url, previous, attempt = 1 }) {
  const fresh = previous && v.red.filter((f) => !previous.includes(f));
  // Night after night of the same reds is one short comment, not the whole list again.
  const same = fresh && !fresh.length && previous.length === v.red.length;
  return [
    `The Windows run of the test files the Windows job does not select (windows-rest.yml, kosmos#9465) is not green on ${ref} at ${sha}${attempt === 1 ? '' : ` (a re-run, attempt ${attempt}, of an earlier run)`}: ${url}`,
    ...(fresh ? [`NEW since the last red report: ${fresh.length ? some(fresh, 60, ', ') : 'none'}`] : []),
    '', MARK + some(v.red, 200, ' | '), '',
    ...(same ? ['The same files as the last report; the details are in the last report that listed them.'] : v.lines.slice(0, 40)), ...(!same && v.lines.length > 40 ? [`- and ${v.lines.length - 40} more (see the run)`] : []),
    ...(v.flaky.length ? ['', 'Red once, then green on a second try: ' + some(v.flaky, 40, ', ')] : []),
    ...(previous ? [] : ['', 'Per file: a real Windows bug (its own card), a test to fix, or a Mac-only arm to skip with its reason (kosmos#8378).' + (ref === 'main' ? ' The first green night closes this card.' : ' A trial: a green report from this branch closes this card.')]),
  ].join('\n');
}

/* gh(args, input) -> stdout, throwing on failure. `ref` other than main is a trial: its own label, and only the card
   whose title names that branch; never main's card. */
function report(v, gh, { repo, ref, sha, url, attempt = 1 }) {
  const trial = ref !== 'main';
  const label = trial ? LABEL + '-trial' : LABEL;
  const title = trial ? `${TITLE} (a trial on ${ref})` : TITLE;
  const rows = (p, q) => gh(['api', '--paginate', p, '-q', q]).split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter(([who]) => BOT.test(who)).map(([, x]) => x);
  const open = rows(`repos/${repo}/issues?state=open&labels=${label}&per_page=100`, '.[] | select(.pull_request == null) | [(.user.login // ""), [(.number | tostring), .title]] | @json')
    .filter(([, t]) => !trial || t === title).map(([n]) => n);
  const comment = (n, text) => gh(['issue', 'comment', n, '--repo', repo, '--body-file', '-'], text);
  if (!v.red.length) {
    if (!open.length) return { did: 'nothing', cards: [] };
    // A re-run of an older night must not close a card a newer night opened. (A dispatch on main that overlaps the
    // night can still do so; the next night opens it again.)
    if (attempt !== 1) { comment(open[0], `A re-run (attempt ${attempt}) at ${sha} was green: ${url}. Not closed on a re-run; the next night decides.`); return { did: 'noted', cards: open }; }
    for (const n of open) {
      gh(['issue', 'close', n, '--repo', repo]);
      comment(n, `Green on ${ref} at ${sha}: ${v.ran} files, none red: ${url}. Closed; the next red run opens a new card.`);
    }
    return { did: 'closed', cards: open };
  }
  if (open.length) {
    const n = open[0];
    const texts = [...rows(`repos/${repo}/issues/${n}`, '[(.user.login // ""), .body] | @json'),
      ...rows(`repos/${repo}/issues/${n}/comments?per_page=100`, '.[] | [(.user.login // ""), .body] | @json')];
    comment(n, body(v, { ref, sha, url, previous: lastRed(texts) || [], attempt }));
    return { did: 'commented', cards: [n] };
  }
  gh(['label', 'create', label, '--repo', repo, '--color', 'B60205', '--force', '--description', 'The nightly Windows run of the unselected test files is not green (#9465)']);
  gh(['issue', 'create', '--repo', repo, '--title', title, '--label', label, '--body-file', '-'], body(v, { ref, sha, url, attempt }));
  return { did: 'filed', cards: [] };
}

/* A read, a label and a close can be done twice; a comment or a new card cannot, so only those are not retried. */
function retrying(once, wait) {
  return (args, input) => {
    const again = args[0] === 'api' || args[0] === 'label' || args[1] === 'close';
    for (let i = 1; ; i += 1) {
      try { return once(args, input); } catch (err) { if (!again || i === 3) throw err; wait(i * 10000); }
    }
  };
}

function main() {
  const shards = Number(process.env.WINDOWS_REST_SHARDS);
  if (!Number.isInteger(shards) || shards < 1 || !process.env.WINDOWS_REST_DIR || !process.env.WINDOWS_REST_JOBS) { console.log('windows-rest-card: WINDOWS_REST_SHARDS, WINDOWS_REST_DIR and WINDOWS_REST_JOBS are needed'); return 2; }
  const v = verdict(readResults(process.env.WINDOWS_REST_DIR), shards, process.env.WINDOWS_REST_JOBS);
  console.log(`windows-rest-card: ${v.ran} files ran, ${v.red.length} red, ${v.flaky.length} flaky`);
  const gh = retrying((args, input) => cp.execFileSync('gh', args, { encoding: 'utf8', input: input === undefined ? '' : input, stdio: ['pipe', 'pipe', 'inherit'], maxBuffer: 16 * 1024 * 1024 }),
    (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms));
  console.log('windows-rest-card: ' + JSON.stringify(report(v, gh, { repo: process.env.GITHUB_REPOSITORY, ref: process.env.GITHUB_REF_NAME, sha: process.env.GITHUB_SHA,
    url: process.env.RUN_URL, attempt: Number(process.env.GITHUB_RUN_ATTEMPT || 1) })));
  return 0;
}

module.exports = { readResults, verdict, lastRed, body, report, retrying, LABEL, MARK };

if (require.main === module) {
  try { process.exitCode = main(); } catch (err) {
    console.log('::error::the card was NOT updated for this run: ' + String((err && err.message) || err).split('\n')[0]);
    process.exitCode = 1;
  }
}

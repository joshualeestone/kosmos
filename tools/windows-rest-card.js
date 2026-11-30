'use strict';
/**
 * kosmos#9465: turn the shards' JSON (tools/windows-rest.js) into one card. Run by .github/workflows/windows-rest.yml.
 * Red and no open card: file one. Red and an open card: comment, leading with what is NEW. Green: close it, with a
 * comment. A shard that gave no result is red, so a night that did not finish is never green.
 * WINDOWS_REST_DIR: the folder of JSON files. WINDOWS_REST_SHARDS: how many there must be. GH_TOKEN, GITHUB_REPOSITORY,
 * GITHUB_SHA and RUN_URL as the workflow sets them.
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

/* { red: [names], lines: [detail], flaky: [names], ran } */
function verdict(results, shards) {
  const red = []; const lines = []; const flaky = []; let ran = 0;
  for (let k = 1; k <= shards; k += 1) {
    const r = results.find((x) => x && x.shard === k && x.shards === shards && Array.isArray(x.red) && x.ran > 0);
    if (!r) { red.push(`shard ${k} of ${shards}`); lines.push(`- shard ${k} of ${shards}: no result (see the run)`); continue; }
    ran += r.ran;
    flaky.push(...(r.flaky || []));
    for (const f of r.red) {
      red.push(f.file);
      lines.push(`- ${f.file} (${f.why})${(f.failing || []).length ? ': ' + f.failing.slice(0, 3).map((n) => '`' + String(n).replace(/`/g, "'").slice(0, 160) + '`').join('; ') : ''}`);
    }
  }
  return { red, lines, flaky, ran };
}

/* The red names in the last report on a card, from its body and comments oldest first. */
function lastRed(texts) {
  let last = null;
  for (const t of texts) for (const l of String(t || '').split(/\r?\n/)) if (l.startsWith(MARK)) last = l.slice(MARK.length).split(' | ').filter(Boolean);
  return last;
}

function body(v, { sha, url, previous }) {
  const fresh = previous ? v.red.filter((f) => !previous.includes(f)) : null;
  const shown = v.lines.slice(0, 60);
  return [
    `The nightly Windows run of the test files the Windows job does not select (windows-rest.yml, kosmos#9465) is not green on main at ${sha}: ${url}`,
    ...(fresh ? [`NEW since the last red night: ${fresh.length ? fresh.join(', ') : 'none'}`] : []),
    '', ...shown, ...(v.lines.length > shown.length ? [`- and ${v.lines.length - shown.length} more (see the run)`] : []), '',
    MARK + v.red.join(' | '),
    ...(v.flaky.length ? ['Red once, then green on a second try: ' + v.flaky.slice(0, 40).join(', ')] : []),
    ...(previous ? [] : ['', 'Per file: a real Windows bug (its own card), a test to fix, or a Mac-only arm to skip with its reason (kosmos#8378). The first green night closes this card.']),
  ].join('\n');
}

/* gh(args, input) -> stdout, throwing on failure. */
function report(v, gh, { repo, sha, url }) {
  const api = (p, q) => gh(['api', '--paginate', p, '-q', q]);
  const open = api(`repos/${repo}/issues?state=open&labels=${LABEL}&per_page=100`, '.[] | select(.pull_request == null) | [.number, .user.login] | @tsv')
    .split('\n').map((l) => l.split('\t')).filter(([n, who]) => n && BOT.test(who || '')).map(([n]) => n);
  if (!v.red.length) {
    for (const n of open) {
      gh(['issue', 'comment', n, '--repo', repo, '--body-file', '-'], `Green at ${sha}: ${v.ran} files, none red: ${url}. Closed; the next red night opens a new card.`);
      gh(['issue', 'close', n, '--repo', repo]);
    }
    return { did: open.length ? 'closed' : 'nothing', cards: open };
  }
  if (open.length) {
    const n = open[0];
    const texts = [gh(['api', `repos/${repo}/issues/${n}`, '-q', '.body']),
      ...api(`repos/${repo}/issues/${n}/comments?per_page=100`, `.[] | select(.user.login | test("^(app/)?github-actions")) | .body`).split('\n')];
    gh(['issue', 'comment', n, '--repo', repo, '--body-file', '-'], body(v, { sha, url, previous: lastRed(texts) || [] }));
    return { did: 'commented', cards: [n] };
  }
  gh(['label', 'create', LABEL, '--repo', repo, '--color', 'B60205', '--force', '--description', 'The nightly Windows run of the unselected test files is not green (#9465)']);
  gh(['issue', 'create', '--repo', repo, '--title', TITLE, '--label', LABEL, '--label', 'windows', '--body-file', '-'], body(v, { sha, url }));
  return { did: 'filed', cards: [] };
}

function main() {
  const shards = Number(process.env.WINDOWS_REST_SHARDS);
  if (!Number.isInteger(shards) || shards < 1 || !process.env.WINDOWS_REST_DIR) { console.log('windows-rest-card: WINDOWS_REST_SHARDS and WINDOWS_REST_DIR are needed'); return 2; }
  const v = verdict(readResults(process.env.WINDOWS_REST_DIR), shards);
  console.log(`windows-rest-card: ${v.ran} files ran, ${v.red.length} red, ${v.flaky.length} flaky`);
  const gh = (args, input) => cp.execFileSync('gh', args, { encoding: 'utf8', input: input === undefined ? '' : input, stdio: ['pipe', 'pipe', 'inherit'], maxBuffer: 16 * 1024 * 1024 });
  console.log('windows-rest-card: ' + JSON.stringify(report(v, gh, { repo: process.env.GITHUB_REPOSITORY, sha: process.env.GITHUB_SHA, url: process.env.RUN_URL })));
  return 0;
}

module.exports = { readResults, verdict, lastRed, body, report, LABEL, MARK };

if (require.main === module) process.exitCode = main();

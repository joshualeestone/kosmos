'use strict';
/**
 * kosmos#9889: which of a run's page checks go to the Linux job and which to the macOS one.
 *
 * docs/browser-checks/mac-only.txt names the checks measured red on Linux and green on a Mac, each with its
 * class and cause (the file's header says the format). browser-checks.yml's select job hands this the names a
 * pull request runs (the fixed allowlist plus the checks its diff selects) and writes what it prints to
 * $GITHUB_OUTPUT: `linux=` the names for the ubuntu job, `mac=` the names for the macos job (empty when none,
 * and that job is then skipped).
 *
 *   node tools/bc-mac-only.js split <name>...
 *
 * parse() throws on any line that breaks the format, so a malformed list fails the select job rather than
 * routing a check nowhere. tools.browser-checks-mac-only.test.js pins the rest (sorted, real checks, a card).
 */
const fs = require('node:fs');
const path = require('node:path');

const FILE = path.join(__dirname, '..', 'docs', 'browser-checks', 'mac-only.txt');
const CLASSES = Object.freeze(['linux-board', 'mac-fixture', 'font', 'webkit', 'touch', 'untraced']);
const CARD = /#\d{3,}/;
const NAME = /^[a-z0-9][a-z0-9-]*$/;

/** The list's entries, in file order: { name, cls, why, line }. Throws, naming the line, on a bad one. */
function parse(text) {
  const out = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = i + 1;
    if (!raw.trim() || raw.startsWith('#')) return;
    const f = raw.split('\t');
    if (f.length !== 3) throw new Error(`mac-only.txt line ${line}: want <name><TAB><class><TAB><why>, got ${f.length} field(s)`);
    const [name, cls, why] = f;
    if (!NAME.test(name)) throw new Error(`mac-only.txt line ${line}: "${name}" is not a check name`);
    if (!CLASSES.includes(cls)) throw new Error(`mac-only.txt line ${line}: class "${cls}" is not one of ${CLASSES.join(', ')}`);
    if (!CARD.test(why)) throw new Error(`mac-only.txt line ${line}: ${name} cites no card (#NNNN)`);
    out.push({ name, cls, why, line });
  });
  return out;
}

function load(file = FILE) { return parse(fs.readFileSync(file, 'utf8')); }

/** Split names (in order, each once) into the Linux job's and the macOS job's. Throws on a name that is not a
    check name, so nothing but names can reach $GITHUB_OUTPUT. */
function split(names, entries = load()) {
  const mac = new Set(entries.map((e) => e.name));
  const seen = new Set();
  const out = { linux: [], mac: [] };
  for (const n of names) {
    if (!n || seen.has(n)) continue;
    if (!NAME.test(n)) throw new Error(`bc-mac-only split: "${n}" is not a check name`);
    seen.add(n);
    (mac.has(n) ? out.mac : out.linux).push(n);
  }
  return out;
}

if (require.main === module) {
  const [cmd, ...names] = process.argv.slice(2);
  if (cmd !== 'split') {
    process.stderr.write('usage: node tools/bc-mac-only.js split <name>...\n');
    process.exit(2);
  }
  const s = split(names.flatMap((a) => a.split(/\s+/)));
  process.stdout.write(`linux=${s.linux.join(' ')}\nmac=${s.mac.join(' ')}\n`);
}

module.exports = { FILE, CLASSES, parse, load, split };

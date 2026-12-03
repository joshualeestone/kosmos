#!/usr/bin/env node
'use strict';
/**
 * kosmos#9794 (Josh, 12-03 07:56): agent names people in the U.S. find easy to say and remember. This builds
 * tools/names-us.json, the top 500 female and top 500 male first names by total births over a span of years, from the
 * Social Security Administration's national baby-name files (one per year, yobYYYY.txt, lines "Name,F|M,count").
 *
 *   node tools/names-us.js <folder holding yobYYYY.txt> <first year> <last year> [--source=<where the files came from>] [--out=<file>]
 *
 * The SSA publishes them in names.zip at https://www.ssa.gov/oact/babynames/limits.html. The file records the years,
 * where the files came from (the SSA, or a copy of its files when ssa.gov is out of reach) and each file's SHA-256, so the list can be rebuilt and checked. web/index.html carries
 * the same lists (NAME_POOL_US, NAME_POOL_SKIP); web.names-us-9794.test.js keeps them equal, so after a rebuild copy
 * them there too, and copy this file to joshualeestone/kosmos-catalogue's names-us.json, whose test checks every
 * prebuilt-team member against it.
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const TOP = 500;
/* Popular names that are never suggested or given to an agent (a person can still type one): titles, brands and words
   (King, Bentley, Chance), religious words and names (Messiah, Heaven, Nevaeh, Zion, Jesus, Muhammad: a made-up coworker should not
   carry a name many people hold sacred), virtue words that read oddly on a coworker (Destiny, Serenity), a singer's
   name, and the names of Kosmos's own agents. The board's NAME_POOL_SKIP and the catalogue's copy of this file match it. */
const SKIP = Object.freeze(['Ace', 'Angel', 'Apollo', 'April', 'Armani', 'Bentley', 'Bishop', 'Blessing', 'Casey', 'Cash',
  'Chance', 'Destiny', 'Faith', 'Genesis', 'Gunner', 'Harmony', 'Heaven', 'Hope', 'Irma', 'Jesus', 'Josh', 'Joshua', 'Journey', 'Justice',
  'Kash', 'Kehlani', 'King', 'Kingston', 'Legend', 'Leo', 'Leonardo', 'Major', 'Maverick', 'Messiah', 'Miracle',
  'Mohamed', 'Mohammad', 'Mohammed', 'Muhammad', 'Nevaeh', 'Peter', 'Prince', 'Promise', 'Rafael', 'Raphael', 'Royal', 'Royalty', 'Saint', 'Serenity',
  'Trinity', 'Vivienne', 'Zion']);

/* Totals per name and sex over the years, then the top `top` of each, most births first (ties by name). */
function build(dir, from, to, top = TOP) {
  const totals = { F: new Map(), M: new Map() };
  const files = {};
  for (let y = from; y <= to; y++) {
    const name = 'yob' + y + '.txt';
    const buf = fs.readFileSync(path.join(dir, name));
    files[name] = crypto.createHash('sha256').update(buf).digest('hex');
    for (const line of buf.toString('utf8').split(/\r?\n/)) {
      if (!line) continue;
      const [n, sex, count] = line.split(',');
      if (!/^[A-Z][a-z]+$/.test(n) || (sex !== 'F' && sex !== 'M') || !/^\d+$/.test(count)) throw new Error(name + ': not an SSA line: ' + line);
      totals[sex].set(n, (totals[sex].get(n) || 0) + Number(count));
    }
  }
  const rank = (m) => [...m].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, top).map(([n]) => n);
  return { years: [from, to], files, female: rank(totals.F), male: rank(totals.M) };
}

function main(argv) {
  const pos = argv.filter((a) => !a.startsWith('--'));
  const src = (argv.find((a) => a.startsWith('--source=')) || '').slice('--source='.length);
  const outArg = (argv.find((a) => a.startsWith('--out=')) || '').slice('--out='.length);
  const outFile = outArg || path.join(__dirname, 'names-us.json');
  if (pos.length !== 3 || !/^\d{4}$/.test(pos[1]) || !/^\d{4}$/.test(pos[2]) || Number(pos[1]) > Number(pos[2])) {
    process.stderr.write('usage: node tools/names-us.js <folder holding yobYYYY.txt> <first year> <last year> [--source=<where the files came from>] [--out=<file>]\n');
    return 2;
  }
  const b = build(pos[0], Number(pos[1]), Number(pos[2]));
  const out = {
    about: 'Top ' + TOP + ' female and male first names by total U.S. births, ' + b.years[0] + ' to ' + b.years[1] + ', from the Social Security Administration\'s national baby-name data (kosmos#9794). Rebuild with tools/names-us.js.' + (src ? ' The year files were read from ' + src + ', a copy of the files the publisher below distributes in names.zip; the checksums are of those copies.' : ''),
    publisher: 'https://www.ssa.gov/oact/babynames/limits.html',
    source: src || null,
    years: b.years,
    files: b.files,
    female: b.female,
    male: b.male,
    skip: [...SKIP],
  };
  fs.writeFileSync(outFile, JSON.stringify(out, null, 1) + '\n');
  process.stdout.write(path.basename(outFile) + ': ' + b.female.length + ' female and ' + b.male.length + ' male names, ' + b.years.join(' to ') + '\n');
  return 0;
}

module.exports = { build, main, TOP, SKIP };
if (require.main === module) process.exitCode = main(process.argv.slice(2));

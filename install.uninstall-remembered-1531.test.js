'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * EVERY "HAVE WE ASKED THIS YET" FILE THE APP WRITES MUST BE REMOVED BY UNINSTALL.
 *
 * 🛑 THIS EXISTS BECAUSE PROSE DESCRIBING A SET DOES NOT MAKE OPERATIONS OVER THAT
 * SET COMPLETE. `install/setup.sh` named three such files and `engine/discover.js`
 * called them "one family". Then `found-agents-declined.json` shipped (#1531) and
 * joined neither list, so an uninstall did not reset declines.
 *
 * ⇒ THE FAILURE THAT PRODUCES IS THE WORST SHAPE THERE IS: somebody says "this isn't
 * an agent", uninstalls to start over, reinstalls, and the folder is STILL hidden
 * with nothing on screen explaining why. A working build looks broken, and the
 * person's own attempt to reset is what makes it look that way.
 *
 * ⭐ THE SET IS DERIVED FROM THE CODE, NOT RESTATED HERE. It reads the `*_FILE`
 * constants `discover.js` builds under `store.ROOT`, so a fifth one is covered the
 * moment somebody adds it, without anybody remembering this file exists. A list
 * maintained by hand would have exactly the gap it is written to prevent.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const DISCOVER = fs.readFileSync(path.join(__dirname, 'engine', 'discover.js'), 'utf8');
const SETUP = fs.readFileSync(path.join(__dirname, 'install', 'setup.sh'), 'utf8');

/** The uninstall's rm line, joined, including its continuation. */
function rmLine() {
  return SETUP.split('\n')
    .filter((l) => /rm -f "\$_support\//.test(l) || /^\s+"\$_support\/[a-z-]+\.json"/.test(l))
    .join(' ');
}

/**
 * Every `NAME_FILE = path.join(store.ROOT, '<basename>')` discover.js defines.
 *
 * ⚠️ THIS IS A SUBSET OF THE FAMILY AND SAYING SO MATTERS. `first-run.json` and
 * `seen-version.json` are written elsewhere, so this covers two of the four. It is
 * the half that keeps growing, which is where the gap appeared, but a reader should
 * not take a green here as "the whole family is covered".
 */
function rememberedFiles() {
  const out = [];
  const re = /const\s+([A-Z_]+_FILE)\s*=\s*path\.join\(store\.ROOT,\s*'([^']+)'\)/g;
  let m;
  while ((m = re.exec(DISCOVER)) !== null) out.push({ constant: m[1], basename: m[2] });
  return out;
}

test('#1531: the derivation finds the files it is supposed to find', () => {
  /* CONTROL FIRST, and it is not decoration: if the regex stopped matching, every
     assertion below would pass by iterating an empty list, which is the exact
     vacuous-guard shape this file is written against. */
  const found = rememberedFiles();
  assert.ok(found.length >= 2,
    `only ${found.length} remembered-answer files found in discover.js; the derivation is broken `
    + 'and the assertion below would pass over an empty list');
  const names = found.map((f) => f.basename);
  assert.ok(names.includes('found-agents-dismissed.json'), `dismissed file missing: ${names}`);
  assert.ok(names.includes('found-agents-declined.json'), `declined file missing: ${names}`);
});

test("#1531: uninstall removes every one of them", () => {
  const missing = rememberedFiles().filter((f) => !SETUP.includes(f.basename));
  assert.deepEqual(missing.map((f) => f.basename), [],
    'these files are written by discover.js and are NOT removed by install/setup.sh, so an '
    + 'uninstall leaves the app remembering an answer a reinstall should have forgotten:\n  '
    + missing.map((f) => `${f.basename} (${f.constant})`).join('\n  '));
});

test('#1531: they are removed by the uninstall, not merely mentioned somewhere', () => {
  /* `SETUP.includes` above would be satisfied by a basename appearing in a COMMENT,
     which is precisely the "mentioned but not operated on" failure this guards. So
     this arm reads the rm line itself. */
  const rm = rmLine();
  assert.ok(rm.length > 0, 'could not find the uninstall rm line at all');
  for (const f of rememberedFiles()) {
    assert.ok(rm.includes(f.basename),
      `${f.basename} appears in setup.sh but NOT in the rm line, so it is documented and not deleted`);
  }
});

test('#1531: the comment’s count matches what the rm line actually deletes', () => {
  /* The count is in the comment so a missing member is visible to a reader who is not
     looking for one. A count that has DRIFTED is worse than no count, because it reads
     as a checked fact.

     ⚠️ IT COUNTS THE RM LINE, NOT `rememberedFiles()`, and my first version got this
     wrong. Only TWO of the four are discover.js constants; `first-run.json` and
     `seen-version.json` come from elsewhere. Comparing a 2 against a comment that says
     FOUR compared two different sets and failed for a reason that was about my test
     rather than about the code. */
  const rm = rmLine();
  const n = (rm.match(/\$_support\/[a-z-]+\.json/g) || []).length;
  const words = { 2: 'Two', 3: 'Three', 4: 'FOUR', 5: 'Five', 6: 'Six', 7: 'Seven', 8: 'Eight', 9: 'Nine' };
  assert.ok(words[n], `no word for ${n} files; extend this map`);
  assert.ok(SETUP.includes(`${words[n]} tiny files`),
    `the uninstall deletes ${n} remembered-answer files but the comment above it does not `
    + `say "${words[n]} tiny files". Change the word when you add one.`);
});

/* #5359: engine/restartnote.js keeps two more remembered files at store.ROOT (when the board was last alive, and the
   restart note with its dismissed flag). Derived from the module, as above, so a third one there is covered too. */
test('#5359: uninstall removes the restart note\'s files, read from engine/restartnote.js', () => {
  const src = fs.readFileSync(path.join(__dirname, 'engine', 'restartnote.js'), 'utf8');
  const names = [...src.matchAll(/path\.join\(store\.ROOT,\s*'([^']+)'\)/g)].map((m) => m[1]);
  // Control: the derivation finds both, so the loop below cannot pass over an empty list.
  assert.deepEqual(names.slice().sort(), ['board-alive.json', 'board-restart-history.json', 'board-restart-note.json', 'board-starts.json']);   // kosmos#8866: the history; kosmos#2958: the starts
  const rm = rmLine();
  for (const n of names) assert.ok(rm.includes(n), n + ' is written by engine/restartnote.js and NOT removed by the uninstall rm line');
});

/* kosmos#9655: engine/boardup.js keeps one more remembered file at store.ROOT (when Kosmos was not running), removed by
   the uninstall like restartnote's. Derived from the module, as above. */
test('#9655: uninstall removes engine/boardup.js\'s file, read from the module', () => {
  const src = fs.readFileSync(path.join(__dirname, 'engine', 'boardup.js'), 'utf8');
  const names = [...src.matchAll(/path\.join\(store\.ROOT,\s*'([^']+)'\)/g)].map((m) => m[1]);
  assert.deepEqual(names, ['board-up.json'], 'CONTROL: the derivation finds the file');
  for (const n of names) assert.ok(rmLine().includes(n), n + ' is written by engine/boardup.js and NOT removed by the uninstall rm line');
});

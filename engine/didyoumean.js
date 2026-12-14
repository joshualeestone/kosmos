'use strict';
/*
 * kosmos#8948 part 2: an unknown command says which real one was probably meant, in one line.
 *
 * Measured in a feedback report: an agent typed a plural (`kosmos tasks`) and was told it was unknown, while the
 * real command was the singular with a list verb (`kosmos task list`). The answer listed every command, so the agent
 * had to find the right one itself. Now the answer starts with a suggestion (two when two
 * commands are equally near, kosmos#9829), or none when nothing is close.
 *
 * Both CLIs call this one module, as engine/howhint.js is called: install/kosmos runs it as a program with the
 * unknown word and its own command names (read from kosmos_command_list, the list --help prints), and the Windows CLI
 * requires it with its VERBS. So the rule is the same on both, and the names come from each CLI's own list. Never
 * throws.
 */

/* Commands that take `list` as a subcommand on BOTH CLIs (engine/didyoumean-8948.test.js holds this to the Windows
   CLI's SUBCOMMANDS and to install/kosmos's dispatch), so a plural of one suggests the list. */
const LISTABLE = Object.freeze(['task', 'project', 'agent', 'feedback', 'remind']);   // remind: kosmos#11037

/* The number of single-character edits between two short words, a swap of two neighbouring letters counting as ONE
   (kosmos#9829: `pots` for post, `tsak` for task and `lsit` for list are one slip of the fingers, and plain Levenshtein
   counted each as two, more than a short word allows). This is the optimal-string-alignment distance. */
function distance(a, b) {
  const m = a.length;
  const n = b.length;
  const d = Array.from({ length: m + 1 }, (_, i) => [i]);
  for (let j = 1; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[m][n];
}

/* The command meant by `word`, as `kosmos <command>[ list]`, or null. `verbs` are the CLI's own command names.
   - A plural of a real command: that command, with ` list` when it takes one.
   - Otherwise the nearest command within two edits (one edit for a word under five letters). When exactly TWO are
     equally near, both are named, `kosmos a or kosmos b` (kosmos#9829: naming both is not a guess, and the person
     picks; #8948 had suggested nothing). Three or more equally near, or nothing close, suggests nothing: that many
     is no better than the full list below it. */
/* kosmos#9068: `group` (a command such as `community` or `task`) suggests one of that group's own subcommands,
   `kosmos <group> <verb>`, from `verbs` (its subcommand names). A plural there suggests the singular when the singular
   is a subcommand (no ` list`: that belongs to the top level). */
function suggest(word, verbs, listable = LISTABLE, group) {
  try {
    const g = typeof group === 'string' && /^[a-z][a-z-]*$/.test(group) ? group + ' ' : '';
    const w = String(word || '').trim().toLowerCase();
    if (!w || w.startsWith('-') || !/^[a-z][a-z-]*$/.test(w)) return null;
    const names = (Array.isArray(verbs) ? verbs : []).map((v) => String(v).trim().toLowerCase()).filter((v) => /^[a-z][a-z-]*$/.test(v));
    if (!names.length) return null;
    /* kosmos#9068 review 1: a real name typed in another case ("Follow") is unknown to the dispatch, which is
       case-sensitive, so it is suggested as written there; the exact name is not unknown at all. */
    if (names.includes(w)) return String(word).trim() === w ? null : 'kosmos ' + g + w;
    const lists = new Set(Array.isArray(listable) ? listable : LISTABLE);
    if (w.endsWith('s') && names.includes(w.slice(0, -1))) {
      const one = w.slice(0, -1);
      return 'kosmos ' + g + one + (!g && lists.has(one) ? ' list' : '');
    }
    const limit = w.length < 5 ? 1 : 2;
    let best = [];
    let bestD = Infinity;
    for (const v of [...new Set(names)]) {
      const d = distance(w, v);
      if (d < bestD) { best = [v]; bestD = d; } else if (d === bestD) best.push(v);
    }
    if (!best.length || bestD > limit || best.length > 2) return null;
    return best.map((v) => 'kosmos ' + g + v).join(' or ');
  } catch { return null; }
}

/* The line to print before the command list, or ''. */
function line(word, verbs, listable, group) {
  const s = suggest(word, verbs, listable, group);
  return s ? 'Did you mean: ' + s : '';
}

module.exports = { LISTABLE, distance, suggest, line };

/* install/kosmos runs this as a program: `node didyoumean.js <word> <verb>...`, or (kosmos#9068) for a group's
   subcommands `node didyoumean.js --group <group> <word> <verb>...`; prints the line (or nothing), exits 0. */
if (require.main === module) {
  try {
    const a = process.argv.slice(2);
    const grouped = a[0] === '--group';
    const out = grouped ? line(a[2] || '', a.slice(3), undefined, a[1]) : line(a[0] || '', a.slice(1));
    if (out) process.stdout.write(out + '\n');
  } catch { /* never in the way of the answer */ }
  process.exitCode = 0;
}

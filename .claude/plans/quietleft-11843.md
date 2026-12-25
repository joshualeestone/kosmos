# quietleft-11843: kosmos project quiet leftovers (kosmos#11843)

The review leftovers from #11838 (PR #11842, merged as ec2e3fe8ee).

## What changes

1. **A help flag inside `project quiet ... --check` is a usage error (exit 2), not help (exit 0).**
   - The card said the Mac already exits 2. I measured it, and that is wrong: both CLIs print the `project` usage and exit 0, because the global #1674 guard catches `-h` or `--help` anywhere before the verb runs.
   - A merge or push helper reads exit 0 as a go. So when the arguments are `project quiet` and include `--check`, both guards (install/kosmos's `_kosmos_help` loop and the Windows `asksForHelp`) let the command through to the quiet parser. The parser already refuses an option where a site or project belongs, with the usage and exit 2, before anything is sent.
   - Help without `--check` (`kosmos project quiet <id> --help`) is still help, exit 0. A control in the tests checks this.
2. **An option is never the project or the end time.**
   - `project quiet -h --check` used to pass the Mac's id check and send a read for a project called "-h". Both CLIs now refuse a help flag or a quiet option (`--check`, `--until`, `--end`) as the project id (usage, exit 2). Other ids starting with a dash are still taken: the id-maker keeps leading dashes, so such a project exists. The cost, accepted: a project whose id is exactly one of those five words cannot be quieted from the CLI.
   - `--until --end` is refused the same way, on both CLIs, before anything is sent.
3. **A check that cannot reach the board says "This is not a go."**
   - On the Mac this covers both the stopped-board health path (`say_not_up`) and a failed curl.
   - Windows already said it on both paths.
4. **The reason is counted in characters (code points) on the board and on both CLIs.**
   - The board and Windows used to count UTF-16 units, so an emoji counted as two.
   - The Mac counted with `${#var}`, which under a bare helper's C locale counts bytes. It now decodes the reason with node's strict UTF-8 decoder and counts code points after dropping the control characters Windows drops, whatever the locale. Text that is not UTF-8 is refused (exit 2), as a body file is.
   - With no node at all, the Mac counts lead bytes after dropping the same control characters (`LC_ALL=C tr`). That is exact for UTF-8 text, and the board refuses anything over-long.
5. **The route comment in server.js** said the screen "moves or ends" a window. It can only end one.

## Rejected

- **Making `--help` exit 2 everywhere.** #3036 made help exit 0 on purpose, and smoke tests rely on that.
- **A special help text for the check form.** The quiet usage the parser prints already says how to use it.
- **Dropping the Mac's own length check and letting the board refuse.** That would turn a usage error (2) into 1, unlike Windows.

## Tests

- `cli.project-quiet-11838.test.js`:
  - the usage-error lists in both halves gain `--check -h`, `--check --help`, `-h --check`, an option as the project, and `--until --end`;
  - a help-without-check control;
  - the not-a-go line for a stopped board;
  - a characters test per CLI (200 four-byte characters taken, 201 refused), with the Mac's run under `LC_ALL=C`.
- `engine/quietwindows-11838.test.js`: 200 emoji are taken, 201 refused.
- Mutant check: removing both carve-outs made both usage tests fail (each guard is tested by its own CLI's test).
- A project whose id starts with a dash can still be quieted, checked and ended on both CLIs.
- The Mac's failed-request check (a healthy board, then a cut connection) says it is not a go, and its no-node count fallback counts characters after control characters go; mutating either makes its test fail, as measured.

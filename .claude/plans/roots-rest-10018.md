# roots-rest-10018 (kosmos#10018 items 3 to 6)

Stacked on roots-forms-10128 (#10132, on #10127): same file. Rebased onto main as those merge.

## State found on main (measured: git log -S on origin/main)
- Item 3 (a Windows sandbox under the default %TEMP% flagged): done in #9942's branch, cb948fce80. The account temp
  folder is carved out of AppData.
- Item 5 (sign-in variable names matched case-sensitively): done in #9942's branch, 01ab997109 (toUpperCase).
- Item 4: .gnupg, .pypirc, .cargo, .azure were added then. Left: .gem, .cloudflared, .wrangler, .vercel, .terraform.d,
  .cache, .local/state.
- Item 6: open.

## Decision
- Item 4: add .gem, .cloudflared, .wrangler, .vercel, .terraform.d, and .cache/huggingface (the one sign-in in ~/.cache).
  ~/.local/state is reached through ~/.local (a test arm shows it). The header names SIGNIN_PLACES as common places, not
  every tool's.
- Item 6: the CLI test's second run (no tmux socket folder) expects the SAME exit as its first run, not "1 on a Mac, else
  2". The old expectation fails on any Linux machine with ~/.ssh or a Claude folder, where both runs exit 1.

## Rejected
- Walking the whole of ~/.cache: a used sandbox's cache passes the 20000-folder budget and reads "cannot tell" for ever,
  the failure items 1 and 2 fixed.
- Pinning accountHasInstall for the CLI test: the CLI reads the account from the uid, not the environment, so a test
  cannot set it without a new seam in the product for a test.

## Weakest premise
Item 6's fix is reasoned: this Mac exits 1 either way, so the old and new expectation cannot be told apart here. Linux CI
(a bare runner) gives 2 and 2.

## Iterations
1. Sonnet: no blocker. Taken (wording): .gem and .terraform.d can still read "cannot tell" on a sandbox that installed gems or plugins (safe side, as .cargo); .cache/huggingface makes ~/.cache an account tree (realAnchors takes top folders), safe side. Both said in the code comment. Confirmed: items 3 and 5 on main; .local/state reached; the item 6 equality fails when the tool is wrong except where "cannot tell" cannot show in the exit (Linux with an install). Test file 57 pass, 0 fail, 7 Windows-only skipped.
2. Opus: should-fix MEASURED: a sandbox whose whole ~/.cache links to the real one passed (the walk starts inside .cache/huggingface; lstat follows a parent link silently). Fixed: each folder above a nested place that is not itself a walked place is judged as a link; arm + inside-sandbox control; mutant red. Nit taken: HF_HOME, HF_TOKEN_PATH, CARGO_HOME, GEM_HOME, AZURE_CONFIG_DIR, PASSWORD_STORE_DIR, PGPASSFILE judged as settings, each with an arm and an inside control. Confirmed: each place arm fails alone (one-place-missing copies); Windows in-process report works with the nested entry.
3. Sonnet: no blocker, no should-fix. Nits taken: a ~/.cache link to nothing is cannot tell (arm; mutant red); CARGO_HOME and GEM_HOME named in the safe-side note. Not taken: a doubled flagged row when XDG_CACHE_HOME or HF_HOME is itself the linked ~/.cache (verdict unchanged; the same doubling already happens for .config plus a set start, so it is not this branch's).
4. Opus (whole branch): should-fix MEASURED: the nested entry made all of ~/.cache an account tree (realAnchors took each place's top folder), so a correct sandbox under ~/.cache read NOT A SANDBOX. Fixed: realAnchors takes each place itself; .config/gh and .local/share change nothing (their parents are places). Test: under ~/.cache trusted, ~/.cache/huggingface not, ~/.config control; mutant (the top-folder form) red on that test only. Confirmed items 3 to 6 met.

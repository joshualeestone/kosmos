# The staging channel (kosmos#2036)

Prevents the 0.6.25 class: a cut that reaches every user directly, verified only from machines
that already hold a board token and so are blind to what a fresh (no-token) user hits.

## The model: one host, two pointers, same bytes

The versioned artifact (`kosmos-<V>-arm64.tar.gz`) is published once, immutably. A **channel is
just which pointer you fetch**, never a different build:

- `dist/latest.json` -- the **prod** pointer.
- `dist/latest-staging.json` -- the **staging** pointer.

Promotion points prod at the exact bytes staging verified. It never rebuilds. Rollback is the
same: flip the pointer back (and, #5032, put back the installer that pointer names; step 5). (Model A, confirmed 2026-09-04. Not a second host / "staging base".)

## The loop

1. **Cut to staging.** `KOSMOS_CUT_CHANNEL=staging bash tools/release.sh <V>` publishes the
   versioned artifact + `latest-staging.json` and **leaves `latest.json` (prod) at the prior
   version**. verify-served confirms the staging pointer serves `<V>` and prod is unchanged. The
   cut ends by printing this hand-off.
2. **Update a FRESH machine from staging.** On a machine/account with **no board token, no cookie,
   no prior install** -- NOT the build machine (it holds a token, the 0.6.25 blindness):
   - fresh install: `curl -fsSL https://installkosmos.com/setup-staging | KOSMOS_UPDATE_CHANNEL=staging sh`
     (#5032: a staging cut publishes its installer as `/setup-staging`; `/setup` stays prod's until the promote)
     (the var MUST be on the `sh`, right of the pipe -- an env prefix binds to the LEFT of a pipe, so
     `KOSMOS_UPDATE_CHANNEL=staging curl ... | sh` sets it for curl and setup installs PROD, not staging)
   - fresh install through the Mac installer: download `https://installkosmos.com/dist/Kosmos-staging.pkg`
     (kosmos#8167: a staging cut publishes its installer pkg under that name and leaves `/dist/Kosmos.pkg`, the
     Download button's file, to the promote). Its postinstall runs the prod `/setup`, as `Kosmos.pkg`'s does: it
     tests the installer pages and the postinstall, not the staging app.
   - an existing box's auto-updater: set `AGENT_WORKFORCE_UPDATE_CHANNEL=staging` for it (e.g. in
     its launchd env). update.js then fetches `latest-staging.json` and hands the same channel to
     the installer it spawns, so both read the staging pointer and the staging **versioned**
     artifact is installed (setup.sh prefers `kosmos-<V>-arm64` over the shared alias).
3. **Exercise it -- TWO gates, two classes.** Open the board and click -- a person, or an agent
   driving a browser. Two independent server-side gates back the promote:
   - **Board reachability (#2063), `tools/staging-experience-check.sh`:** mints a nonce with the
     board token off argv, redeems `?boot=` for the cookie, and asserts a fresh session can use a
     sensitive `/api/*` -- the #2023 class every 0.6.25 verification was blind to.
     **It also says which release it checked (#5084):** it reads the board's version from
     `GET /api/version` (read-only; never `POST /api/update/check`, which can start an install) and
     prints `USABLE on <version>`. Given `KOSMOS_GATE_EXPECT_VERSION` (promote-channel passes the
     version it promotes), a board on another version, or one too old to report it, is cannot-tell
     (exit 2): it cannot speak for the candidate. On the 0.7.19 promote a board still on 0.7.18
     passed and the line read "a fresh session can use 0.7.19".
     **promote-channel waits for that board first (#8960):** a board on the staging channel updates
     itself to V a few minutes after staging serves V, and a gate run before then refuses (nothing
     answers while it installs) or cannot tell (the old release). So before the gates the promote
     looks at the board with the same reader (`staging-experience-check.sh --print-version`, which
     mints no nonce) and waits while nothing answers, it answers only with a server error, or it runs
     a release older than V. The wait lasts up to `KOSMOS_PROMOTE_BOARD_WAIT` seconds (default 1800,
     or 600 with `--force`; 0 turns it off, and a board on the prod channel, which never takes V
     first, wants 0), and no more than `KOSMOS_PROMOTE_BOARD_SILENT_WAIT` (default 600) while nothing
     answers properly, since an install takes minutes and a wrong port never answers; so a board that
     is down, or stuck on a server error, is refused about ten minutes later than before. It does not
     wait for a board on V, on a later release, one whose version cannot be compared with V, or one it
     cannot read (unless that follows a silence: a board still starting). When the time runs out the
     gates run anyway and hold or refuse as before (a HOLD then names `KOSMOS_PROMOTE_BOARD_WAIT=0`
     for the rerun); no gate is loosened.
   - **Agent spawn (#2129), `tools/staging-agent-online-check.sh`:** the board gate does NOT
     exercise agent spawn, and #2129 was exactly that gap -- spawned agents wedged at the Claude
     Code trust prompt while the board served fine, so the board gate alone would PASS a #2129
     build. This gate creates a Claude agent AND an OpenAI agent and confirms each comes ONLINE
     (state idle/working on **two consecutive polls** -- guarding a transient idle before a trust
     prompt registers -- never a `needs_you` trust wedge), then that each **answers a first message**
     in its own thread. It **creates real agents** and **removes them when it ends** (the board's
     Remove agent, `DELETE /api/agent/<name>/removal`), so it runs on a populated board too, which is
     what releases are promoted from (kosmos#6906). It still fails closed on a board whose agents it
     cannot count, and needs both providers signed in. "Answers" means a reply stored in the agent's own thread after
     the message was sent (the screen's question rows do not count); it does not read what the reply says. At a promote
     it runs in the machine's suite queue (tools/queued-heavy.sh), so a promote can wait quietly, up to the queue's
     bound, while a suite finishes: the QUEUED-HEAVY lines say it is waiting, not hung.
     - **Exit codes are centered on the CLAUDE arm** (Splinter, 2026-09-04): #2129 fixes the
       Claude spawn wedge definitively, but a separate OpenAI/Codex spawn issue may remain and
       must not block shipping the Claude fix + the OpenAI-only gating. `0` both online and answering; `1` the
       **Claude** arm failed (proven bad build, non-forceable); `2` cannot-tell (HOLD, forceable);
       `3` **partial** -- Claude online but the **OpenAI/Codex** arm failed, which the promoter
       **surfaces and routes** (forceable) rather than auto-holding.
     - **Which Claude account (kosmos#10086):** the gate says which Claude account it makes its agent on, at the top
       and before the verdict.
       - The machine's usual account is the row marked default; with no row marked default, the first signed-in
         one listed. When the default is not signed in, or the usual account is skipped as dead (kosmos#9079), the
         agent is made on another account and a `SIGN-IN:` line names the usual one and why it was not used.
       - A first-run question that is not the trust prompt, met on such a fallback account, is `2` (HOLD), not `1`:
         the usual account was never tried. The cost: the default's "not signed in" and the skip marks are read
         from the staged board itself, so the refusal is weaker on a fallback account.
       - Left at `1` on any account, on purpose: the trust prompt, an auth failure, a create refused for sign-in and
         an agent that stays stopped. Only the first-run question is the case seen on a lapsed sign-in (0.8.48).
       - Not a fallback: a signed-in default listed after another signed-in account (the note only names it), and
         a row that is not marked default and not signed in (it is passed over, as before).
     - **Residual (the plan's weakest premise):** detection hinges on the board reporting
       `needs_you` for a wedge; the gate is only fully proven on a real fresh machine (Part 2),
       which is why the default stays prod until then.
4. **Promote.** First, when staging carries a Linux build, run the two Linux check workflows from main and wait for
   both to go green (kosmos#7942; this Mac cannot boot the Linux build, so GitHub's ubuntu-24.04 runners do):
   `gh workflow run linux-family-install-7281.yml -f channel=staging` and `gh workflow run linux-promote-check-7933.yml`.
   A release check also runs the update a person's Linux board takes, from the previous cut to this one (kosmos#7981):
   `gh workflow run linux-promote-check-7933.yml -f old_version=<previous cut>`. A plain dispatch does not run it, and
   nothing makes you run it: the promote's gate does not ask. The previous cut must be 0.7.89 or later, since an older
   build's CLI refuses this update, and its download must still be served. If either is not so, the run goes red.
   A red run of this form does not vouch for the build, so the plain dispatch is still what a promote needs.
   The promote refuses to move `latest-linux.json` unless both recorded the exact staged Linux sha
   (`tools/linux-check-runs.sh`); `--skip-linux-check` overrides it loudly, and `--force` never does. Records are
   kept 90 days and only a build staging serves can be checked, so a rollback (`--version`) to an older build has
   none and needs `--skip-linux-check`, with the reason in the promote report. If GitHub cannot be read (no `gh`,
   not signed in, an outage) the promote HOLDS with exit 2 like the other gates' cannot-tell, but `--force` does not
   pass it: only `--skip-linux-check` does.
   A release cut from a pin behind main (kosmos#10232) has a version commit that is not on main, kept as the tag the
   cut printed, `archive/<version>-app-commit` or `archive/<version>-app-commit-<12 hex>`. Dispatch both workflows at
   that tag, `gh workflow run <file> --ref <that tag>` (with `-f channel=staging` for the install one). Such a run
   counts only for that version's tag, and only when the tag's commit is one package.json line setting the version
   on a commit that is on main: a main commit's code plus the version line, the same trust as a run on main. And
   that commit must be the one this build was cut from, which the promote reads from the build's signed Linux
   manifest (`app.commit`, kosmos#10371): a run at an earlier cut's tag of the same version does not count.
   Recording at a tag needs a pin cut after kosmos#10232 merged: an older pin's workflows record only on main, so
   the run goes green and records nothing, and that release still needs `--skip-linux-check` with the reason in the
   promote report.
   Then `tools/promote-channel.sh <site-checkout> <that-board's-port>` points `latest.json`
   at the same bytes `latest-staging.json` names, gated on (a) the served sha matching, (b) the
   board-reachability gate passing, and (c) the agent-spawn gate passing. Either gate: exit 1
   (provably broken) refuses and is **not** `--force`able; exit 2 (cannot-tell -- e.g. the dev box,
   a provider not signed in, or a board not running the version being promoted) **HOLDS**,
   `--force`able only after a hand check, named with `--hand-check "<what you checked>"` (20 or more
   bytes; it is printed beside every gate `--force` passes and recorded in promote-forced.log on the promoting machine, kosmos#8960). After a forced cannot-tell from the board gate, the agent
   gate's result is printed with a note that it is not a check of that version (same board). The agent gate's
   exit 3 (Claude online, OpenAI/Codex arm failed) also HOLDS but is `--force`able and prints
   which arm failed -- a routed decision (ship the Claude fix + gating now and chase the codex
   issue separately, or hold for a ruling), never a hard auto-hold. So you cannot promote from a
   machine that cannot test either class.
   **#5032: it also copies the staging installer onto `/setup`**, when the staging pointer NAMES one
   (`setup_sha256`, written by the cut): `setup-staging` and its `.sha256` onto `setup` and
   `setup.sha256`. Before any write it refuses when that pair is uncommitted, differs from its committed
   copy, does not hash to the pointer's `setup_sha256`, or its sidecar does not name its bytes. A pointer
   that names no installer (a cut before #5032, or a hand republish of a different build) leaves `/setup`
   as it is, with a WARNING when a differing `setup-staging` is committed. **Commit `setup` and
   `setup.sha256` with `latest.json`**: EVERY deploy (`deploy-site.sh --promote`, a rollback, a site copy)
   refuses a committed `/setup` that does not hash to the committed `latest.json`'s `setup_sha256`.
   So after the first #5032 promote, `/setup` changes only with its pointer: a hand edit to the site's
   `setup` (or a merge that touches it) needs the matching `setup.sha256` and `setup_sha256` edit, or every
   site deploy refuses until they agree. A prod-channel cut writes all three together.
   **kosmos#8167 and #8172: it also copies the staging installer PKG onto `dist/Kosmos.pkg`** (the Download button's
   file). Which pkg moves depends on the pointer being promoted:
   - **It names its pkg (`pkg_sha256`, written by every cut since #8172):** `Kosmos.pkg` already that pkg: nothing to
     copy. `Kosmos-staging.pkg` that pkg AND served by the host: copied. Neither: `Kosmos.pkg` is left as it is with a
     WARNING and the pointer still promotes. **That WARNING is the only signal**: nothing runs a prod verify-served
     after a promote, so `latest.json` then names a pkg the Download button does not serve until someone puts those
     bytes back (the WARNING gives the recipe) or the next prod cut writes a new pair. A by-hand
     `KOSMOS_VERIFY_POINTER=latest.json tools/verify-served.sh` shows the state. This
     holds for a promote with `--version` too, whose pointer is read from a commit naming that build (its cut's
     own, or a later republish of the same build; one that dropped `pkg_sha256` names no pkg, and the rule below applies).
   - **It names none (cut before #8172):** copied when `dist/Kosmos-staging.pkg` differs from `Kosmos.pkg` AND is the
     pkg the host serves; otherwise left, with a WARNING. A promote with `--version` then leaves `Kosmos.pkg` as it is
     and says so, because the staging pkg may belong to a later cut.
   The triple is checked whole before any write (the pair agrees, the sidecar vouches for the bytes) and copied after
   `/setup`, with the `.sha256` rewritten to name `Kosmos.pkg`. Same bytes, so no re-sign. `deploy-site.sh --promote`
   then ships that copy only if it is the SERVED `Kosmos-staging.pkg`'s bytes; otherwise it keeps the served
   `Kosmos.pkg` and prints a WARNING. verify-served holds each served pkg to the `pkg_sha256` of its channel's pointer:
   strictly for the channel it is verifying (`KOSMOS_VERIFY_POINTER`), and as a report for the other one.
   **Check the first #5032 promote by hand**: staging boxes still on a build before #5032 updated with
   `/setup` (prod's installer) during that staging round, so only fresh installs from `/setup-staging`
   exercised the installer the promote puts on `/setup`.
   **A build other than the one staging serves now: `--version <V>` (kosmos#7005).** By default the
   promote takes whatever `latest-staging.json` names, so a prod GO pending on one build used to freeze
   staging. `tools/promote-channel.sh <site-checkout> <port> --version <V>` reads V's pointer and
   installer from the site commit that published them, so staging can take later cuts while the GO waits.
   - **Which commit.** One on the checkout's HEAD whose `latest-staging.json` names V. When the site has
     an origin, it must also be on origin's main (a commit that is not is ignored), the checkout must hold
     all of origin's main (so it sees every commit naming V), and its `latest.json` must be origin's, so
     every check reads one prod baseline. If V was cut more than once,
     the promote refuses and lists the builds: add `--sha <8+ characters of the approved build's sha256>`.
     Where builds share the bytes but name another artifact or manifest, `--commit <site sha>` picks the
     commit; it must be one that changed V's pointer, and every check still applies to it.
   - **What is checked.** The same checks as above, with two differences: the installer pair is read from
     the commit (the working tree's `setup-staging` is neither checked nor used), and the
     staging-moved-during-the-gates refusal does not apply (a commit cannot move); instead the artifact is
     re-verified right before the write. The artifact, its sidecar, the manifest and its signature are the
     checkout's `dist/` copies, as for any promote: the commit pins the artifact's sha, not the manifest's.
   - **Keep V's tarball.** It must still be in the checkout's `dist/`. Once staging names a later build,
     nothing protects V's files from a `tools/dist-retention.sh --prune` but its keep window, so do not
     prune while a GO is pending. A pruned tarball can be fetched back from installkosmos.com (as in
     releasing.md) only while a deploy still serves it, so keep a copy if in doubt.
   - **Guards.** `--force` with `--version` needs `--sha`, and every `--force` needs `--hand-check` (kosmos#8960). A V older than prod's, or one that cannot be
     compared with it, is refused unless `--allow-older` is given. The same version as prod's with other
     bytes (a re-cut replacing it) is allowed, and the promote says so.
   - **The board gates still need a board on V.** Once the cut box's board has moved to a later staging
     build, the experience gate answers cannot-tell, so the promote HOLDS (exit 2), forceable only after a
     hand check of V; the board check it could not run is then made after the deploy on a Mac that has
     updated to V. When the experience gate READ the board as another version, an agent-spawn FAIL or
     PARTIAL there is about that build and counts as cannot-tell too; when it could not read the version
     at all, they stand as in default mode, since that board may be running V. The same holds for the
     experience gate itself: a board that is down, or that refuses the token, is refused outright (exit 1,
     not forceable), because the gate cannot read which build it runs; bring that board up, or run the
     promote against a board on V. The tunnel gate runs V's own
     tarball, so its verdict stands. A named promote prints the sha256 of the manifest it checked.
5. **Deploy the promoted pointer to prod.** `promote-channel.sh` only rewrites `latest.json` in the
   LOCAL site checkout ("the next site deploy publishes the prod pointer. No rebuild happened.");
   prod keeps SERVING the old version until a deploy. **`deploy-site.sh --publish` does NOT do this**
   -- it is a site-COPY tool whose committed-vs-live pointer guard REFUSES a pointer-move once the
   pointer is COMMITTED ("a site-copy deploy must not move the installer pointer"); before the commit
   it instead git-archives the OLD committed pointer and silently ignores the promote. Either way
   `--publish` does not publish a promote. A promote is POINTER-ONLY: the versioned artifacts are
   already served from the staging cut.

   **Use `deploy-site.sh --promote` (#2195).** It is the guarded promote deploy: commit `latest.json`
   (and, #5032, the `setup` + `setup.sha256` the promote copied) first, then

   ```sh
   git -C "$HOME/work/chaoskosmos-site" diff --quiet -- dist/latest.json setup setup.sha256 \
     || git -C "$HOME/work/chaoskosmos-site" commit -m "promote <V> to prod" -- dist/latest.json setup setup.sha256
   git -C "$HOME/work/chaoskosmos-site" push origin HEAD:refs/heads/main   # a deploy serves committed HEAD
   bash tools/deploy-site.sh --promote
   ```

   **After a forced cannot-tell (#5084):** a fleet board on the prod channel runs the PREVIOUS release during a
   promote, so the experience gate HOLDS and the #2023 check has not run on the new one. Once that board
   auto-updates and reports the promoted version, run it: `KOSMOS_GATE_EXPECT_VERSION=<V> bash tools/staging-experience-check.sh <port>`
   (promote-channel prints this exact line when forced).

   `--promote` derives the artifact from the COMMITTED pointer, fetches + sha-verifies it (proving the
   promoted bytes are really served), skips the committed-vs-live guard (the pointer moved on
   purpose), derives the `kosmos-arm64.tar.gz` alias from the promoted bytes rather than fetching the
   stale live one, keeps every other guard (honest-marker, `.vercelignore`, the post-deploy
   served-by-content verify), and refuses `--promote` when the committed pointer already equals live
   (nothing to promote -- did you forget to commit?). It is self-contained and works for a rollback
   too (a rollback promotes a PRIOR committed pointer). **#5032: every deploy refuses a committed
   `/setup` that does not hash to the committed pointer's `setup_sha256`** (the installer that build
   was cut with; pointers from before #5032 carry none and are not checked). So a rollback to a #5032
   pointer must put that pointer's own installer back on `/setup` too: the `setup-staging` pair from the
   site commit of its staging cut, or the `setup` pair committed with its promote. Run it on the machine that ran the staging
   cut, where `$S/dist` holds the sha-verified artifacts.

   If the release being promoted ALSO bumped the Windows build, the committed HEAD carries a new
   `kosmos-<newV>-win-x64.zip` name and the honest-marker check refuses against the hardcoded default
   (`$WINZIP`, #2008). Set `KOSMOS_WIN_ZIP=kosmos-<newV>-win-x64.zip bash tools/deploy-site.sh
   --promote` in that case. A promote is likelier to hit this than a same-Windows site-copy, so it is
   called out here; the durable fix is the unversioned win alias (#2008).

   **Fallback: the manual `release.sh` step-8 machinery**, documented below for understanding and for
   the rare case `deploy-site.sh` is unavailable. It has the same shape `--promote` automates.

   Two hazards this runbook must guard, because `site_deploy_export` does not. (1) It returns 0 even
   when `$S/dist` is MISSING the gitignored artifacts (the versioned-tarball glob yields none, a
   missing pkg PROCEEDS), so a "successful" export can ship a correct pointer over 404'ing downloads
   -- the #1669 shape. `deploy-site.sh` guards each artifact in its step 3; this runbook must too.
   (2) It CARRIES from the working tree and does NOT fetch (fetching is deploy-site.sh's addition),
   so every artifact (`kosmos-<V>-arm64.tar.gz`, the `kosmos-arm64.tar.gz` alias `promote-channel.sh`
   refreshed, `tmux-arm64`, the `Kosmos.pkg` triple (and, after kosmos#8167, the `Kosmos-staging.pkg`
   triple, copied onto `Kosmos.pkg` by the promote), and each `.sha256`) MUST already be in `$S/dist`
   from the staging cut. Run under **bash** (the libs are `#!/bin/bash`, unsafe to source into zsh),
   gate the deploy on the push landing (else prod moves ahead of `origin` and a later fresh-checkout
   deploy reverts the promote), and gate it on every artifact being present in the export:
   ```sh
   bash <<'DEPLOY'
   set -eu
   S=$HOME/work/chaoskosmos-site; R=$HOME/work/agent-workforce
   git -C "$S" diff --quiet -- dist/latest.json setup setup.sha256 || git -C "$S" commit -m "promote <V> to prod" -- dist/latest.json setup setup.sha256   # skip commit on a re-run where it is already committed; #5032: the installer pair rides with the pointer
   git -C "$S" push origin HEAD:refs/heads/main   # a failed push must NOT proceed to a deploy (set -e stops here)
   . "$R/tools/lib/site-deploy.sh"; . "$R/tools/lib/pkg-inputs.sh"
   EXPORT=$(mktemp -d); trap 'rm -rf "$EXPORT"' EXIT   # removed on ANY exit: success, a guard, or a failed deploy
   site_deploy_export "$S" "$EXPORT" "$(git -C "$S" rev-parse HEAD)" || { echo "export failed"; exit 1; }
   # the .vercelignore guard, as release.sh step 8 runs it (a missing/bad one lets Vercel drop dist/*.pkg):
   set +e; drop=$(pkg_upload_filter_excludes "$EXPORT/.vercelignore"); rc=$?; set -e
   [ "$rc" = 0 ] || { echo ".vercelignore missing (rc=1) or unevaluable (rc=$rc)"; exit 1; }
   [ -z "$drop" ] || { echo ".vercelignore would drop: $drop"; exit 1; }
   # the #1669 guard site_deploy_export omits: every critical gitignored artifact + sidecar must be present.
   ART=$(sed -n 's/.*"artifact":[[:space:]]*"\([^"]*\)".*/\1/p' "$EXPORT/dist/latest.json")
   [ -n "$ART" ] || { echo "export latest.json names no artifact"; exit 1; }
   for f in "$ART" Kosmos.pkg tmux-arm64.tar.gz kosmos-arm64.tar.gz "$ART.sha256" Kosmos.pkg.sha256 tmux-arm64.tar.gz.sha256 kosmos-arm64.tar.gz.sha256; do
     [ -f "$EXPORT/dist/$f" ] || { echo "export dropped $f (#1669); $S/dist is incomplete"; exit 1; }
   done
   . "$R/tools/lib/setup-floor.sh"; kosmos_setup_floor_tree_ok "the manual promote export" "$EXPORT"   # kosmos#6149: set -e stops here on a refusal (pull $R first: a checkout without the lib stops with "No such file")
   ( cd "$EXPORT" && vercel deploy --prod --yes )   # set -e + the EXIT trap: a failed deploy exits non-zero and cleans up
   DEPLOY
   ```
   Replace `<V>` with the version being promoted (the heredoc is single-quoted, so it will not
   expand a variable). The per-artifact loop guards only the GITIGNORED set; tracked artifacts
   (`latest.json`, the Windows zip) ship via `git archive` and cannot be dropped by an incomplete
   `dist/`. If `$S/dist` IS incomplete (promoting from a machine that did not run the staging cut),
   the right fix is to run this promote-deploy ON the machine that ran the staging cut, where the
   artifacts are present and were sha-verified at cut time -- repopulating a foreign checkout by hand
   skips that verification. `deploy-site.sh --promote` (#2195) fetches + sha-verifies each artifact
   itself, so it is the right tool to run on the staging-cut machine; it does not repopulate a foreign
   checkout that never held the bytes.
   Then **verify SERVED prod BY CONTENT** from outside, cache-busted (a stale edge reads the old
   version right after a deploy). Check the pointer AND every served gitignored artifact by sha
   (a rendered page with dead download buttons is the #1669 shape deploy-site.sh section 6 guards),
   plus `/setup`:
   ```sh
   HOST=https://installkosmos.com; S=$HOME/work/chaoskosmos-site; V=0.6.xx   # set V to the promoted version
   curl -fsSL -H 'Cache-Control: no-cache' "$HOST/dist/latest.json"   # must name <V>; control: "still <old V>" = did NOT flip
   for f in "kosmos-$V-arm64.tar.gz" kosmos-arm64.tar.gz tmux-arm64.tar.gz Kosmos.pkg; do
     s=$(curl -fsSL -H 'Cache-Control: no-cache' "$HOST/dist/$f" | shasum -a 256 | awk '{print $1}')
     [ "$s" = "$(shasum -a 256 "$S/dist/$f" | awk '{print $1}')" ] && echo "OK  served $f == deployed" || echo "MISMATCH served $f"
   done
   curl -fsS -o /dev/null -w 'setup: %{http_code}\n' "$HOST/setup"   # expect 200
   ```
   (First run for 0.6.30, 2026-09-04; the vercel project aliases chaoskosmos.com + installkosmos.com.)
6. **Rollback** = promote a prior staging pointer, or flip `latest.json` back, then re-deploy per
   step 5. No rebuild. Never roll back past the first release whose runtime node Kosmos signed (kosmos#11865 step 3):
   each pointer serves the installer it was cut with, an older installer refuses a Node-signed node on an install
   already on ours, so every updated install would refuse the rollback. Roll forward with a cut built with
   `KOSMOS_SIGN_NODE_OURS=0` instead. The same holds for freezing the pointer below.

## Freezing the pointer in an incident (kosmos#6620)

When a release may be compromised, pin the Mac pointers to the last known-good version AND stop the release tools
in this repo from moving them again until the incident is over:

```
tools/pointer-freeze.sh on --mac <known-good version> --because "<one line: why>" --sha256 <its sha256, from outside the site repo>
KOSMOS_STAGING_ROLLBACK=<that version> tools/deploy-site.sh --promote
```

(`--sha256` is optional and recommended: the site's history is part of what an incident may have tainted, so a value
from the release record or another copy makes `on` refuse a re-cut pointer under the same version. `on` prints the
deploy line to run. When prod already serves the pinned version and only staging was bad, it is
`--publish` instead, because `--promote` refuses a prod pointer equal to live.)

`on` restores that version's `latest.json` (to prod and staging) and the installer pair committed with it, from the
site's own history on origin/main. Before writing anything it refuses a version below the setup floor, one whose
artifact is no longer served with the pointer's sha256, and one whose commit lacks its installer pair. It writes the
tracked marker `dist/POINTER_FROZEN` and PUSHES the change to origin/main (built on the fetched tip, as a release's
site push is), so every machine sees it. It does not deploy; the second line does, and the marker itself is never
served. The `--because` line is committed to the site repo (keep it to what the repo's readers may see). While the
marker is on origin/main (each tool fetches it first) or in a checkout:
- `release.sh`, `promote-channel.sh`, `publish-staging-pointer.sh` and `publish-kosmos-windows.sh` refuse before
  changing anything. A site origin they cannot fetch is a refusal too (`KOSMOS_POINTER_FREEZE_OFFLINE=1` decides on
  the checkout);
- a release's site push refuses a frozen tip, and a cut re-checks origin/main just before it deploys;
- `deploy-site.sh` publishes only the frozen Mac pointers (the version and the sha256 the marker records), and asks
  origin/main again just before it deploys.
`tools/pointer-freeze.sh status` says whether it is frozen; `off` lifts it (the pointers stay until the next release).

What a pin does: a board older than the pinned version updates to it; a board on the bad version, or between the two,
sees nothing newer and stays (the verifier refuses a downgrade), so it needs a NEW clean release above the bad one; a
fresh install through `/setup` gets the pinned build. Not covered, each by hand: the site's `Kosmos.pkg` (the deploy
carries the one live, so a bad build's pkg stays until it is replaced); the Windows pointers (prod is served from R2:
`tools/windows/publish-r2.ps1 -Promote` moves it only onto the staged build, with Josh's approval and a passing
staging check, so an older good build must be re-staged first); the site's `latest-win*.json` are not pinned to
an older build but HELD as they stood at the freeze (`publish-kosmos-windows.sh` refuses, and a deploy refuses a
change committed after the freeze, so to point them elsewhere commit that before `on`); and a rollback done in
Vercel itself,
which goes around every script, as below. The re-checks just before a deploy narrow the window to the deploy itself;
a freeze landing while vercel uploads is not seen.

Expected during a freeze, until the pin is deployed: the site's autodeploy tick (`tools/site-autodeploy.sh`, every 15
minutes) sees site main's pointer differ from what live serves and SKIPS, by design (a website deploy never moves a
release pointer). It runs nothing, logs "skip: site main's dist/latest.json is not what live serves", and turns red
after 4 such ticks in a row (about an hour). It does not park. That is not a fault: deploy the pin with the line `on`
printed, and the tick goes quiet once live serves it. After that, its mirror's ceiling is the pinned version (the
newer of the two pointers' versions), so its next deploy carries no versioned build above the pin: the bad build, and
any good builds between, leave the site's downloads. That is containment; they come back after `off` and a newer
release.

## A floor under the installer: never serve one from before 0.7.45 (kosmos#4455)

From the release that carries kosmos#4455, the installer leaves the installed `app/` read-only by default. An
installer that cannot lift a read-only app (none cut before #4449, which added the lift, can; 0.7.45 is the first one served to people on
prod) removes `bin/` on update, fails at `app/`, and cannot put the board back, because `bin/kosmos` is gone. So a
ROLLBACK of `/setup` or `/setup-staging` to a build older than 0.7.45 (the floor; some earlier installers can lift too, the
floor is stricter on purpose) breaks the next update of every Mac and Linux install a later build has touched. The
tools refuse it (kosmos#6149, `tools/lib/setup-floor.sh`): publish-staging-pointer, promote-channel, deploy-site and
release.sh will not publish a Mac pointer below 0.7.45; deploy-site and release.sh will not publish a `/setup` or
`/setup-staging` that does not name `KOSMOS_READONLY_APP`, and promote-channel will not make such an installer
prod's `/setup` (the switch and the lift came in one change, so an installer that names it can lift the lock; a
string check, not a proof).
NOT covered, because each goes around every script: a rollback done in Vercel itself (the dashboard's Instant
Rollback, `vercel rollback`, or `vercel promote` of an older deployment), and any other hand-run `vercel deploy
--prod` (the site's README still shows one; the manual release.sh step-8 fallback above runs the floor's check on
its export first). Nor is a redirect or rewrite in the site's `vercel.json`: the checks read the committed `setup`,
`setup-staging` and pointers, so a rule serving `/setup` or a Mac pointer from elsewhere would go around them (none
exists today; `/dist/latest-win.json` is already redirected). Nor is site-autodeploy's `KOSMOS_AUTODEPLOY_DEPLOY`
test seam, which runs a given command instead of deploy-site.sh: never set it on a real autodeploy. Never use any of
them for the site once 0.7.49 is out: roll back only to a build at or above 0.7.45, as the repairs below do; below
that, cut a newer build instead. The way out for a person an old installer reached anyway is `chmod -R u+w` on the
app folder (`~/.local/share/kosmos/app`) and the install line again, which nothing on their screen tells them.

### Repairing a site the floor refuses

Restore that channel's WHOLE set from a site commit that committed and deployed a build at or above the floor on it
(find one with `git -C <site> log -- dist/latest.json` or `-- dist/latest-staging.json`). Take the NEWEST such commit:
a deploy fetches the build's tarball from what live serves (`dist` does not keep old ones in a fresh checkout), so the
restored build must be one live still has. A set that served together is consistent by construction, so it passes
the floor and the pointer-installer check (#5032) at once (tools/test-deploy-site-promote.sh arm 40 runs this repair).

- **prod:** `git -C <site> checkout <commit> -- dist/latest.json setup setup.sha256`
- **staging:** `git -C <site> checkout <commit> -- dist/latest-staging.json setup-staging setup-staging.sha256`

Then **commit and push the site** (release.sh's step 1a-floor reads its `origin/main`, and a deploy serves only what is
committed), and deploy, since a run with no mode is a dry run. Usually that is `tools/deploy-site.sh --publish`: a
refused deploy never ran, so live still serves the good set and the restored pointer equals it. Use `--promote` only
when the restored prod pointer differs from the live one (live itself went below the floor). That cannot repair a
rollback done in Vercel to an older deployment: it does not serve the newer tarball the deploy needs, so redeploy a
current build from a fresh cut instead. For staging, add `KOSMOS_STAGING_ROLLBACK=<the restored staging version>` on that one command when #4819
would refuse it: the restored pointer is older than live, the same version with different bytes, or live names no
build. Restore both channels in the same commit when both are broken: each cut refuses on the other channel's set,
and the deploy's export check reads both.


## Windows (the same model, two more pointers)

A Windows build follows the same rule: staging first, prod only after Josh's go.

- **Publish to staging (the default).** `tools/publish-kosmos-windows.sh <zip>` stages the versioned
  `kosmos-<V>-win-x64.zip`, its `.sha256` and `dist/latest-win-staging.json`, and leaves the alias
  `kosmos-win-x64.zip`, its sidecar and `dist/latest-win.json` (prod) untouched. The channel
  variable is `KOSMOS_WIN_CUT_CHANNEL`. The Mac cut's `KOSMOS_CUT_CHANNEL` defaults to prod in
  `release.sh`, so it is ignored here (with a note), and exporting it for a Mac cut can never move
  Windows prod. Both pointers come from one writer (`tools/lib/write-latest-win-pointer.js`) and
  have the same shape. The staging pointer's `artifact` is the alias the promote will move, so a
  staging consumer fetches `versioned`.
- **The break-glass: a direct prod publish.** `KOSMOS_WIN_CUT_CHANNEL=prod` writes prod directly
  (the old behaviour), skipping staging, the verification record and the promote. It is for what
  the loop cannot do, such as rolling back to a build from before this scheme, which has no
  record. It runs only with Josh's go for that exact zip:
  - `KOSMOS_WIN_PROD_APPROVED_SHA` must equal the zip's sha256, and `KOSMOS_WIN_PROD_APPROVAL_REF`
    must name his message (a Slack ts or permalink). Anything missing or mismatched refuses
    before anything is copied.
  - A `path=direct` line goes to the approval log, and a log that cannot be written refuses.
  - The publish prints a loud banner.
  - An agent never sets these without his recorded go.
- **Deploy it.** Commit the three files. `tools/deploy-site.sh` derives the staged zip from the
  committed `latest-win-staging.json` (the same bytes-agreement check as prod), refuses an export
  missing any of the three, and served-verifies them after the deploy.
  - **Fail-closed, on purpose:** a bad committed `latest-win-staging.json` makes EVERY
    `deploy-site.sh` run refuse, a Mac `--promote` and a marketing-copy `--publish` included. Bad
    means missing fields, a zip that is not committed, or bytes that disagree with its sha256.
  - Fix it by re-running the staging publish (or removing that pointer) and committing, before
    any deploy. A staging pointer that cannot be verified is never deployed around.
- **Verify it on the Windows box: `node tools/win-staging-verify.js`.** It only writes the
  verification record. It never publishes, deploys, promotes or installs anything.
  - **The record is specified once.** `tools/lib/win-staging-record.js` defines the required
    checks, the record path, how the record is built and how it is validated. The writer and the
    gate (`tools/win-staging-verified.sh`) both use it.
  - **Where the record goes:** `<dir>/win-staging-<sha256>.json`, where `<dir>` is
    `$KOSMOS_WIN_VERIFY_DIR`, else `%LOCALAPPDATA%\Kosmos\release-verify`, else
    `$HOME/.local/state/kosmos/release-verify`.
  - **Its shape:** `{version, sha256, source_sha, setup_sha256, checks: [{id, label, by, result, detail}], at,
    result}`. `setup_sha256` is the staged installer's sha256, or `none` (kosmos#7890). Every required check is listed once. `by` is fixed per check (`automated` or
    `operator`). `result` is `pass` only when every check passed.
  - **V1 (automated, read-only):**
    - Fetches `latest-win-staging.json` from the release base (`KOSMOS_RELEASE_BASE`, else the
      real site) and validates it with `engine/update.js`'s own Windows rule.
    - Streams the versioned zip into a temp file while hashing it, capped in bytes and time. The
      temp file is deleted afterwards.
    - `sha`: the computed sha256, the pointer's and the `.sha256` sidecar's must agree.
    - `manifest`: the zip's own `manifest.json` must name the pointer's version, `win32`, the arch
      and a clean 40-hex `source_sha`. That commit becomes the record's `source_sha`.
    - `setup` (kosmos#7890): the installer staged with the build, `setup-<version>.ps1` and its
      `.sha256` at the bucket's root (`KOSMOS_WIN_SETUP_BASE`, else `https://dl.chaoskosmos.com`; the
      site does not serve that name). The script must hash to the sha its sidecar names, and the
      sidecar must name that file. That sha becomes `setup_sha256`. Neither staged passes as `none`
      (setup.ps1 then stays as it is at the promote); half a pair, a mismatch or an empty script fails.
    - If the host cannot be reached, a transfer times out, or the host answers 408, 429 or 5xx,
      the result is "cannot tell" (exit 2). No record is written.
  - **V2 (operator-attested):** `install` (Explorer unpack plus `Kosmos.exe`), `z-checks`
    (`kosmos-scripts\e2e-zip.js`, Z0-Z6), `multiline`, `msg` and `installer`.
    - **`installer` runs on GitHub, never on the box** (kosmos#7890): `gh workflow run
      win-setup-staged.yml -f version=<v> -f zip_sha=<sha256> -f setup_sha=<the setup_sha256 V1 printed>`
      (the checklist prints it filled in). It checks staging still names that zip, then runs the
      staged script on two fresh Windows runners, as a file and through `irm | iex` (each hashing
      what it runs), with the staging channel, and checks that version installed and the board
      answered. The box has one Kosmos, which the installer would replace. With no script staged,
      attest `installer=pass`.
    - The installer answer needs `--for-setup-sha <sha|none>`, like `--for-sha` for the zip. If
      the staged installer has changed since (a `-ReplaceVersioned` re-stage), the run refuses (exit 3).
    - Like every V2 answer it is the operator's word; keep the run's id. A record written before
      these checks existed is refused, so verify such a build again.
    - At the promote, `publish-r2.ps1` refuses unless the record's `setup_sha256` is the staged
      installer's sha (or `none` for both).
    - **Get Josh's go before running the build.** Running it moves `engine-path` (which the box's
      logon tasks run) onto the scratch folder, and `e2e-zip.js` drives the board on the live
      port. The checklist has you note `engine-path` first, put the box back afterwards
      (`kosmos-scripts\repoint-main.js <repo> <node.exe>` for a checkout), and check that
      `engine-path` equals the noted value again.
    - The script prints the checklist and the command that records the answers:
      `--for-sha <sha256> --for-setup-sha <sha|none> --attest <id>=<pass|fail> ...`, one placeholder per check, never a
      ready-made all-pass line.
    - `--attest` requires `--for-sha`, the sha256 the checklist was run on. If the staging pointer
      names another build by the time the answers are recorded, the run refuses (exit 3) and
      writes nothing.
    - An un-attested check is `not-run`, never `pass`. An automated check cannot be attested.
    - Automating the on-box V2 checks is a later slice (`installer` runs on GitHub, but is still attested).
  - **Dry run unless `--yes`.** With `--yes` the record is written atomically: a 0600 temp file in
    the same directory, then a hard link into place for a new record, or a rename under
    `--force-rewrite`. The temp file is removed on every path, a failed write included.
    - Because a new record is hard-linked, the record directory must be on a filesystem with hard
      links (NTFS on Windows). On FAT or exFAT the write fails with a message saying so.
    - An existing record for the same sha is never replaced without `--force-rewrite`. The
      replacement is logged once it has happened. If another program holds the record open, the
      run says so and leaves the old record unchanged.
    - A stop mid-download (Ctrl+C, Ctrl+Break, a kill) deletes the partial zip. A full disk is
      reported as a full disk.
    - An undecided record (no check failed, but some did not run) is refused, so the gate stays at
      HOLD instead of turning it into a refusal.
  - **Writer exit codes:** 0 pass, 1 fail, 2 cannot tell, undecided, interrupted or not
    writable (nothing written), 3 usage, a refused overwrite, a record held open, or answers for
    a build the pointer no longer names.
  - **On a written pass**, it prints the record path, the sha256 of the record's bytes (post it
    with the result) and the `promote-channel.sh --family win` line. That line leaves
    `--approval-ref` for Josh.
  - **The gate** reads the record: 0 pass, 1 fail or ambiguous, 2 no record (HOLD). A record
    whose `result` its checks do not support, or that lists an unknown or duplicated check, is
    ambiguous.
- **Where the promote runs, and how the record gets there.** The promote rewrites the SITE
  CHECKOUT's `dist/`, so it runs where that checkout lives: today the Mac release box
  (`$HOME/work/chaoskosmos-site`), not the Windows box.
  - The record is written on the Windows box, so it is **copied to the promoting box by hand**,
    into `$KOSMOS_WIN_VERIFY_DIR` or, on a Mac, `$HOME/.local/state/kosmos/release-verify/`.
  - The Windows box posts the record's sha256 with its result.
  - The promote logs the path and the sha256 of the exact record bytes it validated. That logged
    sha256, matched against the posted one, is the link back to the file the Windows box wrote.
  - Nothing else authenticates the copy. The record must also name the staging pointer's exact
    sha256 and version.
- **Promote, only on Josh's go for that exact build.**
  - The command:
    `tools/promote-channel.sh <site> --family win --approved-version <V> --approved-sha <sha256> --approval-ref <Slack ts or permalink of his message>`
  - It refuses:
    - without all three approval flags;
    - with a different sha or version;
    - without a passing record;
    - when the approval log cannot be written;
    - when the staging pointer changes while the promote runs.
  - `--force` is refused.
  - Every field, the gate and the promoted copy come from one snapshot of the staging pointer, so a
    staging publish that lands mid-promote cannot reach prod.
  - On success, one approval line is logged (time, version, sha, `approval_ref`, `record_sha256`,
    record path; never a name). Then `latest-win-staging.json` is copied onto `latest-win.json`
    byte for byte, and the alias is refreshed from the promoted bytes.
  - The approval records a human decision: an agent never passes it without Josh's recorded go.
  - Then commit `latest-win.json` and the alias pair, and run `tools/deploy-site.sh --publish`. A
    Windows-only promote does not move `latest.json`, so it is not a `--promote` deploy.
- **Retention.** `tools/dist-retention.sh` protects the version each staging pointer names
  (`latest-staging.json`, `latest-win-staging.json`) as well as the served one.

## The default is PROD, on purpose (the invariant)

`KOSMOS_CUT_CHANNEL` defaults to **prod**, and the update channel defaults to **prod
(latest.json)**, so every existing install and a bare `curl | sh` is byte-for-byte today's path.
The whole mechanism is **opt-in** until the loop is demonstrated end-to-end on a real fresh
machine (staging cut -> fresh no-token pull -> experience verify -> pointer promote). The reason:
the consume side (the update.js/setup.sh channel fetch) is a bootstrap that cannot be protected by
the pipeline it introduces (chicken-and-egg), and a bug in the client update path IS the 0.6.25
class. The default flips to staging only in a separate, proof-gated change once that demonstration
is done.

## Where each piece lives
- publish: `tools/release.sh` (`KOSMOS_CUT_CHANNEL`), `tools/publish-staging-pointer.sh`,
  `tools/lib/write-latest-pointer.js` (the one pointer-shape writer).
- consume: `engine/update.js` + `install/setup.sh` (`AGENT_WORKFORCE_UPDATE_CHANNEL` /
  `KOSMOS_UPDATE_CHANNEL`).
- verify + promote: `tools/staging-experience-check.sh` (board reachability, #2063),
  `tools/staging-agent-online-check.sh` (agent spawn, #2129), `tools/promote-channel.sh` (runs both
  gates; override the commands via `KOSMOS_PROMOTE_GATE_CMD` / `KOSMOS_PROMOTE_AGENT_GATE_CMD`).
- abort safety: `release_site_restore` in `tools/lib/release-freeze.sh` cleans up an uncommitted
  staging pointer.
- tests: `engine/update.test.js` (consume selector), `tools/test-staging-wire-2036.sh` (release +
  setup selectors + restore cleanup), `tools/test-staging-channel-2036.sh` (pointer/promote tools,
  both gate arms), `tools/test-staging-agent-online-check.sh` (the agent-spawn gate's
  online/wedge/refuse discrimination, red-capable via the `KOSMOS_AOC_CURL` transport seam).
- Windows: `tools/test-promote-channel-win.sh` (the gate's 0/1/2 arms and the promote), and
  `tools.win-staging-verify.test.js` (the record writer against a local host, round-tripped
  through the real gate).

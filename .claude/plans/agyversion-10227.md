# agyversion-10227: record when agy replaces its own binary (kosmos#10227)

**Finished looks like:** whenever the agy binary Kosmos launches is replaced (by agy's own updater, a person, or an install), the board records the change (when it noticed, old and new size/date/file id) in <data>/agy-account/binary-changes.log the next time it looks at agy (the accounts list, the Antigravity status and install routes, sign-in), and immediately after its own sign-in check or usage reading runs agy; without ever running agy to find out. Nothing looks on a timer, so noticedAt can be long after the change; to.mtimeMs is when the file was written.

## Call (also on the card)
Record, do not pin. Rejected: pinning (no updater switch in agy, the binary is the person's install, a pinned copy holds back Google's sign-in fixes); `agy --version` (itself a start of agy, not measured update-free).

## Built
- engine/agyversion.js: notice(bin) reads size, mtime, inode of the real file (links followed), at most once a minute unless forced; first reading is a baseline; a difference appends one JSON line (last 50 kept, written with store.saveFlushed) and logs one board line.
- engine/agystatus.js: installed() calls notice; checkOnce calls notice(force) right after its own agy run.
- engine/agyusage.js: refresh calls notice(force) right after its own agy run.
- Test-sandboxed: no folder in a test run unless set.

## Not built (follow-up if wanted)
Showing the change on the Antigravity status screen (and a reader for the log with it); a look on a timer, at agy agent launch, or after the sign-in Terminal (agy runs there, not under the board); checking hooks after a change (#4960).

## Weakest premise
That an update always changes size, date or file id. The measured one changed size and date.

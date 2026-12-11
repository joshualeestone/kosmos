# wn0857items: What's New items for 0.8.57

Asked by Splinter (12-11 02:01): items for what a person notices among the merges since the 0.8.56 freeze,
in release/whats-new-pool.json, built with tools/whats-new-pool.js, on main before 07:30. Sits on Baron's
wnpool-0857 (the 0.8.56 promote record), then rebased onto main once that merges.

## Finished looks like
web/whats-new.json for 0.8.57, built by the tool, holds the iPhone item plus three more, each true of the
merged code the moment 0.8.57 is served, in plain words with no card numbers; whats-new-check passes; the
window was read as a Mac and a Windows board serve it.

## Decision
Chosen (from the 30 PRs merged since the freeze): pictures through the OpenAI account in Kosmos (#10708, Mac
only, since the command itself says it has been tried only on a Mac; restart: agents, since the pointer is in
each agent's instructions), a built repeating task keeps its runs and asks about a likely run (#10706, #10702),
every built note kept and a file on a finished check (#10714).
Rejected: /giphy (needs the coordinator and a key), anything waiting on an iPhone build, unmerged PRs, the
sensitive-file prompt fix and Windows-page notes (real but small; the window holds five at most), the cloud
certificate retry (nobody sees it). Ranks 2 to 4 under the iPhone item.
Weakest premise: item 3's file half is untagged though #10714 names the Windows CLI as not seen running; the
page side works everywhere and the CLI is wired, so it stays untagged.

## Check
node tools/whats-new-check.js 0.8.57; the What's New tool and page tests; render-whatsnew badge, title and
phone checks; the window screenshotted from web/index.html with the list as engine/whatsnew.js readFull serves
it for darwin and win32. A blind fact-check against the merged code tightened two lines.

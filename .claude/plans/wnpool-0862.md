# wnpool-0862: the 0.8.62 What's New (kosmos#11126)

Asked by Splinter 12-14 18:11, done the way wnpool-0861 (#11087) did 0.8.61. Branch from origin/main 5698fb421d.

## What finished looks like
- `web/whats-new.json` is the 0.8.62 window, built by `node tools/whats-new-pool.js build 0.8.62`, and
  `node tools/whats-new-check.js 0.8.62` passes, with the What's New tool and page tests.
- The iPhone band (#11107, PR #11110) shows at the bottom of the box on Mac and Windows. It is code in #11110, not a
  pool item, and merges on its own after the 0.8.61 cut; this branch does not carry it.
- "Pin a reply as the current decision" (#11115, Baron) is a highlight if it merges before the 0.8.62 freeze. No
  line is written until its PR exists: the line has to say what was built.
- The marketplace (#11111, PR #11117) is a highlight in ITS OWN COMMIT, kept last, so it can be dropped (git rebase
  --onto its parent, then rebuild) if Josh does not say "on for everyone".
- A What's New screen in docs/browser-checks/mobile-shots.js that opens the window from the branch's own built file,
  in the Mac view and the Windows view, so every release's window can be shot the same way.
- Shots of the window, light and dark, Mac and Windows, in ~/work/design-shots/kosmos-11126. The band is #11110's code,
  so the shots come from a LOCAL merge of #11110's head (99cfd4a54f) into this branch, never pushed; the shot commit
  is named on the card.
- A DRAFT PR, rebased on main and re-read until the cut; it merges last. No merge under a hold.

## Cumulative window (how the build picks)
The window is the top 5 PENDING pool items since the last release that reached prod (lastProd 0.8.60 today). 0.8.61
is on staging, not prod, so its five are still pending: a build now shows them with any 0.8.62 item that outranks
them (each release ranks from 1; ties go to the newest). If 0.8.61 is promoted before the 0.8.62 cut, the build at
the cut records that and marks its five shown. So the window is rebuilt at the cut and shot again then.
If 0.8.61 IS promoted first (review 1, measured offline with 0.8.61's five marked shown): the window holds only the
0.8.62 items. With none (both droppable commits dropped and nothing else new), the build refuses ("no highlights"),
and the cut needs either a new item or KOSMOS_CUT_NO_WHATS_NEW=1. The shots taken now show the 0.8.62 tiles with
0.8.61's beside them, which is the state only while 0.8.61 stays unpromoted.
Rebase at the cut (review 3, merge-tree measured): this branch conflicts with PR #11128 in
docs/browser-checks/mobile-shots.js, since both add a helper right after UNREAD_DOCS_10274 (whatsNewWindow here,
dmPinGo there) and SCREENS entries. Keep both helpers and both sets of entries. #11117 and #11110 merge cleanly.

## Source
Merged to main after the 0.8.61 freeze f88e7e2a5d, up to 5698fb421d: only the 0.8.61 What's New and the version bump
(both release work). Nothing user-facing yet; main is under the 0.8.61 merge hold. Re-read at each rebase.

## The pin highlight (THIS COMMIT IS DROPPABLE TOO)
"Pin the current decision in a chat": In a conversation with an agent, Pin as the current decision, in a message's
... menu, keeps it above the chat. A click opens it in full. From PR #11128 (Baron, head b3be15d8eb, #11115), per
Splinter 18:18: the menu item is "Pin as the current decision" in the message menu that "..." ("More actions for this
message") opens on a stored direct message, the person's or the agent's; the strip (#d-dmpin) sits above the thread. Review 2 found the
pin kept only the first 280 characters (engine/chatpins.js EXCERPT_MAX), so "a click opens it in full" came out;
Baron's 4a14768115 to b3be15d8eb (Splinter 18:40) reads the whole message when the strip opens on a cut pin (GET
.../thread/pin, chatpins.pinWords), and while it reads, or when it cannot, the strip says the words are shortened. So
the clause is back. "keeps it above the chat" rather than "keeps that message": the clause needs the room (137 of 140). Mac and Windows (one page); the iPhone comes later (#11129), and the iPhone never shows What's New anyway.
Rank 2: second in the window, behind 0.8.61's rank 1 (the room pin); third with the marketplace in. True ONLY once #11128 merges: if it misses the
0.8.62 freeze, drop it: it is not the last commit, so drop the marketplace commit first (or resolve the pool, window
and plan by hand), drop this one, put the marketplace back if it stays, and rebuild. Left out of the line: that the agent can pin too, and that a newer pin
replaces the old one (the line stays one sentence a person acts on).
It displaces "Conversations keep your place" (0.8.61, Mac only, rank 5): a newer rank 2 sorts ahead of 0.8.61's rank 2
to 5 and the window holds five, so that tile leaves the Mac window and stays pending (Windows never had it).

## The marketplace highlight (THIS COMMIT IS DROPPABLE; it is the last one)
"Ready-made teams of agents": New Agent, Create a Team of Agents now opens a store of ready-made teams, some with
their work already planned. Rank 1 (Josh's top priority, set 12-14). Both platforms: the Windows launcher runs the
same app/server.js (tools/windows/KosmosLauncher.cs), which serves the setting from the shared engine
(engine/marketplaceswitch.js), so the default of on (#11117) reaches a Windows board too.
True ONLY once #11117 is merged (no saved setting reads on). If Josh does not say "on for everyone", drop this
commit and rebuild; the commits before it are a complete window without it.
"some with their work already planned" (review 1 BLOCKER): the store lists plain teams (a name and a goal, no
workflow) beside workflow teams; this Mac's catalogue counted 77 plain and 37 workflow teams. The store's own
subtitle, "Ready-made teams of agents, each with its work already planned" (web/index.html), overclaims the same
way: PigeonPete's mksub-11102 (#11102) changes it to "some with their work already planned", not this branch. Left out: "pick one to start it", since a pick opens the team's page.
It displaces "The Assigner says why" (0.8.61, rank 4) on both platforms: a newer rank 1 sorts ahead and the window
holds five, so that tile leaves the window and stays pending.
Known gap (#11113, open): New Agent opened cold by ?tab=create, or by showTab('create'), never reads the setting and
shows the old Team step. The New Agent button does read it, which is the path the line names.
Two rarer boards also keep the old view (review 3): one where someone already ran kosmos marketplace off (a saved off
outlasts the new default), and one that cannot download the catalogue ("Ready-made teams are coming soon.").
Weakest premise: nobody has shot the store on Windows.

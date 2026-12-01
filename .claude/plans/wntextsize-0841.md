# wntextsize-0841: What's New lines for Text Size (#9468) and the pictures fix (#9498)

**Done means:** both features, in 0.8.40 but missing from its What's New, are pending in release/whats-new-pool.json in
words a person uses, so the 0.8.41 build can choose them. Asked of Baron first (Fleet Releases, 00:17): not started,
handed over with his drafts.

**Lines:**
- "Text Size in Settings": Settings has a Text Size section: make the words larger or smaller everywhere in Kosmos, and
  see a sample before you save. (Checked in web/index.html: its own Settings section, between Token Usage and Updates,
  with a sample conversation, Save and Reset to default.)
- "Pictures come back on their own": A picture that did not load while Kosmos was starting now loads by itself once it
  is ready, in the org chart too.

**Decided:** icon list for Text Size (Baron: shield is wrong, spark or list; list matches Settings lines), swarm for the
pictures (agents and the org chart). Rank 10.3 and 10.4, after 0.8.40's own two at 10.1 and 10.2. Untagged: neither
names a platform. Left out: the five steps (a number a person does not need), "after a restart" (the card's
trigger; "while Kosmos was starting" says it without the word restart).

**Weakest premise:** that "pictures" reads clearly without saying whose; the line names the org chart as the one place a
person noticed.

**Checked:** `whats-new-pool.js build 0.8.41 --offline --out=<scratch>` chooses both; the seven What's New test files
pass (74 of 74, and test-whats-new-early-7349.sh); control: the same build refuses the Text Size line with "on this Mac"
in it. The real build for 0.8.41 waits until 0.8.40 is on prod (Baron), so the pool records it as shown.

**Added 2026-12-01 07:3x (Baron m7979):** "Zoomed PDF pages stay sharp": In a file preview, a PDF page you zoom into is drawn again at a higher size, so its words stay sharp. Tagged platforms ["mac"] (Mac only, per Baron), since 0.8.41 (#9546 merged after 0.8.40), rank 10.5, icon spark. Rebuilt: 3 highlights (mac 3, windows 2); the build also recorded Windows prod 0.8.40 (lastProdWin).

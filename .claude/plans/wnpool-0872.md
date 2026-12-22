# wnpool-0872: record prod 0.8.71 (Mac and Windows) in the What's New pool

## Why
0.8.71 was promoted to prod at 11:10 CST 12-22 (Mac and Linux), and Windows prod serves 0.8.71 too
(Homer, the same hour). docs/releasing.md ("after a Mac prod promote") says to run
`node tools/whats-new-pool.js build <next>` and commit the pool. Without it the 0.8.72 cut's step 1b-ii
stops, because prod is newer than the pool records (the 0.8.71 cut stopped that way at 00:35 12-22 for Windows).

## Change
Only `release/whats-new-pool.json`, exactly as `node tools/whats-new-pool.js build 0.8.72` wrote it:
- `lastProd` 0.8.70 -> 0.8.71 and `lastProdWin` 0.8.70 -> 0.8.71;
- 0.8.71's one highlight ("Kosmos+ teams say why", since 0.8.71) from pending to shown, shownIn 0.8.71,
  shipped mac 0.8.71 and windows 0.8.71.
Then 0.8.72's three highlights, in Mona Lisa's words (checked by her against the words on screen at main),
added to the pool as pending, since 0.8.72, and `web/whats-new.json` rebuilt by the tool from the pool:
1. "Talk with an agent, hands free" (rank 1, chat, Mac only): #11679 Talk mode in the Mac app.
2. "Presenting hides what you would not share" (rank 2, spark, all): #11653.
3. "Agents can ask before they publish or pay" (rank 3, shield, all): #11646. It says "Turn on" because
   #11646 starts every existing install OFF; anyone reading What's New after an update is on one.
whats-new-check 0.8.72: 3 highlights (mac 3, windows 2). The first build (pool record only) refused to write
web/whats-new.json because the pool then had no 0.8.72 highlights.

## The #5711 guard on the held conversation mode
`tools.whats-new-pool-5711.test.js` refused the window because any chosen line with the word "aloud" failed
"the held mode never resurfaces". Talk mode's line says the reply is read aloud, and Talk mode is NOT the held
item: it is its own control (#11651, "Conversation mode stays held; Talk is its own control"), asked for by Josh
on #11642 (12-21). So the guard now looks for the held item itself (found by its title, "read aloud"), and still
for the words "conversation mode". Un-holding the item still reds the CONTROL line, and the first test (a held
item at rank 0) still covers the held filter.

## Checks
- `node tools/whats-new-pool.js prod-check` before: "prod serves 0.8.71 but the pool records 0.8.70" (red).
- After: "the pool records prod 0.8.71; prod serves 0.8.71; the pool records Windows prod 0.8.71; Windows prod serves 0.8.71".

## Weakest premise
That Windows prod really serves 0.8.71 now: the tool read it live at 11:13, but Homer's Windows promote was
started minutes earlier; if it were rolled back, lastProdWin would be ahead of what Windows serves.

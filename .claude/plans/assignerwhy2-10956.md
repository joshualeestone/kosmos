# kosmos#10956: the Assigner's pick reason, follow-ups from the #10949 review

Each item, the call made, and why.

1. **Cap-held members are counted (WARNING): built.** `engine/assigner.js` passes `whyPicked` only the members this
   pass could still have given the task to: not given work earlier in it, and not at `MAX_PER_AGENT_PER_HOUR` in the
   hour's log. The hour-wide `MAX_PER_HOUR` is shared, so it holds everyone back alike and leaves nobody out.
   A member asked to draft earlier in the pass needs no rule: it is asked only when `pick` found nothing it may be
   given, so `whoMayGet` leaves it out of any later task too.
2. **The move sentence names one cause (NIT): not built.** The words ("which had hit its usage limit") are true while
   failover only fires for a rate-limited agent, which is the only trigger today. Recording a cause that nothing reads
   adds a field and no truth. Changing the words means three copies (the CLI, the page and the iPhone Swift), and the
   right time for that is the change that adds a second failover cause.
3. **Two flags only givePart sets (WARNING): guarded, not restructured.** Inferring a move from `onlyIfWho` would
   mislabel take-backs, which also pass it. Instead a test reads every `via: 'assigner'` object in the tracked non-test
   .js files (comments blanked, brace-balanced, an exact count per file) and requires `why` or `takeBack: true`, so a
   new Assigner caller without them fails the suite. Its stated gap: a comment straight after a quote is not blanked.
4. **The whyPicked comment (NIT): rewrapped** as a list, with the #10956 rules in it.
5. **A non-string `from` or `who`: built.** The CLI words (`engine/taskactphrase.js`) and the page (`tkActPhrase`)
   treat a non-string as no name, as the iPhone already reads it.
6. **What the count leaves out (idle under IDLE_MS): no change.** Such a member is not ready, so the Assigner could not
   have given it the task, and "could have been given it at the pick" stays true. The words stay "free".

## Tests
- `engine/assignerwhy-10956.test.js`: the capped member is not counted (with a control); non-string names in the CLI
  words and the page; the made-literal guard (with a control).
- Mutants, each caught (fail 1): no cap rule; any truthy value a name (CLI); any truthy value a name (page);
  kept-* words testing the raw field; a new bare Assigner give added to server.js.
- Related: 15 files (assigner*, taskactphrase*, tkActPhrase readers), 200 of 200 pass.

## Review
Five blind rounds, alternating Opus and Sonnet. No BLOCKER or MAJOR in any round; round 5 left two NITs, both applied.

| Round | Severity | Finding | Fixed by |
|---|---|---|---|
| 1 Opus | MINOR | the made-literal guard matched one spelling only | a reader for every via 'assigner' object, brace-balanced |
| 1 | NIT | kept-* words could read "from null" for a non-string from | they test the resolved name; test |
| 1 | NIT | whoMayGet read Date.now(), pick the step's clock | whoMayGet takes now from whyPicked |
| 1 | (checked) | asked-to-draft and hour-wide cap claims | both hold |
| 2 Sonnet | MINOR | the clock comment overstated (willMove reads its own) | comment narrowed |
| 2 | MINOR | the brace reader ignored comments | comments blanked first; limits stated |
| 2 | MINOR | the guard saw only server.js and engine/ | every tracked non-test .js; holder list pinned |
| 2 | NIT | the page copy only string-checked | run through test-support/page |
| 3 Opus | MINOR | a '/*' in a string could hide a give while ">= 3" passed | exact count per file and in all |
| 3 | NIT | why matched inside a string value | why only as a key |
| 3 | NIT | a comment right after a quote is not blanked | stated as a known gap |
| 4 Sonnet | MINOR | the cap test assumed a cap of 1 | fills the log to MAX_PER_AGENT_PER_HOUR |
| 4 | MINOR | guard messages did not say what to update | they say to check, then update |
| 4 | NIT | git ls-files threw with no hint | fails with "needs a git checkout" |
| 5 Opus | NIT | plan item 3 said server.js only | plan reworded |
| 5 | NIT | toAssign half of couldStill redundant at cap 1 | kept for a higher cap, comment says so |


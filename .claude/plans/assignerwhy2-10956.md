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
   mislabel take-backs, which also pass it. Instead a test asserts every Assigner `made` literal in server.js carries
   `why` or `takeBack: true`, so a new Assigner caller without them fails the suite.
4. **The whyPicked comment (NIT): rewrapped** as a list, with the #10956 rules in it.
5. **A non-string `from` or `who`: built.** The CLI words (`engine/taskactphrase.js`) and the page (`tkActPhrase`)
   treat a non-string as no name, as the iPhone already reads it.
6. **What the count leaves out (idle under IDLE_MS): no change.** Such a member is not ready, so the Assigner could not
   have given it the task, and "could have been given it at the pick" stays true. The words stay "free".

## Tests
- `engine/assignerwhy-10956.test.js`: the capped member is not counted (with a control); non-string names in the CLI
  words and the page; the made-literal guard (with a control).
- Mutants: dropping the cap rule fails 1; letting any truthy value be a name fails 1.
- Related: 15 files (assigner*, taskactphrase*, tkActPhrase readers), 199 of 199 pass.

## Review
(filled by the challenge loop)

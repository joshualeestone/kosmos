# futurecheck-9513: no nudge about a task whose every open check waits for a date (kosmos#9513)

**Done means:** the Prompter's nudge skips a task whose every open done-when check is dated in the future, and names it again
when the earliest date arrives.

**Decided**
- A check is words, so its date is read only where they BEGIN with one that says "not before" (a bare YYYY-MM-DD, or on /
  after / from / not before / check on ...). "by", "before", "until" are deadlines: work to do now. A date later in the words
  is a mention. Unrecognised words are open work, as before.
- A check reported met, or unmet with its part moved to another task, is not open. Reported unmet is work left.
- The person's check-in (realStalls) uses the same list, so it does not call that agent stalled.
- The Assigner still reads the task as the agent's (hasOpenWork unchanged): it is not handed other work in its place.
**Hold-until:** a task on hold is already never nudged about.
**Weakest premise:** that agents begin a dated check with its date. What would change it: a real check seen worded another way.

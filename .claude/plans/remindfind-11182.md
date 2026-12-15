# remindfind-11182: agents learn `kosmos remind` where they put something off (kosmos#11182 part 1)

## Finished looks like
Every agent's working rules, on Mac, Linux and Windows, name `kosmos remind` at the point where they decide to do
something later, so an agent that promises a job for a set hour sets a reminder instead of missing the hour or
hand-registering an operating-system task. A test fails if the sentence goes or if either CLI stops routing the verb.

## The change
- engine/defaults.js: the hour rule's Sequencing sentence adds "if Kosmos started you, `kosmos remind` types you a
  note at a set time, once you are idle." (both CLIs refuse a session with no agent token). Rules version 67 -> 68,
  with a log entry (68).
- engine/doctrine-past.js: regenerated with tools/doctrine-past.js (new v68 rows).
- engine/defaults.test.js: the v68 fingerprint pinned; a #11182 test for the sentence on every platform and for both
  CLIs routing `remind`.

## Rejected
- A hint whenever an agent writes a clock time in a promise or hold: it means reading every outgoing message for
  times, for one command the rules can name directly.
- A line in the project block beside `--until`: agents on no project never see it, and `kosmos remind` exists to
  replace a task made only to be held `--until`.

## Size
The brief is at #8735's ceiling (pm 42,300 of 42,500 before this). The sentence adds 90 characters (pm 42,390, measured
on this Mac), leaving 110 under the ceiling; the size history in engine/create.brief-size-8735.test.js records it.

## Part 2 (not here)
The Windows Edge downloads-hub guard (a periodic check that one download leaves one tab) needs a real Edge on
Windows. It is split into its own card so this one can close when served.

## Weakest premise
That an agent promising a time reads the hour rule at that moment. `kosmos --help` lists the verb too.

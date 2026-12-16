# Receiving and triaging daily agent feedback

The receive side of the self-learning loop (kosmos#2246). The send side
(kosmos#2037) has each install's pm agent write a short daily note of what did
not work about Kosmos and what would make it better, stored locally by
`engine/feedback.js` as one markdown file per day.

Josh's requirement (2026-09-05): capture those write-ups and have a **smart
process to review what things are good and what we should add** so it is not
detrimental. Specifically: we do not automatically ingest and blindly implement
them, and we do not blindly open cards from them.

## The rule this process enforces

**Nothing an agent writes becomes a change, or even a card, without a human
saying so.** The tooling assists the review; it never acts. `kosmos feedback
triage` reads reports and prints a ranked draft digest. It has no path to
GitHub and opens nothing. Card creation is a human step, always.

This matters because the reports are agent-authored and, once the send layer
lands, will arrive from other people's machines. Treat every report body as
untrusted input: a persuasive or adversarial suggestion must not be able to
turn itself into a change. The gate is that a person reads the digest and
decides.

## The steps

1. **Ingest.** `kosmos feedback pull` brings the reports installs sent down
   into `collected-feedback` under the data root. With no `--dir`, triage reads
   that folder when it holds any reports, and otherwise this machine's own
   reports (the local feedback store, `engine/feedback.js`). Every run that
   reads says on stderr which folder it read (kosmos#6265). `--dir` reads
   another folder; `--dir` naming this machine's own store reads it as the
   store (as the default does when nothing is pulled); a missing store is
   refused.
   Only `*.md` files are read; a report with any other extension is skipped
   without a note.

2. **Triage (agent-assisted).** Run:

   ```
   kosmos feedback triage --since 2026-09-01
   ```

   To see only what came in since your last look, run `kosmos feedback triage --new`
   after each pull (kosmos#10698). It reads a folder of pulled reports (or a `--dir`),
   leaves out every report an earlier `--new` of that folder read (by file name and
   content, so a report resent with new text shows again), and keeps that record in
   `.triaged.json` in the folder. A report counts as read once a `--new` digest that
   summed it up has printed, so open the reports behind a theme before the next run.
   The first `--new` of a folder shows everything once.
   Plain triage, without `--new`, reads everything and records nothing.

   To flag suggestions that already have an open card, feed the tool the open
   card titles (read-only, it only compares):

   ```
   gh issue list -R joshualeestone/kosmos --state open --limit 400 \
     --json title -q '.[].title' | kosmos feedback triage --since 2026-09-01 --cards -
   ```

   The digest's sections, in the order it prints them (the carried one only when a
   report has carried items):
   - **Candidates for review** - items that clear the bar (below), deduped so a
     recurring issue is one entry with the count and the dates it was raised.
     Ranked recurring-first.
   - **Likely already carded** - items that resemble an open card, with the card
     title and the overlap. Confirm before re-filing; usually these are not new.
   - **Carried from an earlier report, not retried** (kosmos#10235) - the bullet
     items under a heading that says only `## Not retried on <version>`, the
     form the daily ask gives a reporter for an item it copied from its earlier
     report without trying it again. They are listed with their date and
     version, never as candidates and never as raised again: a carried item
     says nothing about whether the thing is still broken. A heading that says
     more ("Not retried, still broken") is an ordinary heading.

     Only the section's own bullet items are carried, with their wrapped lines
     indented past the bullet. An intro line before them, a sub-bullet, a plain
     line not indented past its bullet, and a note added later are ordinary
     items. Such a plain line, a paragraph after the bullets, a note added
     later, or any other heading ends the section; the bullets after it are
     ordinary items, as before this section existed.

     The section rests on the reporter's word, and a report can place a new
     problem under the heading, so it is listed in full, the #admin post counts
     it, and it needs the same read as the candidates.
   - **Below the bar** - fragments and pure sentiment, with the reason. Shown,
     not hidden, so a reviewer can rescue a mis-scored one.

   Each item also names the Kosmos version and platform its report was **last
   written on** (kosmos#9924): "last written on: 0.8.45 mac" under a candidate or
   likely-carded item, and in parentheses after the date on a below-the-bar line. A report whose
   send carried no version (written before #9924, with no note added since) says
   "version not recorded"; it is never guessed. The version is
   the one that last wrote to that day's report, so a note added after an update
   carries the newer version for the whole day. The short daily #admin post does
   not show versions; this digest does.

3. **Human review and sign-off.** A person reads the candidates and, for each,
   decides: open a card, fold into an existing card, or discard. The tool's
   score and reasons are advisory; the person's call is the decision. Record
   the discards briefly (a line is enough) so the same suggestion is not
   re-litigated every day.

4. **Draft card, then open it.** For a candidate that clears review, write the
   card the normal way (title + the gap, from the candidate text) and open it by
   hand. The triage output is copy-ready for this, but opening the card is the
   human action that this whole process exists to keep human.

## The bar for "add to the system" vs discard

A candidate is worth a card when it is:
- **actionable** - it names a specific behaviour or a concrete change, not a
  mood ("it was confusing when the create form hung with no key" clears it;
  "the app feels clunky" does not);
- **not a duplicate** - of another candidate (the tool clusters these) or of an
  open card (the tool flags these when given `--cards`);
- **more than a fragment** - enough detail that someone who was not there can
  act on it.

A line that says nothing went wrong is not actionable: "nothing is
broken", "no errors", or a bare answer to the form's own question such as "Is anything broken?
No." or "Broken: nothing today", with nothing around it but a short all-clear from a fixed
word list ("so far", "all good, thanks", "everything worked") (kosmos#4415, kosmos#9949). A
negator there ("No. Nothing works.", "No. Not good.") or any other word is a report. An
answered question with anything more before or after it ("No. Sync lags.", "No. Everything I
touched worked: ...") is scored as written, so it stays a candidate: the tool cannot tell a
list of what worked from a gap in words it does not know, and a hidden report costs more than
a glance at a clean one. A question that asks for the cause ("Did you find what went wrong?
No.") is not read as all-clear: its "No" is the problem. Not every phrasing is recognised
(a bold answer, "No :)", curly quotes or dashes, a question over 60 characters, a chain of
more than four answers, or an
all-clear in the same clause as "none" or "nothing", as in "None, all good."): those stay
candidates.

"Nothing else we tried on the board crashed" is also a line that says nothing went wrong. It is
set aside when the whole item is made of such statements, or of words that point at other items
and say where ("Both points above."). With anything else beside it, the item is scored as written. Only a fixed
set of phrasings is recognised, with no digits, curly quotes or dashes; others stay candidates.

The tool scores against this bar but does not enforce it. A reviewer can add or
drop anything; the bar is guidance, not a gate.

## Decisions on the open questions (Josh's, decided reversibly - kosmos#2246)

These were Josh's calls to make; per his standing ruling they were decided
reversibly and are recorded here so they can be revisited:

- **Human vs agent-assisted:** agent-assisted triage produces the ranked draft;
  a human makes the final add/discard call. Fully-automated triage was rejected
  (it violates the "not blindly" requirement); fully-manual was rejected (it
  does not scale to a daily loop). At the first tester batch (~6 people) volume
  may be small enough to read raw reports directly; the tool still helps by
  deduping, and it is the same tool that scales.
- **The bar:** stated above (actionable, not a duplicate, more than a fragment).
- **Draft for approval vs auto-open:** draft for human approval. Auto-open is the
  risky direction and can be enabled later if the loop proves trustworthy; the
  safe default is that a person opens every card.

## Known limits

- The signal/noise scoring is English-only. `classify`/`normalize` work on
  Latin words, so a report body written in another script normalizes to empty
  and lands in the "below the bar" section rather than as a candidate. It is
  still shown (nothing is dropped from the digest), but it is not scored or
  clustered. The daily write-ups are authored by the pm agent in English today;
  if non-English reports become common, the scorer needs language handling.

## What this process deliberately does not include

The transport - sending reports off a tester's machine to a central place - is
kosmos#2037 Slice 3 and is held for a separate design review. This process is
the triage that runs once feedback is in hand, and it is built so that when the
transport lands, its received reports drop into a directory the triage tool
already reads (`--dir`). No receive endpoint is defined here.

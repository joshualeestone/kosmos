# restartline-10843: the picture note no longer asks people to restart their agents (kosmos#10843, part a)

Josh, 2026-12-11 11:16: after an update Kosmos says "... and 17 more need a restart to get: Agents can make and change
pictures", which makes people restart their agents for no good reason. Decided on the card (Splinter): that line is for
fixes only, and this note loses its mark now, for 0.8.59.

## Done means
A computer that updates from 0.8.58 to 0.8.59 shows no restart line for the picture note.

## What changes
One line in release/whats-new-pool.json: the note's `restart: "agents"`. Every build makes its release-notes.json from
the pool (tools/build-kosmos-bundle.sh), so the updated app no longer carries the mark; nothing else repeats it.

## Effect measured
With the real notesFor and lineFor, an agent running since before 0.8.57: main says the line on 0.8.58, on 0.8.59 after
0.8.58, and on 0.8.59 straight from 0.8.50; this branch says nothing in all three.
`kosmos whats-new` also stops telling an agent to restart for this note.

## Known cost (accepted on the card)
An agent running since before 0.8.57 learns to make pictures only when it next starts, and nothing says so.

## Not here (part b, for 0.8.60)
Not now that counts for good, fixes only as a rule with a test, calmer words.
Three older notes keep their mark (0.8.05's on Windows only, 0.8.06's rules note, 0.8.09's GPT-6). They can only name an agent running since before
those versions; part b decides about them.

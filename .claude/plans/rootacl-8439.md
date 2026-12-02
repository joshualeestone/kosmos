# rootacl-8439: Kosmos's data folder is made the person's own on Windows (kosmos#8439)

**Posture:** production

Renet Tilley's continuation of Homer's `homer-win-rootacl-8439` (Splinter, 12-01). The plan, its calls, what was rejected,
every review round (Homer's 3 and Renet's 5, to the cap of 8), Splinter's merge conditions and the real-board CI runs are
in `.claude/plans/homer-win-rootacl-8439.md`. The proof is `.claude/plans/rootacl-8439-pre-challenge.md`.

Added after the loop (12-01, before the PR): pre-pr on main d2d49d001b went red on the raw-write ratchet
(rawwrites-8718: engine/win32rootacl.js 0 -> 2). Both writes stay raw on purpose; the marker is now flushed with fsync,
because a 'started' lost to a power cut after the folder changed would leave the contents unfinished, unsaid.

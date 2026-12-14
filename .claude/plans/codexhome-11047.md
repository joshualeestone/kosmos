# kosmos#11047: a Codex agent's private Codex home is left behind by delete-leftover

Problem: delete-leftover (#514) trashes an agent's folder and job and clears its records, but a Codex agent's private
Codex home (codexruntime: <data>/codex-homes/<launch key>) stays for good. The supervisor makes that home with mkdir -p,
so the next Codex agent given the freed name starts with the old one's history, sessions and goals. The promote's
agent-spawn gate leaves one per run (89, 8.6 GB on the build Mac).

Decision (on the card): every agent, not the gate by prefix. The home is a stored record beside settings and picture:
named in the plan before the click, to the Trash where it can go (deleted for good only after the typed name), kept when
another agent shares the stored name, never on Windows (no such home), never a home that is a link (the supervisor
refuses one).

Plan:
- engine/delete-leftover.js: codexHomeOf; namedRecords adds { what: 'its Codex history', dir: true }; RECORD_KINDS and
  SINGULAR_RECORDS replace the two hard-coded kinds in recordsWords, moveRecords and the partial and finished words;
  a for-good delete of a folder record is recursive; trashName takes a label ("<name> Codex history") and never lands on
  an existing Trash entry.
- settingsLeftovers lists a name whose only remains are a Codex home (codexOnly), so the removed list and
  `kosmos agent delete-leftovers --list` reach the gate's old homes through the same route.
- server.js passes codexOnly; web/index.html words the row "Only its Codex history is left".
- Tests: engine/delete-leftover.test.js (plan words, Trash and for-good, the credential link, settings and picture
  together, the gate's lone home listed and cleared, exclusions, Trash name collision), server.test.js (the field), the
  browser check render-settings-leftover-7825.js (the row words).

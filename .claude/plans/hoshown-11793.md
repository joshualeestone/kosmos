# hoshown-11793: a hand-over refused for another email's key is said, not hidden

## Why

After #11786 (PR #11799), `/api/org/handovers` refuses an approval made with a kept admin key whose email is not the
signed-in account's, with its own line. On the page that line was never seen: `plusHandoversApprove` reads the list
again after the answer, the read says `{ key: false, list: [] }`, and `plusHandoversShow` hid the whole block because
it showed nothing at all without a key. The person pressed Approve and the block disappeared.

## The change

- `web/index.html` `plusHandoversShow`: the block shows while the view is a company and either a hand-over waits (with
  a key) or there is a line to say. The last approval's answer (`PLUS_HO.said`) counts with or without a key; a read's
  failure (`readErr`) still only with one, as before. The next minute's read clears `said` as before, so the block then
  goes.
- `docs/browser-checks/render-handover-approve-8710.js`: a refusal for a key of another email, where the read after it
  finds no key, stays on screen and says why; the next minute's read takes the block away. Measured: 128 pass on the
  fix; on main's page the new check fails in all four engine and width runs.

## Rejected

- Not reading the list again after a refusal: the read is what keeps the list honest after any answer.
- Showing a read's failure without a key: a computer with no key for the company is meant to see nothing of it.

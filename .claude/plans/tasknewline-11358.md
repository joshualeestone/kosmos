# tasknewline-11358: a line break in a task message is kept (kosmos#11358)

Status: plan. Splinter 12-17 03:32: mine, after selfend-11325 lands.

## Problem
`clean()` in engine/taskchat.js turns every control character into a space before a row is written, so a person's
several lines read as one run-on line. Its comment gives line integrity as the reason, but JSON.stringify already
escapes `\n` inside a string, so a row can never split. Found by Homer in the Windows review of #11328.

## Already measured
- Delivery to assignees is in the task message route (server.js) and uses the request's own text, so line breaks
  already reach that path today. Keeping them in the store does not change it.
- Readers of stored `said` rows that now see a line break:
  - engine/taskactphrase.js:156, which phrases a row; used by notices and digests. Must check where its output goes,
    especially anything typed into an agent's session, where `\n` would act as Enter.
  - server.js:28296, purpose to read.
  - engine/feedbackday.js (counts only).
  - web/index.html:83246, the activity line, and the conversation list, rendered as HTML.
  - the CLI's `task activity` (both CLIs), and the iPhone task page.
- tasks.js:3995 `onlyAck(e.text)`: must still read "thanks\n" as an ack.

## Audit so far (12-17 03:5x)
- server.js:28296 `saidOf`: the task list's last message, cut to 400 characters; the CLIs print its first 120 on one
  line (engine/tasklist.js lastSaidWords). A one-line edge: flatten in lastSaidWords.
- server.js:31654 `?words=1` (engine/taskactphrase.js phrase): `task activity` on both CLIs prints one line per event.
  Decide: flatten in phrase() for the CLIs, or indent continuation lines. The page keeps its own copy (tkActPhrase).
- engine/messages.js:2397 names taskactphrase only in a comment.
- tasks.js:3995 onlyAck reads chat.acknowledgementOnly, which runs cleanMessage (every whitespace run to one space):
  "thanks\n" stays an ack. Delivery into a session (chat.deliver) cleans the same way, from the request's own text.
- tasklist lastSaidWords runs q() = one(), whitespace to one space: already one line.
- taskactphrase phrase() for an agent (`?words=1`, what both CLIs print for `task activity`) quotes the text with
  quoted(), which flattens whitespace: already one line. DECIDED: keep the CLI one line per event; a CLI reader sees
  "first second", and the page and phone show the lines.
- feedbackday reads its own notes file, never 'said' rows; receipt.js reads tool output. Neither is affected.
- iPhone TaskPageView activityRow: Text with no lineLimit and fixedSize vertical, so \n already draws as a line break.
  No change.
- Web tkActRowsHtml: the phrase is esc()'d and put in .tkact-what; adding white-space: pre-line draws the break.

## Built (12-17 04:2x)
- engine/taskchat.js clean(v, lines): keep \n (\r\n, \r to \n) only for a 'said' row's text; tab and every other
  control character still a space. Two comments that said "single-line" corrected (taskchat.js, tasks.js).
- web/index.html: .tkact .tkact-what gets white-space: pre-line.
- server.task-message-lines-11358.test.js (5 tests): round trip through the route; the row stays one physical line;
  other fields and other kinds stay one line; each one-line edge flattens; the CSS rule.
- docs/browser-checks/render-taskmsgfile-11297.js G6: a two-line message draws two lines tall, the one-line control one.
- Mutations, each red then restored: store flattens again (3 red), every field keeps lines (1), no CR to LF (2), no
  pre-line (1 unit, and G6 red in both themes in the browser check).

## Plan
1. In `clean()`, keep `\n`; flatten `\r` (so CRLF becomes LF) and every other control character as now. Tab: flatten,
   as now (a tab in a chat line renders unevenly and nobody asked for it).
   - Weakest premise: `clean()` runs on EVERY field of every row kind, not only `said` text. A line break kept in a
     title or a reason could reach a one-line surface. Decide: keep `\n` only for the `text` field of `said` rows, and
     flatten as now everywhere else. That is the smallest change that fixes the card.
2. Every reader that passes stored text on to a one-line surface (a session, a notification title, a log line)
   flattens it there, at its own edge. Audit each reader above and list the result here.
3. Displays render the line break: web conversation (white-space: pre-line on the message text, escaped as now) and
   the iPhone page (Text already wraps `\n`). `task activity` on both CLIs stays one line per event (decided, see
   the audit; review 1 W1): a printed continuation line could pass for a line of Kosmos's own.
4. Tests: a two-line message through both CLIs is read back with its line break; another row kind's field is still
   flattened; `\r\n` becomes `\n`; onlyAck still sees "thanks\n"; the web renders a `<br>`-equivalent line; each
   one-line edge flattens.

## Not here
Line breaks in task titles, details, notes or reasons. Those stay single-line.

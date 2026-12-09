# fwdunanswered-10626: forwarded lines are not unanswered messages from the person

From the 2026-12-09 feedback (Windows, 0.8.55): after a reboot the session-start note told an agent that hundreds of
direct messages from its person were unanswered; nearly all were outside chats a listener forwarded, already answered
where they came from.

## Finished when
A line sent automatically for the person (`automatic: true` on the thread row: POST /api/agent/<name>/thread with
automatic: true, kosmos#8864) is left out of every unanswered count: the restart greeting (kosmos#9239), the resume
answer (#9602) and `kosmos inbox --unanswered` (#7155). The day summary already leaves it out (feedbackday.js, #8864).

## The call
One line in `unansweredOf`, the single rule all three counts share: `m.automatic !== true`. The mark already exists,
is exactly `true` or refused at the route, and already labels the line in the pane as not typed by the person.

## Rejected
- Guessing which unmarked lines are forwarded (many lines, no answers here, a declared reply channel). It would hide a
  person who really was ignored. Same reason as #10225's plan.
- A new `forwarded` field beside `automatic`. Two marks for "not typed by the person" would split every reader of it
  (day summary, first-reply nudge, Muse stop notes, pane bracket); the existing one already means this.
- A CLI verb to send a marked line. Not built here: nobody knows how the reporting install's listener sends (#10225's
  plan says the same). The card comment names the route and the mark so a listener can set it.

## Weakest premise
That the reporting listener marks its lines, or can. If it posts unmarked, this changes nothing for that install; the
count is then honest about what Kosmos can see, and the fix is on the listener's side (or a verb, once its route is known).

## What would change my mind
Learning how such listeners send. If they share one route (a CLI verb, a plugin), marking there is the real fix.

## Tests
server.fwdunanswered-10626.test.js: inbox --unanswered leaves marked lines out and keeps a typed one and a loosely
marked one (automatic: 'yes'); control: the plain read keeps them; the greeting and resume answer use the same rule.

## Review round 1 decisions
- The restart greeting (#9239) and the resume answer (#9602) are now shown behaviourally: each suite adds one marked line
  and its count stays 2. The source-text check is gone.
- The loose-mark arm was the store's rule, not the count's (chat.appendMessage keeps automatic only when exactly true);
  it is labelled so, and the route's refusal of a loose mark is tested directly.
- Not in this card, noted on it: the page's "owes a reply" state (chat.dmOwes) still counts a marked line, and the
  digest's "did not reach you" count includes undelivered marked lines (a different question).

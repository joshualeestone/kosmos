# wakehello-10835: the wake "hello" reads as Kosmos's line, not the person's message (kosmos#10835)

Addresses #10835.

## Finished looks like
- After Start this agent (or a restart that wakes the agent), the direct message shows "Kosmos said hello to wake <name>." in Kosmos's quiet band, with no avatar and no bubble on the person's side.
- A hello that did not reach the agent says so ("Kosmos tried to say hello to wake <name>, but it did not reach them."), and an unconfirmed one says it may not have.
- The person's own typed "hello", any other automatic line, an automatic line with a file, and the agent's own "hello" are drawn exactly as before.

## Design
- `dmRow` recognises the wake row by what it is: no `from`, `automatic: true`, text exactly `hello`, no attachment. Every wake sender (this page's `sendWakeHello` and `postWakeHello`, and the iPhone's AgentInfoLogic) posts exactly that, so rows already stored are drawn right too.
- It returns the existing `msg-valve dm-kosmos` band (the one Kosmos's account line and the moved-out draft use), with the agent's display name escaped.
- The check is inline in `dmRow`, not a helper, because several tests lift `dmRow` on its own.

## Rejected
- A new `wake: true` mark on the request: the iPhone sends the wake too, and its logic test pins the page's exact request text, so a new field means an iOS change (needs Liu Kang's go-ahead), and old rows would still be drawn as the person's.
- Not storing the hello in the thread at all: the delivery record is what lets the line say whether the agent was reached.

## Known limits
- A script on this computer that forwards the person's outside chats also posts `automatic: true` (#8864). A forwarded line that is exactly "hello" would be drawn as the wake.
- The iPhone and Android apps draw their own conversation; this changes the web page (and the Mac app, which shows it). The phones are a follow-up.
- A failed wake shows no Try again: the ordinary row's retry would resend a typed "hello" as the person's own message, which is the bug this fixes. Starting the agent again sends a fresh wake.
- Decided (review round 2): the forwarded-"hello" case stays a known limit rather than adding a mark. No stored field tells the wake from a script's automatic "hello" (server.js keeps only `automatic`), a new request field would change the iPhone's pinned request (needs Liu Kang's go-ahead), and rows already stored would still need recognising by shape. What would change this: a script on this computer that routinely forwards a bare "hello", or a go-ahead for an iPhone-side mark, which is the follow-up to raise.

- A reply that quotes the wake (the agent answering it, or the person replying to it) names Kosmos, not the person (`dmReplyWho`, same shape test).
- The wake line has no time, like Kosmos's other quiet lines in the conversation.

## Tests
- `web.wakehello-10835.test.js`: the wake row in each delivery state, escaped name, no em dash; controls that differ from the wake in one field each (typed, other words, a file, the agent's own hello) still go on to be drawn as messages. Negative control: disabling the branch turns both tests red.

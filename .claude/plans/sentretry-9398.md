# sentretry-9398: a first line that comes back into a never-turned agent's box is pressed again (kosmos#9398 slice 2)

## Finished looks like
When a first message to a just-started Claude agent reads as sent (its box emptied after the Enter) and then comes back
into the box unsent, the board presses Enter on it within about 90 s, or the next message does, and one board-log line
says what was found. Nothing is ever retyped, and nothing but that exact line is pressed.

## Measured (card comment, 0.8.36 on Mortals, 11-29 15:52 CST)
Agent verify2129-claude-1795989142-449: started 21:52:31Z; first message 21:52:41Z placed with confirm "sent";
21:53:46Z the release check's second send held: "its input box holds text not yet sent"; no turn ever reported.
Slice 1's unread-box line correctly did not fire. Unknown: whether the text that came back was our line.

## Change (engine/chat.js)
- settle(): after a sent verdict for an agent that has never taken a turn (selfreport.turnTakenOf false), the line is
  kept in the light memory (kosmos#6436's, in this process only, never on disk) marked sentWatch, with looks at
  20 s, 45 s and 90 s (SENT_WATCH_MS) and a life of 100 s.
- pressRememberedNow(): a watched line is forgotten once the agent has taken a turn (or its record cannot say); an
  empty box keeps it (the loss is the line coming back); it is pressed only when the box shows exactly that whole line,
  through every gate a retry passes; a box with other text is never pressed.
- One board-log line per look that found the line or other text: the agent's name and the line's time, no box text.
- The next delivery to that agent already presses a remembered line it finds in the box first (#6256), so a second
  message recovers it too.

## Tests (engine/chat.sentwatch-9398.test.js, 5)
The line coming back is pressed (and the log line has no box text); a turn ends the watch; other text is never
pressed; an agent that has taken a turn is not watched (control); the next message presses it first. Mutations: no
watch (4 red), an empty box forgetting it (1 red), no turn check (1 red). All chat tests and the tree guards: 580, 0 fail.

## Rejected
- Retyping the message: doubles it if it did go.
- Watching every sent line: only a never-turned agent showed the loss, and a busy agent's box holds a person's words.

## Weakest premise
That the text which came back was our line. If it was not, this presses nothing and its log line says "other text",
which is the next thing to know.

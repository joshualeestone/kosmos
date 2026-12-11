# roomask-10782: the person's room post while an agent has a question open

## What was wrong
The person posts in a project room with @name while that agent's screen waits for an answer. Nothing may be typed into an open question, so the post was refused for that agent, kept nowhere, and the room said nothing. Measured on 0.8.56: 20 minutes after the question was closed the agent had still not been told.

## Done looks like
- The post is kept and the room says under it that it waits.
- The agent is told once, as soon as it can be typed to, in the words a person's post gets today: a request from the person, not a colleague's note. Several posts are one line, oldest first.
- It holds across a board restart and an agent restart, and for a permission prompt as for a question.
- Untold after a day, the room says it did not reach the agent.

## How
- `engine/personhold.js`: one small file per agent, beside roomhold's, because a colleague's held post waits for turn ends and quiet rooms and goes stale, and a request from the person must not.
- Kept when the typing gate reports an open menu or a window scrolled back, or when an earlier post of the person's is still kept (so the order holds).
- Told at the agent's turn end, right after a post, and at the board's minute.
- Its age is read and not written, so a post to an agent nothing looks at any more does not wait for good.

## Decided, and what would change it
- A room read by the agent counts as told, but not for a post with files: the read does not name them.
- The iPhone says it once under its box, not under the post. A change there needs an app build.
- Up to a minute's delay when another line is on its way to that agent at that moment.
- If the board dies between typing the line and writing it down, the agent is told again. Told twice is better than not at all.
- Weakest premise: that the agent acts on a line that names the post and how to read it, without the words in it. In every live run it read each post and answered it.

## Needs #10777
In a window of 44 columns or fewer Kosmos on main does not see the question at all, types the post into it and so answers it. #10777 reads it. Both belong in the same release.

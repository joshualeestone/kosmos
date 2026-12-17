# cloudline-10085: the Kosmos+ box on Kosmos Cloud leaves out its end-to-end lines (kosmos#10085)

Kept from closed PR #11359 by Splinter's decision of 2026-12-17: less text, nothing added in its place.

- On a Cloud machine the "Private by design" box under Kosmos+ no longer shows "Connections are end-to-end encrypted"
  or the exception about projects shared before the update. They describe a person's own computer.
- The rest of that sentence, "every new device requires approval", is still true there, so it stays, with a capital
  letter because it now starts the sentence. No new words.
- Everywhere else the box reads exactly as before.
- Left alone: "Your work stays on this computer" in the same box. Changing it on Cloud would be new wording, and
  Josh asked for no additions.

Check: `web.cloudwords-4903.test.js` reads the box as each kind of machine shows it, with the own-computer text as the control.

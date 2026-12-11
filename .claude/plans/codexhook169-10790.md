# kosmos#10790: the hook question of the Codex that Kosmos installs is seen again

Codex 0.169.0 draws the four screens of its hook question with other words than 0.149.1, on which #4589 and #4607 were
built. So the board did not see them, and a message was typed into them.

- `engine/status.js`: each footer pattern holds both wordings; the list's scroll arrows and row mark, the one-hook page's
  row, the narrow window's "Active/Installed" column, and the short "Trusting hooks..." form of the menu are read.
- The list shows eight of its rows. When the rows in view do not add up to Codex's own count, the page is given the count
  and no event names, so a part is never shown as the whole.
- `engine/chat.js`: on the new menu the Trust number only marks its row; Enter confirms. Enter is pressed only when a fresh
  read shows the same question with that row marked. Every other step is as before.
- Every other page of Codex's hook browser (one hook's page after a first Trust, the plain list, a list whose footer is cut)
  refuses a message too, and the card says which page is open. No button is drawn for them: Escape in the terminal closes
  them. This also closes the gap #4607 left for the plain list.
- A test ties each provider Kosmos pins to the version its screens were last looked at on, and names the recorded files.
  For Grok it only holds the version: no screen of its is recorded here, and the test says so.

- Where hooks still wait on such a page, the person is told to choose there and what Escape on the list means, not to press
  Escape until it closes: that would go on without them.
- While the question, the list or a page is open, a person's room post is kept and told once when it has closed, and automatic
  lines are held (the keeping of kosmos#10782). A colleague's post held there is told by the minute's look once it has closed,
  since no turn end follows a question at startup (the look kosmos#9735 added for paused swarms). A swarm that is switched off with such a question open keeps the
  post too, until it is on again, as at Claude's menus. Found by a colleague's run on the real program; before, the post was lost.
- When Codex says it could not write the trust down, the person is told so and can still continue without the hooks.

Not changed: the web page, the 0.149.1 readings. The server only names an open hook page where it said no question was found.
An open hook page counts as waiting for the person, so it can send the usual notice, also when somebody opened it on purpose:
decided, because the agent takes no message until it is closed.

## Proof
- 14 real captures of 0.169.0 at 44, 80 and 110 columns, made in a sealed folder with no account.
- The changed code driven against a live 0.169.0 at 80 columns: a message is refused on the menu, the list and one hook's
  page with no key pressed; trust and skip from the menu and from the list, and the way back from one hook's page, end as
  they should; Codex's own file shows hooks trusted only after Trust.
- Read over every screen Codex records in its own source (0.149.1, 0.169.0, 0.177.1; 3,835 screens): all of the hook
  question's screens and the hook browser's other pages are seen, and nothing else is.

## Left, stated
- In a narrow window the buttons press nothing (they say so): the menu's options wrap under about 60 columns, and the list
  has another layout under about 76. Messages are still refused there. Kosmos opens windows at 80.
- Codex writes its footers from the person's own key settings, so with other keys for "accept" or "cancel" these screens are
  not recognised, as before this change.
- A question with a free answer, and the usage-limit banner, are separate work.

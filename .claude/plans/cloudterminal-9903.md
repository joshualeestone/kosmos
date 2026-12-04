# cloudterminal-9903: no terminal step on a Kosmos Cloud board (kosmos#9903)

Seen on a real Cloud box (cloud-e194fd42, 0.8.45, #9899 real-box column): Settings > Computer > Opening Kosmos and the
update-abort note told a Cloud owner to run `kosmos restart` in a terminal over SSH. They have no terminal.

## Change
- `linuxCopyTable().settingsOpenKosmos`: on a Cloud machine, "starts again by itself" (the board unit is
  Restart=on-failure) and where to look (login.kosmosplus.com). Plain Linux keeps its words.
- `paintUpdateAbort`: a Cloud branch before the Linux one. No restart reaches the machine from the board (a remote view
  offers none) or from the account page, so the words end in "Nothing for you to do": the nightly update
  (engine/cloudnightly.js) tries again each night, 08:00 to 10:00 UTC (engine/linuxboard.js timer), said in the
  viewer's own clock, while Update Kosmos automatically is on.
- New hermetic check `docs/browser-checks/render-cloud-restart-9903.js`: cloud, plain Linux and Mac arms.

## Controls
- Plain Linux and Mac keep their present words (asserted in the check).
- The check against main's page fails all 12 cloud rows and passes the 6 controls.

## Weakest premise
The nightly retry clears a stuck update with no person: a held port that only a reboot clears would keep failing every
night, and the words would keep promising a retry. Nothing on a Cloud board can do better today without a new button,
which Splinter ruled out of this card.

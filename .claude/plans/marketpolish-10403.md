# marketpolish-10403: design review of the marketplace (kosmos#10403), stacked on marketscreen-10403

Source: Mona Lisa's design review of slice B (12-07 16:55), five items, none blocking.

1. **From scratch shows ready-made teams.** Josh (12-07 14:23) keeps the list on the Team step, so it is not removed.
   Reached from the marketplace's Start from scratch, the step is titled "Start from scratch", leads with the org
   chart ("Upload an org chart of your own people") and lists the teams second ("Or pick a team from a list"; without
   the "Or", and without a divider above it, while the org chart is hidden because roles are loading or failed).
   Reached any other way, the step is as before. The nodes are moved, not reordered with CSS, so focus and screen
   reader order match the screen; every entry to the Team step goes through cstep('team'), which lays it out again.
2. **Tagline said twice.** The team's own description replaces its tile line on the detail page (the line is hidden,
   and shown again for the next team); "Who is on it" uses the marketplace's section-label style.
3. **Question count.** "After you add it, N questions set the team up for how you work." ("1 question sets" for one.)
4. **Button sizes.** "Add this team" drops `big`, the same size as "Create this team".
5. **Desktop columns.** No change: the sample groups held one or two teams each, so a row looked part-empty; a real
   catalogue (77 teams in 12 groups) fills more of each row. (Not measured on this branch; the shots show it.)

**Rejected:** removing the list from the from-scratch step (Josh kept it); a CSS `order` swap (focus order would not
follow); a narrower single column on desktop (item 5).

**Weakest premise:** that "Start from scratch" with the list second reads as intended to a first-time person. Mona
reviews the new shots; if it still reads as a second marketplace, the list can collapse behind a link.

## Open for Mona (design call, round 5)

From scratch with teams loaded, the gold button is still "Create this team" in the second block; the org chart button
on top is the plain one (loadSeededTeams drops its gold whenever teams exist). Kept as is: two gold buttons on one
step would be worse, and which action leads is hers to call. Asked with the new shots. Also for the shots: the gap
under "Who is on it" (the label's margin plus the list's).

**Deferred (round 6), with reason:** from scratch on a first open, the org chart can appear above the list once the
roles answer, moving the list down. The roles start loading when New Agent opens (openCreate), and the person then
picks Team and browses the marketplace before choosing from scratch, so the shift needs a click faster than a local
roles request. Reserving the chart's space would show an empty gap in the failed and loading states instead.

## Kosmos+ (#10414, Mona 03:41 on #10403; stacked on #10457 and #10458, both merged)

**The call.** A team that comes with Kosmos+ says so on its tile ("Comes with Kosmos+", from the list's `plus: true`,
so no detail read is needed). Its detail carries `plus { required, have, reason, because }`. Without Kosmos+
(`have === false`) the team's page says why (the server's `because`, escaped), with or without a workflow box the
board can read, and Add calls `plusLead()` (Settings, at its Kosmos+ section) before any setup question, so nobody
answers questions that the specs route then refuses at Go. A page without `plusLead` shows the reason in the status line
above Add (role=status, so it is announced on the press, though the team's page already shows it) and starts nothing.

**Rejected.** Disabling Add without Kosmos+: it hides the way to get it. Gating Create from scratch's
team-seeded-go here: Mona owns that gate inside guidedSetupOpen (m12108), noted on #10414. Showing the lock only after
the detail read: the tile tag costs nothing, since the list already says which teams the lock covers.

**Weakest premise.** That `have === false` is the only answer to act on. A `plus` that is missing, malformed or
`have: true` falls through to setup, and the server's 403 at Go stays the lock; the page only spares the questions.

**Left open.** The "After you add it, N questions..." line still shows beside the Kosmos+ reason (copy, Mona's
call). Add stays disabled on a page with plusLead but no setup function (no such page ships).


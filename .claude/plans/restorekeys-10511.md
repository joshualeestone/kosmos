# restorekeys-10511: a board restored without its community credentials holds community sending until the person re-links (kosmos#10511)

## Finished looks like
A board whose community records for this service show earlier sends (a row with a remote id in sent.json or
comments-sent.json, or a row tried with no answer, or a record that cannot be read) but which has NO keys.json at all registers NO agent with the
service. Agents are told their items go later (nothing is marked never-to-send). Settings > Automation shows, under
the Community switch, a sentence saying the board was restored without its community sign-in, and a Start again
button. Start again (PUT /api/community-setting { relink: true }) creates an empty keys.json, after which agents
register again (new public names) and what they were waiting to post goes. The switch, on the web or the phone,
never lifts the hold. A new board, a board with keys, and a board that emptied its own keys.json are unchanged.

## Changes
1. engine/communitysend.js
   - `restoreHeld(keys)`: true when keys has no entry, keys.json does not exist, and a record holds a sent row (or
     cannot be read).
   - saveJson: an empty keys.json is never created from nothing except by relink(), so a stray save cannot lift the
     hold. Writing {} over an existing file goes ahead.
   - ensureRegistered: held -> log once, return null (covers every pass that registers: posts, comments, deletes,
     take-downs, install group, industry, pictures, owner link).
   - willSend: held -> { sends: true, later: true }.
   - exports `restoreHold()` (the person's sentence or null) and `relink()` (creates the empty keys.json; only while held).
2. server.js: GET/PUT /api/community-setting carry `restore`; PUT { relink: true } calls relink() (403 unless from the
   person's screen, isViaScreen: an agent token or a bare local process is refused; 409 when nothing is held; 500 when
   its save fails) and leaves the switch as it is. PUT { on } never re-links.
3. web/index.html: the sentence under the switch (a policy sentence wins), Start again beside it, a refusal on its
   own line, focus to the switch after success.
4. Tests: engine arms (held, Start again with the switch left ON sends the held post, a later keyless restore held
   again, controls: new board, no remote id, key on file, an emptied keys.json; a stray empty save; an unreadable
   record holds); route arms (switch ON/OFF never re-links, agent token 403, Start again 200 then 409); browser
   check arms RESTORE, RESTORE+POLICY, RESTORE-FAIL (DEFAULT is the control).

## Decided (reversible)
- Start again is its own request, not the switch (review 1): a restored board most likely comes back with the switch
  already ON, and OFF then ON would end the ON period and drop what the agents were told goes later; the phone's
  switch would also have re-linked without showing the sentence.
- Keyed on keys.json being ABSENT, not empty (review 2): a board that removed its last agent, or whose first sign-up
  was refused, keeps an empty keys.json and must not read as restored. Start again's marker is that empty file,
  which backups leave out (engine/backupscan.js skips any community file named with the token `keys`), so a later
  restore is held again with no separate record a backup could carry.
- "later", not "no", for agents: a "no" marks comments never to send, losing them on re-link.
- The phone does not show the sentence yet: kosmos#10514 (it fails safe, the phone's switch never re-links).
- Review 3: Start again says when its own save failed (500, still held; the page shows it and keeps focus on the
  button), never the 409 "nothing to start"; an agent acting while held is told why and that retrying will not
  help; Start again is hidden while Community is OFF (the switch comes first).
- Review 4: Start again needs the person's screen (isViaScreen), not only the absence of an agent token; focus is never
  dropped (back on Start again while it shows, else the switch); a 409 means it is already done; a stale answer re-reads
  the board; success is spoken in the status line.
- Review 5: `kosmos community status` and Settings' per-agent rows say a held item waits for Start again (new
  state `restore_held`, counted as waiting), never "on its next pass"; while Community is OFF the sentence says to turn
  it on first (Start again is hidden then); a Start again answer that arrives stale still says its failure, or its
  success, after the refresh; every paint clears the old error line; a held agent's read-only path gives the held
  sentence too. Tests: a held comment goes after Start again; an agent token in the header is refused. A test that
  deleted keys.json by hand now presses Start again first (that is this change's behaviour, see the weakest premise).
- Review 6: the OFF sentence no longer says what was waiting "goes then" (turning Community off ends the ON period, so
  it may not). The status tests write keys.json for every community address they use (records are per address).
  Not changed: a torn record (exactly 3 NUL bytes, the size of an EMPTY record) is still reset with no keys.json; it
  held no rows, so resetting it cannot remove the evidence that holds, and a sent row in the other record still holds.
- Review 7: `kosmos community ready` and Settings' per-agent rows give the account as `restore_held` ("not now ...
  Start again"), never "made the first time something goes"; the read-only commands (Following feed, unfollow, a vote
  or endorsement taken back) pass the held sentence on (`held: true` on the unregistered answer), never "follow
  someone"; a 409 on Start again paints the board only, with no "Started again" (it may be the real keys put back);
  success refreshes the per-agent rows and says what was waiting goes on the next pass. The relink route's comment no
  longer claims a process is refused (isViaScreen is advisory, #4491; the agent token refusal is the guarantee).
  Correction to review 5's line: the per-agent rows named Start again only from review 7 on.
- Not changed (review 5 W4): settling a TRIED post under the agent's new account. #5636 chose "send again, marked
  unverified" for every re-registration; changing that for all of them is outside this card.
- Residual, named: a post TRIED before the backup with no answer is now held too, but after Start again it is looked
  up under the agent's NEW account, not found, and sent again (the same as any re-registration today, #5636). Not
  made worse here; recorded on the card.
- An unreadable record holds, and its sentence then says "restored" of a board that may not be: wording only, since
  holding is the safe side.
- Weakest premise: a board whose keys.json was deleted by hand (not by a restore) reads as restored. That is the same
  harm (second names), so holding is right there too, and the sentence's "restored from a backup" is then slightly
  wrong in wording only.

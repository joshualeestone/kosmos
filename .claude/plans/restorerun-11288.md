# kosmos#11288 slice 6 (app): a company's restore arrives on the computer that gave the code

Status: built (12-16), see "As built" at the end. Off until KOSMOS_ORG_RESTORE=1 and the relay half is live.

## Done when
A company's restore that an admin released comes back as its own new Kosmos on the computer whose code was used. Agents in
it are stopped until the person starts them. The person presses one button, and sees what came back and what did not.

## What already exists and is reused unchanged
- `restorekey.js` (slice 2): this computer's private key, kept only here.
- `restorerun.js`: `runRestore` already checks a company's backup against the signed device-key history. It takes the
  member's key ALREADY OPENED, so opening it (`backupkeys.unwrapMemberKey`, with this computer's private key) is the new
  module's work, and so is wiping it afterwards, as `personalrestore.js` does.
- `restorefetch.js`: the batches of download links. Its header already expects the destination's own grant.
- `restoreworld.js`, `restoresink.js`: the new Kosmos and the private folder the files land in.
- `personalrestorejob.js` and its child: one restore at a time on this computer, off the board's event loop, with progress,
  stop, and what a board restart does to one that was running.
- The review screen for restored agents, and #11281 and #11282, which fix how that Kosmos opens.

## What has to be written
1. **`engine/companyrestore.js`**, shaped like `personalrestore.js`:
   - `waiting()`: calls `restore/mine` with this computer's public key. Answers none, waiting, released or ended.
   - `restoreFiles(id)`: `restore/keys`, then `restore/manifests`, then the run, with `restore/read` as the grant, then
     `restore/done` only after the files are in their Kosmos.
   - It NEVER sets `trust: 'member-proof'`. That is for a personal backup. A company's snapshot is checked against the
     device-key history escrowd signed, and the code path that skips that must not be reachable from here. A test holds it.
2. **The job slot is shared with the personal restore**, not copied. Two restores writing at once is the fault the slot
   exists to stop, whichever kind they are. `personalrestorejob.start` takes a kind.
3. **`GET` and `POST /api/org/restore`**, in the same way as `/api/org/restorekey` (see "As built" for a session through Kosmos+).
4. **The panel under the code** (Settings, Kosmos+, where slice 2 put it):
   - waiting: "Your company is restoring a backup to this computer. It is waiting for the admins and for the wait to pass."
   - released: "It is ready. It comes back as a separate Kosmos, and nothing here changes." with one button, **Restore**.
   - running, done, stopped, failed: the personal restore's own words and layout.

## Decided
- **The person presses Restore.** It does not start by itself when the release lands. It can be gigabytes, it can need a
  disk check, and a computer that starts filling itself while somebody works is a fault report.
- **The newest backup is chosen, with the older ones behind one line.** Somebody getting work back wants the last one. The
  admins approved which backups may be read at all; picking among them is the person's.
- **`restore/done` is sent after the files are moved, never before.** It deletes the kept keys, so a crash in between must
  leave them there. Sent late, or lost, the seven days end it.
- **A restore that stops part way starts again from the beginning** in this slice, as the personal one does.

## Rejected
- Restoring into the Kosmos that is open: it would mix two people's agents, and cannot be undone.
- A second job runner for company restores: two slots is no slot.

## Weakest premise
That "released" on the server and "ready" on this computer are the same moment. The panel reads `restore/mine` when Settings
is opened, not on a timer, so somebody who leaves it open sees "waiting" until they come back. If that confuses people, it
polls while it is on screen.

Checked and not a problem: a snapshot naming files under two keys (kosmos#7156). Since 0.7.69 a backup made after a key
change stores its files again under the new key. `restorefetch` refuses an older one by name, and its header still calls
that card open; correct the comment when touching the file.

## Tests
- The run end to end against the real engine files and a stand-in for the four routes, from a real sealed snapshot.
- `done` is not sent when the move fails, and is sent once when it works.
- A personal restore running refuses a company one, and the other way round.
- `trust` is never set; a snapshot signed by a key outside the history's window is refused.
- Each state of the panel, light and dark, phone and computer; through Kosmos+, the second step for every action and no file names.

## Not here
The walk (slice 7). On production, not a hosted runner: a board trusts only production escrowd's keys (kosmos#11288, 12-17).

## As built (12-16)
- `engine/companyrestore.js` asks where the restore is (`look`), lists its backups, restores one and reports it done.
  `engine/releasereply.js` checks the key service's signature on the answer before any key in it is used.
- `personalrestore.js` and its job and child take a kind, so both restores share one slot, one child and one set of words.
  Only the company's own routes are signed for a company run, and only the personal ones for a personal run.
- `engine/companyrestoreboard.js` keeps what Kosmos+ last said and asks again every hour, so a code is confirmed with
  nobody looking. **This replaces the plan's weakest premise:** the panel also asks once a minute while it is on screen,
  and every 5 seconds while a restore runs.
- `GET` and `POST /api/org/restore`: the screen only. Reached through Kosmos+ it works as the code itself does (slice 2),
  with the second step again for every action, and a finished restore's file names are left out, as a personal one's are.
  The plan said "this computer only"; the code it belongs to is already reachable that way, so refusing only this half
  would leave somebody looking at a code they cannot use.
- While a restore runs, its code cannot be removed. A finished restore removes its own code. When files failed the code is
  kept, so the same restore can be tried again until its seven days end.
- Restore on the panel starts the newest backup. If the newest cannot be opened nothing starts: the list is shown with the
  reason, because an older one is the person's to pick.
- All of it is off without `KOSMOS_ORG_RESTORE=1`.

## Needs, before it can be switched on
A connector that signs the restore routes (the relay's slice 4), then the walk (slice 7). An older connector refuses the
first question, and the screen says to update Kosmos.

## Review round 1 (blind, opus): one blocker, five warnings, five nits. All fixed
- **A restore that arrived whole is not offered again.** The board drops the release the moment its run ends finished.
- A result goes when another code is made, so it never sits over the next person's restore.
- When Kosmos+ does not answer, what it said last stands. "Has not confirmed this code" is said only of a code it never confirmed.
- The personal panel keeps its "already running" refusal while a company restore holds the one slot (`otherRunning`).
- The panel says that one backup comes back and then the code is used up, and asks once before an older one.
- Stop says "Stopping the restore" and keeps the keyboard.
- An answer about a code that is gone is dropped. Waiting has its sentence: this computer is ready, keep Kosmos running.
- Stopped while only telling Kosmos+ was left: the files had arrived, so that is what is said.
- A newest backup whose problem shows only when it is opened does start a run, which then ends with the reason.

## Review round 2 (blind, sonnet): no blocker, one warning, six nits
- Fixed: a refusal goes when what it was about has. While a personal restore holds the slot the panel says it has to wait, and
  offers no Restore.
- Fixed: no new code can be made while the last one's restore is still telling Kosmos+, so its result cannot land on the new code.
  A list asked for an earlier code is ended with that code.
- Fixed: once the files are here the panel says so and offers no Stop, which could only have led to a second copy.
- Kept on purpose: a session through Kosmos+ sees whose work it is (the member's email) without a second step. It is the same
  person's own screen, and the restore's name carries it too. File names stay out.
- Not so: the status line does not repeat itself every minute. It names a fixed start time and is written only when it changes.
- Left: a board that stops between the files' arrival and telling Kosmos+ offers the restore again, so a second copy is possible.

## After the rebase onto main (12-17)
- The full run was red in web.restorekey-11288.test.js, slice 2's page test: it lifts the block this slice draws its panel in, and did
  not have `pbfLastWords`. The test now lifts it, keeps this panel's requests apart from its own, and holds that they are asked
  once a minute. No line of the product changed.

## Review round 3 (blind, sonnet, the commits after round 2): no blocker, one warning, three nits
- Answered: "two to three hours" in the sentence for `restore_code_waits`. The relay's slice 4 takes a new code once the last one has
  been quiet for two hours (`restoregrant.rs`), and this board asks every hour.
- Fixed: the once-a-minute assertion now answers the first request, so only the minute holds the second back.
- Fixed: only a read of `/api/org/restore` is kept apart in that test; a post would show among the block's own requests.

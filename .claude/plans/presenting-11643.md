# presenting-11643: Presenting, one switch that hides emails, keys and money on the board

Card: kosmos#11643 (Josh 12-21 13:46, filed by Splinter). Board only (web/index.html); the phone apps are a later slice.

## Decided

**One display layer, not per-screen work, but two mechanisms inside it.** The sweep found no single place text is written
(about 2350 textContent, 403 innerHTML and 886 esc() writes) and no shared email or money formatter, so masking at the
writers would be per-screen. One layer at the page instead:

1. **Pattern mask on what is shown.** A MutationObserver on the body masks, in text nodes and in the title, aria-label,
   aria-description and alt attributes:
   - email addresses: `name@domain.tld` becomes `n***@***`;
   - dollar figures: `$12.40`, `$1,200`, `$0.0041`, `$.50` become `$**`.
   Names and domains in any script are matched (`jürgen@example.com` becomes `j***@***`, review round 5).
   The original is kept beside the node (a Map) and put back when Presenting goes off; a node that leaves the page
   gets its original back at once and is forgotten, so a node the board keeps and re-attaches comes back real and is
   masked again (review round 2). The patterns are bounded to email's own limits, so a long text cannot make them slow.
   Placeholders are masked too. Editable places (input, textarea, contenteditable) are never rewritten, so typing is never
   touched. A bare `@domain.tld` (an address split across elements) is masked to `@***`, so the domain never shows.
2. **One selector list for secrets a pattern cannot know.** Codes and keys have no fixed shape (KOS-..., hex, six digits,
   a key tail), so known places are named once, in one CSS rule under `body.presenting`, and shown blurred:
   - sign-in: `#plus-si-code-to`, `#plus-si-secret`, `#plus-si-keychanged-key`, `#plus-si-company-code`;
   - company: `#plus-org-adminkey-code`, `#plus-org-adminkey-entry`, `#plus-org-code`;
   - backup: `#pb-code-text`, `#pb-restore-code`;
   - device allow and device sign-in: `.askcodebig`, `.askcodein`, `.devcode`, `.oa-devcode`;
   - invites and links: `#fedinv-code`, `#pjs-own-code`, `#pj-invite-code`, `#fedinv-email`, the one-time webhook
     links `#pjs-hook-url`, `#pjs-hook-public` (review round 1);
   - any email field (`input[type="email"]`, review round 4);
   - the owner-seal compare code `.ownseal-code` and the waiting browser's code entry `.waitcodein` (review round 7);
   - accounts: `.acct-keytail`, API key fields (`input[id$="-key"]`), `#plus-signin-email`.
   They are drawn as dots (`-webkit-text-security: disc`) AND blurred: a blur alone can leave large digits legible
   (review round 2). An element so drawn is still there and still works (copy buttons copy the real value).
3. **Reads give the real text.** While Presenting is on, `textContent`, `innerHTML`, `outerHTML`, `cloneNode`,
   `getAttribute` and the `title`, `placeholder` and `ariaLabel` properties (review round 4: restTitle and the room
   search placeholder save one and write it back) return the real text (getAttribute since review round 3: the Remove button's armLabel and the
   download button's dlAria save a label and write it back later, which would otherwise stay masked), built from the kept originals: `textContent` by walking the node's text, the others from a
   copy with the originals put in, made in an inert document of its own (review round 7: a copy in the page's document
would start loading its images and media on every poll). Nothing is written to the page, so no other observer on the page sees a
   change (review round 2: the first version wrote and re-masked, which could loop with an observer that reads what it
   watches). A read checks for masked nodes by the maps while they are small and by its own subtree when not; a leaf
   returns at once. The board has 14
   "redraw only if `innerHTML` changed" writers (review round 1): with masked reads they would redraw every poll, so a
   select would lose its choice and a list its focus; and a writer that builds on `textContent` would build on masked
   text and leave it masked after Presenting went off. The getters are put back when Presenting goes off.

**The switch.** "Presenting" in the account menu and in Settings, with one line of help (Mona's words): "Hides email
addresses, keys, codes and money while you share your screen. Turns off when Kosmos quits. It may not catch
everything." While on, a small red "Presenting" mark sits beside the account menu. Pressing it opens the account menu
with the switch focused; it does NOT turn Presenting off (Mona's review: one stray click mid-demo must never unmask
the screen).

**The menu switch closes the menu**, as every account-menu item does (#3360, Josh 2026-09-21). The first version left
it open as an exception; review round 7 found it overrides that ruling. The mark beside the closed menu shows the state.

**A reload during a demo** marks the body presenting from a one-line script at the top of the body, so code and key
places are blurred from the first frame; text is masked when the page's script runs (review round 6).

**The phone remote shows no mark** (its header hides the account menu the mark opens); the Settings switch shows the
state. Whether the phone needs a non-interactive sign is Mona's call, asked on the PR (review round 6).

**It lasts until the app quits.** Kept in sessionStorage: a reload during a demo keeps it on (a reload that unmasked
would be the worst moment), quitting the app turns it off, as the card asks. Read in native-app/main.swift: the Mac app
makes a fresh WKWebView each launch and restores no session state, so sessionStorage does not survive a quit.

**Agent messages: masked by the same layer.** The card leaned no because it looked like extra work; in this design it
costs nothing, since the pattern mask sees chat text like any other. Emails and dollar figures in a chat are masked;
a key an agent prints in a chat is NOT (no pattern knows it), and the help line says "it may not catch everything".

## Rejected

- Per-screen masking at each writer: about 3600 writers, and every new screen would need remembering.
- Wrapping matches in a blurred span: changes the DOM that rendering code compares against and re-renders.
- Masking input values by rewriting `.value`: it would corrupt what a person types or copies.
- Content hashes (file fingerprints) and the Codex command preview: not secrets.

## Not caught (said by "It may not catch everything")

- a key or a code outside the CSS list, such as one an agent prints in a chat;
- an email or dollar figure split across elements: the name in `<b>pat</b>@example.com` stays (its domain goes); a
  `$` in its own element leaves the digits;
- other currencies (12 EUR, a pound sign);
- a mailto: link's address in a browser's status line on hover (the Mac app has no status line);
- an email in an input's value outside the CSS list, and the window title;
- text selected on screen and copied: it copies what is shown, masked (so does a copy button that selects the text
  rather than using the clipboard API);
- reads other than the wrapped ones (a text node's `.data` and `nodeValue`, an attribute node's `.value`, an option's
  `.text`, a selection, `innerText`) give the masked text. Nothing on the page reads one of them to write back or send
  (review round 5 measured it); a future writer that did would leave text masked for good.

A code is hidden from the presenter too: comparing a device code during a demo means turning Presenting off for that
moment. The help line says "Turns off when Kosmos quits" (Mona's words): true of the Mac app; in a plain browser that
restores its tabs it may come back on, which the code comment says.

## Weakest premise

That wrapping `textContent`, `innerHTML`, `outerHTML`, `cloneNode` and `getAttribute` is safe for the whole page while Presenting is
on. The wrap exists only while it is on and writes nothing; the browser check times 5000 reads over 3000 masked rows
and 200 innerHTML reads of the whole 3000-row list: measured 2 ms and 150 to 310 ms (1.5 ms a read at worst),
bounded at 500 ms and 3 s. At the usual board size (about 200 masked strings, where a read scans the maps), 2000
polls of a row and of the whole list took 105 to 225 ms (about 0.1 ms a poll), bounded at 3 s (review round 5). The observer's clean-up of nodes gone from the page walks only the removed subtrees, not
the maps (review rounds 4 and 6). A read that WANTS what the screen shows must use a
text node's `.data`, `innerText` or an attribute node's `.value` (the browser check does). If a page-wide
wrap turns out to cost too much on a busy board, the fallback is to mark the 14 guarded writers instead.

## Tests

- engine-free unit test of presentingMask: emails, a split address, dollar figures, untouched text, idempotence, the
  accepted cost on code in a chat (`@app.route`, `$1`), and a 200 KB run staying quick. Restore and the observer are
  covered by the browser check, not here.
- browser check, on a probe box the check writes into the shipped page (it does not open Settings, Connections, usage
  or a task receipt; those screens are covered by the same one layer, not by a per-screen test): text, title,
  aria-label and placeholder masked; inputs and contenteditable untouched; key places dotted and blurred; new and
  redrawn text masked; guarded writers see the real text and keep focus; reads write nothing; cloneNode, outerHTML and
  getAttribute real; a node taken off the page comes back real; reload keeps it on; the mark opens the menu; the menu
  switch turns it off and restores exactly (the control); the phone remote hides the mark with the account menu.
- design shots for Mona: Settings and the board mark, light and dark, desktop and phone.

## Follow-up kosmos#11649 (review round 8's leftovers)

- One-time-code fields (`input[autocomplete="one-time-code"]`: the step-up and account code fields, and both second
  factor fields) are blurred while Presenting is on; a browser-check arm, red without the selector.
- The mask takes the characters an address may hold (`& / = ! # ? ^ { | } ~`), a punycode last label (`xn--`, which
  used to leave the domain's tail showing), and a URL's `user:password@` (masked to `***@`, before the address pass).
  Unit tests, red without each part.
- Example addresses in placeholders (`you@example.com`) are masked too while Presenting is on: harmless, and left so.
- The two observers that watch text changes are named in the comment; no loop.

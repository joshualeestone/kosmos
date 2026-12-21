# presenting-11643: Presenting, one switch that hides emails, keys and money on the board

Card: kosmos#11643 (Josh 12-21 13:46, filed by Splinter). Board only (web/index.html); the phone apps are a later slice.

## Decided

**One display layer, not per-screen work, but two mechanisms inside it.** The sweep found no single place text is written
(about 2350 textContent, 403 innerHTML and 886 esc() writes) and no shared email or money formatter, so masking at the
writers would be per-screen. One layer at the page instead:

1. **Pattern mask on what is shown.** A MutationObserver on the body masks, in text nodes and in the title, aria-label,
   aria-description and alt attributes:
   - email addresses: `name@domain.tld` becomes `n***@***`;
   - dollar figures: `$12.40`, `$1,200`, `$0.0041` become `$**`.
   The original is kept beside the node (a Map, pruned of nodes gone from the page on every batch) and put back when
   Presenting goes off. Editable places (input, textarea, contenteditable) are never rewritten, so typing is never
   touched. A bare `@domain.tld` (an address split across elements) is masked to `@***`, so the domain never shows.
3. **Reads give the real text.** While Presenting is on, the `innerHTML` (Element) and `textContent` (Node) getters
   put the real text back for that one read (presentingReal), then mask it again, synchronously. The board has 14
   "redraw only if `innerHTML` changed" writers (review round 1): with masked reads they would redraw every poll, so a
   select would lose its choice and a list its focus; and a writer that builds on `textContent` would build on masked
   text and leave it masked after Presenting went off. The getters are put back when Presenting goes off.
2. **One selector list for secrets a pattern cannot know.** Codes and keys have no fixed shape (KOS-..., hex, six digits,
   a key tail), so known places are named once, in one CSS rule under `body.presenting`, and shown blurred:
   - sign-in: `#plus-si-code-to`, `#plus-si-secret`, `#plus-si-keychanged-key`, `#plus-si-company-code`;
   - company: `#plus-org-adminkey-code`, `#plus-org-adminkey-entry`, `#plus-org-code`;
   - backup: `#pb-code-text`, `#pb-restore-code`;
   - device allow and device sign-in: `.askcodebig`, `.askcodein`, `.devcode`, `.oa-devcode`;
   - invites and links: `#fedinv-code`, `#pjs-own-code`, `#pj-invite-code`, `#fedinv-email`, the one-time webhook
     links `#pjs-hook-url`, `#pjs-hook-public` (review round 1);
   - accounts: `.acct-keytail`, API key fields (`input[id$="-key"]`), `#plus-signin-email`.
   A blurred element is still there and still works (copy buttons copy the real value); only its look changes.

**The switch.** "Presenting" in the account menu and in Settings, with one line of help (Mona's words): "Hides email
addresses, keys, codes and money while you share your screen. Turns off when Kosmos quits. It may not catch
everything." While on, a small red "Presenting" mark sits beside the account menu. Pressing it opens the account menu
with the switch focused; it does NOT turn Presenting off (Mona's review: one stray click mid-demo must never unmask
the screen).

**It lasts until the app quits.** Kept in sessionStorage: a reload during a demo keeps it on (a reload that unmasked
would be the worst moment), quitting the app turns it off, as the card asks.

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
- an email in an input's value outside the CSS list.

## Weakest premise

That wrapping the `innerHTML` and `textContent` getters is safe for the whole page while Presenting is on. Each read
costs one pass over the masked nodes (usually a few dozen), and the wrap exists only while it is on. A read that
WANTS what the screen shows must use a text node's `.data` or `innerText` (the browser check does). If a page-wide
wrap turns out to cost too much on a busy board, the fallback is to mark the 14 guarded writers instead.

## Tests

- engine-free unit test of the mask functions (emails, dollar figures, idempotence, restore).
- browser check: with Presenting on, the leak guard's own read (body text, input values, title, aria-label, alt,
  placeholder) finds no example.com email and no `$` figure on Settings account, Connections, usage, task receipt;
  with it off, they are back (control).
- design shots for Mona: Settings and the board mark, light and dark, desktop and phone.

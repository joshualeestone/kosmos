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
   The original is kept beside the node (a WeakMap) and put back when Presenting goes off. Editable places (input,
   textarea, contenteditable) are never rewritten, so typing is never touched.
2. **One selector list for secrets a pattern cannot know.** Codes and keys have no fixed shape (KOS-..., hex, six digits,
   a key tail), so known places are named once, in one CSS rule under `body.presenting`, and shown blurred:
   - sign-in: `#plus-si-code-to`, `#plus-si-secret`, `#plus-si-keychanged-key`, `#plus-si-company-code`;
   - company: `#plus-org-adminkey-code`, `#plus-org-adminkey-entry`, `#plus-org-code`;
   - backup: `#pb-code-text`, `#pb-restore-code`;
   - device allow and device sign-in: `.askcodebig`, `.askcodein`, `.devcode`, `.oa-devcode`;
   - invites: `#fedinv-code`, `#pjs-own-code`, `#pj-invite-code`, `#fedinv-email`;
   - accounts: `.acct-keytail`, API key fields (`input[id$="-key"]`), `#plus-signin-email`.
   A blurred element is still there and still works (copy buttons copy the real value); only its look changes.

**The switch.** "Presenting" in the account menu and in Settings, with one line of help: "Hides email addresses, keys,
codes and money on this screen while you share it. It may not catch everything." While on, a small "Presenting" mark
sits on the board; pressing it turns Presenting off.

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

## Weakest premise

That rewriting a text node's data is safe for code that reads `textContent` back (a "render only if changed" check
re-writes the real text, and the observer masks it again before paint). Measured in the build by grepping for
read-backs and by a browser check that toggles Presenting on busy screens; if a read-back breaks, that writer gets a
`data-presenting-skip` or a fix, named in this plan.

## Tests

- engine-free unit test of the mask functions (emails, dollar figures, idempotence, restore).
- browser check: with Presenting on, the leak guard's own read (body text, input values, title, aria-label, alt,
  placeholder) finds no example.com email and no `$` figure on Settings account, Connections, usage, task receipt;
  with it off, they are back (control).
- design shots for Mona: Settings and the board mark, light and dark, desktop and phone.

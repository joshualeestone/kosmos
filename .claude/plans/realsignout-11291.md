# kosmos#11291 part 2: a real sign-out for the main Claude account

Part 1 (#11299) made the words true: Remove keeps Claude signed in. This adds the choice to sign Claude out.

**Slices, one PR**
1. engine/claudesignout.js (done): Claude's own `auth logout` on the main folder, then Claude's own `auth status`. Signed out is said
   only when Claude answers that it is not signed in.
2. server.js: the two doors that remove the main account take `signOut: true`. The person only; an agent's token is refused.
   Sign out first. If it is not seen signed out, the account stays in the list and the answer says why.
3. web/index.html: "Also sign Claude out on the computer running Kosmos". Remove is a two-press button and not a dialog, so the
   choice appears under the row once Remove is pressed, off each time, with what else it ends. render-claude-signout-11291.js asserts
   it by mouse and keyboard at two widths.

**Decided while building:** the account's details are read before the sign-out and handed to the removal, because Claude's logout may
clear them and the removal would then not be remembered (#10943). What was true before the sign-out (agents, a running move) is asked
again after it. A remote session may ask for it, as it may already remove the account: DELETE is not a step-up route.

**Measured:** `claude auth status` (2.1.349) follows a sign-in saved in a file, not the account's details. Table on the card.

**Guard:** AGENT_WORKFORCE_HOME moves what Kosmos reads and not what Claude uses, so a test board could have signed out the real
person. The engine refuses there, and always under the test runner, unless a test gives it a stand-in.

**Rejected:** deleting the sign-in file ourselves (on a Mac it is in the Keychain); signing out on every Remove (#2684).

**Not tested, and said so on the card:** the real logout, and a sign-in in the Mac's Keychain. The fleet's Mac must not run it, because
working agents use its sign-ins. It needs one run on a throwaway computer with a Claude sign-in.

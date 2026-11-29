# kosmos#6487: the phone-notification catalog, pinned to the code

## Where it stood
docs/phone-notifications.md already lists every event, its words, its switch and default, how often, the iPhone
message rows, the built-not-on email, and the proposed rows. web.phone-notify-catalog-6487.test.js already pinned the
Wording table (to web/sw.js) and the iPhone rows (to engine/phonenotice.js). Not pinned: the Sent today table's switch
names, their on/off defaults and their How often, which were prose nobody checked.

## Change
- engine/phonenotify.js exports `routeFor` (the event -> switch, window, per agent or per room rule) so the test asks the
  code, not a third hand copy of it.
- Two tests: every Sent today switch is a Settings switch in web/index.html and every Settings switch is in the table;
  its on/off equals KIND_DEFAULTS and the button's first state; its title is the Wording title of the kind that switch
  sends; its How often is routeFor's (none -> "every ...", else "at most once per agent|room per N minutes").
- The doc says what is held, and names the gap it cannot hold: the coordinator (kosmos-relay push.rs notice_text) makes
  the words itself and its tests pin the same strings by hand, so a one-sided change is caught by neither repo.

## Decisions
- Export routeFor rather than mirror it in the test: a mirrored map is a third copy that agrees with itself.
  engine.reachable.test.js passes without a triage entry (routeFor has its own module's caller), so none was added.
- No cross-repo test: CI in either repo cannot read the other. Stated in the doc. A follow-up could have the
  coordinator carry a copy of the Wording table with a test, but that is a copy too.
- Weakest premise: the label regex over web/index.html's Settings markup. Since round 2 the switches it reads must equal
  every data-kind in the section and KIND_DEFAULTS' keys, so a label it cannot parse fails rather than dropping out.

## Test
web.phone-notify-catalog-6487.test.js 8/8; with the phonenotify tests and engine.reachable, 90/90. Mutants, each failing:
ready window 5->7 min, postedRoom default on, a doc switch label changed, a doc window per room -> per agent, a new
Settings switch with no row.

## Needs a real phone (why the card stays needs-device)
- The words as a lock screen shows them, on iPhone (TestFlight), Android and a browser: the card asks for screenshots.
- The iPhone message rows (agent picture, subtitle, shortened text) are made on the phone by KosmosNotice.
- Sound (iPhone default, from apns.rs) and no grouping: measured in the payload, not heard.

## Review round 1
- SHOULD-FIX taken: the table had no row for the delivery-stall needs-you (deliverystreak.stallEvent, kosmos#7212), which
  has its own window and at most one push per agent per day. Row added; "the four needs-you rows share one window" now
  says the first four, and why the stall keeps its own. Tested: a stall row must exist, carry the needs_you title, get a
  window class of its own from routeFor, and say once a day; PUSH_GAP_MS must be a day.
- SHOULD-FIX taken: the doc listed only the coordinator as unheld. It now says the test holds four columns of the rows
  present, and lists what it does not hold (Body, When it fires, once per episode, on demand, shared windows, the
  per-room key, a missing row).
- NIT taken: a window-less kind must say exactly "every reply".
- NIT recorded in the doc, not fixed (pre-existing, server.js): the report's needs-you keys its window on the name as
  given, the crash and stuck notices on its stored form, so a name with a capital or a dot gets two windows.
- Mutants, each failing: stall in the plain window, stall row deleted, "every 5 minutes" for a reply, a half-day gap.

## Review round 2
- SHOULD-FIX taken: the stuck-messages row now says what the code does: not for a crash-looping agent, not for one whose
  idle-nudge give-up was sent that day (and the reverse), one push for several agents named `<Agent> and N more`, one such
  push every 15 minutes across all agents, and one more try a day when a push may not have arrived (untold).
- SHOULD-FIX taken: a Settings switch the reader cannot parse no longer drops out: the kinds read must equal every
  data-kind in the section, and those must equal KIND_DEFAULTS' keys. The reviewer's mutant (a label div with a class)
  now fails.
- NITs taken: Windows scope of the two Windows-only stall kinds; the held-by-test sentence names the stall's one-day gap;
  the fixture's lastWhy is a real value ('input').
- NIT left, stated in the doc's not-held list: the test holds PUSH_GAP_MS as a constant and the stall's own window
  class, not that pushDue keys it per agent.

## Review round 3
- SHOULD-FIX taken: a stall with no window passed (null !== 'needs_you'). Now its class must be a string of its own and
  its minutes must equal the doc's "own 5-minute window".
- SHOULD-FIX taken: the How often patterns were unanchored ("every message, or at most once ..." passed). Both are now
  anchored: the plain rows allow only the "once per episode, and" prefix; the stuck row must read exactly.
- SHOULD-FIX taken: the idle-nudge sentences overstated. Stall is held back only while the give-up stands and was sent
  within the day; a give-up is held back only while the stall stands.
- NITs taken: "one signed-out account is one buzz" now says a few buzzes when stalls start minutes apart; the Windows
  stall cases are Claude agents only. Left (not in the row, optional): a stall needs the card to read idle or working, and
  a failure streak needs 3 tries with the newest within 2 hours.
- Mutants, each failing: stall with no window; a prefixed How often cell; text in the middle of the stuck cell.

## Review round 4
- SHOULD-FIX taken: the stuck row's switch was never checked against routeFor (a "When work is ready" cell passed).
- SHOULD-FIX taken: "Known:" named the wrong notices; only the crash notice keys on the stored form.
- SHOULD-FIX taken: both hold-back sentences now need the other's push sent within the day AND still standing.
- NITs taken: per-room is decided by a key that is not the agent's (a name-keyed room window is still per room); the
  stall row cites #7212, #8951 and #7368.

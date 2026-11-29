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
- Weakest premise: the label regex over web/index.html's Settings markup. The test asserts it reads at least 5 switches,
  and a new switch with no row fails, so a markup change that broke the regex fails rather than passing empty.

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

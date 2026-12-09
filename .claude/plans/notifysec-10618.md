# notifysec-10618, slice 1: one Notifications section in Settings

kosmos#10618. Josh 2026-12-09 16:22: "i want to have a section in Kosmos settings to show notifications and then it can
link over to settings if thats all we can do, or if we can control specific ones even better".

## Finished looks like (this slice)
Settings has a Notifications section (nav pill after Computer, ?tab=settings&sec=notify) holding, in this order:
1. Notifications on this computer (#mn-box, Mac app only): its switch, macOS's permission state, Ask / Open System
   Settings / Test buttons. Moved unchanged; Angel's #10619 builds its permission line inside #mn-box.
2. Phone notifications (#phone-notify), with its switch per kind. Moved unchanged.
3. Projects: a new box listing each project with what it notifies you about (All, Mentions only, Muted), each row a
   button that opens that project's settings, where the choice is made (#7210).
4. App icon (the Dock count, #4025). Moved unchanged.
5. Sounds (the new-message pop, #2436). Moved unchanged, still last in its section.
Computer keeps everything else. No behaviour changes: every moved box keeps its ids, so its painters are untouched.

## Later slices
- Slice 2 (after #10614 merges, agreed with Angel m13099): phonenotify exports kindAllowed(event) = routeFor +
  levelAllows + kinds[route.sw], the one place a kind's choice is read. The Mac list (macListAdd) moves to just after it,
  before the phone-only checks, so a Mac without phone notices still gets its project, needs-you and ready notices; the
  page reads kinds.replied for a direct-message notice. The kind switches then move out of the phone box into their own
  box, "What Kosmos tells you about", covering this computer and the phone. The mn-row hint and
  server.macproj-10611.test.js "phone switch off: not listed" change with it.

## Decisions
- Sounds moves too. #3138 put it in Computer, last, because whether you hear the pop is a property of this device; that
  is still true in Notifications, and the pop is the audible half of a notice. Weakest premise: Josh may want Sounds
  where he last put it. Reversible in one move.
- "Your day" stays in Computer: it is a Tasks band, not a notice.
- Projects rows open the project's own settings rather than repeating the All / Mentions only / Muted control here:
  one control per choice, so two places cannot disagree. Rejected: an inline segmented control per project.

#### Iteration 1 (Opus, blind, whole branch)
- [IMPORTANT, fixed] The row words misdescribed #7210's levels: "Only posts that name you" left out that Mentions only
  still sends an agent that needs you and work waiting for your check, and "Every post" ignored the phone's per-kind
  switches. The rows now use the project's own words (All, Mentions only, Muted), so Change lands on the word the row
  showed, and the box's line spells out Mentions only.
- [IMPORTANT, fixed] A read taken over by a newer one (the 5 s poll, or showTab) left PROJECTS empty on a first visit,
  so the box could say "You are not on a project yet." The kick reads again once, the page's pattern
  (`if (!(await loadProjects())) await loadProjects();`), then believes PJ_READ_FAILED.
- [NIT, fixed] Archived projects are left out, and the rows follow the Projects list's order (PJ_SORT). The check gives
  its projects oldest first with one archived, and expects newest first without it.
- [NIT, fixed] The Sounds comment said it lives in This computer; it now records the second move.
- [NIT, accepted] Back from a project's settings goes to that project, not back to Settings. That is the project view's
  own Back, and it is where the change was made.
- Checked fine: the move is byte-identical; nothing ties a painter to the Computer section; the boot deep link runs
  after PROJECTS, PJ_READ_FAILED and PJ_GEN exist; Windows and Linux keep Projects and Sounds; no Swift or server link.
- Follow-on: render-notifysec-10618 14/14 at ee53598523.

#### Iteration 2 (Sonnet, blind, whole branch)
- No blocker. Checked the retry: loadProjects returns true on success and on a recorded failure, false only when a newer
  read took over, so the second read happens only then, and twice is safe (the deep link and the new-message sound are
  guarded by their own baselines). sortProjects is pure; PJ_SORT is initialised long before any call. The copy matches
  levelAllows and PJ_NOTIFY_HINT. The check's arms can fail and do not depend on the board's projects; focus is real.
- [NIT, accepted] If the second read is also taken over, the flag is the previous read's. That needs three reads racing
  on one arrival; the next arrival repaints.
- [NIT, accepted] A "could not be read" line stays until the section is opened again, and it says so ("Open this again
  in a moment").
- [NIT, accepted] No arm stages a read taken over: that needs two reads in flight at one moment, which a check cannot
  pin without stubbing loadProjects itself, which is the code under test.

# #2658: version badge reads "beta build v<version>" uniformly

Source: Josh, 2026-09-10 #admin. He saw a "staging" badge on a build he considered
prod and it read as confusing. Wants the bottom-right version badge to read
"beta build v<version>" uniformly on both staging and prod, dropping the visible
channel indicator. "It'd be cool if it was 'beta build.'"

## The design decision (mine to make: I own the #2066 build-marker design)

The tension the card flags: #2066 made STAGING a deliberately LOUD badge (a safety
tell so a tester cannot mistake staging for prod), and Josh's uniform request removes
that visible distinction.

**Call:** implement Josh's explicit request for the VISIBLE badge (uniform
"beta build v<version>" on both channels, no visible "STAGING"), and preserve #2066's
safety tell in the HOVER TITLE, which already carries the channel word. So:
- Visible badge: "beta build v<version>" on every channel. Accurate everywhere, no
  confusing "STAGING" on a build someone reads as prod, and no per-channel code branch
  (Josh: "we do not have to actually change anything in the code").
- Hover title: keeps "Kosmos v<version> · <staging|prod> · port <n>", so internal QA
  can still tell staging from prod on hover.

**What I rejected:** the variant "prod uniform, staging keeps a subtle visible tell."
Josh's literal words accept staging saying "beta build" too, so a visible staging tell
would re-introduce the channel word he objected to. The title is the right home for it.

**Weakest premise:** the hover title is less glanceable than the old loud badge for the
"am I on staging?" check, so this trades a glance for a hover. **What would change my
mind:** Josh wanting a subtle visible staging tell (then a small dot, not the word), or
wanting the channel gone from the title too (then drop it there). He can override either
way; the change is a few lines.

Separately (NOT this card): "I shouldn't be pulling the staging build from prod" is a
build/release-channel question (why did a prod install pull staging?), not the badge.

## Files
- web/index.html `paintBuildMark` (~21481): drop the staging/prod branch; set
  `el.textContent = 'beta build v' + shown` uniformly; keep the title channel line.
- web/index.html CSS: remove the now-dead `#buildmark.staging` / `.bm-v` rules and the
  `--stag` / `--stag-bg` vars (light + both dark blocks); update the #2066 comments.
- docs/browser-checks/render-build-marker-2066.js: retarget from staging-loud/prod-quiet
  to uniform "beta build v<version>" visible on both, with the channel distinction in the
  title (prod title says prod, staging title says staging) -- the surviving distinction.
- web.build-marker-2066.test.js: it pins paintBuildMark's SOURCE (the staging branch);
  update it to the uniform source.

## Verify
Headless (file://) via render-build-marker-2066.js -- it drives paintBuildMark directly,
so it needs no live board (the earlier needs-browser park was the live board's auth-gated
/api, which this bypasses). Both themes.

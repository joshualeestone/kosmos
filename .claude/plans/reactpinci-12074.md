# reactpinci-12074: render-reactpin-11480 on the fixed CI allowlist (kosmos#12074)

**Why:** a change to web/index.html that the diff selector does not link to this check can still move the conversation
layout it asserts. #12050 (a drawn X with an inline svg and a changed .sbadge-x rule) passed its PR without the check
and main then failed the check's WebKit arm (reverted, 56ce3fcc21).

**Found on the way, and it changes the first part of the card:** the check itself was not steady on Linux WebKit. In
a job where it is the first WebKit check it fails (bcmeasure-12074 run 53056420519: 10 of 10 alone, red after retry).
Passes 3 and 4 (runs 53060058888, 53060666759, `tools/measure-12074.js` on that branch, never merged):
- first WebKit launch in a job failed 10 of 10, the second 7 of 10, the third and fourth 0 of 20;
- the row had its full height at 150 ms, and the box had not scrolled to it; the page catches up by itself 1 to 3 s later;
- `fc-cache -f` first changed nothing; a 1 s wait before reacting still failed launch 1 4 of 5;
- two requestAnimationFrames before reacting: 20 of 20 in view.
Reading holdFloorOnResize: the per-row size observer (#11480) pins only on a change from a height it already
recorded, and a fresh headless WebKit had not run the rendering update that records it. A person reacts seconds after
the paint, so this looks like the check's timing, not a product fault (the cause is inferred; the outcomes were measured).
So the #12050 evidence is confounded: in main's failing job (164218905568) reactpin was the first check; in the revert's
passing job (164230665186) a WebKit check ran before it. Reported on the card and to Mona; #12067's revert is left alone.

**Change:**
1. `docs/browser-checks/render-reactpin-11480.js`: every wait ends on two animation frames (`pause`). No longer wait
   after the reaction than before: on a cold start the page WITH the hold caught up only 1 to 3 s late, and a long
   wait would hide a hold that fires that late. (A page without the per-row observer never scrolls at all.)
   Mutant (per-row observe removed from a scratch copy of the page): 6 FAILs in both engines.
2. One line in `.github/workflows/browser-checks.yml` (`KOSMOS_BC_CI_ALLOWLIST`), with its Linux record in the comment.

**Record (Linux, the job it joins):** the fixed check alone through tools/browser-checks.sh, 10 hosted runs (fifth
pass, run 53061272787), each its job's first WebKit launch. The nightly browser-checks-full record (13 of 13) is macOS
and is not cited as the Linux record.

**Proof it runs on every PR that runs browser-checks:** `node tools/bc-mac-only.js split "<allowlist>" ""` puts it in
the linux= list on this branch, and not on main (control). docs/browser-checks/mac-only.txt does not name it.

**Not done, decided:** the card says "and any other check with WebKit arms that guards the conversation layout". I add
only this one. render-dm-picture-hold-11094 passed on retry in 164230665186 and may have the same cold-start cause;
it needs its own record first.

**Done when (card):** a PR that changes only an unrelated CSS rule in web/index.html runs render-reactpin-11480; the
select job's output names it. This PR's own browser-checks run (a workflow-only diff) shows it in the split's linux list.

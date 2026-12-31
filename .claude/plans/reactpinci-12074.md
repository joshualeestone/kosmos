# reactpinci-12074: render-reactpin-11480 on the fixed CI allowlist (kosmos#12074)

**Why:** #12050 changed web/index.html, passed its PR (render-reactpin-11480 not selected by its diff), and broke the
check's WebKit arm on main (reverted, 56ce3fcc21). A page-wide CSS rule can move that layout without touching the
selectors bc-pr-select.js chooses the check by.

**Change:** one line in `.github/workflows/browser-checks.yml` (`KOSMOS_BC_CI_ALLOWLIST`), plus the record in the
comment above it, in the #11576 style.

**Measured first (the card asks for run time):** browser-checks-full nightly on main, 13 runs 12-19 to 12-31: 13 PASS,
0 retries, 5 to 9 s (median 7), both Chromium and WebKit arms inside that time (read from each run's log). The PR job
runs both arms too: sbadgeplay-12049's run 53049922083 failed on the WebKit arm. Cost: about 8 s in one of the three
Linux shards per browser-checks run.

**Proof it runs on every PR that runs browser-checks:** `node tools/bc-mac-only.js split "<allowlist>" ""` puts it in
the linux= list on this branch, and not on main (control). docs/browser-checks/mac-only.txt does not name it.

**Not done, decided:** the card says "and any other check with WebKit arms that guards the conversation layout". I add
only this one: it is the one with a measured miss. Others would each need their own record first (see PR body).

**Done when (card):** a PR that changes only an unrelated CSS rule in web/index.html runs render-reactpin-11480; the
select job's output names it. This PR's own browser-checks run (a workflow-only diff) shows it in the split's linux list.

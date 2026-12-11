# nightly-10870: the two red checks of the 12-11 nightly full browser-check run

Card kosmos#10870. Run 48831662707 on 829506f6a1 (hosted `macos-latest`). It was red on two checks.

## render-composer-giphy-10648: fixed (a timing assumption in a new check)

- The check was added in this window (e7256e4ae0), so 12-11 was its first night in the full run.
- After Send, it waited for the room's row count to grow, then a fixed 400ms, then required the last row to carry the picture.
- The first row to appear is the one marked "Sending..."; the board's kept row, with the picture, replaces it once the room holds it. On the hosted runner that took longer than 400ms, so the check read the "Sending..." row: "the room message names the GIF" passed and "shows the GIF as a picture" failed, twice in the same run.
- **Change:** wait for the last row to carry the attachment's picture (up to 10s, with no error raised if it never comes, so a broken product goes red up to 10s later than before); the existing checks still decide, so a picture that never comes still fails.
- **Measured both ways on this Mac, with a control copy that delays every room POST by 1.2s (16 requests slowed in each run):**
  - the old check fails exactly as the nightly did ("the room message shows the GIF as a picture");
  - the new check passes;
  - without the delay, both pass (58 of 58).
- The picture check's line now also prints how long the kept row took from the Send click (measured from the click, so the time to the first row is counted too), so a runner creeping toward the 10s wait shows it while the check is still green.

## render-mobilenav-4823: diagnosis only

- Red on 12-09, 12-10 and 12-11 at the scheduled hour; green in the 06:15 manual run. All on hosted `macos-latest`.
- It fails "no page errors" with WebKit's "due to access control checks" cut-offs for /api/status, /api/tips and /api/setup-guide on remote.test, after LO1's Log out.
- The #10226 filter is in the nightly's commit. Its pattern matches the exact message, and it is given the right port.
- Every red run reports `ignored cut-offs=0`, so every cut-off arrives outside the window (the LO1 click until the new document, plus 250ms).
- This Mac never reports them, even with the proxied polls slowed by 1.5s.
- **Change:** every cut-off-shaped error that fails the check now carries, in the failure text, how long after its page opened it arrived, and on the LO1 page how long after the click and after the new document (or that no Log out click happened on that page, or that the wait for the new document ended without one). The next red night then says which page they come from and how far outside the window they land, which is what the fix needs.
- Nothing is ignored that was not ignored before.
- The timing comes before the message, because the run's summary keeps only the first 200 characters of each FAIL line (tools/browser-checks.sh). That keeps the FIRST error's timing in the summary; the message after it is cut mid-URL, and errors 2 and 3 (with their timings) are in the check's full output in the job log, since the check prints at most its first three errors on one line. The first error's timing is enough to say whether the cut-offs land outside the window.
- **Control:** a copy throws a cut-off-shaped error for /api/setup-guide (the longest URL) after the window closes. The check still fails, and the first 200 characters of the line read "chromium light: [2646ms after this page opened, 1102ms after the LO1 click, 572ms after the new document] Fetch API cannot load ..." (review round 3 run).
- **Rejected for now:**
  - widening the window: a guess at a number with no measurement behind it;
  - keying the filter on requests the old document started: it may be right, but it is unproven on the one machine that shows the failure.
- **Weakest premise:** that the errors come from LO1 at all. The three URLs and the order match LO1, but the timing line is what will show it.

## Not covered

The card stays open. Its own rule says the first green scheduled night closes it, and mobilenav is not fixed here.

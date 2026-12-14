# kosmos#11079: T32f in render-help-tips-3574 is flaky on the Linux runner

The page's tip tick (tipsCheck, every TIPS_CHECK_MS = 1200 ms) calls tipRelayout(), which sets TIP_RELAYOUT and clears it on the next frame. T32f waited two frames and then read `idle`; a tick landing in that wait left TIP_RELAYOUT true, so `idle` read false and `byScroll` read true whatever the scroll handler did (CI: {"idle":false,"byScroll":true}). The page control `byPage` had the same hole in the other direction (it could pass on a tick's flag).

Fix, in the check only: before each read, let a queued placement run (wait frames until TIP_RELAYOUT is false, at most 30), then read and dispatch synchronously, where no tick can land. `idleAgain` reports the second settle, as `idle` does the first.

Proof: a probe forcing tipRelayout() into the last frame of the wait makes main's check fail with CI's exact signature and the fixed one pass; removing the page's words-scroll guard still fails the fixed check (byScroll true).

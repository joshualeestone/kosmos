# flake-10088-thread (#10268)

Goal: a scan worker that errors on a file must never be classed as one that cannot start.

Cause: offThreadScanner posts the first file before the board reads the worker's `ready`; `error` and `ready` travel on different ports with no ordering, so `fail()` can see `online === false` and set `cannotStart`, after which every large file is scanned on the board's thread.

Change: queue files in `waiting` until `ready` is read, then post them. The per-file timer still runs from the request, so a worker that never says ready still fails, and its files are scanned here as for one that cannot start (unchanged).

Evidence: #10088 test 21/40 red before, 0/40 after. New test `#10268` (late ready) red 5/5 on origin/main's dataexport.js, green on the fix. Whole file 24/24.

Status: implemented, committed b55693fa.

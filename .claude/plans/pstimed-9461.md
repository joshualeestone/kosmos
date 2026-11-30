# #9461: the PowerShell pipe refusal is timed twice and the faster call judged

Card: https://github.com/joshualeestone/kosmos/issues/9461. TEST-ONLY, tools.windows-kosmos-cli-body-file-5946.test.js.

- One cold first call took 3,427 ms against a 2,500 ms ceiling on main's Windows CI; the next took 309 ms. The refusal's words
  come only from psPipelineRefused, returned before readStdin, so it was not the quiet-limit wait. What it was is not known.
- A quiet-limit wait comes on every call, so the faster of two still catches it. The ceiling is unchanged.
- Windows only: it is skipped here, so the PR's Windows job is its only run. The wait itself was not put back to see it go red.

## Review round 1 (05:16 CST 11-30): no BLOCKER, MAJOR or MINOR (converged)
- NIT fixed: the comment stated a cause that is not known. Limit stated: a first-call-only delay is not seen; the existing stdinReads() === 0 test fails on any read.

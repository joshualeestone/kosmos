# bcheaders-9607: a comma-separated Browser-check-functions header registers only its last name (kosmos#9607)

## Problem
tools/bc-pr-select.js splits the `// Browser-check-functions:` header on whitespace and silently drops any word that is
not a function name. Seven checks wrote `a, b, c`, so only the last name registered and a PR editing the others never
selected those checks (render-acct-stopmove-6214 registered 1 of 7).

## Decision
1. The seven headers are written space-separated.
2. declaredFunctions throws on any header word that is not a function name, naming the words; selectByPage adds the
   check's file name and main exits 2, which fails the PR job loudly. A silent drop is how the defect hid.

## Measured
On this branch an edit inside pillSay selects render-waitcleared-9011 and render-waitwhy-8991 ("function pillSay");
on main the same edit selects neither. The every-function test confirms each newly registered name is on the page.

## Rejected
Accepting commas as separators: it would keep a second spelling alive and the error would still be needed for other
punctuation; one spelling and a loud error is simpler.

## Weakest premise
That exit 2 from bc-pr-select fails the PR job visibly rather than selecting nothing. Read in the workflow:
.github/workflows/browser-checks.yml runs the selector under `set -o pipefail`, a failure sets
KOSMOS_BC_PR_SELECT_FAILED=1, and the checks step runs the allowlist and then exits 1. Without a page diff the
selector reads no headers; the unit test reads them on every PR and names the check.

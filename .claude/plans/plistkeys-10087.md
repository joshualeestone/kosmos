# plistkeys-10087: the plist "four new keys" check counts by name

Card: kosmos#10087.

**Finished looks like:** `tools/test-install.sh` on this branch shows no FAIL for "the four new keys sit one per line", and the check still goes red when the four keys are squished onto one line or one is missing.

**Cause:** the check counted every `<key>AGENT_WORKFORCE_` line and expected 4. The harness sets `AGENT_WORKFORCE_CREATED_URL`, which the installer writes into the same plist since #6776 (kosmos#6760), so the count is 5. Red on main since that commit (2026-10-22 UTC); CI runs this harness only through `bash -n`.

**Change:** count the lines that are exactly one of the four keys (indent, key by name, string, end of line), and expect 4. A key run into another key or into `</dict>` is no longer a whole line, so it drops the count. This replaces the old DATA-then-PROJECTS squish test, which it covers.

**Controls (synthetic plists, the check's own expression evaluated as chk does):** correct with CREATED_URL: GREEN (old: RED). Correct without it, as a real install: GREEN. Three keys on one line: RED. One key missing: RED. HALF_SANDBOX_OK run into CREATED_URL: RED (the first version of this fix and the old check: GREEN). HALF_SANDBOX_OK run into `</dict>`: RED.

**Rejected:** expecting 5 (would break again on the next added key, and goes red on a real install, where CREATED_URL is unset); unsetting CREATED_URL for this one install (the harness sets it on purpose, #4253 and #5519, so the install beacon goes nowhere, and that install is the one where the key-order squish can happen).

**Weakest part:** a name list duplicates the installer's list of four; a fifth intended key would need adding here too. That is the check's purpose (it names "the four new keys"), so it is accepted.

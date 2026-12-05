# plistkeys-10087: the plist "four new keys" check counts by name

Card: kosmos#10087.

**Finished looks like:** `tools/test-install.sh` on this branch shows no FAIL for "the four new keys sit one per line", and the check still goes red when the four keys are squished onto one line or one is missing.

**Cause:** the check counted every `<key>AGENT_WORKFORCE_` line and expected 4. The harness sets `AGENT_WORKFORCE_CREATED_URL`, which the installer writes into the same plist since #6776 (kosmos#6760), so the count is 5. Red on main since 2026-10-21; CI runs this harness only through `bash -n`.

**Change:** count the four keys by name (`DATA|PROJECTS|WORKERS|HALF_SANDBOX_OK`). The one-per-line half is unchanged.

**Controls (synthetic plists, the check's own two commands):** correct plist with CREATED_URL: old RED, new GREEN. Three keys squished onto one line: old RED, new RED. One key missing: old RED, new RED.

**Rejected:** expecting 5 (would break again on the next added key, and goes red on a real install, where CREATED_URL is unset); unsetting CREATED_URL for this one install (it is set on purpose, #5519, so the install beacon goes nowhere).

**Weakest part:** a name list duplicates the installer's list of four; a fifth intended key would need adding here too. That is the check's purpose (it names "the four new keys"), so it is accepted.

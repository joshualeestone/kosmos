# winlang-5080: a sure Windows source for the person's language (kosmos#5080 item 2)

**Why:** personlanguage.js writes the agents' language block only on a sure read. Until now only a Mac (`defaults read -g AppleLanguages`), the Settings choice and the test override were sure. Windows read nothing sure, because Node's Intl locale on Windows is the region, not the language. So a Spanish Windows person on Automatic got English agents.

**Measured first** (card comment 2026-12-04, run 47463747569 on windows-latest; the branch is deleted). The registry value `HKCU\Control Panel\International\User Profile` `Languages` followed `Set-WinUserLanguageList es-MX` at once and stayed es-MX under `Set-Culture fr-FR`. Node's Intl followed the region. `GetUserPreferredUILanguages` and the UI culture did not move inside the running sign-in. `Get-WinUserLanguageList` read empty under pwsh 7.

## The change
- `winPreferred(run, env)` runs `%SystemRoot%\System32\reg.exe query "HKCU\Control Panel\International\User Profile" /v Languages`. It uses an absolute path (never PATH) and a 2 s timeout, as macPreferred does. It takes the first entry of the REG_MULTI_SZ line (entries joined by a literal `\0`) only when that entry is a 2 or 3 letter language tag. Otherwise it returns null, never the second entry.
- `read()`: on win32 with Automatic chosen, the list is a sure read and comes before Intl. A failed read falls back to Intl and is not sure, so nothing changes, as on a Mac whose `defaults` failed. The Settings choice and the override still come first.
- Exported for tests. The header comment now names the Windows source and the measurement.

## Tests
- `engine/personlanguage.win-5080.test.js`:
  - parsing: the first entry only, a script subtag, a bad first entry, an empty value, an error line, a throw;
  - the absolute reg.exe path and its arguments;
  - read order and sureness on win32 and off it;
  - a Windows-only arm that reads the real registry on the windows CI job.
- `engine/personlanguage.test.js`: its win32 arms now pass a `run` (a failing one for the not-sure arm), so they never read a real registry when run on Windows by hand. The Windows CI job does not select that file. tools/windows-tests.js selects the new win-5080 file by its text signal (its `process.platform !== 'win32'` skip), not by a list entry, and create.test.js the same way; the nightly windows-rest job runs it with English pinned.
- Mutants: removing the win32 return gives 1 fail; taking the last entry instead of the first gives 2 fails.

## Whose registry (review 2)
HKCU is the hive of the account the board runs as. On Windows the board's scheduled task runs as the person, with an InteractiveToken logon at their sign-in (engine/win32job.js), so it reads their own list, never SYSTEM's. A pseudo-locale (qps-ploc, or any private-use language qaa to qtz) is not a sure read.

## Weakest premise
Measured only as the GitHub runner's account, not in a person's interactive sign-in. The Settings app's "Windows display language" picker might write only the UI language override without reordering the list. If a real box shows that, prefer `UILanguageOverride` when it is set.

## Effect on a running board (review 1)
Windows now behaves as a Mac does, with Automatic chosen:
- **List starts with English:** the first boot after the update removes language blocks from every agent. That includes a block that came in with pasted instructions, which a Windows create used to keep.
- **List starts with another language:** the first boot adds a block to every agent, and each agent then owes a re-read.
- **Failed read:** nothing changes, and the board now says so at boot, as on a Mac (server.js).
- **The Windows CI job** sets AGENT_WORKFORCE_PERSON_LOCALE=en, as windows-rest.js does, and tools/windows-tests.js sets it for each file unless it is already set (review 4: a run by hand on a person's Windows computer). So no test depends on the language list of the computer it runs on.
- **Every boot reads the files:** with Automatic chosen and a sure read, every Windows boot reads every agent's instruction file, as a Mac boot already does. Before, an unsure read meant no file reads at boot.
- **Release note:** worth one line: "On Windows, agents now start in the language at the top of your Windows language list."

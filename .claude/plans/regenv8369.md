# kosmos#8369: the Windows openers give the browser the person's own environment (branch regenv8369)

Checked on main 11-29 first: both Windows openers (remote.js runCompanyOpener, win32signin.js browserOpenCommand) still
passed childenv.winOpenerEnv's 33-name allowlist of the board's environment. So this was not done yet.

Built: childenv.winPersonEnv(src). The person's environment the way Windows builds a logon environment: HKLM Session
Manager\Environment, then HKCU\Volatile Environment, then HKCU\Environment (each later one wins), REG_EXPAND_SZ expanded
against what is set so far (an unknown %NAME% left as written), PATH = system then user. Over winOpenerEnv(src) as the
base, for names Windows keeps in no key. Read through PowerShell as UTF-8 JSON, raw (reg.exe prints in the console code
page, which garbles a non-ASCII profile folder). Any failed, timed-out or odd-shaped read gives exactly winOpenerEnv(src).
No board variable can reach it: Kosmos writes no registry environment (grep, with a control), and the base is the list.

Rejected: Explorer as the opener (the card's own measurement: exit 1 on success, and a query string never reached the
handler); copying the board's whole environment (its tokens).
Weakest premise: that the layer order and PATH merge match what Explorer gives (CreateEnvironmentBlock). Reasoned from
Windows' documented logon environment; the Windows arm checks only that the registry was read (PSModulePath, a system
registry name not on the list), TEMP expanded to a real folder, and no board variable.

The one check that needs a real desktop session (named on the card): a cold default browser (Chrome, Firefox) started
by rundll32 with this environment opens the page, and a protocol handler it launches gets the person's variables.

## Measured round 1 on GitHub windows-latest, and what it changed
- childenv.win32-8369 7/7 (the real registry arm included), childenv.win32-5895 6/6, win32signin 34/34. remote.test.js
  went red on #5628 (a second company open a moment later opened another tab): the first version read the registry
  with spawnSync, which blocked the board 1 to 3 s and let the 3 s just-opened window pass. Now the read is async
  and cached (10 min); the synchronous winPersonEnv never starts PowerShell; both openers wait on winPersonEnvAsync;
  and companyOpen stamps the just-opened time again after its opener, so a slow opener cannot shorten that window.

## Review 1 (no security BLOCKER; fixed)
- PATH: values are all set first and the REG_EXPAND_SZ ones expanded after (a user Path of %JAVA_HOME%\bin with JAVA_HOME
  listed later); a %PATH% in the person Path is the system Path, never the board's. Layer order: system, user, then
  per-logon (volatile wins). A row spawn would refuse (NUL, a name with =) is dropped. PowerShell runs with the list,
  not the board env. The sign-in opener reads before its killed/closed check; companyOpen refuses while an open is in
  flight and restamps only on success. Wiring guarded: a remote.test arm (reds with the opener on the list, measured).

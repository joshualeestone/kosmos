# nightbarsrule-11678: NightBarsTest registers SignInOfflineRule (main's Android unit tests red, kosmos#11678)

## Problem
#11719 (nightkeep-11678) merged as faef3dd7a9 with NightBarsTest.kt, whose last test builds MainActivity. The #11726 guard
(MainActivityTestsGoOfflineTest) requires every test file that starts MainActivity to register SignInOfflineRule, so main's
android.yml unit-test step fails (run 51428824258 on faef3dd7a9; fc61b17a77 was green). #11719's CI predated the guard.

## Call
Register the rule in NightBarsTest exactly as OldHandoffNonceTest does (one line and the org.junit.Rule import). Test-only.
Rejected: exempting NightBarsTest in the guard (the rule keeps a started MainActivity off the network, which this test needs too).

## Check
The full :app:testDebugUnitTest run, every suite read: MainActivityTestsGoOfflineTest and NightBarsTest both pass.

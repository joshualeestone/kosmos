package io.kosmos.app

import io.kosmos.app.signin.NativeSignIn
import io.kosmos.app.signin.NativeSignIn.Screen
import io.kosmos.app.signin.SignIn
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** kosmos#8046 native sign-in (slice 2a): the step reducer, proven on the JVM against the same answers iOS reads. */
class NativeSignInTest {

    // kosmos#8046 (Raiden, #10290): which screen the app shows, and whether a chat may come back after a recreation.
    @Test fun aChatComesBackOnlyForAnActivityThatStartedWithASavedSession() {
        val board = NativeSignIn.AppScreen.Board(restoreChat = true)
        val boardNoRestore = NativeSignIn.AppScreen.Board(restoreChat = false)
        // A first launch with no session: the native sign-in.
        assertEquals(NativeSignIn.AppScreen.SignIn, NativeSignIn.appScreen(null, webRoute = false, savedAtStart = false))
        // The web route: the board, with no chat brought back. After a recreation the new activity finds no saved session
        // either (the web route never saves one), so these are its arguments then too. Keeping the choice itself across
        // the recreation (skipNative saveable) is wiring; nothing reaches the web route today (onWeb is not called).
        assertEquals(boardNoRestore, NativeSignIn.appScreen(null, webRoute = true, savedAtStart = false))
        // A native sign-in in this activity: the board, no chat brought back (it may be another account).
        assertEquals(boardNoRestore, NativeSignIn.appScreen("t", webRoute = false, savedAtStart = false))
        // CONTROL: signed in, then recreated (the new activity finds the saved session): the chat comes back.
        assertEquals(board, NativeSignIn.appScreen("t", webRoute = false, savedAtStart = true))
        // Defensive: no path gives the web route a saved session today.
        assertEquals(board, NativeSignIn.appScreen("t", webRoute = true, savedAtStart = true))
    }

    private val email = "pm@example.com"

    private fun session(status: String = "acked", match: String? = null, computer: Boolean = false) =
        SignIn.Session(
            token = "tok",
            deviceStatus = SignIn.DeviceStatus.from(status)!!,
            matchCode = match,
            hasComputer = computer,
        )

    // MARK: start

    @Test fun startWithoutCompanyAsksForTheCode() {
        val out = NativeSignIn.afterStart(200, mapOf("ok" to true), email)
        assertEquals(Screen.Code(email), out.screen)
        assertEquals(null, out.error)
    }

    private val origin = "https://login.example.com"

    @Test fun startRequiringACompanySignInWithNoPageSaysItCannotOpen() {
        val out = NativeSignIn.afterStart(200, mapOf("sso_required" to true), email, origin)
        assertEquals(NativeSignIn.Outcome(Screen.Email, NativeSignIn.companyCannotOpen), out)
    }

    @Test fun startRequiringACompanySignInOpensItsPage() {
        val out = NativeSignIn.afterStart(200, mapOf("sso_required" to true, "sso_url" to "/v1/sso/begin?email=a%2Bb"), email, origin)
        assertEquals(NativeSignIn.Outcome(Screen.Email, null, "$origin/v1/sso/begin?email=a%2Bb"), out)
    }

    @Test fun startOfferingACompanyPageKeepsItBesideTheCode() {
        val out = NativeSignIn.afterStart(200, mapOf("sso_url" to "/v1/sso/begin?email=x"), email, origin)
        assertEquals(Screen.Code(email, "$origin/v1/sso/begin?email=x"), out.screen)
        assertEquals(null, out.company)
    }

    @Test fun aCompanyPageElsewhereIsNeverOpened() {
        val out = NativeSignIn.afterStart(200, mapOf("sso_required" to true, "sso_url" to "https://evil.example/x"), email, origin)
        assertEquals(NativeSignIn.Outcome(Screen.Email, NativeSignIn.companyCannotOpen), out)
    }

    // MARK: the company's page coming back

    @Test fun companyReturnWithAPassIsSpent() {
        val back = NativeSignIn.companyBack("$origin/signin#sso_grant=ksso1_abc&email=ada%40example.com", origin)
        assertEquals(NativeSignIn.CompanyBack.Pass("ksso1_abc", "ada@example.com"), back)
    }

    @Test fun companyReturnFromAnotherHostIsRefused() {
        val back = NativeSignIn.companyBack("https://evil.example/signin#sso_grant=ksso1_abc&email=a%40b.co", origin)
        assertEquals(NativeSignIn.CompanyBack.Stop(NativeSignIn.Outcome(Screen.Email, NativeSignIn.companyFailed)), back)
    }

    @Test fun companyRefusalSaysTheCompanysSentence() {
        val back = NativeSignIn.companyBack("$origin/signin?sso_error=cancelled", origin)
        assertEquals(NativeSignIn.CompanyBack.Stop(NativeSignIn.Outcome(Screen.Email, SignIn.companyWords["cancelled"])), back)
    }

    @Test fun firstCompanySignInAsksForTheTermsWithTheNamedVersion() {
        val out = NativeSignIn.afterCompanyVerify(403, mapOf("code" to "terms_required", "terms_version" to "2026-12-01"), email, "ksso1_a")
        assertEquals(Screen.CompanyTerms(email, "ksso1_a", "2026-12-01"), out.screen)
        val none = NativeSignIn.afterCompanyVerify(403, mapOf("code" to "terms_required"), email, "ksso1_a")
        assertEquals(Screen.CompanyTerms(email, "ksso1_a", NativeSignIn.termsVersion), none.screen)
    }

    @Test fun refusedPassGoesBackToTheEmailNotTheCode() {
        val out = NativeSignIn.afterCompanyVerify(401, mapOf("error" to "That sign-in was already used."), email, "ksso1_a")
        assertEquals(Screen.Email, out.screen)
    }

    @Test fun termsMovedMidSignInAsksAgainUnderTheNewVersion() {
        val at = Screen.CompanyTerms(email, "ksso1_a", "2026-09-28")
        val moved = NativeSignIn.afterTermsVerify(403, mapOf("code" to "terms_required", "terms_version" to "2026-12-01"), at)
        assertEquals(NativeSignIn.Outcome(at.copy(version = "2026-12-01"), NativeSignIn.termsMoved), moved)
        val same = NativeSignIn.afterTermsVerify(403, mapOf("code" to "terms_required", "terms_version" to "2026-09-28"), at)
        assertEquals(NativeSignIn.Outcome(at, NativeSignIn.termsChanged), same)
    }

    @Test fun agreedTermsSignIn() {
        val at = Screen.CompanyTerms(email, "ksso1_a", "2026-09-28")
        val out = NativeSignIn.afterTermsVerify(200, mapOf("token" to "tok", "device_status" to "acked"), at)
        assertEquals(Screen.Done(session("acked")), out.screen)
        assertEquals(Screen.Email, NativeSignIn.back(at))
    }

    @Test fun startRefusalShowsTheCoordinatorsSentence() {
        val out = NativeSignIn.afterStart(429, mapOf("error" to "Too many codes."), email)
        assertEquals(Screen.Email, out.screen)
        assertEquals(SignIn.refusal("Too many codes."), out.error)
    }

    @Test fun startWithoutAnyAnswerSaysTheConnectionFailed() {
        val out = NativeSignIn.afterStart(-1, null, email)
        assertEquals(Screen.Email, out.screen)
        assertEquals(NativeSignIn.unreachable, out.error)
    }

    @Test fun startServerErrorWithoutASentenceUsesTheFallbackLine() {
        val out = NativeSignIn.afterStart(500, null, email)
        assertEquals(Screen.Email, out.screen)
        assertEquals(NativeSignIn.couldNotSend, out.error)
    }

    // MARK: verify

    @Test fun verifyWithoutAnAnswerKeepsTheCodeStep() {
        val out = NativeSignIn.afterVerify(-1, null, email)
        assertEquals(Screen.Code(email), out.screen)
        assertEquals(NativeSignIn.unreachable, out.error)
    }

    /** Iteration 4 review: a proxy's 5xx, a 429 or a redirect with no reason never says the code was wrong. */
    @Test fun aServerFailureIsNotAWrongCode() {
        for (st in listOf(502, 503, 429, 302)) {
            val v = NativeSignIn.afterVerify(st, null, email)
            assertEquals("$st", Screen.Code(email), v.screen)
            assertEquals("$st", NativeSignIn.unreachable, v.error)
            val s2 = NativeSignIn.afterSecond(st, null, second)
            assertEquals("$st", second, s2.screen)
            assertEquals("$st", NativeSignIn.unreachable, s2.error)
        }
        // Kosmos+'s own words on a 429 are still shown.
        assertEquals("Too many tries.", NativeSignIn.afterSecond(429, mapOf("error" to "Too many tries."), second).error)
        assertEquals(NativeSignIn.wrongCode, NativeSignIn.afterVerify(401, null, email).error)
    }

    @Test fun wrongCodeKeepsTheCodeStepWithTheLine() {
        val out = NativeSignIn.afterVerify(401, null, email)
        assertEquals(Screen.Code(email), out.screen)
        assertEquals(NativeSignIn.wrongCode, out.error)
    }

    @Test fun refusedDeviceProofSaysSendANewCode() {
        val out = NativeSignIn.afterVerify(401, mapOf("code" to "device_proof_refused"), email)
        assertEquals(Screen.Email, out.screen)
        assertEquals(NativeSignIn.keyRefused, out.error)
    }

    @Test fun refusedDeviceProofDropsTheKeySoANewCodeCanWork() {
        assertEquals(true, NativeSignIn.afterVerify(401, mapOf("code" to "device_proof_refused"), email).forgetKey)
        assertEquals(false, NativeSignIn.afterVerify(401, null, email).forgetKey)
    }

    @Test fun aKeyThatCouldNotBeKeptSaysCheckTheScreenLock() {
        assertEquals(NativeSignIn.Outcome(Screen.Email, NativeSignIn.keyNotKept), NativeSignIn.afterStart(NativeSignIn.KEY_NOT_KEPT, null, email))
        assertEquals(NativeSignIn.Outcome(Screen.Code(email), NativeSignIn.keyNotKept), NativeSignIn.afterVerify(NativeSignIn.KEY_NOT_KEPT, null, email))
    }

    @Test fun aFailedResendStaysOnTheCodeStep() {
        val at = Screen.Code(email)
        assertEquals(NativeSignIn.Outcome(at, NativeSignIn.unreachable), NativeSignIn.afterResend(-1, null, at))
        assertEquals(Screen.Code(email), NativeSignIn.afterResend(429, mapOf("error" to "Too many codes."), at).screen)
        assertEquals(NativeSignIn.Outcome(at), NativeSignIn.afterResend(200, mapOf("ok" to true), at))
    }

    @Test fun aResendAnsweredCompanyOnlyLeavesTheCodeStep() {
        // Send the code again could never work for this address now, so it goes where afterStart sends it.
        val out = NativeSignIn.afterResend(200, mapOf("sso_required" to true), Screen.Code(email), origin)
        assertEquals(NativeSignIn.Outcome(Screen.Email, NativeSignIn.companyCannotOpen), out)
    }

    @Test fun termsNeededAtVerifySaysSignInWithTheCompanyAgain() {
        val out = NativeSignIn.afterVerify(403, mapOf("code" to "terms_required"), email)
        assertEquals(Screen.Email, out.screen)
        assertEquals(NativeSignIn.companyTermsLost, out.error)
    }

    @Test fun ackedSignInIsDoneWithTheToken() {
        val out = NativeSignIn.afterVerify(200, mapOf("token" to "tok", "device_status" to "acked"), email)
        assertEquals(Screen.Done(session("acked")), out.screen)
    }

    @Test fun pendingWithNoComputerWaitsOnThatScreen() {
        val out = NativeSignIn.afterVerify(200, mapOf("token" to "tok", "device_status" to "pending"), email)
        assertEquals(Screen.Allow(session("pending")), out.screen)
    }

    @Test fun pendingWithAComputerCarriesTheMatchCode() {
        val body = mapOf(
            "token" to "tok", "device_status" to "pending", "match_code" to "472913",
            "addresses" to listOf("10.0.0.2"),
        )
        val out = NativeSignIn.afterVerify(200, body, email)
        assertEquals(Screen.Allow(session("pending", match = "472913", computer = true)), out.screen)
    }

    @Test fun deniedAtVerifyKeepsWaitingBecauseTheCoreAsksAgain() {
        val out = NativeSignIn.afterVerify(200, mapOf("token" to "tok", "device_status" to "denied"), email)
        assertEquals(Screen.Allow(session("denied")), out.screen)
    }

    @Test fun secondStepIsItsOwnScreen() {
        val out = NativeSignIn.afterVerify(200, mapOf("second" to "sms", "challenge" to "c1", "sent_to" to "••• 0123"), email)
        assertEquals(Screen.Second(email, "sms", "c1", "••• 0123"), out.screen)
        assertEquals(null, out.error)
    }

    @Test fun setupIsItsOwnScreen() {
        val out = NativeSignIn.afterVerify(200, mapOf("enrol" to true, "token" to "setup", "sms_available" to true), email)
        assertEquals(Screen.Setup("setup", sms = true), out.screen)
    }

    @Test fun answerWithoutAnyTokenSaysUpdateKosmos() {
        val out = NativeSignIn.afterVerify(200, mapOf("ok" to true), email)
        assertEquals(Screen.Email, out.screen)
        assertEquals(NativeSignIn.unknownAnswer, out.error)
    }

    @Test fun noWebReasonIsShownAsItsWebSentence() {
        // Every web case is said natively; none of the old "continues on the sign-in page" lines reach a screen.
        assertEquals(NativeSignIn.keyRefused, NativeSignIn.nativeWords(SignIn.webForKey))
        assertEquals(NativeSignIn.companyTermsLost, NativeSignIn.nativeWords(SignIn.webForTerms))
        assertEquals(NativeSignIn.companyCannotOpen, NativeSignIn.nativeWords(SignIn.webForCompany))
        assertEquals(NativeSignIn.unknownAnswer, NativeSignIn.nativeWords(SignIn.webForUnknown))
        assertEquals(NativeSignIn.unknownAnswer, NativeSignIn.nativeWords("anything else"))
        for (w in listOf(NativeSignIn.keyRefused, NativeSignIn.companyTermsLost, NativeSignIn.companyCannotOpen, NativeSignIn.unknownAnswer)) {
            assertFalse(w, w.contains("continues on") || w.contains("iPhone") || w.contains("App Store"))
        }
    }

    // MARK: the second step

    private val second = Screen.Second(email, "totp", "c1", null)

    @Test fun wrongSecondCodeStaysOnTheSecondStep() {
        val out = NativeSignIn.afterSecond(401, null, second)
        assertEquals(second, out.screen)
        assertEquals(NativeSignIn.wrongSecond, out.error)
    }

    @Test fun wrongSecondCodeKeepsTheCoordinatorsSentence() {
        val out = NativeSignIn.afterSecond(401, mapOf("error" to "Too many tries."), second)
        assertEquals(second, out.screen)
        assertEquals(SignIn.refusal("Too many tries."), out.error)
    }

    @Test fun secondCodeWithoutAnAnswerStays() {
        assertEquals(NativeSignIn.Outcome(second, NativeSignIn.unreachable), NativeSignIn.afterSecond(-1, null, second))
    }

    @Test fun rightSecondCodeGoesToTheAllow() {
        val out = NativeSignIn.afterSecond(200, mapOf("token" to "tok", "device_status" to "pending"), second)
        assertEquals(Screen.Allow(session("pending")), out.screen)
    }

    // MARK: setting a second step up

    private val setup = Screen.Setup("t", sms = true)
    private val totp = mapOf("kind" to "totp", "otpauth" to "otpauth://totp/Kosmos:a?secret=ABCD", "secret" to "ABCDEFGH")

    @Test fun authenticatorEnrolShowsTheKey() {
        val out = NativeSignIn.afterEnrol(200, totp, setup)
        assertEquals(Screen.SetupConfirm("t", true, "otpauth://totp/Kosmos:a?secret=ABCD", "ABCDEFGH"), out.screen)
    }

    @Test fun enrolThatSaysStartAgainGoesBackToTheEmail() {
        val out = NativeSignIn.afterEnrol(401, mapOf("error" to "This setup has expired. Sign in again."), setup)
        assertEquals(Screen.Email, out.screen)
    }

    @Test fun enrolAnsweringTextsWhenAnAppWasAskedIsRefused() {
        val out = NativeSignIn.afterEnrol(200, mapOf("kind" to "sms", "sent_to" to "x"), setup)
        assertEquals(setup, out.screen)
        assertEquals(NativeSignIn.tryAgain, out.error)
    }

    private val phoneStep = Screen.SetupPhone("t")

    @Test fun textEnrolGoesToItsCode() {
        val out = NativeSignIn.afterTextEnrol(200, mapOf("kind" to "sms", "sent_to" to "••• 0123"), phoneStep)
        assertEquals(Screen.SetupTextConfirm("t", "••• 0123"), out.screen)
    }

    @Test fun textEnrolRefusalStaysOnTheNumber() {
        val out = NativeSignIn.afterTextEnrol(400, mapOf("error" to "The number needs the country code, like +12145551234."), phoneStep)
        assertEquals(phoneStep, out.screen)
        assertEquals(SignIn.refusal("The number needs the country code, like +12145551234."), out.error)
    }

    @Test fun textEnrolTimedOutSaysATextMayComeAnyway() {
        assertEquals(NativeSignIn.Outcome(phoneStep, SignIn.textMayBeComing), NativeSignIn.afterTextEnrol(NativeSignIn.TIMED_OUT, null, phoneStep))
    }

    @Test fun textEnrolNeverSentSaysUnreachableNotMayCome() {
        assertEquals(NativeSignIn.Outcome(phoneStep, NativeSignIn.unreachable), NativeSignIn.afterTextEnrol(-1, null, phoneStep))
    }

    @Test fun aTimeoutAnywhereElseIsNoAnswerNotARefusal() {
        // -2 must never read as a refused code (a non-2xx status with no body).
        assertEquals(NativeSignIn.Outcome(Screen.Code(email), NativeSignIn.unreachable), NativeSignIn.afterVerify(NativeSignIn.TIMED_OUT, null, email))
        assertEquals(NativeSignIn.Outcome(Screen.Email, NativeSignIn.unreachable), NativeSignIn.afterStart(NativeSignIn.TIMED_OUT, null, email))
        assertEquals(NativeSignIn.Outcome(second, NativeSignIn.unreachable), NativeSignIn.afterSecond(NativeSignIn.TIMED_OUT, null, second))
        assertEquals(NativeSignIn.Outcome(Screen.Password, NativeSignIn.unreachable), NativeSignIn.afterReview(NativeSignIn.TIMED_OUT, null, email))
    }

    /** Iteration 5 review: the setup, company and terms steps read a proxy failure as no answer too. */
    @Test fun aServerFailureOnSetupCompanyAndTermsIsNotARefusal() {
        val app = Screen.SetupConfirm("t", false, "otpauth://totp/x", "AB")
        val terms = Screen.CompanyTerms(email, "ksso1_a", "2026-09-28")
        for (st in listOf(502, 503, 429)) {
            assertEquals("$st", NativeSignIn.Outcome(app, NativeSignIn.unreachable), NativeSignIn.afterConfirm(st, null, app, email))
            assertEquals("$st", NativeSignIn.Outcome(terms, NativeSignIn.unreachable), NativeSignIn.afterTermsVerify(st, null, terms))
            assertEquals("$st", NativeSignIn.Outcome(Screen.Email, NativeSignIn.unreachable),
                NativeSignIn.afterCompanyVerify(st, null, email, "ksso1_a"))
        }
        // Control: a refusal with words still reads as one.
        assertEquals(NativeSignIn.Outcome(app, "Too many tries."), NativeSignIn.afterConfirm(429, mapOf("error" to "Too many tries."), app, email))
    }

    /** Iteration 7 review: an Allow poll that changes nothing is not applied (it cleared the step's line). */
    @Test fun anAllowPollThatChangesNothingIsNotApplied() {
        val allow = Screen.Allow(session("pending"))
        assertTrue(NativeSignIn.pollChangesNothing(NativeSignIn.Outcome(allow), allow))
        assertFalse("a line to say", NativeSignIn.pollChangesNothing(NativeSignIn.Outcome(allow, "x"), allow))
        assertFalse("another step", NativeSignIn.pollChangesNothing(NativeSignIn.Outcome(Screen.Email), allow))
        val src = java.io.File("src/main/java/io/kosmos/app/signin/NativeSignInScreen.kt").readText()
        assertTrue("the poll uses it", src.contains("if (NativeSignIn.pollChangesNothing(outcome, screen)) continue"))
    }

    @Test fun wrongSetupCodeStaysWithTheRightLine() {
        val app = Screen.SetupConfirm("t", false, "otpauth://totp/x", "AB")
        assertEquals(NativeSignIn.Outcome(app, SignIn.setupCodeRefused(texted = false)), NativeSignIn.afterConfirm(401, null, app, email))
        val text = Screen.SetupTextConfirm("t", "your phone")
        assertEquals(NativeSignIn.Outcome(text, SignIn.setupCodeRefused(texted = true)), NativeSignIn.afterConfirm(401, null, text, email))
    }

    @Test fun rightSetupCodeSignsIn() {
        val text = Screen.SetupTextConfirm("t", "your phone")
        val out = NativeSignIn.afterConfirm(200, mapOf("token" to "tok", "device_status" to "acked"), text, email)
        assertEquals(Screen.Done(session("acked")), out.screen)
    }

    // MARK: App Review's password door

    @Test fun closedDoorGoesBackToTheEmailAndSaysUseACode() {
        assertEquals(NativeSignIn.Outcome(Screen.Email, SignIn.reviewClosed), NativeSignIn.afterReview(404, null, email))
    }

    @Test fun wrongPasswordStaysOnThePasswordStep() {
        assertEquals(NativeSignIn.Outcome(Screen.Password, SignIn.reviewRefused), NativeSignIn.afterReview(401, null, email))
    }

    @Test fun passwordWithoutAnAnswerStays() {
        assertEquals(NativeSignIn.Outcome(Screen.Password, NativeSignIn.unreachable), NativeSignIn.afterReview(-1, null, email))
    }

    @Test fun rightPasswordWaitsForTheReviewComputer() {
        val out = NativeSignIn.afterReview(200, mapOf("token" to "tok", "device_status" to "pending"), email)
        assertEquals(Screen.Allow(session("pending")), out.screen)
        assertEquals(Screen.Email, NativeSignIn.back(Screen.Password))
    }

    // MARK: surviving a recreated activity

    @Test fun everyScreenSurvivesSaveAndRestore() {
        val all = listOf(
            Screen.Email, Screen.Password, Screen.Code(email), Screen.Code(email, "$origin/v1/sso/begin?e=x"),
            Screen.CompanyTerms(email, "ksso1_a", "2026-09-28"), Screen.Second(email, "sms", "c1", "••• 0123"),
            Screen.Second(email, "totp", "c1", null), Screen.Setup("t", true), Screen.Setup("t", false),
            Screen.SetupConfirm("t", true, "otpauth://totp/x", "ABCD"), Screen.SetupPhone("t"),
            Screen.SetupTextConfirm("t", "your phone"), Screen.Allow(session("pending", match = "482913", computer = true)),
            Screen.Allow(session("pending")), Screen.Allow(session("pending", match = "482913", computer = true), oneTap = true),
            Screen.Denied(session("denied", computer = true)),
            Screen.NewHere(email), Screen.StepsSent(email),
        )
        for (screen in all) assertEquals(screen, NativeSignIn.restore(NativeSignIn.save(screen)))
        // Done is never kept: its session went to the board already.
        assertEquals(Screen.Email, NativeSignIn.restore(NativeSignIn.save(Screen.Done(session()))))
    }

    @Test fun aSavedStepThatCannotBeReadIsNull() {
        assertEquals(null, NativeSignIn.restore(listOf("code")))
        assertEquals(null, NativeSignIn.restore(listOf("allow", "tok", "NOT_A_STATUS")))
        assertEquals(null, NativeSignIn.restore(listOf("allowtap", "tok", "NOT_A_STATUS")))
        assertEquals(null, NativeSignIn.restore(listOf("nonsense")))
        assertEquals(null, NativeSignIn.restore(emptyList()))
    }

    @Test fun aFailedStepsResendStaysOnStepsSent() {
        val at = Screen.StepsSent(email)
        assertEquals(NativeSignIn.Outcome(at, NativeSignIn.unreachable), NativeSignIn.afterStepsResend(-1, null, at))
        assertEquals(NativeSignIn.Outcome(at), NativeSignIn.afterStepsResend(200, mapOf("ok" to true), at))
    }

    // MARK: kosmos#9731 one tap

    @Test fun onlyATextedSecondStepSaysPressAllow() {
        assertTrue(NativeSignIn.oneTapAllow("sms"))
        assertFalse(NativeSignIn.oneTapAllow("totp"))
        assertFalse(NativeSignIn.oneTapAllow(""))
        assertEquals("Press Allow on your computer.", NativeSignIn.allowOneTap)
        assertEquals("If your computer shows a code, it is 482913.", NativeSignIn.allowCodeAside("482913"))
    }

    private val pendingWithComputer = mapOf(
        "token" to "tok", "device_status" to "pending", "match_code" to "482913", "addresses" to listOf("10.0.0.2"),
    )
    private val waiting = session("pending", match = "482913", computer = true)

    @Test fun onlyATextedSecondCodeReachesTheOneTapAllow() {
        val texted = Screen.Second(email, "sms", "c1", "••• 0123")
        val app = Screen.Second(email, "totp", "c1", null)
        assertEquals(Screen.Allow(waiting, oneTap = true), NativeSignIn.afterSecond(200, pendingWithComputer, texted).screen)
        assertEquals(Screen.Allow(waiting), NativeSignIn.afterSecond(200, pendingWithComputer, app).screen)
        // Every other way into the Allow keeps the code words: the email code alone, a number or an authenticator
        // set up during this same sign-in, and App Review's password.
        assertEquals(Screen.Allow(waiting), NativeSignIn.afterVerify(200, pendingWithComputer, email).screen)
        assertEquals(Screen.Allow(waiting), NativeSignIn.afterConfirm(200, pendingWithComputer, Screen.SetupTextConfirm("t", "your phone"), email).screen)
        assertEquals(Screen.Allow(waiting), NativeSignIn.afterConfirm(200, pendingWithComputer, Screen.SetupConfirm("t", true, "otpauth://totp/x", "ABCD"), email).screen)
        assertEquals(Screen.Allow(waiting), NativeSignIn.afterReview(200, pendingWithComputer, email).screen)
        // A "no" answered with a fresh Allow keeps the code words too.
        val denied = mapOf("token" to "tok", "device_status" to "denied")
        assertEquals(Screen.Allow(session("denied")), NativeSignIn.afterSecond(200, denied, texted).screen)
    }

    @Test fun theAllowStepsWordsForEachForm() {
        // One tap: no large code, the strong sentence, and the code small beneath, spoken digit by digit.
        assertEquals(
            NativeSignIn.AllowWords(null, "Press Allow on your computer.", true,
                "If your computer shows a code, it is 482913.", "If your computer shows a code, it is 4 8 2 9 1 3."),
            NativeSignIn.allowWords(Screen.Allow(waiting, oneTap = true)),
        )
        // One tap before a computer has given a code: the sentence alone.
        assertEquals(
            NativeSignIn.AllowWords(null, "Press Allow on your computer.", true, null, null),
            NativeSignIn.allowWords(Screen.Allow(session("pending", computer = true), oneTap = true)),
        )
        // A code to match: the code large, and the words about matching it. This is the form that must never lose its code.
        assertEquals(
            NativeSignIn.AllowWords("482913", "Your computer is asking whether to let this phone in. Allow it there if it shows this code.", false, null, null),
            NativeSignIn.allowWords(Screen.Allow(waiting)),
        )
        assertEquals(
            NativeSignIn.AllowWords(null, "Your computer is asking whether to let this phone in. Allow it there.", false, null, null),
            NativeSignIn.allowWords(Screen.Allow(session("pending", computer = true))),
        )
        assertEquals("4 8 2 9 1 3", NativeSignIn.spoken("482913"))
    }

    @Test fun aWaitThatGoesOnKeepsItsWordsAndARestoreDoesToo() {
        val unknown = SignIn.AllowRead.Unknown
        val arrives = SignIn.AllowRead.Status(SignIn.DeviceStatus.PENDING, matchCode = "482913", hasComputer = true)
        for (tap in listOf(true, false)) {
            assertEquals(Screen.Allow(waiting, tap), NativeSignIn.afterAllow(unknown, waiting, tap).screen)
            assertEquals(Screen.Allow(waiting, tap), NativeSignIn.afterAllow(arrives, waiting, tap).screen)
            assertEquals(Screen.Allow(waiting, tap), NativeSignIn.afterAllow(arrives, session("pending"), tap).screen)
            assertEquals(Screen.Allow(waiting, tap), NativeSignIn.restore(NativeSignIn.save(Screen.Allow(waiting, tap))))
        }
        // The two saved forms differ, so a restore cannot turn one into the other.
        assertEquals("allowtap", NativeSignIn.save(Screen.Allow(waiting, true)).first())
        assertEquals("allow", NativeSignIn.save(Screen.Allow(waiting, false)).first())
    }

    // MARK: Back

    @Test fun backStepsThroughTheSetupAndElseToTheEmail() {
        assertEquals(null, NativeSignIn.back(Screen.Email))
        assertEquals(null, NativeSignIn.back(Screen.Done(session())))
        assertEquals(Screen.Email, NativeSignIn.back(Screen.Code(email)))
        assertEquals(Screen.Email, NativeSignIn.back(second))
        assertEquals(Screen.Email, NativeSignIn.back(setup))
        assertEquals(Screen.Setup("t", sms = false), NativeSignIn.back(Screen.SetupConfirm("t", false, "o", "s")))
        assertEquals(Screen.Setup("t", sms = true), NativeSignIn.back(phoneStep))
        assertEquals(phoneStep, NativeSignIn.back(Screen.SetupTextConfirm("t", "x")))
        assertEquals(Screen.NewHere(email), NativeSignIn.back(Screen.StepsSent(email)))
        assertEquals(Screen.Email, NativeSignIn.back(Screen.NewHere(email)))
    }

    // MARK: the Allow watch

    @Test fun acknowledgedAllowIsDoneAndKeepsTheToken() {
        val read = SignIn.AllowRead.Status(SignIn.DeviceStatus.ACKED, matchCode = null, hasComputer = true)
        val out = NativeSignIn.afterAllow(read, session("pending", match = "472913", computer = true), false)
        assertEquals(Screen.Done(session("acked", match = "472913", computer = true)), out.screen)
    }

    @Test fun aComputerConnectingMeanwhileShowsItsCode() {
        val read = SignIn.AllowRead.Status(SignIn.DeviceStatus.PENDING, matchCode = "472913", hasComputer = true)
        val out = NativeSignIn.afterAllow(read, session("pending"), false)
        assertEquals(Screen.Allow(session("pending", match = "472913", computer = true)), out.screen)
    }

    @Test fun onePollWithoutAComputerNeverTakesTheCodeAway() {
        // Only ever from no computer to one (iOS watchAllow): a reconnecting computer's empty poll changes nothing.
        val shown = session("pending", match = "472913", computer = true)
        val empty = SignIn.AllowRead.Status(SignIn.DeviceStatus.PENDING, matchCode = null, hasComputer = false)
        assertEquals(Screen.Allow(shown), NativeSignIn.afterAllow(empty, shown, false).screen)
        val other = SignIn.AllowRead.Status(SignIn.DeviceStatus.PENDING, matchCode = "111111", hasComputer = true)
        assertEquals(Screen.Allow(shown), NativeSignIn.afterAllow(other, shown, false).screen)
    }

    @Test fun deniedAllowShowsTheDeniedScreen() {
        val read = SignIn.AllowRead.Status(SignIn.DeviceStatus.DENIED, matchCode = null, hasComputer = true)
        val out = NativeSignIn.afterAllow(read, session("pending", computer = true), false)
        assertEquals(Screen.Denied(session("denied", computer = true)), out.screen)
    }

    @Test fun endedSessionReturnsToTheEmailStepWithALine() {
        val out = NativeSignIn.afterAllow(SignIn.AllowRead.Ended, session("pending"), false)
        assertEquals(Screen.Email, out.screen)
        assertEquals(NativeSignIn.allowEnded, out.error)
    }

    @Test fun unreadableAllowKeepsWaiting() {
        val out = NativeSignIn.afterAllow(SignIn.AllowRead.Unknown, session("pending"), false)
        assertEquals(Screen.Allow(session("pending")), out.screen)
    }

    @Test fun setupEmailSentShowsStepsSent() {
        assertEquals(Screen.StepsSent(email), NativeSignIn.afterSetupEmail(200, null, email).screen)
    }

    @Test fun setupEmailRefusalStaysOnNewHereWithItsLine() {
        val out = NativeSignIn.afterSetupEmail(500, mapOf("error" to "nope"), email)
        assertEquals(Screen.NewHere(email), out.screen)
        assertEquals(SignIn.refusal("nope"), out.error)
        assertEquals(NativeSignIn.setupFailed, NativeSignIn.afterSetupEmail(500, null, email).error)
    }

    @Test fun setupEmailNoAnswerIsUnreachable() {
        val out = NativeSignIn.afterSetupEmail(-1, null, email)
        assertEquals(Screen.NewHere(email), out.screen)
        assertEquals(NativeSignIn.unreachable, out.error)
    }

    @Test fun retryAfterComesOnlyWithA429() {
        assertEquals(30, NativeSignIn.retryAfterSecs(429, mapOf("retry_after_secs" to 30)))
        assertEquals(null, NativeSignIn.retryAfterSecs(500, mapOf("retry_after_secs" to 30)))
        assertEquals(null, NativeSignIn.retryAfterSecs(429, mapOf("retry_after_secs" to 0)))
        assertEquals(null, NativeSignIn.retryAfterSecs(429, null))
    }
}

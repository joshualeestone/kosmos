package io.kosmos.app

import io.kosmos.app.signin.NativeSignIn
import io.kosmos.app.signin.NativeSignIn.Screen
import io.kosmos.app.signin.SignIn
import org.junit.Assert.assertEquals
import org.junit.Test

/** kosmos#8046 native sign-in (slice 2a): the step reducer, proven on the JVM against the same answers iOS reads. */
class NativeSignInTest {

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

    @Test fun startRequiringACompanySignInGoesToTheWeb() {
        val out = NativeSignIn.afterStart(200, mapOf("sso_required" to true), email)
        assertEquals(Screen.Web(SignIn.webForCompany), out.screen)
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

    @Test fun wrongCodeKeepsTheCodeStepWithTheLine() {
        val out = NativeSignIn.afterVerify(401, null, email)
        assertEquals(Screen.Code(email), out.screen)
        assertEquals(NativeSignIn.wrongCode, out.error)
    }

    @Test fun refusedDeviceProofHandsOverToTheWeb() {
        val out = NativeSignIn.afterVerify(401, mapOf("code" to "device_proof_refused"), email)
        assertEquals(Screen.Web(SignIn.webForKey), out.screen)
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

    @Test fun secondStepGoesToTheWeb() {
        val out = NativeSignIn.afterVerify(200, mapOf("second" to "totp", "challenge" to "c1"), email)
        assertEquals(Screen.Web(NativeSignIn.webForSecond), out.screen)
    }

    @Test fun setupGoesToTheWeb() {
        val out = NativeSignIn.afterVerify(200, mapOf("enrol" to true, "token" to "setup"), email)
        assertEquals(Screen.Web(SignIn.webForSetup), out.screen)
    }

    @Test fun answerWithoutAnyTokenGoesToTheWebAsUnknown() {
        val out = NativeSignIn.afterVerify(200, mapOf("ok" to true), email)
        assertEquals(Screen.Web(SignIn.webForUnknown), out.screen)
    }

    // MARK: the Allow watch

    @Test fun acknowledgedAllowIsDoneAndKeepsTheToken() {
        val read = SignIn.AllowRead.Status(SignIn.DeviceStatus.ACKED, matchCode = null, hasComputer = true)
        val out = NativeSignIn.afterAllow(read, session("pending", match = "472913", computer = true))
        assertEquals(Screen.Done(session("acked", match = null, computer = true)), out.screen)
    }

    @Test fun stillPendingKeepsWaiting() {
        val read = SignIn.AllowRead.Status(SignIn.DeviceStatus.PENDING, matchCode = "472913", hasComputer = true)
        val out = NativeSignIn.afterAllow(read, session("pending", computer = true))
        assertEquals(Screen.Allow(session("pending", match = "472913", computer = true)), out.screen)
    }

    @Test fun deniedAllowShowsTheDeniedScreen() {
        val read = SignIn.AllowRead.Status(SignIn.DeviceStatus.DENIED, matchCode = null, hasComputer = true)
        val out = NativeSignIn.afterAllow(read, session("pending", computer = true))
        assertEquals(Screen.Denied(session("denied", computer = true)), out.screen)
    }

    @Test fun endedSessionReturnsToTheEmailStepWithALine() {
        val out = NativeSignIn.afterAllow(SignIn.AllowRead.Ended, session("pending"))
        assertEquals(Screen.Email, out.screen)
        assertEquals(NativeSignIn.allowEnded, out.error)
    }

    @Test fun unreadableAllowKeepsWaiting() {
        val out = NativeSignIn.afterAllow(SignIn.AllowRead.Unknown, session("pending"))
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

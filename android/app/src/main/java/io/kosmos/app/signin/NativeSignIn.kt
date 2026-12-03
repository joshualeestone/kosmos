package io.kosmos.app.signin

/**
 * kosmos#8046 native sign-in (slice 2a, Android): the screen-step reducer for the email-and-code sign-in, pure and
 * framework-free so the JVM suite proves it. It mirrors ios/Kosmos/SignInView.swift's step machine for the paths
 * this slice builds natively: the email step, the six-digit code step, the Mac's Allow wait, the "Your computer said
 * no" step, and the hand-off to the web sign-in page for everything else (a company sign-in, the second step, an
 * account that needs setup, a device-key refusal). Those are the web fallbacks SignIn.next already names.
 *
 * Inputs are the already-parsed answers (SignIn.answer / SignIn.allowRead), so this file never touches the network.
 * A status of -1 means the request never got an answer (no connection, a timeout); SignInHttp reports it that way.
 */
object NativeSignIn {

    /** One screen of the native flow. Data classes, so a state change restarts the Allow watch on a real change. */
    sealed interface Screen {
        /** The email step: type the address, press Send code. */
        data object Email : Screen

        /** The code step: a six-digit code was emailed to [email]. */
        data class Code(val email: String) : Screen

        /** Waiting for the computer to allow this phone. [session] holds the token the watch polls with. */
        data class Allow(val session: SignIn.Session) : Screen

        /** The computer said no. Use a different email goes back to [Email]; nothing leads to a web page. */
        data class Denied(val session: SignIn.Session) : Screen

        /** New to Kosmos?: set up the computer first. Nothing is created on the phone; the steps are emailed. */
        data class NewHere(val email: String) : Screen

        /** The steps were emailed to [email]; the person sets up the computer there, then signs in here. */
        data class StepsSent(val email: String) : Screen

        /** This sign-in continues on the web sign-in page; [reason] is the one line shown first. */
        data class Web(val reason: String) : Screen

        /** Signed in and allowed. [session] is handed to the board. */
        data class Done(val session: SignIn.Session) : Screen
    }

    /** The screen to show next, and the one line of error to show above it (null when there is none). */
    data class Outcome(val screen: Screen, val error: String? = null)

    const val unreachable = "Kosmos+ could not be reached. Check your connection, then try again."
    const val couldNotSend = "Kosmos+ could not send a code just now. Try again in a minute."
    const val wrongCode = "That code is not right or has expired."
    const val codeNotSix = "The code is six digits."
    const val notAnEmail = "That does not look like an email address."
    const val webForSecond = "Your account needs a second sign-in step. That continues on the sign-in page."
    const val webForDenied = "Your computer did not let this phone in. Sign in on the sign-in page to try again."
    const val allowEnded = "Your sign-in ended before your computer allowed it. Sign in again."

    /** What start said: a code is on its way, or the company's own sign-in is required (web for now). */
    fun afterStart(status: Int, body: Map<String, Any?>?, email: String): Outcome {
        if (status == -1) return Outcome(Screen.Email, unreachable)
        if (status !in 200..299) {
            return Outcome(Screen.Email, SignIn.refusal(body?.get("error")) ?: couldNotSend)
        }
        if (SignIn.companySignInRequired(body)) return Outcome(Screen.Web(SignIn.webForCompany))
        return Outcome(Screen.Code(email))
    }

    const val setupFailed = "Kosmos+ could not send the steps just now. Try again in a minute."

    /** What setup-email said: the steps are on their way, or a refusal to show on the New to Kosmos? step. */
    fun afterSetupEmail(status: Int, body: Map<String, Any?>?, email: String): Outcome {
        if (status == -1) return Outcome(Screen.NewHere(email), unreachable)
        if (status !in 200..299) return Outcome(Screen.NewHere(email), SignIn.refusal(body?.get("error")) ?: setupFailed)
        return Outcome(Screen.StepsSent(email))
    }

    /** Seconds a send must wait after a 429 (retry_after_secs); null when the answer carries none. */
    fun retryAfterSecs(status: Int, body: Map<String, Any?>?): Int? {
        if (status != 429) return null
        return (body?.get("retry_after_secs") as? Number)?.toInt()?.takeIf { it > 0 }
    }

    /** What verify said, mapped to the next screen. */
    fun afterVerify(status: Int, body: Map<String, Any?>?, email: String): Outcome {
        if (status == -1) return Outcome(Screen.Code(email), unreachable)
        val next = SignIn.next(SignIn.answer(status, body), email)
        val session = next.session
        return when (val step = next.step) {
            is SignIn.Step.Done -> session?.let { Outcome(Screen.Done(it)) } ?: Outcome(Screen.Web(SignIn.webForUnknown))
            is SignIn.Step.Allow -> session?.let { Outcome(Screen.Allow(it)) } ?: Outcome(Screen.Web(SignIn.webForUnknown))
            is SignIn.Step.Denied -> session?.let {
                // asking: Kosmos+ made a fresh Allow, so the screen keeps waiting rather than giving up.
                if (step.asking) Outcome(Screen.Allow(it)) else Outcome(Screen.Denied(it))
            } ?: Outcome(Screen.Web(SignIn.webForUnknown))
            is SignIn.Step.Setup -> Outcome(Screen.Web(SignIn.webForSetup))
            is SignIn.Step.Second -> Outcome(Screen.Web(webForSecond))
            is SignIn.Step.Web -> Outcome(Screen.Web(step.reason))
            is SignIn.Step.Code -> Outcome(Screen.Code(email), next.error ?: wrongCode)
        }
    }

    /** One poll of the Allow (GET /v1/account/me), applied to the waiting [session]. */
    fun afterAllow(read: SignIn.AllowRead, session: SignIn.Session): Outcome = when (read) {
        is SignIn.AllowRead.Status -> {
            val updated = session.copy(
                deviceStatus = read.deviceStatus,
                matchCode = read.matchCode,
                hasComputer = read.hasComputer,
            )
            when (read.deviceStatus) {
                SignIn.DeviceStatus.ACKED -> Outcome(Screen.Done(updated))
                SignIn.DeviceStatus.DENIED -> Outcome(Screen.Denied(updated))
                SignIn.DeviceStatus.PENDING -> Outcome(Screen.Allow(updated))
            }
        }
        SignIn.AllowRead.Ended -> Outcome(Screen.Email, allowEnded)
        SignIn.AllowRead.Unknown -> Outcome(Screen.Allow(session))
    }
}

package io.kosmos.app.signin

/**
 * kosmos#8046 native sign-in (Android): the screen-step reducer, pure and framework-free so the JVM suite proves it.
 * It mirrors ios/Kosmos/SignInView.swift's step machine (kosmos#9727): the email step, the six-digit code, the second
 * step (a code from an authenticator or a text), setting a second step up (an authenticator app, or texts to a mobile
 * number), the computer's Allow, "Your computer said no", and New to Kosmos?. No step is a web page (Josh 12-02): each
 * case the web page used to take is said on the email step instead, in the iPhone's words.
 *
 * Inputs are the already-parsed answers (SignIn.answer / SignIn.allowRead / SignIn.enrolled), so this file never
 * touches the network. A status of -1 means the request never got an answer (no connection, a timeout); SignInHttp
 * reports it that way.
 */
object NativeSignIn {

    /** One screen of the native flow. Data classes, so a state change restarts the Allow watch on a real change. */
    sealed interface Screen {
        /** The email step: type the address, press Send code. */
        data object Email : Screen

        /** App Review's password, offered only while Kosmos+'s review door is open (kosmos#7357). */
        data object Password : Screen

        /** The code step: a six-digit code was emailed to [email]. */
        data class Code(val email: String) : Screen

        /** The second step: [kind] "totp" (an authenticator) or "sms" (texted to [sentTo]), for [challenge]. */
        data class Second(val email: String, val kind: String, val challenge: String, val sentTo: String?) : Screen

        /** A second step is required and not set up. [token] is good only for setting it up; [sms] texts are offered. */
        data class Setup(val token: String, val sms: Boolean) : Screen

        /** An authenticator was added: the key to put in the app, then its code. */
        data class SetupConfirm(val token: String, val sms: Boolean, val otpauth: String, val secret: String) : Screen

        /** Texts as the second step: the mobile number to text. */
        data class SetupPhone(val token: String) : Screen

        /** A code was texted to [sentTo] to confirm the number. */
        data class SetupTextConfirm(val token: String, val sentTo: String) : Screen

        /** Waiting for the computer to allow this phone. [session] holds the token the watch polls with. */
        data class Allow(val session: SignIn.Session) : Screen

        /** The computer said no. Use a different email goes back to [Email]; nothing leads to a web page. */
        data class Denied(val session: SignIn.Session) : Screen

        /** New to Kosmos?: set up the computer first. Nothing is created on the phone; the steps are emailed. */
        data class NewHere(val email: String) : Screen

        /** The steps were emailed to [email]; the person sets up the computer there, then signs in here. */
        data class StepsSent(val email: String) : Screen

        /** Signed in and allowed. [session] is handed to the board. */
        data class Done(val session: SignIn.Session) : Screen
    }

    /** The screen to show next, and the one line of error to show with it (null when there is none). */
    data class Outcome(val screen: Screen, val error: String? = null)

    const val unreachable = "Kosmos+ could not be reached. Check your connection, then try again."
    const val couldNotSend = "Kosmos+ could not send a code just now. Try again in a minute."
    const val wrongCode = "That code is not right or has expired."
    const val wrongSecond = "That code is not right."
    const val codeNotSix = "The code is six digits."
    const val notAnEmail = "That does not look like an email address."
    const val allowEnded = "Your sign-in ended before your computer allowed it. Sign in again."
    const val noNumber = "Type your mobile number first."
    const val tryAgain = "That did not work. Try again."

    // kosmos#9727 (Josh 12-02): no web page anywhere in signing in. The iPhone's words, with "iPhone" read as "phone"
    // and the App Store as Google Play.
    const val keyRefused = "Kosmos+ could not check this phone's sign-in key. Send a new code to try again."
    const val keyNotKept = "This phone could not keep its sign-in key. Check that it has a screen lock set, restart it, then try again."
    const val unknownAnswer = "Kosmos+ answered in a way this version of Kosmos does not know. Update Kosmos from Google Play, then try again."
    const val companyTermsLost = "Your company's sign-in needs to make your account first. Sign in with your company's account again."
    /** Until the company's own page opens in a Custom Tab here (kosmos#8046, recorded on the card). */
    const val companyNotYet = "Your company signs you in with its own page, which this version of Kosmos cannot open yet."

    /** What start said: a code is on its way, or the company's own sign-in is required. */
    fun afterStart(status: Int, body: Map<String, Any?>?, email: String): Outcome {
        if (status == -1) return Outcome(Screen.Email, unreachable)
        if (status !in 200..299) {
            return Outcome(Screen.Email, SignIn.refusal(body?.get("error")) ?: couldNotSend)
        }
        if (SignIn.companySignInRequired(body)) return Outcome(Screen.Email, companyNotYet)
        return Outcome(Screen.Code(email))
    }

    const val setupFailed = "Kosmos+ could not send the steps just now. Try again in a minute."

    const val noPassword = "Enter the password."

    /**
     * What the review door said. A refusal stays on the password step (no code was sent); a closed door goes back to
     * the email step and says to use a code.
     */
    fun afterReview(status: Int, body: Map<String, Any?>?, email: String): Outcome {
        if (status == -1) return Outcome(Screen.Password, unreachable)
        return when (val r = SignIn.reviewAnswer(status, body)) {
            SignIn.ReviewAnswer.Closed -> Outcome(Screen.Email, SignIn.reviewClosed)
            is SignIn.ReviewAnswer.Refused -> Outcome(Screen.Password, r.message)
            is SignIn.ReviewAnswer.Answered -> fromAnswer(r.answer, email)
        }
    }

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
        return fromAnswer(SignIn.answer(status, body), email)
    }

    /**
     * What the second step's code said (POST /v1/signin/second). A wrong code stays on this step, where the challenge
     * is still good, never back to the email code (iOS verifySecond).
     */
    fun afterSecond(status: Int, body: Map<String, Any?>?, at: Screen.Second): Outcome {
        if (status == -1) return Outcome(at, unreachable)
        val answer = SignIn.answer(status, body)
        if (answer is SignIn.Answer.Refused && !answer.proofRefused) return Outcome(at, answer.message ?: wrongSecond)
        return fromAnswer(answer, at.email)
    }

    /** What "Set up an authenticator app" said (POST /v1/second/enrol, kind totp). */
    fun afterEnrol(status: Int, body: Map<String, Any?>?, at: Screen.Setup): Outcome {
        if (status == -1) return Outcome(at, unreachable)
        return when (val e = SignIn.enrolled(status, body)) {
            is SignIn.Enrolled.Totp -> Outcome(Screen.SetupConfirm(at.token, at.sms, e.otpauth, e.secret))
            // Not asked for: an authenticator was.
            is SignIn.Enrolled.Sms -> Outcome(at, tryAgain)
            // A setup Kosmos+ says to start again (the token ran out) goes back to the email.
            is SignIn.Enrolled.Refused -> Outcome(if (SignIn.startsOver(e.message)) Screen.Email else at, e.message)
        }
    }

    /**
     * What "Text me a code" said (POST /v1/second/enrol, kind sms). No answer may still mean a text was sent (Kosmos+
     * answers only once its text provider has), so it says so and offers "I got a code" (iOS textMayBeComing).
     */
    fun afterTextEnrol(status: Int, body: Map<String, Any?>?, at: Screen.SetupPhone): Outcome {
        if (status == -1) return Outcome(at, SignIn.textMayBeComing)
        return when (val e = SignIn.enrolled(status, body)) {
            is SignIn.Enrolled.Sms -> Outcome(Screen.SetupTextConfirm(at.token, e.sentTo))
            is SignIn.Enrolled.Totp -> Outcome(at, tryAgain)
            is SignIn.Enrolled.Refused -> Outcome(if (SignIn.startsOver(e.message)) Screen.Email else at, e.message)
        }
    }

    /**
     * What a setup's code said (POST /v1/second/confirm). A wrong code stays: the authenticator or the number is added
     * already, only the code was wrong or late. A setup Kosmos+ says to start again goes back to the email.
     */
    fun afterConfirm(status: Int, body: Map<String, Any?>?, at: Screen, email: String): Outcome {
        if (status == -1) return Outcome(at, unreachable)
        val answer = SignIn.answer(status, body)
        if (answer is SignIn.Answer.Refused && !answer.proofRefused) {
            if (SignIn.startsOver(answer.message)) return Outcome(Screen.Email, answer.message)
            return Outcome(at, answer.message ?: SignIn.setupCodeRefused(texted = at is Screen.SetupTextConfirm))
        }
        return fromAnswer(answer, email)
    }

    /** A verify, second or confirm answer as the next screen: SignIn.next's step, with each web case said natively. */
    private fun fromAnswer(answer: SignIn.Answer, email: String): Outcome {
        val next = SignIn.next(answer, email)
        val session = next.session
        return when (val step = next.step) {
            is SignIn.Step.Done -> session?.let { Outcome(Screen.Done(it)) } ?: Outcome(Screen.Email, unknownAnswer)
            is SignIn.Step.Allow -> session?.let { Outcome(Screen.Allow(it)) } ?: Outcome(Screen.Email, unknownAnswer)
            is SignIn.Step.Denied -> session?.let {
                // asking: Kosmos+ made a fresh Allow, so the screen keeps waiting rather than giving up.
                if (step.asking) Outcome(Screen.Allow(it)) else Outcome(Screen.Denied(it))
            } ?: Outcome(Screen.Email, unknownAnswer)
            is SignIn.Step.Setup -> Outcome(Screen.Setup(step.token, step.sms))
            is SignIn.Step.Second -> Outcome(Screen.Second(step.email, step.kind, step.challenge, step.sentTo))
            is SignIn.Step.Web -> Outcome(Screen.Email, nativeWords(step.reason))
            is SignIn.Step.Code -> Outcome(Screen.Code(email), next.error ?: wrongCode)
        }
    }

    /** The sentence the email step shows for a case the web page used to take. */
    fun nativeWords(webReason: String): String = when (webReason) {
        SignIn.webForKey -> keyRefused
        SignIn.webForTerms -> companyTermsLost
        SignIn.webForCompany -> companyNotYet
        else -> unknownAnswer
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

    /**
     * The step Back goes to (the arrow and the system back alike), as iOS SignIn.back: the setup screens step back
     * through the setup, the steps-sent screen back to New to Kosmos?, everything else to the email step. Null on the
     * email step and once done: there is nothing behind them.
     */
    fun back(from: Screen): Screen? = when (from) {
        Screen.Email, is Screen.Done -> null
        is Screen.SetupConfirm -> Screen.Setup(from.token, from.sms)
        is Screen.SetupPhone -> Screen.Setup(from.token, sms = true)
        is Screen.SetupTextConfirm -> Screen.SetupPhone(from.token)
        is Screen.StepsSent -> Screen.NewHere(from.email)
        is Screen.Password, is Screen.Code, is Screen.Second, is Screen.Setup, is Screen.Allow, is Screen.Denied, is Screen.NewHere -> Screen.Email
    }
}

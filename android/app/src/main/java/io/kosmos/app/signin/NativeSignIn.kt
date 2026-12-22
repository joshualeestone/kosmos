package io.kosmos.app.signin

import io.kosmos.app.board.Board

/**
 * kosmos#8046 native sign-in (Android): the screen-step reducer, pure and framework-free so the JVM suite proves it.
 * It mirrors ios/Kosmos/SignInView.swift's step machine (kosmos#9727): the email step, the six-digit code, the second
 * step (a code from an authenticator or a text), setting a second step up (an authenticator app, or texts to a mobile
 * number), the computer's Allow, "Your computer said no", and New to Kosmos?. No step is a web page (Josh 12-02): each
 * case the web page used to take is said on the email step instead, in the iPhone's words.
 *
 * Inputs are the already-parsed answers (SignIn.answer / SignIn.allowRead / SignIn.enrolled), so this file never
 * touches the network. A negative status means no answer came (-2: sent and not answered in time; -1: any other failure); SignInHttp
 * reports it that way.
 */
object NativeSignIn {

    /** What the app shows at the top (MainActivity's BoardApp): the native sign-in, or the board. */
    sealed interface AppScreen {
        data object SignIn : AppScreen
        /** [restoreChat]: a chat open before a recreation may come back (AgentsHost). */
        data class Board(val restoreChat: Boolean) : AppScreen
    }

    /**
     * kosmos#8046: [token] the session the board runs with now; [webRoute] the person chose the web sign-in page (kept
     * across a recreation, so a text-size change does not put the native screen back); [savedAtStart] this activity found a
     * saved session when it started. A chat comes back only for [savedAtStart]: an activity that started at a sign-in
     * (native, or the web route, which never saves a session, so this stays false for it on every recreation) comes
     * after whatever session the saved chat was open under, perhaps another account's (Raiden, #10290).
     */
    fun appScreen(token: String?, webRoute: Boolean, savedAtStart: Boolean): AppScreen =
        if (token == null && !webRoute) AppScreen.SignIn else AppScreen.Board(restoreChat = savedAtStart)

    /** One screen of the native flow. Data classes, so a state change restarts the Allow watch on a real change. */
    sealed interface Screen {
        /** The email step: type the address, press Send code. */
        data object Email : Screen

        /** App Review's password, offered only while Kosmos+'s review door is open (kosmos#7357). */
        data object Password : Screen

        /**
         * The code step: a six-digit code was emailed to [email]. [company] is the company's own sign-in page when
         * the address offers one too (Sign in with your company's account instead).
         */
        data class Code(val email: String, val company: String? = null) : Screen

        /**
         * A first company sign-in makes the account, so its terms are agreed here (screen 8). [grant] is the company's
         * pass, still unspent; [version] the terms version Kosmos+ named (this app's own when it named none).
         */
        data class CompanyTerms(val email: String, val grant: String, val version: String) : Screen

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

        /**
         * Waiting for the computer to allow this phone. [session] holds the token the watch polls with.
         * [oneTap] (kosmos#9731): this sign-in finished a texted second step, so the computer offers one tap and the
         * phone says to press Allow. It rides in the step itself, so it cannot outlive the sign-in that earned it.
         */
        data class Allow(val session: SignIn.Session, val oneTap: Boolean = false) : Screen

        /** The computer said no. Use a different email goes back to [Email]; nothing leads to a web page. */
        data class Denied(val session: SignIn.Session) : Screen

        /** New to Kosmos?: set up the computer first. Nothing is created on the phone; the steps are emailed. */
        data class NewHere(val email: String) : Screen

        /** The steps were emailed to [email]; the person sets up the computer there, then signs in here. */
        data class StepsSent(val email: String) : Screen

        /** Signed in and allowed. [session] is handed to the board. */
        data class Done(val session: SignIn.Session) : Screen
    }

    /**
     * The screen to show next, the one line of error to show with it (null when there is none), and [company], a
     * company's own sign-in page to open now in a Custom Tab (start said the company requires it).
     */
    data class Outcome(val screen: Screen, val error: String? = null, val company: String? = null, val forgetKey: Boolean = false,
                       /** Seconds before a send may be tried again (a 429's retry_after_secs), and a line to say with it
                        *  ("Sent again."): carried here so the screen showing when the answer lands sets them, not the
                        *  one that asked (SignInFlight, iteration 3 review). */
                       val cooldown: Int? = null, val notice: String? = null,
                       /** The review sign-in's effects on the screen showing when it lands (iteration 6 review): the
                        *  typed password cleared, the review door closed. [clearCode] empties the code field. */
                       val clearPassword: Boolean = false, val reviewClosed: Boolean = false, val clearCode: Boolean = false)

    /** SignInHttp's status for a request sent whose answer did not come in time (mirrored here, which is JVM-pure). */
    const val TIMED_OUT = -2

    /** SignInHttp's status when this phone's own key could not be made or used (the Keystore failed). */
    const val KEY_NOT_KEPT = -3

    /** The line for a request that got no answer: the key's own failure names the screen lock, any other the connection. */
    fun noAnswer(status: Int): String = if (status == KEY_NOT_KEPT) keyNotKept else unreachable

    const val unreachable = "Could not reach Kosmos+. Check your connection and try again."
    const val couldNotSend = "Kosmos+ could not send a code just now. Try again in a minute."
    const val wrongCode = "That code is not right or has expired."
    const val wrongSecond = "That code is not right."
    const val codeNotSix = "The code is six digits."
    const val notAnEmail = "That does not look like an email address."
    /**
     * kosmos#9731 (as the iPhone, onetapphone-9731): a computer offers a one-tap Allow, with no code to match, only for a sign-in that
     * finished the second step by a text on an account already on texts. Then the phone says to press Allow, with the
     * code small beneath for a computer that still shows one. Texts set up during this sign-in keep the code words.
     */
    fun oneTapAllow(secondKind: String): Boolean = secondKind == "sms"
    const val allowOneTap = "Press Allow on your computer."
    fun allowCodeAside(code: String): String = "If your computer shows a code, it is $code."
    const val allowMatchCode = "Your computer is asking whether to let this phone in. Allow it there if it shows this code."
    const val allowNoCode = "Your computer is asking whether to let this phone in. Allow it there."

    /**
     * What the Allow step says while a computer is asking, as the screen draws it: [bigCode] large when there is a
     * code to match, [lead] the sentence (said strongly for one tap), [aside] the small line under it and
     * [asideSpoken] the same line with the digits one by one, for TalkBack. The code is on the screen in both forms.
     */
    data class AllowWords(val bigCode: String?, val lead: String, val leadStrong: Boolean, val aside: String?, val asideSpoken: String?)

    fun allowWords(allow: Screen.Allow): AllowWords {
        val match = allow.session.matchCode
        return when {
            allow.oneTap -> AllowWords(
                bigCode = null, lead = allowOneTap, leadStrong = true,
                aside = match?.let { allowCodeAside(it) },
                asideSpoken = match?.let { allowCodeAside(spoken(it)) },
            )
            match != null -> AllowWords(bigCode = match, lead = allowMatchCode, leadStrong = false, aside = null, asideSpoken = null)
            else -> AllowWords(bigCode = null, lead = allowNoCode, leadStrong = false, aside = null, asideSpoken = null)
        }
    }

    /** A code as TalkBack should say it: one digit at a time. */
    fun spoken(code: String): String = code.toList().joinToString(" ")

    const val allowEnded = "This sign-in ended before your computer answered. Sign in again."
    const val noNumber = "Type your mobile number first."
    const val tryAgain = "That did not work. Try again."

    // kosmos#9727 (Josh 12-02): no web page anywhere in signing in. The iPhone's words, with "iPhone" read as "phone"
    // and the App Store as Google Play.
    const val keyRefused = "Kosmos+ could not check this phone's sign-in key. Send a new code to try again."
    const val keyNotKept = "This phone could not keep its sign-in key. Check that it has a screen lock set, restart it, then try again."
    const val unknownAnswer = "Kosmos+ answered in a way this version of Kosmos does not know. Update Kosmos from Google Play, then try again."
    const val companyTermsLost = "Your company's sign-in needs to make your account first. Sign in with your company's account again."
    /** A company's page this app cannot bring back yet (the activity has no App Link for /signin; kosmos#8046). */
    const val companyNotYet = "Your company signs you in with its own page, which this version of Kosmos cannot open yet."

    /** start required a company sign-in but named no page this app opens. */
    const val companyCannotOpen = "Your company's sign-in page could not open on this phone. Try again in a minute."
    const val pageCannotOpen = "That page could not open on this phone. Try again in a minute."
    const val companyFailed = "That company sign-in did not work. Try again, or use your email code."

    // The terms of a first company sign-in (screen 8), the iPhone's SignUp words.
    const val termsVersion = "2026-09-28"
    const val termsURL = "https://installkosmos.com/terms"
    const val privacyURL = "https://installkosmos.com/privacy"
    const val mustAgree = "Tick the box to agree to the Terms of Service and Privacy Policy."
    const val termsChanged = "The Terms of Service and Privacy Policy have changed since this version of Kosmos was made. Update Kosmos, then try again."
    const val termsMoved = "The Terms of Service and Privacy Policy changed while you were signing in. Read them again, tick the box to agree, then tap Continue."

    /**
     * What start said: a code is on its way (with the company's page offered too when there is one), or the company's
     * own sign-in is required, so no code is coming and its page opens now. [origin] is the coordinator's.
     */
    fun afterStart(status: Int, body: Map<String, Any?>?, email: String, origin: String = ""): Outcome {
        if (status < 0) return Outcome(Screen.Email, noAnswer(status))
        if (status !in 200..299) {
            return Outcome(Screen.Email, SignIn.refusal(body?.get("error")) ?: couldNotSend)
        }
        val company = SignIn.companySignInURL(body, origin)
        if (SignIn.companySignInRequired(body)) {
            return if (company != null) Outcome(Screen.Email, company = company) else Outcome(Screen.Email, companyCannotOpen)
        }
        return Outcome(Screen.Code(email, company))
    }

    /** What the company's page brought back: the pass to spend at verify, or why not (said on the email step). */
    sealed interface CompanyBack {
        data class Pass(val grant: String, val email: String) : CompanyBack
        data class Stop(val outcome: Outcome) : CompanyBack
    }

    fun companyBack(url: String, origin: String): CompanyBack = when (val r = SignIn.companyReturn(url, origin)) {
        is SignIn.CompanyReturn.Grant -> CompanyBack.Pass(r.grant, r.email)
        is SignIn.CompanyReturn.Refused -> CompanyBack.Stop(Outcome(Screen.Email, r.message))
        null -> CompanyBack.Stop(Outcome(Screen.Email, companyFailed))
    }

    /**
     * What verify said to a company's pass. A first company sign-in makes the account: the terms step, the pass kept.
     * A refused pass is not a code to retype: back to the email, with the sentence.
     */
    fun afterCompanyVerify(status: Int, body: Map<String, Any?>?, email: String, grant: String): Outcome {
        if (status < 0) return Outcome(Screen.Email, noAnswer(status))
        if (notJudged(status, body)) return Outcome(Screen.Email, unreachable)
        val answer = SignIn.answer(status, body)
        if (answer == SignIn.Answer.NeedsTerms) {
            val named = (body?.get("terms_version") as? String)?.takeIf { it.isNotEmpty() } ?: termsVersion
            return Outcome(Screen.CompanyTerms(email, grant, named))
        }
        return passNotCode(fromAnswer(answer, email))
    }

    /**
     * What verify said once the terms were agreed. Still asking for terms: a newer version named is taken and asked
     * again (the box unticked by the screen); the same one, or none, means this app cannot agree to what is current.
     */
    fun afterTermsVerify(status: Int, body: Map<String, Any?>?, at: Screen.CompanyTerms): Outcome {
        if (status < 0) return Outcome(at, noAnswer(status))
        if (notJudged(status, body)) return Outcome(at, unreachable)
        val answer = SignIn.answer(status, body)
        if (answer == SignIn.Answer.NeedsTerms) {
            val named = (body?.get("terms_version") as? String)?.takeIf { it.isNotEmpty() }
            return if (named != null && named != at.version) Outcome(at.copy(version = named), termsMoved) else Outcome(at, termsChanged)
        }
        return passNotCode(fromAnswer(answer, at.email))
    }

    private fun passNotCode(out: Outcome): Outcome =
        if (out.screen is Screen.Code) Outcome(Screen.Email, out.error) else out

    const val setupFailed = "Kosmos+ could not send the steps just now. Try again in a minute."

    const val noPassword = "Enter the password."

    /**
     * What the review door said. A refusal stays on the password step (no code was sent); a closed door goes back to
     * the email step and says to use a code.
     */
    fun afterReview(status: Int, body: Map<String, Any?>?, email: String): Outcome {
        if (status < 0) return Outcome(Screen.Password, noAnswer(status))
        return when (val r = SignIn.reviewAnswer(status, body)) {
            SignIn.ReviewAnswer.Closed -> Outcome(Screen.Email, SignIn.reviewClosed)
            is SignIn.ReviewAnswer.Refused -> Outcome(Screen.Password, r.message)
            is SignIn.ReviewAnswer.Answered -> fromAnswer(r.answer, email)
        }
    }

    /**
     * What "Send the code again" said. A failure stays on the code step with its line (the first code may still be
     * good), as the iPhone's does; only a company that now requires its own sign-in leaves it.
     */
    fun afterResend(status: Int, body: Map<String, Any?>?, at: Screen.Code, origin: String = ""): Outcome {
        val out = afterStart(status, body, at.email, origin)
        // Only a failed send stays: an answer that this address now signs in through its company (with no page this
        // app can open) goes to the email step, as afterStart does, since Send the code again could never work.
        val sendFailed = out.screen == Screen.Email && out.company == null && out.error != companyCannotOpen
        return if (sendFailed) Outcome(at, out.error) else out
    }

    /** "Send again" on the steps-sent screen: a failure stays there with its line, as a failed code resend does. */
    fun afterStepsResend(status: Int, body: Map<String, Any?>?, at: Screen.StepsSent): Outcome {
        val out = afterSetupEmail(status, body, at.email)
        return if (out.screen is Screen.NewHere) Outcome(at, out.error) else out
    }

    /** What setup-email said: the steps are on their way, or a refusal to show on the New to Kosmos? step. */
    fun afterSetupEmail(status: Int, body: Map<String, Any?>?, email: String): Outcome {
        if (status < 0) return Outcome(Screen.NewHere(email), noAnswer(status))
        if (status !in 200..299) return Outcome(Screen.NewHere(email), SignIn.refusal(body?.get("error")) ?: setupFailed)
        return Outcome(Screen.StepsSent(email))
    }

    /** Seconds a send must wait after a 429 (retry_after_secs); null when the answer carries none. */
    fun retryAfterSecs(status: Int, body: Map<String, Any?>?): Int? {
        if (status != 429) return null
        return (body?.get("retry_after_secs") as? Number)?.toInt()?.takeIf { it > 0 }
    }

    /** What verify said, mapped to the next screen. */
    /** An answer from something other than Kosmos+'s own refusal: a 5xx, a 429 or a redirect with no reason in it (a
     *  proxy's page). The code was not judged, so the step stays and says Kosmos+ could not be reached, never that the
     *  code was wrong (iteration 4 review). */
    fun notJudged(status: Int, body: Map<String, Any?>?): Boolean =
        (status >= 500 || status == 429 || status in 300..399) && (body?.get("error") as? String).isNullOrEmpty()

    fun afterVerify(status: Int, body: Map<String, Any?>?, email: String): Outcome {
        if (status < 0) return Outcome(Screen.Code(email), noAnswer(status))
        if (notJudged(status, body)) return Outcome(Screen.Code(email), unreachable)
        return fromAnswer(SignIn.answer(status, body), email)
    }

    /**
     * What the second step's code said (POST /v1/signin/second). A wrong code stays on this step, where the challenge
     * is still good, never back to the email code (iOS verifySecond).
     */
    fun afterSecond(status: Int, body: Map<String, Any?>?, at: Screen.Second): Outcome {
        if (status < 0) return Outcome(at, noAnswer(status))
        if (notJudged(status, body)) return Outcome(at, unreachable)
        val answer = SignIn.answer(status, body)
        if (answer is SignIn.Answer.Refused && !answer.proofRefused) return Outcome(at, answer.message ?: wrongSecond)
        return fromAnswer(answer, at.email, oneTap = oneTapAllow(at.kind))
    }

    /** What "Set up an authenticator app" said (POST /v1/second/enrol, kind totp). */
    fun afterEnrol(status: Int, body: Map<String, Any?>?, at: Screen.Setup): Outcome {
        if (status < 0) return Outcome(at, noAnswer(status))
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
        // -2: sent, but no answer in time. -1 is any other failure (no connection first of all), so not "may come".
        if (status == TIMED_OUT) return Outcome(at, SignIn.textMayBeComing)
        if (status < 0) return Outcome(at, noAnswer(status))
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
        if (status < 0) return Outcome(at, noAnswer(status))
        if (notJudged(status, body)) return Outcome(at, unreachable)
        val answer = SignIn.answer(status, body)
        if (answer is SignIn.Answer.Refused && !answer.proofRefused) {
            if (SignIn.startsOver(answer.message)) return Outcome(Screen.Email, answer.message)
            return Outcome(at, answer.message ?: SignIn.setupCodeRefused(texted = at is Screen.SetupTextConfirm))
        }
        return fromAnswer(answer, email)
    }

    /** A verify, second or confirm answer as the next screen: SignIn.next's step, with each web case said natively. */
    private fun fromAnswer(answer: SignIn.Answer, email: String, oneTap: Boolean = false): Outcome {
        val next = SignIn.next(answer, email)
        val session = next.session
        return when (val step = next.step) {
            is SignIn.Step.Done -> session?.let { Outcome(Screen.Done(it)) } ?: Outcome(Screen.Email, unknownAnswer)
            // Only afterSecond passes oneTap, and only for a texted code. A fresh Allow after a "no" (below) keeps
            // the code words: the safer of the two, since whether the computer offers one tap then is not known here.
            is SignIn.Step.Allow -> session?.let { Outcome(Screen.Allow(it, oneTap)) } ?: Outcome(Screen.Email, unknownAnswer)
            is SignIn.Step.Denied -> session?.let {
                // asking: Kosmos+ made a fresh Allow, so the screen keeps waiting rather than giving up.
                if (step.asking) Outcome(Screen.Allow(it)) else Outcome(Screen.Denied(it))
            } ?: Outcome(Screen.Email, unknownAnswer)
            is SignIn.Step.Setup -> Outcome(Screen.Setup(step.token, step.sms))
            is SignIn.Step.Second -> Outcome(Screen.Second(step.email, step.kind, step.challenge, step.sentTo))
            // A refused key is dropped (iOS forgetDeviceKey): the next code is signed by a new one, which is what the
            // sentence asks the person to try.
            is SignIn.Step.Web -> Outcome(Screen.Email, nativeWords(step.reason), forgetKey = step.reason == SignIn.webForKey)
            is SignIn.Step.Code -> Outcome(Screen.Code(email), next.error ?: wrongCode)
        }
    }

    /** The sentence the email step shows for a case the web page used to take. */
    fun nativeWords(webReason: String): String = when (webReason) {
        SignIn.webForKey -> keyRefused
        SignIn.webForTerms -> companyTermsLost
        SignIn.webForCompany -> companyCannotOpen
        else -> unknownAnswer
    }

    /**
     * kosmos#8046 screen 10: the Allow list's answers as one saveable string (address, name, state per line), so a
     * recreated activity shows the rows at once and asks only what is left. [keepOnly]: Ask again, where only those
     * addresses keep their answer and the rest are waiting.
     */
    fun saveAllowAnswers(rows: List<Board.AllowRow>, keepOnly: Set<String>? = null): String = rows.joinToString("\n") { r ->
        val state = if (keepOnly != null && r.address !in keepOnly) Board.AllowState.WAITING else r.state
        listOf(r.address, r.name, state.name).joinToString("\t") { it.replace('\t', ' ').replace('\n', ' ') }
    }

    /** The answers a resumed list keeps (the iPhone's resumeAllowing): never asked again without the person. */
    private val resumeKeeps = setOf(Board.AllowState.ALLOWED, Board.AllowState.SAID_NO, Board.AllowState.SKIPPED, Board.AllowState.SIGN_IN_AGAIN)

    /** The rows to show, and the answers to keep, from [saveAllowAnswers]. Anything unreadable is dropped. */
    fun restoreAllowAnswers(saved: String): Pair<List<Board.AllowRow>, Map<String, Board.AllowState>> {
        val rows = saved.split("\n").mapNotNull { line ->
            val f = line.split("\t")
            if (f.size != 3 || f[0].isEmpty()) return@mapNotNull null
            val state = Board.AllowState.values().firstOrNull { it.name == f[2] } ?: return@mapNotNull null
            Board.AllowRow(f[1], f[0], state)
        }
        return rows to rows.filter { it.state in resumeKeeps }.associate { it.address to it.state }
    }

    /**
     * Screen 10: whether the Allow list holds the account watch, so a computer's answer heard there does not end the step
     * (the iPhone's askingEach). From the moment the list runs, until it is found to have no computer to ask, or Kosmos+
     * refuses it, or two reads have failed with nothing on screen (so an answer the watch has is never stranded).
     */
    fun listHoldsWatch(running: Boolean, rowsShown: Boolean, noList: Boolean, refused: Boolean, readFailures: Int): Boolean =
        running && !noList && !refused && (rowsShown || readFailures < 2)

    /** The watch's [outcome] while the list holds it: an allow or a no is the list's to show; anything else applies. */
    fun watchApplies(outcome: Outcome, held: Boolean): Boolean =
        !(held && (outcome.screen is Screen.Done || outcome.screen is Screen.Denied))

    /** A poll that says the same step, with no line and nothing else to do: the screen keeps its own state. */
    fun pollChangesNothing(outcome: Outcome, shown: Screen): Boolean =
        outcome.screen == shown && outcome.error == null && outcome.company == null && !outcome.forgetKey &&
            outcome.cooldown == null && outcome.notice == null && !outcome.clearPassword && !outcome.clearCode && !outcome.reviewClosed

    /** One poll of the Allow (GET /v1/account/me), applied to the waiting [session]; a wait that goes on keeps [oneTap]. */
    fun afterAllow(read: SignIn.AllowRead, session: SignIn.Session, oneTap: Boolean): Outcome = when (read) {
        is SignIn.AllowRead.Status -> {
            val updated = session.copy(deviceStatus = read.deviceStatus)
            when (read.deviceStatus) {
                SignIn.DeviceStatus.ACKED -> Outcome(Screen.Done(updated))
                SignIn.DeviceStatus.DENIED -> Outcome(Screen.Denied(updated))
                // Only ever from "no computer" to one with its code (iOS watchAllow, review round 3 there): one poll
                // that comes back without addresses or a code never takes away a code the person is matching.
                SignIn.DeviceStatus.PENDING ->
                    if (!session.hasComputer && read.hasComputer) {
                        Outcome(Screen.Allow(updated.copy(matchCode = read.matchCode, hasComputer = true), oneTap))
                    } else {
                        Outcome(Screen.Allow(session, oneTap))
                    }
            }
        }
        SignIn.AllowRead.Ended -> Outcome(Screen.Email, allowEnded)
        SignIn.AllowRead.Unknown -> Outcome(Screen.Allow(session, oneTap))
    }

    /**
     * A screen as plain strings, so it survives the activity being recreated (a text-size or language change, the
     * process ended while a Custom Tab is in front) through rememberSaveable. The enrol token and the authenticator
     * key ride in the saved state with it: losing them would strand a setup Kosmos+ already started. Done is not
     * kept (its session is handed to the board at once). [restore] gives null for anything it cannot read.
     */
    fun save(screen: Screen): List<String?> = when (screen) {
        Screen.Email, is Screen.Done -> listOf("email")
        Screen.Password -> listOf("password")
        is Screen.Code -> listOf("code", screen.email, screen.company)
        is Screen.CompanyTerms -> listOf("terms", screen.email, screen.grant, screen.version)
        is Screen.Second -> listOf("second", screen.email, screen.kind, screen.challenge, screen.sentTo)
        is Screen.Setup -> listOf("setup", screen.token, screen.sms.toString())
        is Screen.SetupConfirm -> listOf("setupconfirm", screen.token, screen.sms.toString(), screen.otpauth, screen.secret)
        is Screen.SetupPhone -> listOf("setupphone", screen.token)
        is Screen.SetupTextConfirm -> listOf("setuptext", screen.token, screen.sentTo)
        is Screen.Allow -> listOf(if (screen.oneTap) "allowtap" else "allow") + saveSession(screen.session)
        is Screen.Denied -> listOf("denied") + saveSession(screen.session)
        is Screen.NewHere -> listOf("newhere", screen.email)
        is Screen.StepsSent -> listOf("stepssent", screen.email)
    }

    fun restore(saved: List<String?>): Screen? {
        fun at(i: Int): String? = saved.getOrNull(i)
        fun need(i: Int): String = at(i) ?: throw IllegalArgumentException()
        return try {
            when (at(0)) {
                "email" -> Screen.Email
                "password" -> Screen.Password
                "code" -> Screen.Code(need(1), at(2))
                "terms" -> Screen.CompanyTerms(need(1), need(2), need(3))
                "second" -> Screen.Second(need(1), need(2), need(3), at(4))
                "setup" -> Screen.Setup(need(1), need(2) == "true")
                "setupconfirm" -> Screen.SetupConfirm(need(1), need(2) == "true", need(3), need(4))
                "setupphone" -> Screen.SetupPhone(need(1))
                "setuptext" -> Screen.SetupTextConfirm(need(1), need(2))
                "allow" -> restoreSession(saved.drop(1))?.let { Screen.Allow(it) }
                "allowtap" -> restoreSession(saved.drop(1))?.let { Screen.Allow(it, oneTap = true) }
                "denied" -> restoreSession(saved.drop(1))?.let { Screen.Denied(it) }
                "newhere" -> Screen.NewHere(need(1))
                "stepssent" -> Screen.StepsSent(need(1))
                else -> null
            }
        } catch (_: IllegalArgumentException) {
            null
        }
    }

    private fun saveSession(s: SignIn.Session): List<String?> =
        listOf(s.token, s.deviceStatus.name, s.matchCode, s.hasComputer.toString())

    private fun restoreSession(l: List<String?>): SignIn.Session? {
        val token = l.getOrNull(0) ?: return null
        val status = SignIn.DeviceStatus.entries.firstOrNull { it.name == l.getOrNull(1) } ?: return null
        return SignIn.Session(token, status, l.getOrNull(2), l.getOrNull(3) == "true")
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
        is Screen.CompanyTerms, is Screen.Password, is Screen.Code, is Screen.Second, is Screen.Setup, is Screen.Allow, is Screen.Denied, is Screen.NewHere -> Screen.Email
    }
}

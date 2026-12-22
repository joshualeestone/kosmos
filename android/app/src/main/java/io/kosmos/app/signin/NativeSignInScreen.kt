package io.kosmos.app.signin

import android.content.Context
import io.kosmos.app.shell.exactSp
import io.kosmos.app.board.AllowList
import io.kosmos.app.board.Board
import io.kosmos.app.board.UrlBoardNet
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.rememberUpdatedState
import android.content.Intent
import android.os.Build
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.Saver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.geometry.Offset
import androidx.compose.foundation.selection.toggleable
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.withLink
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import io.kosmos.app.sweep.SweepDots
import java.util.concurrent.atomic.AtomicInteger
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * kosmos#8046 native sign-in (Android), built to Mona Lisa's spec (docs/design/android-signin-8046/spec.md on
 * androidsignin-8046): the steps are NativeSignIn's (JVM-tested); this composable draws them and drives them
 * through SignInHttp and the device key. Every action is a pill (ink filled for the main one, outlined for the
 * rest), the six code boxes are one field, Back is an arrow (never a close X) and the system back does the same,
 * and dark follows the phone. No step opens a web page in the app.
 *
 * A company's own sign-in page opens in a Custom Tab (the system's browser, never a web view in the app). Its return
 * (https://<coordinator>/signin with the pass in the fragment) reaches this screen as [companyReturn], which the
 * activity hands over from the App Link; the screen calls [onCompanyReturnTaken] once it has acted on it. The page is
 * opened only when [companyReturns] says the activity has that App Link: without it the page would end in the browser
 * with the pass, and the person would be left with nothing, so the step says it cannot open yet instead.
 *
 * Screen 10 (kosmos#8046, the iPhone's kosmos#9670): while the Allow step waits, every computer on the account is asked
 * in turn (board/AllowList), and the list replaces the one-computer screen once it is read. A computer that lets the
 * phone in hands its session to the board WebView's cookie jar, so the board page opens it already let in.
 *
 * Not built yet (recorded on kosmos#8046): passkeys (Credential Manager, which needs a dependency and the relay's
 * get_login_creds link).
 */
@Composable
fun NativeSignInScreen(
    origin: String,
    onSignedIn: (String) -> Unit,
    @Suppress("UNUSED_PARAMETER") onWeb: () -> Unit,
    companyReturn: String? = null,
    onCompanyReturnTaken: () -> Unit = {},
    companyReturns: Boolean = false,
    /** The step it opens on: the email step, except in the debug build's text size gallery (src/debug), which opens
     *  a later step to look at its layout at a large text size without signing in. */
    startAt: NativeSignIn.Screen = NativeSignIn.Screen.Email,
) {
    val http = remember(origin) {
        SignInHttp(origin = origin, deviceName = Build.MODEL ?: "Android", key = { KeystoreDeviceKey.orCreate() })
    }
    val scope = rememberCoroutineScope()
    val context = androidx.compose.ui.platform.LocalContext.current

    // The step and the address survive the activity being recreated (a theme or font change, the process
    // ended behind a Custom Tab); the typed code and password do not.
    var screen by rememberSaveable(stateSaver = screenSaver) { mutableStateOf<NativeSignIn.Screen>(startAt) }
    var email by rememberSaveable { mutableStateOf("") }
    // Set when this app opens a company's page, cleared when a return is taken: a return nobody here asked for (a link
    // carrying someone else's pass) is never spent with this phone's key.
    // When this app opened a company's page (ms), 0 for none. A return is spent only within 15 minutes of it, so a
    // page opened and walked away from does not leave the door open for a later link.
    var companyOpenedAt by rememberSaveable { mutableLongStateOf(0L) }
    var newHereEmail by rememberSaveable { mutableStateOf("") }
    var code by remember { mutableStateOf("") }
    var phone by rememberSaveable { mutableStateOf("") }
    // "A text may still arrive" was said for this number step: "I got a code" stays offered (also after a rotation or
    // an edit to the number, since the text may come all the same) until the step changes.
    var textMayCome by rememberSaveable { mutableStateOf(false) }
    var password by remember { mutableStateOf("") }
    var agreed by rememberSaveable { mutableStateOf(false) }
    // App Review's password door (kosmos#7357): asked once when the email step shows; an answer that says neither
    // open nor closed is asked again next time.
    var reviewDoor by remember { mutableStateOf(false) }
    var reviewAsked by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var notice by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    // Seconds left before a send may be tried again (a 429's retry_after_secs). Counts down once a second.
    var cooldown by remember { mutableIntStateOf(0) }
    val codeFocus = remember { FocusRequester() }

    LaunchedEffect(cooldown) {
        if (cooldown > 0) { delay(1000L); cooldown -= 1 }
    }

    fun openCompanyPage(page: String) {
        companyOpenedAt = System.currentTimeMillis()
        openCompany(context, page) { companyOpenedAt = 0L; error = NativeSignIn.companyCannotOpen }
    }

    fun apply(outcome: NativeSignIn.Outcome) {
        busy = false
        error = outcome.error
        // Any answer other than one that opens a company's page means the person went another way: a company return
        // after this is not one they are waiting for.
        if (outcome.company == null) companyOpenedAt = 0L
        if (outcome.error != null) notice = null
        var next = outcome.screen
        // A refused code keeps the company's page offered beside it (the answer does not repeat start's sso_url).
        val was = screen
        if (next is NativeSignIn.Screen.Code && next.company == null && was is NativeSignIn.Screen.Code && was.email == next.email) {
            next = was
        }
        if (outcome.error == SignIn.textMayBeComing) textMayCome = true
        if (next != screen) {
            // A code typed for one step is never carried into the next (iOS: a step change clears it).
            code = ""
            textMayCome = false
            // A new terms step, or a newer version named: the box is unticked and asked again.
            if (next is NativeSignIn.Screen.CompanyTerms) agreed = false
        }
        if (outcome.forgetKey) {
            // Busy until the key is gone, so the next Send code cannot sign with the refused one.
            busy = true
            scope.launch {
                // NonCancellable: a recreated activity cancels the scope, and a half-done forget would keep the refused key.
                withContext(kotlinx.coroutines.NonCancellable + Dispatchers.IO) { KeystoreDeviceKey.forget() }
                busy = false
            }
        }
        if (next is NativeSignIn.Screen.Done) onSignedIn(next.session.token) else screen = next
        outcome.cooldown?.let { cooldown = it }
        outcome.notice?.let { notice = it }
        if (outcome.clearPassword) password = ""
        if (outcome.clearCode) code = ""
        if (outcome.reviewClosed) { reviewDoor = false; reviewAsked = false }
        outcome.company?.let { page ->
            if (companyReturns) openCompanyPage(page)
            else error = NativeSignIn.companyNotYet
        }
    }

    // A request to Kosmos+ runs in SignInFlight's scope, which outlives this screen: a recreation while it is out does not
    // drop its answer (a code the server spent, a session it issued). Whichever screen is showing when it lands takes
    // it, once (iteration 2 review).
    fun request(work: suspend () -> NativeSignIn.Outcome) = SignInFlight.app.run(work)
    val landed by SignInFlight.app.landed.collectAsState()
    LaunchedEffect(landed) { SignInFlight.app.take(landed)?.let { apply(it) } }
    LaunchedEffect(Unit) { if (SignInFlight.app.pending) busy = true }

    fun sendCode() {
        if (busy || cooldown > 0) return
        val typed = email.trim()
        if (!SignIn.looksLikeEmail(typed)) { error = NativeSignIn.notAnEmail; return }
        busy = true
        error = null
        notice = null
        request {
            val reply = withContext(Dispatchers.IO) { http.start(typed) }
            NativeSignIn.afterStart(reply.status, reply.body, typed, origin).copy(cooldown = NativeSignIn.retryAfterSecs(reply.status, reply.body))
        }
    }

    fun resendCode(address: String) {
        if (busy || cooldown > 0) return
        busy = true
        error = null
        notice = null   // so a second Sent again. is a new line TalkBack announces
        val company = (screen as? NativeSignIn.Screen.Code)?.company   // read now, not from a screen a recreation replaced
        request {
            val reply = withContext(Dispatchers.IO) { http.start(address) }
            val outcome = NativeSignIn.afterResend(reply.status, reply.body, NativeSignIn.Screen.Code(address, company), origin)
            outcome.copy(cooldown = NativeSignIn.retryAfterSecs(reply.status, reply.body),
                notice = "Sent again.".takeIf { outcome.error == null && outcome.screen is NativeSignIn.Screen.Code })
        }
    }

    fun resendSteps(at: NativeSignIn.Screen.StepsSent) {
        if (busy || cooldown > 0) return
        busy = true
        error = null
        request {
            val reply = withContext(Dispatchers.IO) { http.setupEmail(at.email) }
            val outcome = NativeSignIn.afterStepsResend(reply.status, reply.body, at)
            outcome.copy(cooldown = NativeSignIn.retryAfterSecs(reply.status, reply.body),
                notice = "Sent again.".takeIf { outcome.error == null })
        }
    }

    fun sendSteps(address: String) {
        if (busy || cooldown > 0) return
        val typed = address.trim()
        if (!SignIn.looksLikeEmail(typed)) { error = NativeSignIn.notAnEmail; return }
        busy = true
        error = null
        request {
            val reply = withContext(Dispatchers.IO) { http.setupEmail(typed) }
            NativeSignIn.afterSetupEmail(reply.status, reply.body, typed).copy(cooldown = NativeSignIn.retryAfterSecs(reply.status, reply.body))
        }
    }

    fun verifyCode(address: String) {
        if (busy) return
        val typed = SignIn.code(code) ?: run { error = NativeSignIn.codeNotSix; return }
        busy = true
        error = null
        request {
            val reply = withContext(Dispatchers.IO) { http.verify(address, typed) }
            NativeSignIn.afterVerify(reply.status, reply.body, address)
        }
    }

    fun termsContinue(at: NativeSignIn.Screen.CompanyTerms) {
        if (busy) return
        if (!agreed) { error = NativeSignIn.mustAgree; return }
        busy = true
        error = null
        request {
            val reply = withContext(Dispatchers.IO) { http.verify(at.email, at.grant, terms = at.version) }
            NativeSignIn.afterTermsVerify(reply.status, reply.body, at)
        }
    }

    // The company's page came back through the App Link: spend its pass at verify, with this phone's own proof, for the
    // address the company vouched for.
    // The work runs in the screen's scope, not the effect's: handing the URL back (onCompanyReturnTaken) changes this
    // effect's key, which would cancel a verify still running in it and leave the screen busy.
    LaunchedEffect(companyReturn) {
        val url = companyReturn ?: return@LaunchedEffect
        onCompanyReturnTaken()
        val opened = companyOpenedAt
        // Not a page this app opened, or opened too long ago: never spent here.
        if (opened == 0L || System.currentTimeMillis() - opened > 15 * 60 * 1000L) return@LaunchedEffect
        if (busy) return@LaunchedEffect   // one request at a time: a second return while one is out is dropped
        companyOpenedAt = 0L
        when (val back = NativeSignIn.companyBack(url, origin)) {
            is NativeSignIn.CompanyBack.Stop -> apply(back.outcome)
            is NativeSignIn.CompanyBack.Pass -> {
                email = back.email
                busy = true
                error = null
                request {
                    val reply = withContext(Dispatchers.IO) { http.verify(back.email, back.grant) }
                    NativeSignIn.afterCompanyVerify(reply.status, reply.body, back.email, back.grant)
                }
            }
        }
    }

    fun passwordSignIn() {
        if (busy) return
        val typed = email.trim()
        if (!SignIn.looksLikeEmail(typed)) { error = NativeSignIn.notAnEmail; return }
        if (password.isEmpty()) { error = NativeSignIn.noPassword; return }
        val secret = password
        busy = true
        error = null
        request {
            val reply = withContext(Dispatchers.IO) { http.review(typed, secret) }
            val out = NativeSignIn.afterReview(reply.status, reply.body, typed)
            if (reply.status < 0) return@request out
            val answer = SignIn.reviewAnswer(reply.status, reply.body)
            // m733: the review session is a device the server made, never this key, so a kept key goes.
            if (SignIn.reviewDropsKey(answer)) withContext(kotlinx.coroutines.NonCancellable + Dispatchers.IO) { KeystoreDeviceKey.forget() }
            out.copy(reviewClosed = answer == SignIn.ReviewAnswer.Closed, clearPassword = answer !is SignIn.ReviewAnswer.Refused)
        }
    }

    // The second step's code (an authenticator's, or a text's). A wrong code stays here.
    fun verifySecond(at: NativeSignIn.Screen.Second) {
        if (busy) return
        val typed = SignIn.code(code) ?: run { error = NativeSignIn.codeNotSix; return }
        busy = true
        error = null
        request {
            val reply = withContext(Dispatchers.IO) { http.second(at.challenge, typed) }
            NativeSignIn.afterSecond(reply.status, reply.body, at)
        }
    }

    fun startSetup(at: NativeSignIn.Screen.Setup) {
        if (busy) return
        busy = true
        error = null
        request {
            val reply = withContext(Dispatchers.IO) { http.enrol(at.token) }
            NativeSignIn.afterEnrol(reply.status, reply.body, at).copy(clearCode = true)
        }
    }

    fun sendText(at: NativeSignIn.Screen.SetupPhone) {
        if (busy) return
        if (phone.none { it in '0'..'9' }) { error = NativeSignIn.noNumber; return }
        val number = phone
        busy = true
        error = null
        request {
            val reply = withContext(Dispatchers.IO) { http.enrol(at.token, phone = number) }
            NativeSignIn.afterTextEnrol(reply.status, reply.body, at).copy(clearCode = true)
        }
    }

    fun confirmSetup(at: NativeSignIn.Screen) {
        if (busy) return
        val token = when (at) {
            is NativeSignIn.Screen.SetupConfirm -> at.token
            is NativeSignIn.Screen.SetupTextConfirm -> at.token
            else -> return
        }
        val typed = SignIn.code(code) ?: run { error = NativeSignIn.codeNotSix; return }
        busy = true
        error = null
        request {
            val reply = withContext(Dispatchers.IO) { http.confirm(token, typed) }
            NativeSignIn.afterConfirm(reply.status, reply.body, at, email.trim())
        }
    }

    // Leaving a step: the arrow and the system back go to the same place (never a close), NativeSignIn.back. Never
    // while a request is out: its answer would land on a step the person has left.
    // Every move the person makes by a tap (not an answer from Kosmos+) goes through here, so nothing that belonged
    // to the step they left follows them: its line, its code, a 429's wait (iOS endWait), "I got a code", or a
    // company page they opened and walked away from.
    fun go(to: NativeSignIn.Screen) {
        error = null
        notice = null
        code = ""
        cooldown = 0
        textMayCome = false
        companyOpenedAt = 0L
        screen = to
    }

    fun back() {
        if (busy) return
        val to = NativeSignIn.back(screen) ?: return
        if (to is NativeSignIn.Screen.NewHere) newHereEmail = to.email
        go(to)
    }

    // Kept on while a request is out, so a back gesture then is ignored (back() refuses) rather than leaving the app
    // with the request still going.
    BackHandler(enabled = NativeSignIn.back(screen) != null) { back() }

    LaunchedEffect(screen) {
        if (screen != NativeSignIn.Screen.Email || reviewAsked) return@LaunchedEffect
        if (SignInNetwork.offForTests) {
            SignInNetwork.reviewDoorSkips.incrementAndGet()
            return@LaunchedEffect
        }
        reviewAsked = true
        SignInNetwork.reviewDoorAsks.incrementAndGet()
        var open: Boolean? = null
        try {
            open = SignIn.reviewDoorOpen(withContext(Dispatchers.IO) { http.reviewDoor() })
            reviewDoor = open == true
        } finally {
            // An answer that said neither, or one lost because the step changed first, is asked again next time.
            if (open == null) reviewAsked = false
        }
    }

    // A step with a code field opens with the keyboard up, and gets it back after a refused code (the field was
    // disabled while the request was out, which drops focus).
    LaunchedEffect(screen, busy) {
        if (busy) return@LaunchedEffect
        when (screen) {
            is NativeSignIn.Screen.Code, is NativeSignIn.Screen.Second,
            is NativeSignIn.Screen.SetupConfirm, is NativeSignIn.Screen.SetupTextConfirm ->
                // Not yet attached (the step's first frame) throws; the person can still tap a box.
                try { codeFocus.requestFocus() } catch (_: IllegalStateException) {}
            else -> Unit
        }
    }

    // kosmos#8046 screen 10: while the Allow step waits with a computer on the account, each computer is asked in turn,
    // with the session just issued (iOS ContentView.knockIfWaiting). A new session, or leaving the step, ends the run.
    // Each Ask again is a new run (askRound); the answers so far are saved (allowAnswers) so a recreated activity asks
    // only the computers left unasked or not answering (the iPhone's resumeAllowing), never one that allowed, said no
    // or was skipped.
    val allowToken = (screen as? NativeSignIn.Screen.Allow)?.session?.takeIf { it.hasComputer }?.token
    // Keyed on the session: another sign-in starts with no answers and round 0.
    var askRound by rememberSaveable(allowToken) { mutableIntStateOf(0) }
    var allowAnswers by rememberSaveable(allowToken) { mutableStateOf("") }
    // A list that ended by itself is only shown again after a recreation, never asked again without the person.
    var allowFinished by rememberSaveable(allowToken) { mutableStateOf(false) }
    val allowList = remember(allowToken, origin, askRound) {
        allowToken?.let { token ->
            val rows = NativeSignIn.restoreAllowAnswers(allowAnswers).first
            AllowList(
                net = UrlBoardNet(), coordinator = origin, session = token,
                key = { KeystoreDeviceKey.kept() }, remembered = null, onLetIn = ::letBoardIn,
                start = rows,
            )
        }
    }
    LaunchedEffect(allowList) {
        val list = allowList ?: return@LaunchedEffect
        if (allowFinished) return@LaunchedEffect
        // Read before the run's own rows start overwriting the saved answers.
        val keep = NativeSignIn.restoreAllowAnswers(allowAnswers).second
        launch { list.state.collect { st -> if (st.rows.isNotEmpty() && !list.retired) allowAnswers = NativeSignIn.saveAllowAnswers(st.rows) } }
        try {
            withContext(Dispatchers.IO) { list.run(keep) }
            if (list.state.value.rows.isNotEmpty() && Board.allowDone(list.state.value.rows)) allowFinished = true
        } catch (e: kotlinx.coroutines.CancellationException) {
            throw e
        } catch (_: Exception) {
            // The list failing is never the sign-in failing: the one-computer screen and its Continue stay.
        }
    }
    // The app back from the background (a locked phone, another app): the calls made while it was away failed, so a list
    // with rows left not answering is asked again, keeping every answer it had (the iPhone's resumeAllowing).
    val lifecycle = androidx.compose.ui.platform.LocalLifecycleOwner.current.lifecycle
    val listNow by rememberUpdatedState(allowList)
    androidx.compose.runtime.DisposableEffect(lifecycle) {
        var atStop: List<Board.AllowRow>? = null
        val watch = androidx.lifecycle.LifecycleEventObserver { _, event ->
            when (event) {
                androidx.lifecycle.Lifecycle.Event.ON_STOP -> atStop = listNow?.state?.value?.rows
                androidx.lifecycle.Lifecycle.Event.ON_START -> {
                    val list = listNow
                    val before = atStop
                    if (before != null && list != null && AllowList.resumeAfterAway(before, list.state.value.rows)) {
                        list.retired = true
                        allowAnswers = NativeSignIn.saveAllowAnswers(list.state.value.rows)
                        allowFinished = false
                        askRound++
                    }
                    atStop = null
                }
                else -> {}
            }
        }
        lifecycle.addObserver(watch)
        onDispose { lifecycle.removeObserver(watch) }
    }
    val listState = allowList?.state?.collectAsState()?.value
    val listing = listState != null && listState.rows.isNotEmpty()
    // The account watch is held from the moment the list starts, not only once it is read (the iPhone's askingEach):
    // a slow or failing read never lets an earlier answer end the step before the other computers are asked.
    // Released after two failed reads, so Kosmos+ not listing the computers never strands an answer the watch has.
    val holdWatch = listState != null && NativeSignIn.listHoldsWatch(
        running = true, rowsShown = listState.rows.isNotEmpty(), noList = listState.noList,
        refused = listState.refused, readFailures = listState.readFailures,
    )
    val holdWatchNow by rememberUpdatedState(holdWatch)

    // While the computer's Allow is pending, poll it every few seconds (as the iOS watch and the web page do).
    LaunchedEffect(screen) {
        val allow = screen as? NativeSignIn.Screen.Allow ?: return@LaunchedEffect
        val waiting = allow.session
        while (true) {
            delay(SignIn.allowPollSeconds.toLong() * 1000L)
            val reply = withContext(Dispatchers.IO) { http.me(waiting.token) }
            val read = SignIn.allowRead(reply.status.takeIf { it >= 0 }, reply.body)
            val outcome = NativeSignIn.afterAllow(read, waiting, allow.oneTap)
            // Screen 10: while the list is up, a computer's answer is the list's to show; only its Continue or Done moves
            // on (the iPhone keeps the list over its .allow and .denied steps). A sign-out still ends it.
            if (!NativeSignIn.watchApplies(outcome, holdWatchNow)) continue
            // Still waiting, nothing to say: not applied, so a line on this step stays and a busy flag is not dropped
            // every 3 seconds (iteration 7 review).
            if (NativeSignIn.pollChangesNothing(outcome, screen)) continue
            apply(outcome)
            if (outcome.screen !is NativeSignIn.Screen.Allow) break
        }
    }

    SignInTheme {
        val p = LocalPalette.current
        // The faint gold dots behind every step, as on the iPhone sign-in (spec: the ground). Drawn first, under all.
        DotField(modifier = Modifier.fillMaxSize().background(p.ground))
        Column(
            modifier = Modifier
                .fillMaxSize()
                .systemBarsPadding()
                .imePadding(),
        ) {
            if (NativeSignIn.back(screen) != null) {
                BackBar(onBack = { back() })
            }
            Column(
                modifier = Modifier
                    .weight(1f)
                    .verticalScroll(rememberScrollState())
                    .padding(horizontal = 24.dp, vertical = 12.dp),
                verticalArrangement = Arrangement.spacedBy(14.dp),
            ) {
                when (val s = screen) {
                    NativeSignIn.Screen.Email -> {
                        Title("Sign in to Kosmos+")
                        Body("Use the email address of your Kosmos+ account. We will send you a six-digit code.")
                        KosmosField(
                            value = email,
                            onValueChange = {
                                // A 429's wait ends with a new address (iOS endWait), not with any keystroke.
                                if (it.trim() != email.trim()) cooldown = 0
                                email = it; error = null; notice = null
                            },
                            label = "Email",
                            enabled = !busy,
                            keyboardType = KeyboardType.Email,
                            imeAction = ImeAction.Send,
                            onImeAction = { sendCode() },
                        )
                        Pill("Send code", filled = true, enabled = !busy && cooldown == 0) { sendCode() }
                        // Both halves take the taller one's height when a label wraps (spec: buttons).
                        Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth().height(IntrinsicSize.Min)) {
                            // The left half: App Review's password while its door is open, else empty, so New to
                            // Kosmos? never moves when it appears (spec screen 1).
                            if (reviewDoor) {
                                Pill("Sign in with a password", filled = false, enabled = !busy, modifier = Modifier.weight(1f).fillMaxHeight()) {
                                    password = ""
                                    go(NativeSignIn.Screen.Password)
                                }
                            } else {
                                Box(Modifier.weight(1f))
                            }
                            Pill("New to Kosmos?", filled = false, enabled = !busy, modifier = Modifier.weight(1f).fillMaxHeight()) {
                                newHereEmail = email
                                go(NativeSignIn.Screen.NewHere(email))
                            }
                        }
                    }

                    is NativeSignIn.Screen.CompanyTerms -> {
                        Title("Agree to the terms")
                        Body("Your company's sign-in worked. Agree to the terms to finish signing in.")
                        TermsRow(
                            agreed = agreed,
                            enabled = !busy,
                            onAgreed = { agreed = it; error = null },
                            onOpen = { openCompany(context, it) { error = NativeSignIn.pageCannotOpen } },
                        )
                        Pill("Continue", filled = true, enabled = !busy) { termsContinue(s) }
                    }

                    NativeSignIn.Screen.Password -> {
                        Title("Sign in with a password")
                        Body("For the App Review account. Everyone else signs in with a code sent by email.")
                        KosmosField(
                            value = email,
                            onValueChange = {
                                // A 429's wait ends with a new address (iOS endWait), not with any keystroke.
                                if (it.trim() != email.trim()) cooldown = 0
                                email = it; error = null; notice = null
                            },
                            label = "Email",
                            enabled = !busy,
                            keyboardType = KeyboardType.Email,
                            imeAction = ImeAction.Next,
                            onImeAction = {},
                        )
                        KosmosField(
                            value = password,
                            onValueChange = { password = it; error = null },
                            label = "Password",
                            enabled = !busy,
                            keyboardType = KeyboardType.Password,
                            imeAction = ImeAction.Send,
                            onImeAction = { passwordSignIn() },
                            secret = true,
                        )
                        Pill("Sign in", filled = true, enabled = !busy) { passwordSignIn() }
                    }

                    is NativeSignIn.Screen.Code -> {
                        Title("Check your email")
                        Body("We sent a six-digit code to")
                        Body(s.email, emphasis = true)
                        SixBoxes(
                            code = code,
                            focus = codeFocus,
                            enabled = !busy,
                            onValue = { code = it; error = null },
                            onDone = { verifyCode(s.email) },
                        )
                        Pill("Sign in", filled = true, enabled = !busy) { verifyCode(s.email) }
                        s.company?.takeIf { companyReturns }?.let { page ->
                            Pill("Sign in with your company's account instead", filled = false, enabled = !busy) {
                                openCompanyPage(page)
                            }
                        }
                        Pill("Send the code again", filled = false, enabled = !busy && cooldown == 0) { resendCode(s.email) }
                        notice?.let { Body(it, announce = true) }
                        Footnote("No code yet? Check the address for a typo, and look in spam. Codes go only to addresses with a Kosmos+ account.")
                        Pill("New to Kosmos?", filled = false, enabled = !busy) {
                            newHereEmail = s.email
                            go(NativeSignIn.Screen.NewHere(s.email))
                        }
                    }

                    is NativeSignIn.Screen.NewHere -> {
                        Title("New to Kosmos?")
                        Body("Kosmos runs your agents on a computer, so you set it up there first. Type your email address and we will send you the steps.")
                        KosmosField(
                            value = newHereEmail,
                            onValueChange = {
                                if (it.trim() != newHereEmail.trim()) cooldown = 0
                                newHereEmail = it; error = null
                            },
                            label = "Email",
                            enabled = !busy,
                            keyboardType = KeyboardType.Email,
                            imeAction = ImeAction.Send,
                            onImeAction = { sendSteps(newHereEmail) },
                        )
                        Pill("Email me the steps", filled = true, enabled = !busy && cooldown == 0) { sendSteps(newHereEmail) }
                    }

                    is NativeSignIn.Screen.StepsSent -> {
                        Title("Check your email")
                        Body("We sent the steps to")
                        Body(s.email, emphasis = true)
                        Body("Open the email on your computer and follow it there. Then come back here and sign in.")
                        Pill("Sign in", filled = true, enabled = !busy) {
                            email = s.email
                            go(NativeSignIn.Screen.Email)
                        }
                        Pill("Send again", filled = false, enabled = !busy && cooldown == 0) { resendSteps(s) }
                        notice?.let { Body(it, announce = true) }
                        Footnote("No email yet? Check the address for a typo, and look in spam.")
                    }

                    is NativeSignIn.Screen.Allow -> {
                        if (s.session.hasComputer && listing) {
                            AllowListSteps(
                                state = listState!!,
                                code = listState.code ?: s.session.matchCode,
                                skip = { allowList!!.skip(it) },
                                again = {
                                    // Ask again keeps only the allowed and the sign-in-again rows; the rest ask afresh.
                                    // One read of the rows for both, so a late allow is never saved as anything else.
                                    val now = allowList!!.state.value.rows
                                    allowList.retired = true
                                    allowAnswers = NativeSignIn.saveAllowAnswers(now, keepOnly = allowList.againKeeps(now).keys)
                                    allowFinished = false
                                    askRound++
                                },
                                finish = { onSignedIn(s.session.token) },
                            )
                        } else if (s.session.hasComputer) {
                            Title("Allow this phone on your computer")
                            // kosmos#9731: what to say is NativeSignIn.allowWords' (tested there); this only draws it.
                            val words = NativeSignIn.allowWords(s)
                            words.bigCode?.let { match ->
                                Text(
                                    text = match,
                                    style = TextStyle(fontFamily = FontFamily.Monospace, fontSize = 34.sp, fontWeight = FontWeight.Bold, letterSpacing = 4.sp),
                                    color = p.ink,
                                    modifier = Modifier.semantics { contentDescription = NativeSignIn.spoken(match) },
                                )
                            }
                            Body(words.lead, emphasis = words.leadStrong)
                            words.aside?.let { aside ->
                                Text(
                                    aside,
                                    style = MaterialTheme.typography.bodyMedium,
                                    color = p.secondary,
                                    modifier = Modifier.semantics { contentDescription = words.asideSpoken ?: aside },
                                )
                            }
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                Dots()
                                Text("Waiting for your computer", style = MaterialTheme.typography.bodyMedium, color = p.secondary)
                            }
                            Pill("Continue to the app", filled = false) { onSignedIn(s.session.token) }
                        } else {
                            Title("Set up your computer")
                            Body(setupWhat(email))
                            Pill("Send the link to your computer", filled = true) { shareLink(context) }
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                Dots()
                                Text("Waiting for your computer to sign in. This screen moves on by itself.", style = MaterialTheme.typography.bodyMedium, color = p.secondary)
                            }
                            Pill("Continue to the app", filled = false) { onSignedIn(s.session.token) }
                        }
                    }

                    is NativeSignIn.Screen.Denied -> {
                        Title("Your computer said no")
                        Body("Your computer did not let this phone in. If that was a mistake, sign in again and it will ask again.")
                        Pill("Use a different email", filled = false) { back() }
                    }

                    is NativeSignIn.Screen.Second -> {
                        Title("Type the code")
                        Body(SignIn.secondWords(s.kind, s.sentTo))
                        SixBoxes(code = code, focus = codeFocus, enabled = !busy, onValue = { code = it; error = null }, onDone = { verifySecond(s) })
                        Pill("Sign in", filled = true, enabled = !busy) { verifySecond(s) }
                        Pill("Use a different email", filled = false, enabled = !busy) { back() }
                    }

                    is NativeSignIn.Screen.Setup -> {
                        Title("Set up a second step")
                        Body(SignIn.setupWords)
                        Pill("Set up an authenticator app", filled = true, enabled = !busy) { startSetup(s) }
                        if (s.sms) {
                            Pill("Use text messages instead", filled = false, enabled = !busy) {
                                go(NativeSignIn.Screen.SetupPhone(s.token))
                            }
                        }
                    }

                    is NativeSignIn.Screen.SetupConfirm -> {
                        Title("Add your key")
                        Body("Add Kosmos to your authenticator app with the button, or type this key into the app yourself. Then type the six-digit code it shows.")
                        Pill("Add to my authenticator app", filled = false, enabled = !busy) { openAuthenticator(context, s.otpauth) }
                        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
                            Text(
                                text = SignIn.grouped(s.secret),
                                style = TextStyle(fontFamily = FontFamily.Monospace, fontSize = 16.sp),
                                color = p.ink,
                                modifier = Modifier.weight(1f).semantics { contentDescription = "Key: " + s.secret.toList().joinToString(" ") },
                            )
                            Pill("Copy", filled = false, modifier = Modifier) { copySecret(context, s.secret) }
                        }
                        SixBoxes(code = code, focus = codeFocus, enabled = !busy, onValue = { code = it; error = null }, onDone = { confirmSetup(s) })
                        Pill("Confirm", filled = true, enabled = !busy) { confirmSetup(s) }
                    }

                    is NativeSignIn.Screen.SetupPhone -> {
                        Title("Your mobile number")
                        Body(SignIn.phoneWords)
                        KosmosField(
                            value = phone,
                            onValueChange = { phone = it; error = null },
                            label = "Mobile number",
                            enabled = !busy,
                            keyboardType = KeyboardType.Phone,
                            imeAction = ImeAction.Send,
                            onImeAction = { sendText(s) },
                            // "A text may still arrive" is not a refusal of the number, so it is not drawn red on it.
                            error = error.takeIf { it != SignIn.textMayBeComing },
                        )
                        Pill("Text me a code", filled = true, enabled = !busy) { sendText(s) }
                        if (error == SignIn.textMayBeComing) Body(SignIn.textMayBeComing, announce = true)
                        if (textMayCome) {
                            Pill("I got a code", filled = false, enabled = !busy) {
                                go(NativeSignIn.Screen.SetupTextConfirm(s.token, "your phone"))
                            }
                        }
                    }

                    is NativeSignIn.Screen.SetupTextConfirm -> {
                        Title("Type the code")
                        Body(SignIn.secondWords("sms", s.sentTo))
                        SixBoxes(code = code, focus = codeFocus, enabled = !busy, onValue = { code = it; error = null }, onDone = { confirmSetup(s) })
                        Pill("Confirm", filled = true, enabled = !busy) { confirmSetup(s) }
                        Pill("Use a different number", filled = false, enabled = !busy) { back() }
                    }

                    is NativeSignIn.Screen.Done -> Dots()
                }

                // The number screen shows its refusal on the field itself (screen 7), so it is not said twice.
                if (screen !is NativeSignIn.Screen.SetupPhone) {
                    error?.let {
                        // Announced when it appears (TalkBack), since it can sit below the fold with the keyboard up.
                        Text(
                            it,
                            style = MaterialTheme.typography.bodyMedium,
                            color = p.error,
                            modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite },
                        )
                    }
                }
            }
        }
    }
}

/**
 * kosmos#11726: on in the unit tests that start MainActivity or draw this screen (SignInOfflineRule), so the email step
 * does not ask the coordinator for the review door. That request is real network from a test. Its blocking call cannot
 * be interrupted, so it runs on after the screen is gone until it is answered or times out, and the cancelled effect
 * then resumes on the main thread; when that lands just as Robolectric resets the main looper between tests, the
 * dropped message leaves Compose's main dispatcher stuck, and every later Compose test in the JVM fails with
 * AppNotIdleException. Never set by the app. [reviewDoorAsks] counts the asks made and [reviewDoorSkips] the ones the
 * switch skipped, so a test can check the step was reached and asked nothing.
 */
internal object SignInNetwork {
    @Volatile var offForTests = false
    val reviewDoorAsks = AtomicInteger()
    val reviewDoorSkips = AtomicInteger()
}

/** A step as plain strings for rememberSaveable (NativeSignIn.save / restore, pinned by the JVM tests). */
private val screenSaver: Saver<NativeSignIn.Screen, ArrayList<String?>> = Saver(
    save = { ArrayList(NativeSignIn.save(it)) },
    restore = { NativeSignIn.restore(it) ?: NativeSignIn.Screen.Email },
)

/** The set-up screen's line, the iPhone's (SignUp.setupWhat): what a computer is for, and where to sign in on it. */
internal fun setupWhat(email: String?): String {
    val who = email?.trim()?.takeIf { it.isNotEmpty() } ?: "the email you used here"
    return "Kosmos runs your agents on a computer. On the computer you want to reach, open Kosmos, go to Settings, then " +
        "Kosmos+, choose Sign in, and use $who. If Kosmos isn't on it yet, install it there first."
}

/** A page in a Custom Tab: the system's browser over the app, never a web view inside it. [failed] when none opens. */
private fun openCompany(context: Context, url: String, failed: () -> Unit) {
    try {
        androidx.browser.customtabs.CustomTabsIntent.Builder().setShowTitle(true).build()
            .launchUrl(context, android.net.Uri.parse(url))
    } catch (_: android.content.ActivityNotFoundException) {
        failed()
    }
}

/** The otpauth link, to whichever authenticator app the phone has; none installed says so on the step's line. */
private fun openAuthenticator(context: Context, otpauth: String) {
    try {
        context.startActivity(Intent(Intent.ACTION_VIEW, android.net.Uri.parse(otpauth)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    } catch (_: android.content.ActivityNotFoundException) {
        android.widget.Toast.makeText(context, "No authenticator app is on this phone. Type the key into one instead.", android.widget.Toast.LENGTH_LONG).show()
    }
}

/**
 * The key is the second step itself, so the copy is marked sensitive (Android 13 and later hide it from the
 * clipboard preview), and cleared after two minutes when it is still the clip. Android 10 and later let an app read
 * the clipboard only while it is in front, so if the person is still in their authenticator app then, the clear
 * does nothing: the system's own clipboard expiry is what removes it there (unlike the iPhone's two-minute limit).
 */
private fun copySecret(context: Context, secret: String) {
    val board = context.getSystemService(Context.CLIPBOARD_SERVICE) as android.content.ClipboardManager
    val clip = android.content.ClipData.newPlainText("Kosmos key", secret)
    clip.description.extras = android.os.PersistableBundle().apply { putBoolean("android.content.extra.IS_SENSITIVE", true) }
    board.setPrimaryClip(clip)
    android.os.Handler(android.os.Looper.getMainLooper()).postDelayed({
        val now = board.primaryClip
        if (now != null && now.itemCount > 0 && now.getItemAt(0).text?.toString() == secret) {
            if (Build.VERSION.SDK_INT >= 28) board.clearPrimaryClip() else board.setPrimaryClip(android.content.ClipData.newPlainText("", ""))
        }
    }, 120_000L)
}

/** The "Share the link" step's text: the Android share sheet (screen 11, kosmos#8046). */
private fun shareLink(context: Context) {
    val send = Intent(Intent.ACTION_SEND)
        .setType("text/plain")
        .putExtra(Intent.EXTRA_TEXT, "Install Kosmos on your computer: https://installkosmos.com/#install")
    context.startActivity(Intent.createChooser(send, "Install Kosmos on your computer").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
}

/** The palette, light or dark (the phone's setting). Map into the Material scheme so no default colour shows. */
private class Palette(
    val ground: Color,
    val surface: Color,
    val ink: Color,
    val secondary: Color,
    val line: Color,
    val fieldLine: Color,
    val error: Color,
    val gold: Color,
)

private val LightPalette = Palette(
    ground = Color(0xFFFAF9F7), surface = Color(0xFFFFFFFF), ink = Color(0xFF14161A), secondary = Color(0xFF4A4F57),
    line = Color(0xFFE3E1DC), fieldLine = Color(0xFFCFCAC0), error = Color(0xFFB3261E), gold = Color(0xFFD6A62E),
)

private val DarkPalette = Palette(
    ground = Color(0xFF0C0D0F), surface = Color(0xFF17191C), ink = Color(0xFFF5F5F4), secondary = Color(0xFFA9ADB3),
    line = Color(0xFF2A2D31), fieldLine = Color(0xFF3A3E44), error = Color(0xFFFF8C82), gold = Color(0xFFE3B341),
)

private val LocalPalette = staticCompositionLocalOf { LightPalette }

@Composable
private fun SignInTheme(content: @Composable () -> Unit) {
    val dark = androidx.compose.foundation.isSystemInDarkTheme()
    val p = if (dark) DarkPalette else LightPalette
    val scheme = if (dark) {
        darkColorScheme(primary = p.ink, onPrimary = p.ground, background = p.ground, onBackground = p.ink,
            surface = p.surface, onSurface = p.ink, outline = p.fieldLine, error = p.error, onError = p.ground)
    } else {
        lightColorScheme(primary = p.ink, onPrimary = p.ground, background = p.ground, onBackground = p.ink,
            surface = p.surface, onSurface = p.ink, outline = p.fieldLine, error = p.error, onError = p.ground)
    }
    CompositionLocalProvider(LocalPalette provides p) {
        MaterialTheme(colorScheme = scheme) { Box(Modifier.fillMaxSize()) { content() } }
    }
}

/** Back, as an arrow at the top of every step after the first (never a close X). */
@Composable
private fun BackBar(onBack: () -> Unit) {
    val p = LocalPalette.current
    Box(
        modifier = Modifier
            .fillMaxWidth()
            .height(56.dp)
            .clickable(role = Role.Button, onClick = onBack)
            .semantics { contentDescription = "Back" }
            .padding(start = 8.dp),
        contentAlignment = Alignment.CenterStart,
    ) {
        androidx.compose.foundation.Canvas(modifier = Modifier.size(24.dp)) {
            val w = 2.dp.toPx()
            drawLine(p.ink, start = Offset(15.dp.toPx(), 4.dp.toPx()), end = Offset(7.dp.toPx(), 12.dp.toPx()), strokeWidth = w, cap = StrokeCap.Round)
            drawLine(p.ink, start = Offset(7.dp.toPx(), 12.dp.toPx()), end = Offset(15.dp.toPx(), 20.dp.toPx()), strokeWidth = w, cap = StrokeCap.Round)
        }
    }
}

/** A full-width pill: filled (ink) for the main action, outlined for the rest. Enabled/disabled both keep the height. */
@Composable
private fun Pill(
    label: String,
    filled: Boolean,
    enabled: Boolean = true,
    modifier: Modifier = Modifier.fillMaxWidth(),
    onClick: () -> Unit,
) {
    val p = LocalPalette.current
    if (filled) {
        Button(
            onClick = onClick,
            enabled = enabled,
            modifier = modifier.heightIn(min = 48.dp),
            shape = CircleShape,
            colors = ButtonDefaults.buttonColors(
                containerColor = p.ink, contentColor = p.ground,
                disabledContainerColor = p.line, disabledContentColor = p.secondary,
            ),
        ) { Text(label, maxLines = 2, textAlign = TextAlign.Center) }
    } else {
        OutlinedButton(
            onClick = onClick,
            enabled = enabled,
            modifier = modifier.heightIn(min = 48.dp),
            shape = CircleShape,
            border = BorderStroke(1.dp, p.fieldLine),
            colors = ButtonDefaults.outlinedButtonColors(contentColor = p.ink, disabledContentColor = p.secondary),
        ) { Text(label, maxLines = 2, textAlign = TextAlign.Center) }
    }
}

@Composable
private fun KosmosField(
    value: String,
    onValueChange: (String) -> Unit,
    label: String,
    enabled: Boolean,
    keyboardType: KeyboardType,
    imeAction: ImeAction,
    onImeAction: () -> Unit,
    error: String? = null,
    secret: Boolean = false,
) {
    val p = LocalPalette.current
    OutlinedTextField(
        isError = error != null,
        visualTransformation = if (secret) androidx.compose.ui.text.input.PasswordVisualTransformation()
            else androidx.compose.ui.text.input.VisualTransformation.None,
        supportingText = error?.let { { Text(it) } },
        value = value,
        onValueChange = onValueChange,
        label = { Text(label) },
        singleLine = true,
        enabled = enabled,
        keyboardOptions = KeyboardOptions(keyboardType = keyboardType, imeAction = imeAction),
        keyboardActions = KeyboardActions(onSend = { onImeAction() }, onDone = { onImeAction() }),
        colors = OutlinedTextFieldDefaults.colors(
            focusedBorderColor = p.ink, unfocusedBorderColor = p.fieldLine,
            focusedLabelColor = p.ink, unfocusedLabelColor = p.secondary,
            cursorColor = p.ink, focusedTextColor = p.ink, unfocusedTextColor = p.ink,
            focusedContainerColor = p.surface, unfocusedContainerColor = p.surface,
            errorBorderColor = p.error, errorLabelColor = p.error, errorSupportingTextColor = p.error,
            errorContainerColor = p.surface, errorTextColor = p.ink, errorCursorColor = p.ink,
        ),
        modifier = Modifier.fillMaxWidth(),
    )
}

/**
 * The six code boxes, drawn over ONE field: a paste or the keyboard's code suggestion fills all six, backspace walks
 * back, and TalkBack reads one field. Only the first six digits of whatever arrives are kept.
 */
@Composable
private fun SixBoxes(
    code: String,
    focus: FocusRequester,
    enabled: Boolean,
    onValue: (String) -> Unit,
    onDone: () -> Unit,
) {
    val p = LocalPalette.current
    BasicTextField(
        value = code,
        onValueChange = { v -> onValue(v.filter { it.isDigit() }.take(6)) },
        enabled = enabled,
        singleLine = true,
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number, imeAction = ImeAction.Done),
        keyboardActions = KeyboardActions(onDone = { onDone() }),
        // One field to TalkBack: "Six-digit code", how many are typed; the drawn boxes are hidden from it.
        modifier = Modifier.fillMaxWidth().focusRequester(focus).semantics {
            contentDescription = "Six-digit code"
            stateDescription = "${code.length} of 6 typed"
        },
        decorationBox = { inner ->
            val next = code.length.coerceAtMost(5)
            Box(modifier = Modifier.fillMaxWidth()) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth().clearAndSetSemantics {}) {
                    repeat(6) { i ->
                        val active = i == next && enabled
                        Box(
                            modifier = Modifier
                                .weight(1f)
                                .heightIn(min = 58.dp) // grows with a large text size rather than cutting the digit
                                .background(p.surface, RoundedCornerShape(12.dp))
                                .border(if (active) 2.dp else 1.dp, if (active) p.ink else p.fieldLine, RoundedCornerShape(12.dp)),
                            contentAlignment = Alignment.Center,
                        ) {
                            Text(
                                text = code.getOrNull(i)?.toString() ?: "",
                                style = TextStyle(fontFamily = FontFamily.Monospace, fontSize = 26.sp, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center),
                                color = p.ink,
                            )
                        }
                    }
                }
                // The real field is kept (for focus, the keyboard and paste) but drawn at no size.
                Box(modifier = Modifier.size(1.dp)) { inner() }
            }
        },
    )
}

/** 34 dots of 3 to 7 dp at fixed places (the same on every launch), gold at a low alpha. Decoration: no semantics. */
private val dotPlaces: List<Triple<Float, Float, Float>> = kotlin.random.Random(8046).let { r ->
    List(34) { Triple(r.nextFloat(), r.nextFloat(), 3f + r.nextInt(5)) }
}

@Composable
private fun DotField(modifier: Modifier) {
    val p = LocalPalette.current
    val dot = p.gold.copy(alpha = if (androidx.compose.foundation.isSystemInDarkTheme()) 0.16f else 0.20f)
    androidx.compose.foundation.Canvas(modifier = modifier) {
        for ((x, y, d) in dotPlaces) {
            drawCircle(dot, radius = d.dp.toPx() / 2f, center = Offset(x * size.width, y * size.height))
        }
    }
}

/**
 * Screen 8's tick: a Material 3 Checkbox with the sentence, the two names underlined ink that open in a Custom Tab.
 * The whole row toggles the box; each name is its own link for TalkBack.
 */
@Composable
private fun TermsRow(agreed: Boolean, enabled: Boolean, onAgreed: (Boolean) -> Unit, onOpen: (String) -> Unit) {
    val p = LocalPalette.current
    val link = androidx.compose.ui.text.SpanStyle(color = p.ink, textDecoration = androidx.compose.ui.text.style.TextDecoration.Underline)
    val words = androidx.compose.ui.text.buildAnnotatedString {
        append("I agree to the ")
        withLink(androidx.compose.ui.text.LinkAnnotation.Clickable("terms", androidx.compose.ui.text.TextLinkStyles(link)) { onOpen(NativeSignIn.termsURL) }) {
            append("Terms of Service")
        }
        append(" and ")
        withLink(androidx.compose.ui.text.LinkAnnotation.Clickable("privacy", androidx.compose.ui.text.TextLinkStyles(link)) { onOpen(NativeSignIn.privacyURL) }) {
            append("Privacy Policy")
        }
        append(".")
    }
    // The row itself toggles the box (a tap on the sentence away from the two links); the links take their own taps.
    Row(
        verticalAlignment = Alignment.Top,
        horizontalArrangement = Arrangement.spacedBy(4.dp),
        // One checkbox to TalkBack, labelled by the sentence (the Material pattern: the row toggles, the box only draws).
        modifier = Modifier.fillMaxWidth().toggleable(value = agreed, enabled = enabled, role = Role.Checkbox, onValueChange = onAgreed),
    ) {
        // A box that only draws is 24 dp; the 48 dp frame keeps it level with the sentence's first line.
        Box(Modifier.size(48.dp), contentAlignment = Alignment.Center) {
            androidx.compose.material3.Checkbox(
                checked = agreed,
                onCheckedChange = null,
                enabled = enabled,
                colors = androidx.compose.material3.CheckboxDefaults.colors(checkedColor = p.ink, uncheckedColor = p.secondary, checkmarkColor = p.ground),
            )
        }
        Text(words, style = TextStyle(fontSize = 15.sp, lineHeight = 22.sp), color = p.ink, modifier = Modifier.padding(top = 12.dp))
    }
}

/**
 * Hands a computer's gate session to the board WebView (kosmos#8046 screen 10): the gate page there keeps its own key,
 * so without this the computer would ask again for the same phone. The line is the gate's own Set-Cookie (HttpOnly,
 * Secure, Path=/), set for that computer's origin only.
 */
private fun letBoardIn(macUrl: String, cookie: String) {
    android.os.Handler(android.os.Looper.getMainLooper()).post {
        val jar = android.webkit.CookieManager.getInstance()
        jar.setCookie(macUrl, cookie)
        jar.flush()
    }
}

/** The Allow step's list as the screen draws it (its theme, ground and padding), for the debug build's text size
 *  gallery: the list needs a signed-in account to reach on a phone. In main, not src/debug, because the theme and the
 *  list are private to this file; it is a few lines of dead code in a release build. */
@Composable
internal fun AllowListPreview(state: AllowList.State) {
    SignInTheme {
        val p = LocalPalette.current
        DotField(modifier = Modifier.fillMaxSize().background(p.ground))
        Column(
            modifier = Modifier.fillMaxSize().systemBarsPadding().verticalScroll(rememberScrollState())
                .padding(horizontal = 24.dp, vertical = 12.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) { AllowListSteps(state, state.code, skip = {}, again = {}, finish = {}) }
    }
}

/** Screen 10, as the iPhone's allowListSteps (SignInView.swift): the code, the computers one per row, and the way on. */
@Composable
private fun AllowListSteps(
    state: AllowList.State,
    code: String?,
    skip: (String) -> Unit,
    again: () -> Unit,
    finish: () -> Unit,
) {
    val p = LocalPalette.current
    val rows = state.rows
    Title(Board.allowTitle)
    code?.let { c ->
        Text(
            text = c,
            style = TextStyle(fontFamily = FontFamily.Monospace, fontSize = 34.sp, fontWeight = FontWeight.Bold, letterSpacing = 4.sp),
            color = p.ink,
            // Announced as it arrives, and as each computer asked shows its own.
            modifier = Modifier.semantics {
                contentDescription = "Code " + c.toList().joinToString(" ")
                liveRegion = LiveRegionMode.Polite
            },
        )
    }
    Body(Board.allowLine)
    Column(
        modifier = Modifier.fillMaxWidth()
            .background(p.surface, RoundedCornerShape(12.dp))
            .border(1.dp, p.line, RoundedCornerShape(12.dp))
            .padding(horizontal = 14.dp),
    ) {
        rows.forEachIndexed { i, row ->
            AllowRowLine(row, skip = { skip(row.address) })
            if (i < rows.lastIndex) Box(Modifier.fillMaxWidth().height(1.dp).background(p.line))
        }
    }
    val done = Board.allowDone(rows)
    val none = done && Board.allowOpens(rows, null) == null
    if (none) {
        Body(Board.allowNoneLine, announce = true)
        Pill("Ask again", filled = true, onClick = again)
        Pill("Continue to the app", filled = false, onClick = finish)
    } else if (done || rows.any { it.state == Board.AllowState.ALLOWED }) {
        Pill(if (done) "Done" else "Continue", filled = true, onClick = finish)
    } else {
        Pill("Continue to the app", filled = false, onClick = finish)
    }
}

@Composable
private fun AllowRowLine(row: Board.AllowRow, skip: () -> Unit) {
    val p = LocalPalette.current
    val words = if (row.state == Board.AllowState.ASKING) Board.allowAskingLine(row.name) else Board.allowWord(row.state)
    Row(
        modifier = Modifier.fillMaxWidth().heightIn(min = 56.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Row(
            // One element for TalkBack, announced when its words change (Asking now, Allowed).
            modifier = Modifier.weight(1f).clearAndSetSemantics {
                contentDescription = "${row.name}, $words"
                liveRegion = LiveRegionMode.Polite
            },
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Box(Modifier.size(32.dp), contentAlignment = Alignment.Center) {
                when (row.state) {
                    Board.AllowState.ASKING -> Dots()
                    // Marks, not words: drawn at a fixed size so they stay inside their 32 dp box at any text size.
                    Board.AllowState.ALLOWED -> Text("\u2713", style = TextStyle(fontSize = exactSp(20.dp), fontWeight = FontWeight.Bold), color = p.gold)
                    Board.AllowState.SAID_NO -> Text("\u2715", style = TextStyle(fontSize = exactSp(18.dp)), color = p.secondary)
                    else -> Box(Modifier.size(10.dp).background(p.fieldLine, CircleShape))
                }
            }
            Column {
                Text(row.name, style = TextStyle(fontSize = 16.sp, fontWeight = FontWeight.SemiBold), color = p.ink)
                Text(words, style = TextStyle(fontSize = 13.sp), color = p.secondary)
            }
        }
        if (row.state == Board.AllowState.ASKING) {
            // The 48 dp target is the clickable's own size: padding outside it would not be tappable.
            Box(
                modifier = Modifier.heightIn(min = 48.dp).widthIn(min = 48.dp)
                    .clickable(onClickLabel = "Skip ${row.name}", role = Role.Button, onClick = skip)
                    .padding(horizontal = 8.dp),
                contentAlignment = Alignment.Center,
            ) { Text("Skip", style = TextStyle(fontSize = 15.sp), color = p.ink) }
        }
    }
}

@Composable
private fun Dots() {
    AndroidView(modifier = Modifier.size(28.dp), factory = { ctx -> SweepDots(ctx) })
}

@Composable
private fun Title(text: String) {
    Text(
        text = text,
        style = TextStyle(fontSize = 30.sp, fontWeight = FontWeight.SemiBold),
        color = LocalPalette.current.ink,
        modifier = Modifier.semantics { heading() },
    )
}

@Composable
private fun Body(text: String, emphasis: Boolean = false, announce: Boolean = false) {
    val p = LocalPalette.current
    Text(
        text = text,
        style = TextStyle(fontSize = 16.sp),
        color = if (emphasis) p.ink else p.secondary,
        fontWeight = if (emphasis) FontWeight.SemiBold else null,
        modifier = if (announce) Modifier.semantics { liveRegion = LiveRegionMode.Polite } else Modifier,
    )
}

@Composable
private fun Footnote(text: String) {
    Text(text = text, style = TextStyle(fontSize = 13.sp), color = LocalPalette.current.secondary)
}

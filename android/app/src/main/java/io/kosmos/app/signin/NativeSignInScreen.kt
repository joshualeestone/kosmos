package io.kosmos.app.signin

import android.content.Context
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
import androidx.compose.foundation.layout.height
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
import androidx.compose.runtime.remember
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
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import io.kosmos.app.sweep.SweepDots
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
 * Not built yet (recorded on kosmos#8046): screens 5 to 7 (second step), 8 (terms), 10 (two or more computers),
 * the company's own page (a Custom Tab, needs the sign-in URL the start answer does not carry), and the
 * passkey and password pills. Those answers still show on screen 14's native error text.
 */
@Composable
fun NativeSignInScreen(
    origin: String,
    onSignedIn: (String) -> Unit,
    @Suppress("UNUSED_PARAMETER") onWeb: () -> Unit,
) {
    val http = remember(origin) {
        SignInHttp(origin = origin, deviceName = Build.MODEL ?: "Android", key = { KeystoreDeviceKey.orCreate() })
    }
    val scope = rememberCoroutineScope()
    val context = androidx.compose.ui.platform.LocalContext.current

    var screen by remember { mutableStateOf<NativeSignIn.Screen>(NativeSignIn.Screen.Email) }
    var email by remember { mutableStateOf("") }
    var newHereEmail by remember { mutableStateOf("") }
    var code by remember { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }
    var notice by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    // Seconds left before a send may be tried again (a 429's retry_after_secs). Counts down once a second.
    var cooldown by remember { mutableIntStateOf(0) }
    val codeFocus = remember { FocusRequester() }

    LaunchedEffect(cooldown) {
        if (cooldown > 0) { delay(1000L); cooldown -= 1 }
    }

    fun apply(outcome: NativeSignIn.Outcome) {
        busy = false
        error = outcome.error
        val next = outcome.screen
        if (next is NativeSignIn.Screen.Done) onSignedIn(next.session.token) else screen = next
    }

    fun startCooldown(status: Int, body: Map<String, Any?>?) {
        NativeSignIn.retryAfterSecs(status, body)?.let { cooldown = it }
    }

    fun sendCode() {
        if (busy || cooldown > 0) return
        val typed = email.trim()
        if (!SignIn.looksLikeEmail(typed)) { error = NativeSignIn.notAnEmail; return }
        busy = true
        error = null
        notice = null
        scope.launch {
            val reply = withContext(Dispatchers.IO) { http.start(typed) }
            startCooldown(reply.status, reply.body)
            apply(NativeSignIn.afterStart(reply.status, reply.body, typed))
        }
    }

    fun resendCode(address: String) {
        if (busy || cooldown > 0) return
        busy = true
        error = null
        scope.launch {
            val reply = withContext(Dispatchers.IO) { http.start(address) }
            startCooldown(reply.status, reply.body)
            val outcome = NativeSignIn.afterStart(reply.status, reply.body, address)
            if (outcome.error == null && outcome.screen is NativeSignIn.Screen.Code) notice = "Sent again."
            apply(outcome)
        }
    }

    fun sendSteps(address: String) {
        if (busy || cooldown > 0) return
        val typed = address.trim()
        if (!SignIn.looksLikeEmail(typed)) { error = NativeSignIn.notAnEmail; return }
        busy = true
        error = null
        scope.launch {
            val reply = withContext(Dispatchers.IO) { http.setupEmail(typed) }
            startCooldown(reply.status, reply.body)
            apply(NativeSignIn.afterSetupEmail(reply.status, reply.body, typed))
        }
    }

    fun verifyCode(address: String) {
        if (busy) return
        val typed = SignIn.code(code) ?: run { error = NativeSignIn.codeNotSix; return }
        busy = true
        error = null
        scope.launch {
            val reply = withContext(Dispatchers.IO) { http.verify(address, typed) }
            apply(NativeSignIn.afterVerify(reply.status, reply.body, address))
        }
    }

    // Leaving a step: the arrow and the system back go to the same place (never a close).
    fun back() {
        error = null
        notice = null
        when (val s = screen) {
            is NativeSignIn.Screen.Code -> { code = ""; screen = NativeSignIn.Screen.Email }
            is NativeSignIn.Screen.NewHere -> screen = NativeSignIn.Screen.Email
            is NativeSignIn.Screen.StepsSent -> { newHereEmail = s.email; screen = NativeSignIn.Screen.NewHere(s.email) }
            is NativeSignIn.Screen.Allow -> screen = NativeSignIn.Screen.Email
            is NativeSignIn.Screen.Denied -> screen = NativeSignIn.Screen.Email
            is NativeSignIn.Screen.Web -> screen = NativeSignIn.Screen.Email
            NativeSignIn.Screen.Email, is NativeSignIn.Screen.Done -> Unit
        }
    }

    BackHandler(enabled = screen !is NativeSignIn.Screen.Email && screen !is NativeSignIn.Screen.Done) { back() }

    // The code step opens with the keyboard up.
    LaunchedEffect(screen) {
        if (screen is NativeSignIn.Screen.Code) codeFocus.requestFocus()
    }

    // While the computer's Allow is pending, poll it every few seconds (as the iOS watch and the web page do).
    LaunchedEffect(screen) {
        val waiting = (screen as? NativeSignIn.Screen.Allow)?.session ?: return@LaunchedEffect
        while (true) {
            delay(SignIn.allowPollSeconds.toLong() * 1000L)
            val reply = withContext(Dispatchers.IO) { http.me(waiting.token) }
            val read = SignIn.allowRead(reply.status.takeIf { it != -1 }, reply.body)
            val outcome = NativeSignIn.afterAllow(read, waiting)
            apply(outcome)
            if (outcome.screen !is NativeSignIn.Screen.Allow) break
        }
    }

    SignInTheme {
        val p = LocalPalette.current
        Column(
            modifier = Modifier
                .fillMaxSize()
                .background(p.ground)
                .systemBarsPadding()
                .imePadding(),
        ) {
            if (screen !is NativeSignIn.Screen.Email && screen !is NativeSignIn.Screen.Done) {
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
                            onValueChange = { email = it; error = null },
                            label = "Email",
                            enabled = !busy,
                            keyboardType = KeyboardType.Email,
                            imeAction = ImeAction.Send,
                            onImeAction = { sendCode() },
                        )
                        Pill("Send code", filled = true, enabled = !busy && cooldown == 0) { sendCode() }
                        Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                            Box(Modifier.weight(1f))
                            Pill("New to Kosmos?", filled = false, enabled = !busy, modifier = Modifier.weight(1f)) {
                                newHereEmail = email
                                error = null
                                screen = NativeSignIn.Screen.NewHere(email)
                            }
                        }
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
                        Pill("Send the code again", filled = false, enabled = !busy && cooldown == 0) { resendCode(s.email) }
                        notice?.let { Body(it) }
                        Footnote("No code yet? Check the address for a typo, and look in spam. Codes go only to addresses with a Kosmos+ account.")
                        Pill("New to Kosmos?", filled = false, enabled = !busy) {
                            newHereEmail = s.email
                            error = null
                            screen = NativeSignIn.Screen.NewHere(s.email)
                        }
                    }

                    is NativeSignIn.Screen.NewHere -> {
                        Title("New to Kosmos?")
                        Body("Kosmos runs your agents on a computer, so you set it up there first. Type your email address and we will send you the steps.")
                        KosmosField(
                            value = newHereEmail,
                            onValueChange = { newHereEmail = it; error = null },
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
                            error = null
                            screen = NativeSignIn.Screen.Email
                        }
                        Pill("Send again", filled = false, enabled = !busy && cooldown == 0) { sendSteps(s.email) }
                        Footnote("No email yet? Check the address for a typo, and look in spam.")
                    }

                    is NativeSignIn.Screen.Allow -> {
                        if (s.session.hasComputer) {
                            Title("Allow this phone on your computer")
                            s.session.matchCode?.let { match ->
                                Text(
                                    text = match.toList().joinToString(" "),
                                    style = TextStyle(fontFamily = FontFamily.Monospace, fontSize = 34.sp, fontWeight = FontWeight.Bold, letterSpacing = 4.sp),
                                    color = p.ink,
                                    modifier = Modifier.semantics { contentDescription = match.toList().joinToString(" ") },
                                )
                            }
                            Body("Your computer is asking whether to let this phone in. Allow it there if it shows this code.")
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                Dots()
                                Text("Waiting for your computer", style = MaterialTheme.typography.bodyMedium, color = p.secondary)
                            }
                            Pill("Continue to the app", filled = false) { onSignedIn(s.session.token) }
                        } else {
                            Title("Set up your computer")
                            Body("Kosmos runs your agents on a computer. Send the link to your computer, install Kosmos there, and sign in on it with $email.")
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

                    is NativeSignIn.Screen.Web -> {
                        // The steps still answered on the web (a company's own sign-in, a second step): shown here as
                        // the native line, not a page. Their native screens are recorded on kosmos#8046 as not built.
                        Title(SignIn.webTitle(s.reason))
                        Body(s.reason)
                        Pill("Use a different email", filled = false) { back() }
                    }

                    is NativeSignIn.Screen.Done -> Dots()
                }

                error?.let {
                    Text(it, style = MaterialTheme.typography.bodyMedium, color = p.error)
                }
            }
        }
    }
}

/** The "Share the link" step's text: the Android share sheet (screen 11, kosmos#8046). */
private fun shareLink(context: Context) {
    val send = Intent(Intent.ACTION_SEND)
        .setType("text/plain")
        .putExtra(Intent.EXTRA_TEXT, "Install Kosmos on your computer: https://installkosmos.com")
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
        MaterialTheme(colorScheme = scheme, content = content)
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
            .clickable(onClick = onBack)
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
            modifier = modifier.height(48.dp),
            shape = CircleShape,
            colors = ButtonDefaults.buttonColors(
                containerColor = p.ink, contentColor = p.ground,
                disabledContainerColor = p.line, disabledContentColor = p.secondary,
            ),
        ) { Text(label, maxLines = 1) }
    } else {
        OutlinedButton(
            onClick = onClick,
            enabled = enabled,
            modifier = modifier.height(48.dp),
            shape = CircleShape,
            border = BorderStroke(1.dp, p.fieldLine),
            colors = ButtonDefaults.outlinedButtonColors(contentColor = p.ink, disabledContentColor = p.secondary),
        ) { Text(label, maxLines = 1) }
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
) {
    val p = LocalPalette.current
    OutlinedTextField(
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
        modifier = Modifier.fillMaxWidth().focusRequester(focus).semantics { contentDescription = "Six-digit code" },
        decorationBox = { inner ->
            val next = code.length.coerceAtMost(5)
            Box(modifier = Modifier.fillMaxWidth()) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                    repeat(6) { i ->
                        val active = i == next && enabled
                        Box(
                            modifier = Modifier
                                .weight(1f)
                                .height(58.dp)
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
    )
}

@Composable
private fun Body(text: String, emphasis: Boolean = false) {
    val p = LocalPalette.current
    Text(
        text = text,
        style = TextStyle(fontSize = 16.sp),
        color = if (emphasis) p.ink else p.secondary,
        fontWeight = if (emphasis) FontWeight.SemiBold else null,
    )
}

@Composable
private fun Footnote(text: String) {
    Text(text = text, style = TextStyle(fontSize = 13.sp), color = LocalPalette.current.secondary)
}

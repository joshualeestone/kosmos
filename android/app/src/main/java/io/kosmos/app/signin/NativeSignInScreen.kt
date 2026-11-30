package io.kosmos.app.signin

import android.os.Build
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.ColorScheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.foundation.layout.size
import io.kosmos.app.sweep.SweepDots
import androidx.compose.ui.text.style.TextAlign
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import androidx.compose.runtime.LaunchedEffect

/**
 * kosmos#8046 native sign-in (slice 2a, Android): the email-and-code sign-in as a native Material 3 screen, in Kosmos
 * colours (cream ground, white card, gold accents, no blue), replacing the coordinator's page for the paths this slice
 * builds. The steps and words are NativeSignIn's (JVM-tested); this composable drives them through SignInHttp and
 * the device key, and hands a finished session to [onSignedIn]. Anything it does not build goes to [onWeb].
 *
 * Words follow ios/Kosmos/SignInView.swift (Mona Lisa's 11-19 copy) where the Android copy is the same step.
 */
@Composable
fun NativeSignInScreen(
    origin: String,
    onSignedIn: (String) -> Unit,
    onWeb: () -> Unit,
) {
    val http = remember(origin) {
        SignInHttp(origin = origin, deviceName = Build.MODEL ?: "Android", key = { KeystoreDeviceKey.orCreate() })
    }
    val scope = rememberCoroutineScope()

    var screen by remember { mutableStateOf<NativeSignIn.Screen>(NativeSignIn.Screen.Email) }
    var email by remember { mutableStateOf("") }
    var code by remember { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }

    fun apply(outcome: NativeSignIn.Outcome) {
        busy = false
        error = outcome.error
        val next = outcome.screen
        if (next is NativeSignIn.Screen.Done) onSignedIn(next.session.token) else screen = next
    }

    fun sendCode() {
        if (busy) return
        val typed = email.trim()
        if (!SignIn.looksLikeEmail(typed)) { error = NativeSignIn.notAnEmail; return }
        busy = true
        error = null
        scope.launch {
            val reply = withContext(Dispatchers.IO) { http.start(typed) }
            apply(NativeSignIn.afterStart(reply.status, reply.body, typed))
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

    // While the computer's Allow is pending, poll it every few seconds (as the iOS watch and the web page do). The
    // effect restarts whenever the waiting screen changes, and leaves the composition when the screen does.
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

    KosmosLightTheme {
        Column(
            modifier = Modifier.fillMaxSize().background(KosmosColors.ground).systemBarsPadding().padding(24.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Center,
        ) {
            Card(
                modifier = Modifier.fillMaxWidth().widthIn(max = 420.dp),
                shape = MaterialTheme.shapes.large,
                colors = CardDefaults.cardColors(containerColor = KosmosColors.card),
                border = BorderStroke(1.dp, KosmosColors.line),
            ) {
                Column(
                    modifier = Modifier.padding(24.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    when (val s = screen) {
                        NativeSignIn.Screen.Email -> {
                            Heading("Sign in to Kosmos+")
                            Body("Use the email address of your Kosmos+ account. We will send you a six-digit code.")
                            OutlinedTextField(
                                value = email,
                                onValueChange = { email = it; error = null },
                                label = { Text("Email") },
                                singleLine = true,
                                enabled = !busy,
                                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email, imeAction = ImeAction.Send),
                                keyboardActions = KeyboardActions(onSend = { sendCode() }),
                                colors = fieldColors(),
                                modifier = Modifier.fillMaxWidth(),
                            )
                            Primary("Send code", enabled = !busy) { sendCode() }
                        }

                        is NativeSignIn.Screen.Code -> {
                            Heading("Check your email")
                            Body("We sent a six-digit code to")
                            Body(s.email, emphasis = true)
                            OutlinedTextField(
                                value = code,
                                onValueChange = { code = it.filter { c -> c.isDigit() }.take(6); error = null },
                                label = { Text("Six-digit code") },
                                singleLine = true,
                                enabled = !busy,
                                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number, imeAction = ImeAction.Done),
                                keyboardActions = KeyboardActions(onDone = { verifyCode(s.email) }),
                                colors = fieldColors(),
                                modifier = Modifier.fillMaxWidth(),
                            )
                            Primary("Sign in", enabled = !busy) { verifyCode(s.email) }
                            TextButton(onClick = {
                                screen = NativeSignIn.Screen.Email
                                error = null
                                code = ""
                            }) { Text("Use a different email", color = KosmosColors.link) }
                        }

                        is NativeSignIn.Screen.Allow -> {
                            if (s.session.hasComputer) {
                                Heading("Allow this phone on your computer")
                                s.session.matchCode?.let { match ->
                                    Text(
                                        text = match.toList().joinToString(" "),
                                        style = MaterialTheme.typography.displaySmall,
                                        color = KosmosColors.gold,
                                    )
                                }
                                Body("Your computer is asking whether to let this phone in. Allow it there if it shows this code.")
                                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    Dots()
                                    Text("Waiting for your computer", style = MaterialTheme.typography.bodySmall, color = KosmosColors.muted)
                                }
                            } else {
                                Heading("Signed in")
                                Body("No computer is connected to this account yet. Set up Kosmos on your computer, and this phone will be asked about there.")
                                Primary("Continue to the app") { onSignedIn(s.session.token) }
                            }
                        }

                        is NativeSignIn.Screen.Denied -> {
                            Heading("Your computer said no")
                            Body("Your computer did not let this phone in. If that was a mistake, sign in again and it will ask again.")
                            Primary("Continue") { onWeb() }
                        }

                        is NativeSignIn.Screen.Web -> {
                            Heading(SignIn.webTitle(s.reason))
                            Body(s.reason)
                            Primary("Continue") { onWeb() }
                        }

                        is NativeSignIn.Screen.Done -> {
                            // apply() hands a finished session straight to onSignedIn; this branch is not shown.
                            Dots()
                        }
                    }

                    error?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = KosmosColors.error) }
                }
            }
        }
    }
}

/** Kosmos's sign-in colours (the same ones the sign-in page stopgap used: cream, white, gold, no blue). */
private object KosmosColors {
    val ground = Color(0xFFFAF9F7)
    val card = Color(0xFFFFFFFF)
    val ink = Color(0xFF1D1A14)
    val muted = Color(0xFF6B6356)
    val line = Color(0xFFE4DDCD)
    val fieldLine = Color(0xFFD9D2C3)
    val gold = Color(0xFFB8860B)
    val accent = Color(0xFFD6A62E)
    val accentInk = Color(0xFF231B06)
    val link = Color(0xFF8A6410)
    val error = Color(0xFFB3261E)
}

private val kosmosLightScheme: ColorScheme = lightColorScheme(
    primary = KosmosColors.accent,
    onPrimary = KosmosColors.accentInk,
    secondary = KosmosColors.gold,
    onSecondary = KosmosColors.accentInk,
    background = KosmosColors.ground,
    onBackground = KosmosColors.ink,
    surface = KosmosColors.card,
    onSurface = KosmosColors.ink,
    surfaceVariant = KosmosColors.card,
    onSurfaceVariant = KosmosColors.muted,
    outline = KosmosColors.fieldLine,
    error = KosmosColors.error,
)

/** The sign-in screen's own theme, so no default (blue or purple) colour can show through. */
@Composable
private fun KosmosLightTheme(content: @Composable () -> Unit) {
    MaterialTheme(colorScheme = kosmosLightScheme, content = content)
}

/** The app's one loading indicator: the dots (Josh, 11-05). Never a Material progress spinner. */
@Composable
private fun Dots() {
    AndroidView(modifier = Modifier.size(28.dp), factory = { ctx -> SweepDots(ctx) })
}

@Composable
private fun Heading(text: String) {
    Text(text = text, style = MaterialTheme.typography.titleLarge, color = KosmosColors.ink)
}

@Composable
private fun Body(text: String, emphasis: Boolean = false) {
    Text(
        text = text,
        style = MaterialTheme.typography.bodyMedium,
        color = if (emphasis) KosmosColors.ink else KosmosColors.muted,
        textAlign = TextAlign.Start,
    )
}

@Composable
private fun Primary(label: String, enabled: Boolean = true, onClick: () -> Unit) {
    Button(
        onClick = onClick,
        enabled = enabled,
        modifier = Modifier.fillMaxWidth(),
        colors = ButtonDefaults.buttonColors(
            containerColor = KosmosColors.accent,
            contentColor = KosmosColors.accentInk,
            disabledContainerColor = KosmosColors.fieldLine,
            disabledContentColor = KosmosColors.muted,
        ),
    ) {
        Text(label)
    }
}

@Composable
private fun fieldColors() = OutlinedTextFieldDefaults.colors(
    focusedBorderColor = KosmosColors.gold,
    unfocusedBorderColor = KosmosColors.fieldLine,
    focusedLabelColor = KosmosColors.gold,
    cursorColor = KosmosColors.ink,
    focusedTextColor = KosmosColors.ink,
    unfocusedTextColor = KosmosColors.ink,
)

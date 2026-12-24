package io.kosmos.app.chat

import android.Manifest
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.ContextWrapper
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import android.provider.Settings
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.view.accessibility.AccessibilityManager
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.AlertDialogDefaults
import androidx.compose.material3.BasicAlertDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import io.kosmos.app.board.ChatDictation
import io.kosmos.app.board.ChatDictation.Mic
import io.kosmos.app.shell.AppTextSizeScope
import io.kosmos.app.sweep.SweepDots
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/**
 * kosmos#8046 audit item 8, dictation half: speaking into the chat's box, the iPhone's `Dictation` class
 * (ios/Kosmos/ComposerExtras.swift) over Android's speech service. The words heard so far go after what was in the
 * box at the press (ChatDictation.dictated). Main thread only, as SpeechRecognizer is.
 *
 * The recognizer is handed in ([recognizerFor]: on this phone first where it can, else the phone's default service),
 * so ChatDictationFlowTest runs every path on the JVM; [SpeechService] is the phone's. The microphone permission is
 * asked by the composer before [toggle]; a refusal reaches here as [refused].
 */
class Dictation(
    private val recognizerFor: (onDevice: Boolean) -> Recognizer?,
    private val granted: () -> Boolean,
    /** The person's stored yes to the phone's default speech service (DefaultServiceYes). Read at every start. */
    private val defaultServiceAllowed: () -> Boolean,
    private val announce: (String) -> Unit,
    private val scope: CoroutineScope,
    /** Time since boot, not the wall clock, so a clock change cannot stretch or skip Send's 0.4 s settle. */
    private val clock: () -> Long = SystemClock::elapsedRealtime,
    private val finishWaitMs: Long = ChatDictation.finishWaitMs,
) {
    /** One listening session of a speech service. */
    interface Recognizer {
        /** Whether it recognizes on this phone (so a failure can try the default service once). */
        val onDevice: Boolean
        fun start(listener: Listener)
        /** Stops the microphone; the last words still arrive. */
        fun stop()
        /** Ends it now and lets go of everything; nothing more arrives. */
        fun cancel()
    }

    interface Listener {
        fun partial(words: String)
        fun final(words: String)
        fun error(code: Int)
    }

    var state by mutableStateOf(Mic.READY)
        private set
    /** After a stop by hand, while the last words are on their way: not pressable, and Send waits. */
    var finishing by mutableStateOf(false)
        private set
    /** When dictation last ended, so Send refuses only the taps right after it (ChatDictation.sendTakes). */
    var endedAt by mutableStateOf<Long?>(null)
        private set

    /** The microphone's line is newer than the last message sent, so it is drawn over the search's (ChatDictation.boxLine). */
    var refusedSinceSend by mutableStateOf(false)
        private set

    /** The phone's default speech service has the microphone, not its on-device recognizer: what is said may leave the
     *  phone, so the composer says so for as long as it does (ChatDictation.defaultServiceLine). */
    var onDefaultService by mutableStateOf(false)
        private set

    /** The default service would be used and the person has not said yes to it yet: the composer asks. */
    var asksDefaultService by mutableStateOf(false)
        private set

    val listening: Boolean get() = state == Mic.LISTENING
    /** Listening or finishing: Send waits, so a message never goes without its last words. */
    val busy: Boolean get() = listening || finishing

    private var recognizer: Recognizer? = null
    private var generation = 0
    private var base = ""
    private var lastWritten = ""
    private var heard = false
    /** Results are written while this is set: through listening, and after a stop by hand until the last words land. */
    private var live = false
    /** A stop by hand owes "Stopped dictating", said only once the microphone is let go (review 4). */
    private var sayWhenDone = false
    private var current: (() -> String)? = null
    private var onText: ((String) -> Unit)? = null

    /** A tap on the microphone. [current] reads the box as it is now, so a result never writes over something typed since. */
    fun toggle(base: String, current: () -> String, onText: (String) -> Unit) {
        if (finishing) return   // the last words are landing (at most 2 s); a tap must not throw them away
        if (listening) { finish(); return }
        this.base = base
        lastWritten = base
        heard = false
        this.current = current
        this.onText = onText
        begin(onDevice = true)
    }

    /** [none]: what is said when there is no recognizer to take. */
    private fun begin(onDevice: Boolean, none: Mic = Mic.NO_SERVICE) {
        val r = recognizerFor(onDevice) ?: run { stop(); refuse(none); return }
        // No sound goes to the default service before the person's yes (Liu Kang m10128): not at a start, and not at the
        // switch from the phone's own recognizer, which has stopped by now. The words already in the box stay.
        if (!r.onDevice && !defaultServiceAllowed()) {
            r.cancel()
            stop()
            state = Mic.READY   // a line from an earlier try goes; the question is what is asked now
            asksDefaultService = true
            return
        }
        val mine = ++generation
        recognizer = r
        onDefaultService = !r.onDevice
        live = true
        // No spoken "Listening": TalkBack through the speaker would be heard by the open microphone and typed into the
        // box (the iPhone's review 2). The button keeps its label too (MicButton says why).
        state = Mic.LISTENING
        r.start(object : Listener {
            override fun partial(words: String) { if (mine == generation) write(words) }
            override fun final(words: String) {
                if (mine != generation) return
                write(words)
                if (mine == generation) stop(say = state == Mic.LISTENING)   // ended by itself while listening: say so
            }
            override fun error(code: Int) {
                if (mine != generation) return
                if (ChatDictation.triesDefaultService(code, heard, listening = state == Mic.LISTENING, onDevice = r.onDevice)) {
                    // The phone's own recognizer lacks this language or failed before a word: the default service once.
                    // On the next turn, not inside this callback: the old one is let go outside its own listener, and a
                    // new session while it is still tearing down can come back busy (review 7). A stop meanwhile moves
                    // the generation on; a stop by hand (finishing) does not, so it is checked too (review 8).
                    live = false   // nothing the failing recognizer still sends is written in the gap
                    scope.launch {
                        if (mine != generation) return@launch
                        recognizer?.cancel()
                        recognizer = null
                        // Stopped by hand in the gap: nothing is left to bring the last words, so end now rather than
                        // keep the dots and hold Send for the whole wait (review 9).
                        // No default service to turn to: this phone does have a recognizer, so say why that one failed.
                        if (finishing) stop() else begin(onDevice = false, none = ChatDictation.mic(
                            ChatDictation.ending(code, heard = false, listening = true, granted = granted())) ?: Mic.NO_SERVICE)
                    }
                    return
                }
                val m = ChatDictation.mic(ChatDictation.ending(code, heard, listening = state == Mic.LISTENING, granted = granted()))
                if (m != null) { stop(); refuse(m) } else stop(say = state == Mic.LISTENING)
            }
        })
    }

    private fun write(words: String) {
        if (!live || words.isBlank()) return
        // The box as it is NOW: something typed since means stop, never write over it.
        val now = current?.invoke()
        // Said, as boxChanged says it: a result can reach here before the composer reports the change.
        if (now != null && ChatDictation.overridden(now, lastWritten)) { stop(say = state == Mic.LISTENING); return }
        val text = ChatDictation.dictated(base, words)
        heard = true
        lastWritten = text
        onText?.invoke(text)
    }

    /** The box changed by someone else (typing, an emoji, Send clearing it): stop at once, and say so. */
    fun boxChanged(text: String) {
        if ((listening || live) && ChatDictation.overridden(text, lastWritten)) stop(say = true)
    }

    /** A stop by hand: the microphone closes now, the last words still land; [finishWaitMs] at most. */
    private fun finish() {
        val mine = generation
        finishing = true
        state = Mic.READY
        sayWhenDone = true
        // stopListening is not instant: the microphone still drains while the last words arrive, so "Stopped
        // dictating" waits for stop(), after cancel() and destroy(); said now, it could be typed into the box.
        recognizer?.stop()
        scope.launch {
            delay(finishWaitMs)
            if (generation == mine) stop()
        }
    }

    /** Stops at once and lets go of the microphone: Send, leaving, another account, the background, the box changed.
     *  What was heard stays in the box. [say] announces the stop, only when it ended by itself or under the person. */
    fun stop(say: Boolean = false) {
        generation++
        if (finishing || listening) endedAt = clock()
        val owed = sayWhenDone
        sayWhenDone = false
        finishing = false
        live = false
        recognizer?.cancel()
        recognizer = null
        onDefaultService = false
        current = null
        onText = null
        if (state == Mic.LISTENING) {
            state = Mic.READY
            if (say) announce(ChatDictation.stoppedLine)
        } else if (owed) announce(ChatDictation.stoppedLine)
    }

    /** The microphone cannot listen: said every time, not only when the state changes. */
    fun refused(m: Mic) = refuse(m)

    private fun refuse(m: Mic) {
        state = m
        refusedSinceSend = true
        ChatDictation.micLine(m)?.let(announce)
    }

    /** A message is being sent: a microphone line from before it now gives way to the search's line about it. */
    fun sending() { refusedSinceSend = false; sentAt = clock() }
    private var sentAt: Long? = null

    /** Send's own settle after dictation ended, on this class's clock (ChatDictation.sendTakes). */
    fun sendTakes(): Boolean = ChatDictation.sendTakes(clock(), endedAt)

    /** Whether a tap on the microphone counts. Not right after a send: the microphone appears where the arrow was, so
     *  the second tap of a double tap on Send would open it. Nor right after dictation ended, when a tap meant as Stop
     *  would start it again. The same wait as Send's after Stop (ChatDictation.sendTakes). */
    fun takesTap(): Boolean =
        busy || (ChatDictation.sendTakes(clock(), sentAt) && ChatDictation.sendTakes(clock(), endedAt))

    /** Back on screen: a refusal line goes only once the permission now reads granted (ChatDictation.clearsOnReturn). */
    fun returned() {
        if (ChatDictation.clearsOnReturn(state, granted(), busy)) state = Mic.READY
    }

    /** The question was answered, either way. The answer opens no microphone: the next tap does, or asks again. */
    fun defaultServiceAnswered() { asksDefaultService = false }

    /** Leaving the chat: stop, and drop a refusal line so it is asked afresh next time. */
    fun reset() {
        sayWhenDone = false   // leaving says its own things
        asksDefaultService = false
        stop()
        if (state != Mic.READY) state = Mic.READY
    }
}

/**
 * The phone's speech service as a [Dictation.Recognizer], with partial results, so the words appear in the box as they
 * are said. [create] with onDevice true takes this phone's own recognizer where there is one (Android 12 and later),
 * so what is said stays on the phone; otherwise, and for the one retry after it fails, the default service, which
 * decides for itself where it listens. Null when the phone has no speech service at all.
 */
class SpeechService private constructor(private val sr: SpeechRecognizer, override val onDevice: Boolean) : Dictation.Recognizer {
    private var started = false

    override fun start(listener: Dictation.Listener) {
        started = true
        sr.setRecognitionListener(object : RecognitionListener {
            override fun onPartialResults(b: Bundle?) { first(b)?.let(listener::partial) }
            override fun onResults(b: Bundle?) { listener.final(first(b) ?: "") }
            override fun onError(error: Int) { listener.error(error) }
            override fun onReadyForSpeech(params: Bundle?) {}
            override fun onBeginningOfSpeech() {}
            override fun onRmsChanged(rmsdB: Float) {}
            override fun onBufferReceived(buffer: ByteArray?) {}
            override fun onEndOfSpeech() {}
            override fun onEvent(eventType: Int, params: Bundle?) {}
        })
        sr.startListening(Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
            putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
        })
    }

    override fun stop() = sr.stopListening()

    override fun cancel() { if (started) sr.cancel(); sr.destroy() }

    private fun first(b: Bundle?): String? = b?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()

    companion object {
        /** As [create]: either recognizer will do. */
        fun available(context: Context): Boolean = SpeechRecognizer.isRecognitionAvailable(context) ||
            (Build.VERSION.SDK_INT >= 31 && SpeechRecognizer.isOnDeviceRecognitionAvailable(context))

        fun create(context: Context, onDevice: Boolean): SpeechService? = when {
            onDevice && Build.VERSION.SDK_INT >= 31 && SpeechRecognizer.isOnDeviceRecognitionAvailable(context) ->
                SpeechService(SpeechRecognizer.createOnDeviceSpeechRecognizer(context), onDevice = true)
            SpeechRecognizer.isRecognitionAvailable(context) -> SpeechService(SpeechRecognizer.createSpeechRecognizer(context), onDevice = false)
            else -> null
        }
    }
}

/** What the composer needs from dictation: its state to draw, and what a tap on the microphone does. */
class DictationTap(val dictation: Dictation, val allowDefaultService: () -> Unit = {}, val tap: () -> Unit)

/**
 * The chat's dictation, its microphone permission and its lifecycle, one per [chat] (a new chat, or another account's,
 * starts clean and lets the old one go): asked on a tap (granted: it starts from that same tap); refused, asked again on
 * the next tap; when Android no longer shows its dialog, that tap opens the app's settings page instead. The app
 * leaving the screen stops it (and says so); coming back clears a refusal once the permission reads granted.
 * [currentDraft] reads the box as it is now; [onDraft] writes it.
 */
@Composable
fun rememberDictation(chat: Any?, scope: CoroutineScope, currentDraft: () -> String, onDraft: (String) -> Unit): DictationTap {
    val context = LocalContext.current
    val view = LocalView.current
    val draft by rememberUpdatedState(currentDraft)
    val write by rememberUpdatedState(onDraft)
    val granted = { ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED }
    val yes = remember { DefaultServiceYes(context) }
    val d = remember(chat) {   // the caller keys this on the Mac and session (ChatHost passes its poller)
        @Suppress("DEPRECATION")   // a one-off line; the refusal lines are also drawn under the box
        Dictation(recognizerFor = { SpeechService.create(context, it) }, granted = granted, defaultServiceAllowed = { yes.given },
            announce = { view.announceForAccessibility(it) }, scope = scope)
    }
    val start = { d.toggle(draft(), { draft() }, { write(it) }) }
    // The dictation a permission request is out for. Android answers a second request at once as refused, which would
    // read as refused for good behind the open dialog, so a tap waits for the answer; and an answer that comes after
    // the chat changed says nothing to the new one. Not saved, so a recreated screen takes its answer and can ask.
    val askedBy = remember { arrayOfNulls<Dictation>(1) }
    val ask = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { ok ->
        val by = askedBy[0]
        askedBy[0] = null
        if (by != null && by !== d) return@rememberLauncherForActivityResult
        val activity = context.findActivity()
        val again = activity != null && ActivityCompat.shouldShowRequestPermissionRationale(activity, Manifest.permission.RECORD_AUDIO)
        when {
            // Granted: it starts from the same tap, unless TalkBack is on. TalkBack reads the button again as the
            // dialog closes, and that would be typed into the box; the button is ready, and the next tap starts.
            ok -> if (!touchExploring(context)) start() else d.returned()   // a refusal line goes; the next tap starts
            // Asked while already refused for good, and still no dialog: only Settings can allow it now.
            ChatDictation.opensSettingsAfter(d.state, ok, again) -> openSettings(context)
            else -> d.refused(ChatDictation.afterAsking(granted = false, showRationale = again))
        }
    }
    val owner = LocalLifecycleOwner.current
    DisposableEffect(owner, d) {
        val watch = LifecycleEventObserver { _, e ->
            when (e) {
                // Finishing too: the microphone is let go at once, not up to 2 s into the background.
                Lifecycle.Event.ON_STOP -> if (d.busy) d.stop(say = d.listening)
                Lifecycle.Event.ON_START -> d.returned()
                else -> {}
            }
        }
        owner.lifecycle.addObserver(watch)
        onDispose { owner.lifecycle.removeObserver(watch) }
    }
    DisposableEffect(d) { onDispose { d.reset() } }
    return remember(d) {
        DictationTap(d, allowDefaultService = { yes.give() }) {
            when {
                !d.takesTap() || askedBy[0] != null -> {}
                d.busy -> d.toggle(draft(), { draft() }, { write(it) })   // stop, or nothing while finishing
                // No speech service at all: said before asking for a microphone nothing could use.
                !SpeechService.available(context) -> d.refused(Mic.NO_SERVICE)
                granted() -> start()
                // Asked every time, even after a refusal for good: a dialog closed without an answer reads the same as
                // one Android will no longer show, and only the answer to a fresh ask tells them apart.
                else -> { askedBy[0] = d; ask.launch(Manifest.permission.RECORD_AUDIO) }
            }
        }
    }
}

private fun touchExploring(context: Context): Boolean =
    (context.getSystemService(Context.ACCESSIBILITY_SERVICE) as? AccessibilityManager)?.isTouchExplorationEnabled == true

private fun openSettings(context: Context) {
    try {
        context.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.packageName, null))
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    } catch (_: ActivityNotFoundException) { }
}

private fun Context.findActivity(): Activity? {
    var c: Context? = this
    while (c is ContextWrapper) { if (c is Activity) return c; c = c.baseContext }
    return null
}

/** The person's one yes, on this phone, to the phone's default speech service, which may send what they say to its maker.
 *  Anything that cannot be read back is no yes, so it is asked again. "Not now" is not kept. */
class DefaultServiceYes(context: Context) {
    private val prefs = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    val given: Boolean get() = try { prefs.getBoolean(KEY, false) } catch (_: ClassCastException) { false }
    fun give() { prefs.edit().putBoolean(KEY, true).apply() }

    internal companion object {
        const val PREFS = "io.kosmos.app.chat.dictation"
        const val KEY = "default-service-yes"
    }
}

/** Asked before the phone's default speech service first listens, until a yes. Closing it any other way is "Not now". */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun DefaultServiceQuestion(tap: DictationTap, p: ChatPalette) {
    val d = tap.dictation
    if (!d.asksDefaultService) return
    // A dialog is a window of its own, so the app's text size reaches its words only through AppTextSizeScope, and its
    // bars follow a light/dark switch only through SheetBarsFollowTheMode (kosmos#11678, ChatSheetBarsTest). The
    // content-lambda form is used so that call can open the window's content.
    BasicAlertDialog(onDismissRequest = { d.defaultServiceAnswered() }) {
        SheetBarsFollowTheMode()
        Surface(shape = AlertDialogDefaults.shape, color = p.ground, tonalElevation = AlertDialogDefaults.TonalElevation) {
            Column(Modifier.padding(24.dp)) {
                AppTextSizeScope { Text(ChatDictation.defaultServiceAsk, color = p.primary, fontSize = 16.sp) }
                Row(
                    Modifier.align(Alignment.End).padding(top = 24.dp),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    TextButton(onClick = { d.defaultServiceAnswered() }) {
                        AppTextSizeScope { Text(ChatDictation.defaultServiceNotNow, color = p.link, fontSize = 16.sp) }
                    }
                    TextButton(onClick = { tap.allowDefaultService(); d.defaultServiceAnswered() }) {
                        AppTextSizeScope { Text(ChatDictation.defaultServiceUse, color = p.link, fontSize = 16.sp) }
                    }
                }
            }
        }
    }
}

/** The microphone inside the composer: grey at rest, a red stop while listening, the simple dots (not pressable)
 *  while the last words land. The iPhone's ComposerMicButton. */
@Composable
fun MicButton(tap: DictationTap, rest: Color, stop: Color) {
    val d = tap.dictation
    // The label does not change when listening starts: TalkBack speaks a focused button's changed label through the
    // speaker just as the microphone opens, and it would be typed into the box (the reason "Listening" is never said,
    // the iPhone's review 2). What a tap does now is in the click label, read only when the person touches it again.
    // Finishing keeps it too: the microphone still drains then (review 5); the dots and disabled() say it is busy.
    val label = ChatDictation.micLabel(listening = false)
    Box(
        Modifier.size(40.dp)
            // TalkBack says "double tap to" before the click label: the iPhone's hint at rest, "stop dictating" listening.
            // Disabled while finishing, keeping its role and its TalkBack focus.
            .clickable(enabled = !d.finishing, role = Role.Button,
                onClickLabel = if (d.listening) ChatDictation.micLabel(listening = true).lowercase() else ChatDictation.micAction,
                onClick = tap.tap)
            .semantics { contentDescription = label },
        contentAlignment = Alignment.Center,
    ) {
        // The iPhone's SweepDots(size: 16, scales: false), still under reduce motion, as the chat's other dots.
        if (d.finishing) AndroidView(factory = { SweepDots(it).apply { sizeDp = 16f; scales = false; framesPerSecond = 15.0; stillWhenReduced = true } })
        else Canvas(Modifier.size(22.dp)) {
            val w = size.width; val h = size.height
            if (d.listening) {
                drawCircle(stop)
                drawRect(Color.White, topLeft = Offset(w * 0.34f, h * 0.34f), size = Size(w * 0.32f, h * 0.32f))
            } else {
                val line = Stroke(width = w * 0.09f, cap = StrokeCap.Round)
                drawRoundRect(rest, topLeft = Offset(w * 0.35f, h * 0.05f), size = Size(w * 0.30f, h * 0.55f),
                    cornerRadius = CornerRadius(w * 0.15f), style = line)
                drawArc(rest, startAngle = 0f, sweepAngle = 180f, useCenter = false, topLeft = Offset(w * 0.2f, h * 0.2f),
                    size = Size(w * 0.6f, h * 0.55f), style = line)
                drawLine(rest, Offset(w * 0.5f, h * 0.75f), Offset(w * 0.5f, h * 0.95f), strokeWidth = w * 0.09f, cap = StrokeCap.Round)
            }
        }
    }
}

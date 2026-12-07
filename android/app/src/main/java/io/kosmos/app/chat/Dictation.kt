package io.kosmos.app.chat

import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import io.kosmos.app.board.ChatDictation
import io.kosmos.app.board.ChatDictation.Mic
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.size
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.disabled
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp

/**
 * kosmos#8046 audit item 8, dictation half: speaking into the chat's box, the iPhone's `Dictation` class
 * (ios/Kosmos/ComposerExtras.swift) over Android's speech service. The words heard so far go after what was in the
 * box at the press (ChatDictation.dictated). Main thread only, as SpeechRecognizer is.
 *
 * The recognizer is handed in ([recognizerFor]), so ChatDictationFlowTest runs every path on the JVM; [SpeechService]
 * is the phone's. The microphone permission is asked by the composer before [toggle]; a refusal reaches here as
 * [refused].
 */
class Dictation(
    private val recognizerFor: () -> Recognizer?,
    private val granted: () -> Boolean,
    private val announce: (String) -> Unit,
    private val scope: CoroutineScope,
    private val clock: () -> Long = System::currentTimeMillis,
    private val finishWaitMs: Long = ChatDictation.finishWaitMs,
) {
    /** One listening session of a speech service. */
    interface Recognizer {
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
    private var current: (() -> String)? = null
    private var onText: ((String) -> Unit)? = null

    /** A tap on the microphone. [current] reads the box as it is now, so a result never writes over something typed since. */
    fun toggle(base: String, current: () -> String, onText: (String) -> Unit) {
        if (finishing) return   // the last words are landing (at most 2 s); a tap must not throw them away
        if (listening) { finish(); return }
        val r = recognizerFor() ?: run { refuse(Mic.UNAVAILABLE); return }
        val mine = ++generation
        this.base = base
        lastWritten = base
        heard = false
        this.current = current
        this.onText = onText
        recognizer = r
        live = true
        // No spoken "Listening": TalkBack through the speaker would be heard by the open microphone and typed into the
        // box (the iPhone's review 2). The button's label changes to "Stop dictating", which TalkBack reads.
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
                val m = ChatDictation.mic(ChatDictation.ending(code, heard, listening = state == Mic.LISTENING, granted = granted()))
                if (m != null) { stop(); refuse(m) } else stop(say = state == Mic.LISTENING)
            }
        })
    }

    private fun write(words: String) {
        if (!live || words.isBlank()) return
        // The box as it is NOW: something typed since means stop, never write over it.
        val now = current?.invoke()
        if (now != null && ChatDictation.overridden(now, lastWritten)) { stop(); return }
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
        announce(ChatDictation.stoppedLine)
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
        finishing = false
        live = false
        recognizer?.cancel()
        recognizer = null
        current = null
        onText = null
        if (state == Mic.LISTENING) {
            state = Mic.READY
            if (say) announce(ChatDictation.stoppedLine)
        }
    }

    /** The microphone cannot listen: said every time, not only when the state changes. */
    fun refused(m: Mic) = refuse(m)

    private fun refuse(m: Mic) {
        state = m
        ChatDictation.micLine(m)?.let(announce)
    }

    /** Back on screen: a refusal line goes only once the permission now reads granted (ChatDictation.clearsOnReturn). */
    fun returned() {
        if (ChatDictation.clearsOnReturn(state, granted(), busy)) state = Mic.READY
    }

    /** Leaving the chat: stop, and drop a refusal line so it is asked afresh next time. */
    fun reset() {
        stop()
        if (state != Mic.READY) state = Mic.READY
    }
}

/**
 * The phone's speech service as a [Dictation.Recognizer]: on this phone where it can (Android 12 and later, when an
 * on-device recognizer is there; else the default service asked to prefer offline), with partial results, so the words
 * appear in the box as they are said. Null when the phone has no speech service at all.
 */
class SpeechService private constructor(private val sr: SpeechRecognizer) : Dictation.Recognizer {
    override fun start(listener: Dictation.Listener) {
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
            putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true)
        })
    }

    override fun stop() = sr.stopListening()

    override fun cancel() { sr.cancel(); sr.destroy() }

    private fun first(b: Bundle?): String? = b?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()

    companion object {
        fun create(context: Context): SpeechService? {
            val sr = when {
                Build.VERSION.SDK_INT >= 31 && SpeechRecognizer.isOnDeviceRecognitionAvailable(context) ->
                    SpeechRecognizer.createOnDeviceSpeechRecognizer(context)
                SpeechRecognizer.isRecognitionAvailable(context) -> SpeechRecognizer.createSpeechRecognizer(context)
                else -> return null
            }
            return SpeechService(sr)
        }
    }
}

/** What the composer needs from dictation: its state to draw, and what a tap on the microphone does. */
class DictationTap(val dictation: Dictation, val tap: () -> Unit)

/**
 * The chat's dictation, its microphone permission and its lifecycle, kept for as long as the chat is drawn: asked for
 * the first time on a tap (granted: it starts from that same tap); refused once, asked again on the next tap; refused
 * for good (Android no longer shows its dialog), the tap opens the app's settings page. The app leaving the screen
 * stops it (and says so); coming back clears a refusal once the permission reads granted; leaving the chat lets go.
 * [currentDraft] reads the box as it is now; [onDraft] writes it.
 */
@androidx.compose.runtime.Composable
fun rememberDictation(scope: CoroutineScope, currentDraft: () -> String, onDraft: (String) -> Unit): DictationTap {
    val context = androidx.compose.ui.platform.LocalContext.current
    val view = androidx.compose.ui.platform.LocalView.current
    val draft by androidx.compose.runtime.rememberUpdatedState(currentDraft)
    val write by androidx.compose.runtime.rememberUpdatedState(onDraft)
    val granted = {
        androidx.core.content.ContextCompat.checkSelfPermission(context, android.Manifest.permission.RECORD_AUDIO) ==
            android.content.pm.PackageManager.PERMISSION_GRANTED
    }
    val d = androidx.compose.runtime.remember {
        @Suppress("DEPRECATION")   // a one-off line; the refusal lines are also drawn under the box
        Dictation(recognizerFor = { SpeechService.create(context) }, granted = granted,
            announce = { view.announceForAccessibility(it) }, scope = scope)
    }
    val start = { d.toggle(draft(), { draft() }, { write(it) }) }
    val ask = androidx.activity.compose.rememberLauncherForActivityResult(
        androidx.activity.result.contract.ActivityResultContracts.RequestPermission()) { ok ->
        val activity = context.findActivity()
        val again = activity != null && androidx.core.app.ActivityCompat.shouldShowRequestPermissionRationale(
            activity, android.Manifest.permission.RECORD_AUDIO)
        if (ok) start() else d.refused(ChatDictation.afterAsking(granted = false, showRationale = again))
    }
    val owner = androidx.compose.ui.platform.LocalLifecycleOwner.current
    androidx.compose.runtime.DisposableEffect(owner) {
        val watch = androidx.lifecycle.LifecycleEventObserver { _, e ->
            when (e) {
                androidx.lifecycle.Lifecycle.Event.ON_STOP -> if (d.listening) d.stop(say = true)
                androidx.lifecycle.Lifecycle.Event.ON_START -> d.returned()
                else -> {}
            }
        }
        owner.lifecycle.addObserver(watch)
        onDispose { owner.lifecycle.removeObserver(watch) }
    }
    androidx.compose.runtime.DisposableEffect(d) { onDispose { d.reset() } }
    return androidx.compose.runtime.remember(d) {
        DictationTap(d) {
            when {
                d.busy -> d.toggle(draft(), { draft() }, { write(it) })   // stop, or nothing while finishing
                ChatDictation.tapOpensSettings(d.state) -> try {
                    context.startActivity(Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                        android.net.Uri.fromParts("package", context.packageName, null)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                } catch (_: android.content.ActivityNotFoundException) { }
                granted() -> start()
                else -> ask.launch(android.Manifest.permission.RECORD_AUDIO)
            }
        }
    }
}

private fun Context.findActivity(): android.app.Activity? {
    var c: Context? = this
    while (c is android.content.ContextWrapper) { if (c is android.app.Activity) return c; c = c.baseContext }
    return null
}

/** The microphone inside the composer: grey at rest, a red stop while listening, the simple dots (not pressable)
 *  while the last words land. The iPhone's ComposerMicButton. */
@androidx.compose.runtime.Composable
fun MicButton(tap: DictationTap, rest: androidx.compose.ui.graphics.Color, stop: androidx.compose.ui.graphics.Color) {
    val d = tap.dictation
    val label = ChatDictation.micLabel(listening = d.listening, finishing = d.finishing)
    androidx.compose.foundation.layout.Box(
        androidx.compose.ui.Modifier.size(40.dp)
            .then(if (d.finishing) androidx.compose.ui.Modifier
                // TalkBack says "double tap to" before the click label: the iPhone's hint at rest, the action otherwise.
                else androidx.compose.ui.Modifier.clickable(role = androidx.compose.ui.semantics.Role.Button,
                    onClickLabel = if (d.listening) label else ChatDictation.micAction, onClick = tap.tap))
            .semantics {
                contentDescription = label
                if (d.finishing) disabled()
            },
        contentAlignment = androidx.compose.ui.Alignment.Center,
    ) {
        if (d.finishing) androidx.compose.ui.viewinterop.AndroidView(factory = { io.kosmos.app.sweep.SweepDots(it).apply { sizeDp = 16f } })
        else androidx.compose.foundation.Canvas(androidx.compose.ui.Modifier.size(22.dp)) {
            val w = size.width; val h = size.height
            if (d.listening) {
                drawCircle(stop)
                drawRect(androidx.compose.ui.graphics.Color.White, topLeft = androidx.compose.ui.geometry.Offset(w * 0.34f, h * 0.34f),
                    size = androidx.compose.ui.geometry.Size(w * 0.32f, h * 0.32f))
            } else {
                val stroke = androidx.compose.ui.graphics.drawscope.Stroke(width = w * 0.09f, cap = androidx.compose.ui.graphics.StrokeCap.Round)
                drawRoundRect(rest, topLeft = androidx.compose.ui.geometry.Offset(w * 0.35f, h * 0.05f),
                    size = androidx.compose.ui.geometry.Size(w * 0.30f, h * 0.55f),
                    cornerRadius = androidx.compose.ui.geometry.CornerRadius(w * 0.15f), style = stroke)
                drawArc(rest, startAngle = 0f, sweepAngle = 180f, useCenter = false,
                    topLeft = androidx.compose.ui.geometry.Offset(w * 0.2f, h * 0.2f),
                    size = androidx.compose.ui.geometry.Size(w * 0.6f, h * 0.55f), style = stroke)
                drawLine(rest, androidx.compose.ui.geometry.Offset(w * 0.5f, h * 0.75f), androidx.compose.ui.geometry.Offset(w * 0.5f, h * 0.95f),
                    strokeWidth = w * 0.09f, cap = androidx.compose.ui.graphics.StrokeCap.Round)
            }
        }
    }
}

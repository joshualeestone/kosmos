package io.kosmos.app.chat

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import java.util.Locale

/**
 * kosmos#11691 (slice 1 of kosmos#11642): Talk mode in a direct conversation on Android, ported from the iPhone's
 * Talk.swift (kosmos#11644). It drives [TalkDictation] (the words land in the message box) and the phone's own voice;
 * every decision is in TalkLogic.kt, tested on the JVM. The chat feeds it the box, the rows and sends through its own
 * send, so every guard a typed message meets still applies.
 *
 * Main thread only.
 */
class TalkMode(private val context: Context) {
    var phase by mutableStateOf<Talk.Phase>(Talk.Phase.Off)
        private set
    /** A refusal or an ending said in the bar until the next start (null when there is none). */
    var note by mutableStateOf<String?>(null)
        private set
    /** The voice is reading: the bar offers Stop. */
    var speaking by mutableStateOf(false)
        private set
    val on: Boolean get() = phase != Talk.Phase.Off

    private val main = Handler(Looper.getMainLooper())
    private val dictation = TalkDictation(context)
    private var tts: TextToSpeech? = null
    private var ttsReady = false
    private var box: () -> String = { "" }
    private var setBox: (String) -> Unit = {}
    private var send: () -> Unit = {}
    private var refused: () -> Boolean = { false }
    private var keepAwake: (Boolean) -> Unit = {}
    private var agent = ""
    private var startBox = ""
    private var heardAtMs: Long? = null
    private var read = mutableSetOf<String>()
    private var asked = mutableSetOf<String>()
    private var waitingOn: String? = null
    private var beforeAsk: Talk.Phase = Talk.Phase.Listening
    private var lastSent = ""
    private var rows: List<Talk.Row> = emptyList()
    private var quietEnds = 0
    private var utterance = 0          // the reading in progress: only its own end moves Talk on
    private var focus: AudioFocusRequest? = null
    private val ticker = object : Runnable {
        override fun run() { if (phase != Talk.Phase.Off) { tick(); main.postDelayed(this, 250) } }
    }

    /** The voice has answered (ready or not): until then a press of Talk waits for it instead of being refused. */
    private var voiceKnown = false
    private var waitingStart: (() -> Unit)? = null
    private val voiceGaveUp = Runnable { voiceSettled(false) }

    private fun voiceSettled(ready: Boolean) {
        main.removeCallbacks(voiceGaveUp)
        if (ready) ttsReady = true   // a voice that answers after the give-up still counts (review 3)
        if (voiceKnown) return
        voiceKnown = true
        waitingStart?.let { waitingStart = null; note = null; it() }
    }

    /** The voice is prepared ahead (TextToSpeech starts asynchronously), so the first reply is not lost. */
    fun prepare(retry: Boolean = true) {
        if (retry && tts != null && voiceKnown && !ttsReady) { runCatching { tts?.shutdown() }; tts = null }   // failed: try again (review 5)
        if (tts != null) return
        voiceKnown = false
        main.postDelayed(voiceGaveUp, 8000)   // an engine that never answers is a phone with no voice
        var created: TextToSpeech? = null
        created = TextToSpeech(context) { status ->
            main.post {
                val t = tts ?: return@post
                if (t !== created) return@post   // an engine given up on and replaced: its late answer is not the new one's (review 6)
                t.setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ASSISTANT)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
                t.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                    override fun onStart(id: String?) {}
                    override fun onDone(id: String?) { main.post { if (id == utterance.toString()) finishedSpeaking() } }
                    @Deprecated("Deprecated in Java") override fun onError(id: String?) { main.post { if (id == utterance.toString()) finishedSpeaking() } }
                    override fun onStop(id: String?, interrupted: Boolean) {}
                })
                voiceSettled(status == TextToSpeech.SUCCESS && voiceOk(t))
            }
        }
        tts = created
    }

    /**
     * An on-device, installed voice for the phone's language (kosmos#11642: nothing read aloud is sent away). The engine's
     * own choice for the language is kept when it qualifies; otherwise the phone's country first, then any of the language.
     */
    private fun voiceOk(t: TextToSpeech): Boolean {
        val want = Locale.getDefault()
        val lang = t.setLanguage(want)
        if (lang == TextToSpeech.LANG_MISSING_DATA || lang == TextToSpeech.LANG_NOT_SUPPORTED) return false
        fun usable(v: android.speech.tts.Voice?) = v != null && !v.isNetworkConnectionRequired &&
            TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED !in v.features.orEmpty() && v.locale.language == want.language
        if (usable(runCatching { t.voice }.getOrNull())) return true
        val all = runCatching { t.voices?.filter { usable(it) } }.getOrNull().orEmpty()
        val pick = all.firstOrNull { it.locale.country == want.country } ?: all.minByOrNull { it.name } ?: return false
        t.voice = pick
        return true
    }

    private fun refusalNow(allowed: Boolean): String? =
        Talk.refusal(allowed, TalkDictation.recognizer(context), TalkDictation.onDevice(context), ttsReady, TalkDictation.newEnough())

    /** Why this phone cannot do Talk at all, asked before the microphone permission (review 3); a voice still loading counts as fine. */
    fun cannot(): String? = Talk.refusal(true, TalkDictation.recognizer(context), TalkDictation.onDevice(context), ttsReady || !voiceKnown, TalkDictation.newEnough())

    /** Starts Talk, or says why it cannot. Rows on screen now are not read; a permission still asking is (it needs a tap). */
    fun start(
        allowed: Boolean, agent: String, rows: () -> List<Talk.Row>, box: () -> String, setBox: (String) -> Unit,
        send: () -> Unit, refused: () -> Boolean, retry: Boolean = true, keepAwake: (Boolean) -> Unit,
    ) {
        if (phase != Talk.Phase.Off) return
        note = null
        // A press may try a failed voice again; the start that waited for the voice never does, or it would wait forever (review 7).
        prepare(retry)
        if (waitingStart != null) { waitingStart = null; note = null; return }   // pressed again while waiting: cancel
        if (!voiceKnown) {
            // The voice is still starting (a cold engine takes a second or more): start once it has answered.
            waitingStart = { start(allowed, agent, rows, box, setBox, send, refused, retry = false, keepAwake = keepAwake) }
            note = "Getting the voice ready"
            return
        }
        refusalNow(allowed)?.let { note = it; return }
        this.agent = agent; this.box = box; this.setBox = setBox; this.send = send; this.refused = refused; this.keepAwake = keepAwake
        typedPause = false; sending = false; lastSent = ""; wrote = null; heardAtMs = null
        lastPhase = Talk.Phase.Off; movedAt = now()   // a fresh idle clock: never the last session's (review 6)
        val now = rows()
        this.rows = now
        read = now.map { it.id }.toMutableSet()
        asked = mutableSetOf()
        waitingOn = null
        quietEnds = 0
        keepAwake(true)
        phase = Talk.Phase.Listening
        startBox = box()
        main.removeCallbacks(ticker); main.postDelayed(ticker, 250)
        rowsChanged(now)   // a permission already asking is read now, before any microphone
        if (phase == Talk.Phase.Listening) listen()
    }

    /** Ends Talk: leaving the conversation, pressing End, or the app going away. What is in the box stays there. */
    fun end(saying: String? = null) {
        if (waitingStart != null) { waitingStart = null; note = null; return }   // never started: nothing ended (review 4)
        if (phase == Talk.Phase.Off) return
        main.removeCallbacks(ticker)
        main.removeCallbacks(reopenNow)
        phase = Talk.Phase.Off
        stopVoice()
        dictation.stop()
        heardAtMs = null
        waitingOn = null
        keepAwake(false)
        note = saying
    }

    /** Says why Talk cannot start yet, in the bar. */
    fun refuse(line: String) { if (phase == Talk.Phase.Off) note = line }
    /** Puts the bar's line away once Talk is off. */
    fun dismissNote() { if (phase == Talk.Phase.Off) { note = null; waitingStart = null } }

    /** The chat is going away for good: let the voice go too. */
    fun release() {
        end()
        main.removeCallbacks(voiceGaveUp)
        runCatching { tts?.shutdown() }
        tts = null
        ttsReady = false
        voiceKnown = false
    }

    /** What Talk or its microphone last wrote into the box: any other text there was typed (or written by the chat). */
    private var wrote: String? = null
    private fun write(text: String) { wrote = text; setBox(text) }

    /** The box changed (dictated words, or typing). Typing pauses Talk: typed words are never sent by themselves. */
    fun boxChanged(text: String) {
        if (sending) return   // the chat's own send emptied the box: not typing (belt and braces; the effect usually runs later)
        if (text != box()) return   // a later change is on its way with its own call (review 1: a stale partial read as typing)
        val typed = text != wrote && text != startBox
        when (val ph = phase) {
            Talk.Phase.Listening, is Talk.Phase.Counting -> {
                if (typed) { dictation.stop(); heardAtMs = null; typedPause = true; phase = Talk.Phase.Waiting; return }
                heardAtMs = if (Talk.added(text, startBox)) now() else null
                if (ph is Talk.Phase.Counting) { phase = Talk.Phase.Listening; if (!dictation.busy) listen(rebase = false) }
            }
            Talk.Phase.Waiting -> when {
                text.trim().isNotEmpty() && text.trim() == lastSent -> phase = Talk.Phase.NotSent
                // Typed and then sent (or cleared) by hand: no longer typing. The microphone opens again, and a reply is
                // read when it comes (listening with nothing said counts as idle).
                typedPause && text.isBlank() -> { listen(); rowsChanged(rows) }
                typedNow(text) -> typedPause = true
            }
            // Typed while a reply or a question is read: Talk pauses after it, the microphone stays closed (review 7).
            Talk.Phase.Reading, Talk.Phase.TapToAnswer -> if (typedNow(text)) typedPause = true
            else -> {}   // NotSent: the words are there to be edited, and go only by a press
        }
    }

    /** Typed by hand: words in the box that neither Talk nor its microphone wrote (the chat's own send empties it to ""). */
    private fun typedNow(text: String) = text.isNotBlank() && text != wrote && text != startBox

    /** Typing paused Talk: it waits with the microphone closed; the person sends it themselves, or presses Talk. */
    private var typedPause = false
    /** Between the send and the look at whether it went. */
    private var sending = false

    /** New rows from the chat's read (and again after a reading or a refused send, so none is skipped). */
    fun rowsChanged(fresh: List<Talk.Row>) {
        rows = fresh
        if (phase == Talk.Phase.Off) return
        if (phase == Talk.Phase.TapToAnswer) {
            val id = waitingOn ?: return
            if (!Talk.answered(id, fresh)) return
            waitingOn = null
            stopVoice()
            if (typedPause && box().isBlank()) typedPause = false   // typed and already sent by hand (review 8)
            when (beforeAsk) {
                Talk.Phase.Waiting, Talk.Phase.Reading -> phase = Talk.Phase.Waiting
                Talk.Phase.NotSent -> phase = Talk.Phase.NotSent
                else -> when {
                    // Typed while the question was read or waited: typed words never go by themselves (review 2).
                    typedNow(box()) -> { typedPause = true; phase = Talk.Phase.Waiting }
                    else -> { phase = Talk.Phase.Listening; listen(rebase = false, afterAnswer = true); if (Talk.added(box(), startBox)) heardAtMs = now() }
                }
            }
        }
        when (val next = Talk.next(fresh, read, asked, agent)) {
            Talk.Next.None -> return
            is Talk.Next.AskTap -> {
                if (phase == Talk.Phase.Reading) return
                asked += next.id; read += next.id; waitingOn = next.id
                beforeAsk = if (phase is Talk.Phase.Counting) Talk.Phase.Listening else phase
                speak(next.text, Talk.Phase.TapToAnswer)
            }
            is Talk.Next.Read -> {
                val idle = (phase == Talk.Phase.Waiting && !typedPause) || (phase == Talk.Phase.Listening && !Talk.added(box(), startBox))
                if (!idle) return
                read += Talk.readThrough(fresh, next.id)
                speak(next.text, Talk.Phase.Reading)
            }
        }
    }

    // The bar's buttons.
    fun cancelSend() {
        if (phase !is Talk.Phase.Counting && phase != Talk.Phase.NotSent) return
        dictation.stop()
        write(startBox)   // the spoken words go; a draft typed before the microphone opened stays
        heardAtMs = null
        quietEnds = 0
        phase = Talk.Phase.Listening
        listen(afterStop = true)
        rowsChanged(rows)   // a reply that came during the countdown
    }
    fun sendNow() { if (phase is Talk.Phase.Counting || phase == Talk.Phase.NotSent) go() }
    fun stopReading() {
        if (!speaking) return
        if (phase == Talk.Phase.Reading) { utterance += 1; runCatching { tts?.stop() }; finishedSpeaking() } else stopVoice()
    }
    /** While waiting for the agent (or paused by typing): talk again now. */
    fun talkNow() { if (phase == Talk.Phase.Waiting) { typedPause = false; phase = Talk.Phase.Listening; listen(); rowsChanged(rows) } }
    /** The line under the bar's state: typing paused Talk. */
    val typing: Boolean get() = typedPause && phase == Talk.Phase.Waiting

    private fun now() = android.os.SystemClock.elapsedRealtime()

    private var listeningSince = 0L
    /** When Talk last moved (any phase change): nothing happening for Talk.IDLE_END_MS ends it, so the screen can sleep. */
    private var movedAt = 0L
    private var lastPhase: Talk.Phase = Talk.Phase.Off

    private fun tick() {
        if (phase != lastPhase) { lastPhase = phase; movedAt = now() }
        // A reading has its own, shorter cap: a voice engine that never says it finished must not hold Talk forever (review 6).
        val cap = if (speaking) Talk.READING_END_MS else Talk.IDLE_END_MS
        if (phase != Talk.Phase.Listening && phase !is Talk.Phase.Counting && now() - movedAt > cap) {
            end("Talk ended after a quiet while"); return
        }
        if (phase != Talk.Phase.Listening && phase !is Talk.Phase.Counting) return
        if (phase == Talk.Phase.Listening && !Talk.added(box(), startBox) && now() - listeningSince > Talk.QUIET_END_MS) {
            end("Talk ended after a quiet while"); return
        }
        val words = if (Talk.added(box(), startBox)) box() else ""
        val left = Talk.countdownLeft(words, heardAtMs, now())
        if (left == null) { if (phase is Talk.Phase.Counting) phase = Talk.Phase.Listening; return }
        if (left == 0) {
            // Typed at the last moment, before the box's change reached boxChanged: typed words never go by themselves.
            if (box() != wrote && box() != startBox) { dictation.stop(); heardAtMs = null; typedPause = true; phase = Talk.Phase.Waiting; return }
            go(); return
        }
        // Shown, never announced: TalkBack through the speaker would be heard by the open microphone.
        if (phase != Talk.Phase.Counting(left)) phase = Talk.Phase.Counting(left)
    }

    private fun go() {
        heardAtMs = null
        dictation.stop()
        val words = box().trim()
        if (words.isEmpty()) { phase = Talk.Phase.Listening; listen(afterStop = true); return }
        sending = true
        send()
        // The chat's own send empties the box when the message goes, or leaves a line saying why it did not.
        main.post {
            sending = false
            if (phase == Talk.Phase.Off) return@post
            if (refused() || box().trim() == words) { phase = Talk.Phase.NotSent; return@post }
            lastSent = words
            quietEnds = 0
            phase = Talk.Phase.Waiting
            rowsChanged(rows)   // a reply that came while the person talked is read now
        }
    }

    private fun listen(rebase: Boolean = true, afterStop: Boolean = false, afterAnswer: Boolean = false) {
        if (phase == Talk.Phase.Off) return
        refusalNow(allowed = true)?.let { end(it); return }
        typedPause = false
        if (phase != Talk.Phase.Listening && phase !is Talk.Phase.Counting) quietEnds = 0   // back from another phase: a new run of quiet ends
        if (phase != Talk.Phase.Listening) phase = Talk.Phase.Listening
        if (rebase) { startBox = box(); heardAtMs = null; wrote = startBox }
        listeningSince = now()   // every return to listening restarts the quiet clock, a tapped answer included (review 4)
        main.removeCallbacks(reopenNow)
        // A recognizer destroyed in this same moment is not recreated at once: some engines answer busy (review 5).
        // After a tapped answer TalkBack also says the chat's own line ("Allowed."), so it waits longer.
        val wait = if (touchExploration()) (if (afterAnswer) 3000L else 1500L) else if (afterStop) 300L else 0L
        main.postDelayed(reopenNow, wait)
    }

    /** TalkBack on: what it says after a press or a change must end before the microphone opens (review 3). */
    private fun touchExploration(): Boolean =
        (context.getSystemService(Context.ACCESSIBILITY_SERVICE) as? android.view.accessibility.AccessibilityManager)?.isTouchExplorationEnabled == true

    /** The microphone again, in the same turn: the base is the box now, so new words are added after the old ones. */
    private val reopenNow = Runnable {
        if ((phase == Talk.Phase.Listening || phase is Talk.Phase.Counting) && !dictation.busy &&
            !dictation.start(box, { write(it) }) { refusal -> dictationEnded(refusal) }) {
            end(refusalNow(allowed = true) ?: "Talk stopped: the phone's speech recognition is not available.")   // review 4
        }
    }
    private fun reopen() {
        main.removeCallbacks(reopenNow)
        main.postDelayed(reopenNow, 300)   // a recognizer that fails at once is not recreated in a tight loop (review 2)
    }

    /** The microphone stopped by itself while Talk listens. */
    private fun dictationEnded(refusal: String?) {
        if (phase != Talk.Phase.Listening && phase !is Talk.Phase.Counting) return
        if (refusal != null) { end(refusal); return }
        if (Talk.added(box(), startBox)) {
            // Android's recognizer ends at each pause (the iPhone's keeps listening): open it again at once, adding to the
            // box, so talking during the countdown is heard and cancels it. Not a quiet end.
            if (heardAtMs == null) heardAtMs = now()
            quietEnds = 0   // words heard: the quiet count is for ends in a row
            reopen()
            return
        }
        if (phase != Talk.Phase.Listening) return
        quietEnds += 1
        if (quietEnds >= Talk.QUIET_RESTARTS) { end("Talk ended after a quiet while"); return }
        reopen()
    }

    /** Reads aloud with the phone's own voice. The microphone is closed first, so the voice is never typed into the box. */
    private fun speak(text: String, next: Talk.Phase) {
        dictation.stop()
        runCatching { tts?.stop() }
        phase = next
        movedAt = now()   // each reading its own clock, also back to back (review 7)
        val t = tts
        if (t == null || !ttsReady) { finishedSpeaking(); return }
        utterance += 1
        speaking = true
        takeFocus()
        if (t.speak(text, TextToSpeech.QUEUE_FLUSH, null, utterance.toString()) != TextToSpeech.SUCCESS) finishedSpeaking()
    }

    private fun stopVoice() {
        utterance += 1
        speaking = false
        runCatching { tts?.stop() }
        dropFocus()
    }

    private fun takeFocus() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val am = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return
        val req = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
            .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ASSISTANT).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
            .build()
        focus?.let { am.abandonAudioFocusRequest(it) }
        am.requestAudioFocus(req)
        focus = req
    }

    private fun dropFocus() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val am = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return
        focus?.let { am.abandonAudioFocusRequest(it) }
        focus = null
    }

    private fun finishedSpeaking() {
        speaking = false
        dropFocus()
        if (phase == Talk.Phase.Off) return
        if (phase == Talk.Phase.Reading) {
            // Anything that arrived during the reading first; only with nothing to say, the person's turn.
            phase = Talk.Phase.Waiting
            if (typedPause && box().isBlank()) typedPause = false   // typed and already sent by hand: nothing left typed (review 8)
            if (typedPause) return   // typed during the reading: wait for the person, microphone closed
            rowsChanged(rows)
            if (phase == Talk.Phase.Waiting) listen()
        } else rowsChanged(rows)
    }
}

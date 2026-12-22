package io.kosmos.app.chat

import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer

/**
 * kosmos#11691: the microphone Talk mode drives, on-device only (kosmos#11642: no audio leaves the phone). The words land
 * in the message box, where the person sees them, written from the box as it was when the microphone opened ([base])
 * plus what has been heard so far, as the iPhone's Dictation and the board's #4409 do.
 *
 * If anything else wrote the box since the last word (typing, an emoji, a reply line), the next word is NOT written over
 * it: the microphone stops and the person's words stay (the board's #4409 review 6 rule). Talk then sees typing.
 *
 * Main thread only, as SpeechRecognizer requires.
 */
class TalkDictation(private val context: Context) {
    private var recognizer: SpeechRecognizer? = null
    private var base = ""
    private var lastWritten: String? = null
    private var current: () -> String = { "" }
    private var write: (String) -> Unit = {}
    private var ended: (refusal: String?) -> Unit = {}

    private var segmented = false
    private var gotSegment = false

    /** The microphone is open. */
    var busy = false
        private set

    companion object {
        /** Whether this phone can recognise speech on the device itself (API 31+ and an on-device engine). */
        fun onDevice(context: Context): Boolean =
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && SpeechRecognizer.isOnDeviceRecognitionAvailable(context)

        /** On-device recognition needs Android 12 (API 31). */
        fun newEnough(): Boolean = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S

        /** Whether any recognition service exists on this phone at all. */
        fun recognizer(context: Context): Boolean = SpeechRecognizer.isRecognitionAvailable(context)

        /** A refusal from the engine's error, or null for a quiet end (nothing heard, or the engine's own time cap). */
        fun refusalFor(error: Int): String? = when (error) {
            SpeechRecognizer.ERROR_NO_MATCH, SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> null
            SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> "Talk needs the microphone. Allow it for Kosmos in Settings."
            // The on-device language pack is missing or not supported (API 31+; constants inlined).
            SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED, SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE ->
                "Talk needs speech recognition on this phone itself, which it does not have for this language."
            SpeechRecognizer.ERROR_RECOGNIZER_BUSY -> "Talk stopped: the phone's speech recognition is busy with another app."
            else -> "Talk stopped: the phone's speech recognition had a problem."
        }

        /** The box with what was heard: the base, a space if both have words, then the heard words. */
        fun spliced(base: String, heard: String): String {
            val h = heard.trim()
            if (h.isEmpty()) return base
            return if (base.isBlank()) h else base.trimEnd() + " " + h
        }
    }

    /**
     * Opens the microphone. [current] reads the box now, [write] sets it, and [onEnd] is called once when the microphone
     * stops by itself (a refusal, or null for a quiet end). A stop asked for with [stop] calls nothing.
     */
    fun start(current: () -> String, write: (String) -> Unit, onEnd: (refusal: String?) -> Unit): Boolean {
        if (busy) return true
        if (!onDevice(context)) return false
        val r = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) SpeechRecognizer.createOnDeviceSpeechRecognizer(context) else return false
        this.current = current
        this.write = write
        this.ended = onEnd
        base = current()
        lastWritten = base
        segmented = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
        gotSegment = false
        r.setRecognitionListener(listenerFor(r))
        recognizer = r
        busy = true
        r.startListening(Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
            putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
            putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true)
            // Android 13+: one session across pauses (review 3: a recognizer that ends at each breath loses the first
            // words after it). Each pause commits a segment; the session ends only when stopped.
            if (segmented) {
                putExtra(RecognizerIntent.EXTRA_SEGMENTED_SESSION, RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS)
                putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 1000L)
            }
        })
        return true
    }

    /** Stops the microphone; what is in the box stays (the last partial words: cancel drops a final correction, as the
     *  iPhone's stop does). Calls nothing back. */
    fun stop() {
        val r = recognizer ?: return
        recognizer = null
        busy = false
        runCatching { r.cancel() }
        runCatching { r.destroy() }
    }

    /** Words heard so far in this segment; with [commit], the segment is done and later words go after it. */
    private fun heard(results: Bundle?, commit: Boolean = false) {
        val words = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull() ?: return
        if (current() != lastWritten) { finish(null); return }   // the person changed the box: stop, keep their words
        val now = spliced(base, words)
        if (commit) base = now
        lastWritten = now
        write(now)
    }

    private fun finish(refusal: String?) {
        if (recognizer == null) return
        stop()
        ended(refusal)
    }

    /** Each recognizer its own listener: a callback queued by one already stopped never touches the next (review 2). */
    private fun listenerFor(r: SpeechRecognizer) = object : RecognitionListener {
        private fun live() = r === recognizer
        override fun onReadyForSpeech(params: Bundle?) {}
        override fun onBeginningOfSpeech() {}
        override fun onRmsChanged(rmsdB: Float) {}
        override fun onBufferReceived(buffer: ByteArray?) {}
        override fun onEndOfSpeech() {}
        override fun onEvent(eventType: Int, params: Bundle?) {}
        override fun onPartialResults(partialResults: Bundle?) { if (live()) heard(partialResults) }
        // A segmented session's words arrive by segment; an engine that also sends whole-session results would repeat them.
        // Only when no segment came: an engine may ignore the segmented setting and answer per utterance (review 5).
        override fun onResults(results: Bundle?) { if (live()) { if (!segmented || !gotSegment) heard(results); finish(null) } }
        override fun onError(error: Int) { if (live()) finish(refusalFor(error)) }
        override fun onSegmentResults(segmentResults: Bundle) { if (live()) { gotSegment = true; heard(segmentResults, commit = true) } }
        override fun onEndOfSegmentedSession() { if (live()) finish(null) }
    }
}

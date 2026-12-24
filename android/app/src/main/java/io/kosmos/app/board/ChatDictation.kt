package io.kosmos.app.board

/**
 * kosmos#8046 audit item 8, dictation half: the decisions behind speaking a message into the chat's box, ported from
 * the iPhone's ComposerExtras (ios/Kosmos/ComposerLogic.swift) and named for each piece. The recognizer itself is
 * chat/Dictation.kt; nothing here touches Android, so ChatDictationTest runs it on the JVM.
 */
object ChatDictation {

    /** ComposerExtras.dictated: the words heard go after what was in the box at the press, one space between unless
     *  it already ends in white space; nothing heard leaves the box as it was. */
    fun dictated(base: String, heard: String): String {
        val words = heard.trim()
        if (words.isEmpty()) return base
        if (base.isEmpty()) return words
        return base + (if (base.last().isWhitespace()) "" else " ") + words
    }

    /** ComposerExtras.dictationOverridden: anyone else changing the box (typing, an emoji, Send clearing it) means
     *  dictation stops, or its next result would bring the old words back. */
    fun overridden(current: String, lastWritten: String): Boolean = current != lastWritten

    /** ComposerExtras.Mic, with Android's own refusal of the microphone split in two (asked again, or only in
     *  Settings), since Android stops asking after a second refusal. */
    enum class Mic { READY, LISTENING, DENIED, DENIED_FOR_GOOD, RESTRICTED, UNAVAILABLE, UNSUPPORTED, NO_SERVICE }

    /** ComposerExtras.micLine: what the box says when the microphone cannot listen; null when it can. */
    fun micLine(m: Mic): String? = when (m) {
        Mic.READY, Mic.LISTENING -> null
        Mic.DENIED -> "Kosmos is not allowed to use the microphone. Tap the microphone to be asked again."
        Mic.DENIED_FOR_GOOD -> "Kosmos is not allowed to use the microphone. You can allow it in Settings, Apps, Kosmos, Permissions."
        Mic.RESTRICTED -> "This phone does not allow dictation here."
        Mic.UNAVAILABLE -> "Dictation is not available right now. Try again in a moment."
        Mic.UNSUPPORTED -> "Dictation is not available in this phone's language."
        // Lasting, unlike UNAVAILABLE: the phone has no speech service at all (no Google app, say).
        Mic.NO_SERVICE -> "This phone has no speech recognition, so dictation is not available."
    }

    /** Drawn over the box while the phone's default speech service listens. Never announced: the open microphone would
     *  type it into the box. */
    const val defaultServiceLine = "Your phone's speech service is listening. It may send what you say to its maker."

    /** Asked before that service first listens, again on each try until a yes (Liu Kang m10128), and its two answers. */
    const val defaultServiceAsk =
        "Your phone's speech service will turn your words into text. It may send what you say to its maker. Kosmos only gets the words."
    const val defaultServiceUse = "Use it"
    const val defaultServiceNotNow = "Not now"

    /** The one line over the box. A refusal ([note]) and a press line come first, never hidden. Then the search's line
     *  (a message just sent may not be among the matches) and the microphone's: the microphone's when the person tapped
     *  it after that send, or the tap would seem to do nothing; otherwise the search's, since a microphone line can stay
     *  for the whole visit. */
    fun boxLine(note: String?, pressLine: String?, searchLine: String?, micLine: String?, micSinceSend: Boolean): String? =
        note ?: pressLine ?: if (micSinceSend) micLine ?: searchLine else searchLine ?: micLine

    /** ComposerExtras.micLabel: TalkBack's words for the button. The composer keeps the resting label
     *  while listening (see MicButton), so TalkBack never speaks a changed label into the open microphone. */
    fun micLabel(listening: Boolean): String = if (listening) "Stop dictating" else "Dictate a message"
    /** ComposerExtras.micHint ("Types what you say into the box") as TalkBack's action words: "double tap to type
     *  what you say into the box". */
    const val micAction = "type what you say into the box"
    const val stoppedLine = "Stopped dictating"
    /** Board.sendStopDictating: Send while dictating or while its last words land. */
    const val sendStopDictating = "Stop dictating first."

    /** ComposerExtras.showsSend: the send arrow takes the microphone's place once there is something to send, never
     *  while dictating or while its last words land (the microphone is the stop button then). */
    fun showsSend(text: String, files: Int, dictating: Boolean): Boolean =
        !dictating && (files > 0 || text.isNotBlank())

    /** ComposerExtras.sendSettle and sendTakes: a tap on Send within this long of dictation ending is refused, since
     *  the arrow appears where Stop was and a quick second tap would send words nobody has read. */
    const val sendSettleMs = 400L
    fun sendTakes(nowMs: Long, endedAtMs: Long?): Boolean = endedAtMs == null || nowMs - endedAtMs >= sendSettleMs

    /** How long a stop by hand waits for the last words before it lets go (the iPhone's finish: 2 s). */
    const val finishWaitMs = 2_000L

    /** What a recognizer error means. Codes are android.speech.SpeechRecognizer's ERROR_* values, written out here so
     *  this stays off Android: 1 network timeout, 2 network, 3 audio, 4 server, 5 client, 6 speech timeout, 7 no
     *  match, 8 busy, 9 insufficient permissions, 10 too many requests, 11 server disconnected, 12 language not
     *  supported, 13 language unavailable; 14 and 15 come only from checkRecognitionSupport and model downloads, never
     *  to RecognitionListener.onError, so they are read as unavailable here and nothing else uses them. */
    enum class Ending { QUIET, DENIED, RESTRICTED, UNSUPPORTED, UNAVAILABLE }

    /**
     * The iPhone's onError reading (reviews 3 and 4): nothing said (6, 7) ends quietly; a refusal is said only when
     * nothing was heard while listening, never after words arrived or after a stop by hand. [granted] is whether the
     * app holds the microphone permission, so a permission error with it granted is the phone's own block.
     */
    fun ending(code: Int, heard: Boolean, listening: Boolean, granted: Boolean): Ending = when {
        code == 6 || code == 7 -> Ending.QUIET
        heard || !listening -> Ending.QUIET
        code == 9 -> if (granted) Ending.RESTRICTED else Ending.DENIED
        code == 12 || code == 13 -> Ending.UNSUPPORTED
        else -> Ending.UNAVAILABLE
    }

    fun mic(e: Ending): Mic? = when (e) {
        Ending.QUIET -> null
        Ending.DENIED -> Mic.DENIED
        Ending.RESTRICTED -> Mic.RESTRICTED
        Ending.UNSUPPORTED -> Mic.UNSUPPORTED
        Ending.UNAVAILABLE -> Mic.UNAVAILABLE
    }

    /**
     * After the permission request answers: granted starts; refused is asked again next time unless Android will no
     * longer show its dialog ([showRationale] false after a refusal), which only Settings can undo.
     */
    fun afterAsking(granted: Boolean, showRationale: Boolean): Mic =
        when { granted -> Mic.READY; showRationale -> Mic.DENIED; else -> Mic.DENIED_FOR_GOOD }

    /** After asking again while already refused for good: still refused with no dialog shown means only Settings can
     *  allow it, so that tap opens the app's settings page. A dialog closed without an answer also reads as refused
     *  with no rationale, which is why a refusal for good is asked again first, never sent straight to Settings. */
    fun opensSettingsAfter(previous: Mic, granted: Boolean, showRationale: Boolean): Boolean =
        !granted && !showRationale && previous == Mic.DENIED_FOR_GOOD

    /** The phone's own recognizer failed before a word was heard in a way the default service may not (the language
     *  not on the phone, its server or client side): try the default service once. The iPhone asks for on-device only
     *  where it is supported; Android cannot ask that before listening on every version, so it tries and falls back. */
    fun triesDefaultService(code: Int, heard: Boolean, listening: Boolean, onDevice: Boolean): Boolean =
        onDevice && listening && !heard && code in setOf(4, 5, 8, 11, 12, 13)

    /** The iPhone's `.active` case: back on screen, a refusal line goes only once the permission now reads granted,
     *  so the refusal just given (dismissing the dialog also brings the app back) is never wiped. */
    fun clearsOnReturn(state: Mic, granted: Boolean, busy: Boolean): Boolean =
        granted && !busy && (state == Mic.DENIED || state == Mic.DENIED_FOR_GOOD)
}

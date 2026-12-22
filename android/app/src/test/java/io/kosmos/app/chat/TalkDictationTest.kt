package io.kosmos.app.chat

import android.speech.SpeechRecognizer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** kosmos#11691: how heard words join the box, and which engine errors end Talk with words versus quietly. */
class TalkDictationTest {

    @Test fun heardWordsJoinTheBoxAfterWhatWasThere() {
        assertEquals("hello there", TalkDictation.spliced("", "hello there"))
        assertEquals("draft and more", TalkDictation.spliced("draft", "and more"))
        assertEquals("draft and more", TalkDictation.spliced("draft  ", " and more "))
        assertEquals("nothing heard keeps the box", "draft ", TalkDictation.spliced("draft ", "  "))
    }

    @Test fun nothingHeardIsAQuietEndAndOtherErrorsSayWhy() {
        assertNull(TalkDictation.refusalFor(SpeechRecognizer.ERROR_NO_MATCH))
        assertNull(TalkDictation.refusalFor(SpeechRecognizer.ERROR_SPEECH_TIMEOUT))
        assertEquals("Talk needs the microphone. Allow it for Kosmos in Settings.", TalkDictation.refusalFor(SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS))
        assertTrue(TalkDictation.refusalFor(SpeechRecognizer.ERROR_RECOGNIZER_BUSY)!!.contains("busy"))
        assertTrue(TalkDictation.refusalFor(SpeechRecognizer.ERROR_NETWORK)!!.startsWith("Talk stopped"))
        val noPack = "Talk needs speech recognition on this phone itself, which it does not have for this language."
        assertEquals(noPack, TalkDictation.refusalFor(SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED))
        assertEquals(noPack, TalkDictation.refusalFor(SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE))
    }
}

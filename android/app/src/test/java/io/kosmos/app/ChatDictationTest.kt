package io.kosmos.app

import io.kosmos.app.board.ChatDictation
import io.kosmos.app.board.ChatDictation.Ending
import io.kosmos.app.board.ChatDictation.Mic
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** kosmos#8046 item 8, dictation half: ChatDictation, against the iPhone's LogicTests/composer cases. */
class ChatDictationTest {

    @Test fun heardWordsGoAfterTheBoxWithOneSpace() {
        assertEquals("hello there", ChatDictation.dictated("", "  hello there "))
        assertEquals("Dear Dana, hello", ChatDictation.dictated("Dear Dana,", "hello"))
        assertEquals("Dear Dana, hello", ChatDictation.dictated("Dear Dana, ", "hello"))
        assertEquals("line\nhello", ChatDictation.dictated("line\n", "hello"))
        // Nothing heard leaves the box as it was, white space included.
        assertEquals("Dear Dana, ", ChatDictation.dictated("Dear Dana, ", "   "))
    }

    @Test fun anyOtherChangeToTheBoxStopsDictation() {
        assertFalse(ChatDictation.overridden("Dear Dana, hello", "Dear Dana, hello"))
        assertTrue(ChatDictation.overridden("Dear Dana, hello!", "Dear Dana, hello"))
        assertTrue(ChatDictation.overridden("", "Dear Dana, hello"))   // Send cleared it
    }

    @Test fun everyRefusalSaysWhyAndReadyOrListeningSaysNothing() {
        assertNull(ChatDictation.micLine(Mic.READY))
        assertNull(ChatDictation.micLine(Mic.LISTENING))
        for (m in listOf(Mic.DENIED, Mic.DENIED_FOR_GOOD, Mic.RESTRICTED, Mic.UNAVAILABLE, Mic.UNSUPPORTED, Mic.NO_SERVICE))
            assertTrue(m.name, !ChatDictation.micLine(m).isNullOrBlank())
        assertTrue(ChatDictation.micLine(Mic.DENIED_FOR_GOOD)!!.contains("Settings"))
        assertTrue(ChatDictation.micLine(Mic.DENIED)!!.contains("asked again"))
    }

    @Test fun theButtonSaysWhatATapDoes() {
        assertEquals("Dictate a message", ChatDictation.micLabel(listening = false))
        assertEquals("Stop dictating", ChatDictation.micLabel(listening = true))
    }

    @Test fun theArrowTakesTheMicrophonesPlaceOnlyWithSomethingToSendAndNeverWhileDictating() {
        assertFalse(ChatDictation.showsSend("", 0, dictating = false))
        assertFalse(ChatDictation.showsSend("  \n ", 0, dictating = false))
        assertTrue(ChatDictation.showsSend("hi", 0, dictating = false))
        assertTrue(ChatDictation.showsSend("", 1, dictating = false))
        assertFalse(ChatDictation.showsSend("hi", 1, dictating = true))
    }

    @Test fun aSendRightAfterDictationEndsIsRefused() {
        assertTrue(ChatDictation.sendTakes(1_000, null))
        assertFalse(ChatDictation.sendTakes(1_399, 1_000))
        assertTrue(ChatDictation.sendTakes(1_400, 1_000))
    }

    @Test fun nothingSaidEndsQuietlyAndARefusalIsSaidOnlyWhenNothingWasHeardWhileListening() {
        for (code in listOf(6, 7)) assertEquals(Ending.QUIET, ChatDictation.ending(code, heard = false, listening = true, granted = true))
        // Words already arrived, or a stop by hand: it just ends.
        assertEquals(Ending.QUIET, ChatDictation.ending(2, heard = true, listening = true, granted = true))
        assertEquals(Ending.QUIET, ChatDictation.ending(2, heard = false, listening = false, granted = true))
        assertEquals(Ending.DENIED, ChatDictation.ending(9, heard = false, listening = true, granted = false))
        // The permission held, yet refused: the phone's own block (a policy, the microphone switch).
        assertEquals(Ending.RESTRICTED, ChatDictation.ending(9, heard = false, listening = true, granted = true))
        for (code in listOf(12, 13)) assertEquals(Ending.UNSUPPORTED, ChatDictation.ending(code, false, true, true))
        for (code in listOf(1, 2, 3, 4, 5, 8, 10, 11, 14, 15)) assertEquals("$code", Ending.UNAVAILABLE, ChatDictation.ending(code, false, true, true))
        assertNull(ChatDictation.mic(Ending.QUIET))
        assertEquals(Mic.UNSUPPORTED, ChatDictation.mic(Ending.UNSUPPORTED))
    }

    @Test fun aRefusalIsAskedAgainUntilAndroidStopsAskingThenOnlySettingsCanUndoIt() {
        assertEquals(Mic.READY, ChatDictation.afterAsking(granted = true, showRationale = false))
        assertEquals(Mic.DENIED, ChatDictation.afterAsking(granted = false, showRationale = true))
        assertEquals(Mic.DENIED_FOR_GOOD, ChatDictation.afterAsking(granted = false, showRationale = false))
        // Settings only when asked again while refused for good and still no dialog; a dialog closed without an answer
        // the first time is asked again, not sent to Settings.
        assertTrue(ChatDictation.opensSettingsAfter(Mic.DENIED_FOR_GOOD, granted = false, showRationale = false))
        assertFalse(ChatDictation.opensSettingsAfter(Mic.READY, granted = false, showRationale = false))
        assertFalse(ChatDictation.opensSettingsAfter(Mic.DENIED, granted = false, showRationale = false))
        assertFalse(ChatDictation.opensSettingsAfter(Mic.DENIED_FOR_GOOD, granted = true, showRationale = false))
    }

    @Test fun thePhonesOwnRecognizerFallsBackToTheDefaultServiceOnceBeforeAnyWord() {
        for (code in listOf(4, 5, 8, 11, 12, 13)) assertTrue("$code", ChatDictation.triesDefaultService(code, heard = false, listening = true, onDevice = true))
        assertFalse(ChatDictation.triesDefaultService(12, heard = false, listening = true, onDevice = false))   // already the default
        assertFalse(ChatDictation.triesDefaultService(12, heard = true, listening = true, onDevice = true))
        assertFalse(ChatDictation.triesDefaultService(12, heard = false, listening = false, onDevice = true))
        for (code in listOf(2, 6, 7, 9, 14)) assertFalse("$code", ChatDictation.triesDefaultService(code, false, true, true))
    }

    @Test fun backOnScreenARefusalGoesOnlyOnceThePermissionReadsGranted() {
        assertTrue(ChatDictation.clearsOnReturn(Mic.DENIED_FOR_GOOD, granted = true, busy = false))
        assertTrue(ChatDictation.clearsOnReturn(Mic.DENIED, granted = true, busy = false))
        assertFalse(ChatDictation.clearsOnReturn(Mic.DENIED, granted = false, busy = false))   // the refusal just given
        assertFalse(ChatDictation.clearsOnReturn(Mic.UNAVAILABLE, granted = true, busy = false))
        assertFalse(ChatDictation.clearsOnReturn(Mic.DENIED, granted = true, busy = true))
    }

    @Test fun theLineOverTheBoxIsTheMostUrgentThenTheNewest() {
        fun line(note: String? = null, press: String? = null, search: String? = "search", mic: String? = "mic", since: Boolean) =
            ChatDictation.boxLine(note, press, search, mic, since)
        for (since in listOf(true, false)) {
            assertEquals("note", line(note = "note", press = "press", since = since))
            assertEquals("press", line(press = "press", since = since))
            assertEquals("mic", line(search = null, since = since))
            assertEquals("search", line(mic = null, since = since))
            assertNull(line(search = null, mic = null, since = since))
        }
        assertEquals("mic", line(since = true))       // tapped after the send
        assertEquals("search", line(since = false))   // sent after the tap
    }
}

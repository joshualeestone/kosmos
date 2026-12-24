package io.kosmos.app

import io.kosmos.app.board.ChatDictation
import io.kosmos.app.board.ChatDictation.Mic
import io.kosmos.app.chat.Dictation
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.coroutines.CoroutineContext

/**
 * kosmos#8046 item 8, dictation half: the Dictation class end to end over a stand-in speech service, so what reaches
 * the box, what TalkBack hears and when the microphone is let go are measured on the JVM.
 */
class ChatDictationFlowTest {

    /** A speech service the test drives: it records what Dictation asked of it and hands results back. */
    private class FakeService(override val onDevice: Boolean = false) : Dictation.Recognizer {
        var listener: Dictation.Listener? = null
        val calls = mutableListOf<String>()
        override fun start(listener: Dictation.Listener) { this.listener = listener; calls += "start" }
        override fun stop() { calls += "stop" }
        override fun cancel() { calls += "cancel" }
    }

    private var box = ""
    private val said = mutableListOf<String>()
    private var services = mutableListOf<FakeService>()
    private var permission = true
    private var yes = true
    private var clockMs = 10_000L

    /** Holds what Dictation launches until the test runs it: the main thread's next turn, by hand. */
    private class Turns : CoroutineDispatcher() {
        val waiting = ArrayDeque<Runnable>()
        override fun dispatch(context: CoroutineContext, block: Runnable) { waiting.addLast(block) }
        fun next() { waiting.removeFirst().run() }
    }

    private fun dictation(available: Boolean = true, finishWaitMs: Long = 60_000, onDeviceFirst: Boolean = false, defaultService: Boolean = true,
                          dispatcher: CoroutineDispatcher = Dispatchers.Unconfined) = Dictation(
        recognizerFor = { onDevice -> if (available && (onDevice || defaultService)) FakeService(onDevice && onDeviceFirst).also { services += it } else null },
        granted = { permission }, defaultServiceAllowed = { yes }, announce = { said += it },
        scope = CoroutineScope(dispatcher), clock = { clockMs }, finishWaitMs = finishWaitMs,
    )

    private fun Dictation.tap() = toggle(box, current = { box }, onText = { box = it })

    @Test fun wordsGoAfterTheBoxAsTheyAreHeardAndNothingIsSpokenWhileListening() {
        box = "Dear Dana,"
        val d = dictation()
        d.tap()
        assertEquals(Mic.LISTENING, d.state)
        services[0].listener!!.partial("the draft")
        services[0].listener!!.partial("the draft is ready")
        assertEquals("Dear Dana, the draft is ready", box)
        assertEquals(emptyList<String>(), said)   // no "Listening" through the speaker into the microphone
    }

    @Test fun aTapWhileListeningStopsTheMicrophoneButTheLastWordsStillLand() {
        val d = dictation()
        d.tap()
        services[0].listener!!.partial("hello")
        d.tap()                                   // stop by hand
        assertTrue(d.finishing)
        assertEquals(emptyList<String>(), said)   // not while the microphone still drains
        assertEquals(listOf("start", "stop"), services[0].calls)
        d.tap()                                   // a tap while finishing does nothing
        assertEquals(1, services.size)
        services[0].listener!!.final("hello there")
        assertEquals("hello there", box)
        assertFalse(d.busy)
        assertEquals(listOf("start", "stop", "cancel"), services[0].calls)
        assertEquals(listOf(ChatDictation.stoppedLine), said)   // said once, after the microphone was let go
        assertEquals(clockMs, d.endedAt)
    }

    @Test fun ifTheLastWordsNeverComeTheWaitLetsGo() = runBlocking {
        val d = dictation(finishWaitMs = 50)
        d.tap()
        d.tap()
        delay(500)
        assertFalse(d.finishing)
        assertEquals("cancel", services[0].calls.last())
    }

    @Test fun somethingTypedMeanwhileIsNeverWrittenOver() {
        val d = dictation()
        d.tap()
        services[0].listener!!.partial("hello")
        box = "hello!"                            // the person typed before the next result arrived
        services[0].listener!!.partial("hello there")
        assertEquals("hello!", box)
        assertFalse(d.busy)
    }

    @Test fun theBoxChangedUnderItStopsAndSaysSo() {
        val d = dictation()
        d.tap()
        services[0].listener!!.partial("hello")
        box = ""                                  // Send cleared it, or an emoji went in
        d.boxChanged(box)
        assertFalse(d.busy)
        assertEquals(listOf(ChatDictation.stoppedLine), said)
        services[0].listener!!.partial("hello again")   // a late result from the old session
        assertEquals("", box)
    }

    @Test fun itsOwnWritesDoNotCountAsTheBoxChanging() {
        val d = dictation()
        d.tap()
        services[0].listener!!.partial("hello")
        d.boxChanged(box)                         // the composer reports the box it was just given
        assertTrue(d.listening)
    }

    @Test fun silenceEndsQuietlyAndARealFailureSaysWhy() {
        val d = dictation()
        d.tap()
        services[0].listener!!.error(7)           // no match: nothing was said
        assertEquals(Mic.READY, d.state)
        assertEquals(listOf(ChatDictation.stoppedLine), said)   // it ended by itself while listening
        said.clear()
        d.tap()
        services[1].listener!!.error(2)           // network, nothing heard
        assertEquals(Mic.UNAVAILABLE, d.state)
        assertEquals(listOf(ChatDictation.micLine(Mic.UNAVAILABLE)), said)
    }

    @Test fun aFailureAfterWordsArrivedKeepsThemAndRefusesNothing() {
        val d = dictation()
        d.tap()
        services[0].listener!!.partial("hello")
        services[0].listener!!.error(2)
        assertEquals("hello", box)
        assertEquals(Mic.READY, d.state)
    }

    @Test fun thePhonesOwnBlockIsToldApartFromTheAppsRefusal() {
        val d = dictation()
        d.tap()
        services[0].listener!!.error(9)           // permission held, yet refused
        assertEquals(Mic.RESTRICTED, d.state)
        permission = false
        d.tap()
        services[1].listener!!.error(9)
        assertEquals(Mic.DENIED, d.state)
    }

    @Test fun noSpeechServiceSaysSo() {
        val d = dictation(available = false)
        d.tap()
        assertEquals(Mic.NO_SERVICE, d.state)
        assertEquals(listOf(ChatDictation.micLine(Mic.NO_SERVICE)), said)
    }

    @Test fun aRefusalIsSaidEveryTimeAndGoesOnReturnOnlyOnceAllowed() {
        val d = dictation()
        permission = false
        d.refused(Mic.DENIED_FOR_GOOD)
        d.refused(Mic.DENIED_FOR_GOOD)
        assertEquals(2, said.size)
        d.returned()
        assertEquals(Mic.DENIED_FOR_GOOD, d.state)
        permission = true
        d.returned()
        assertEquals(Mic.READY, d.state)
    }

    @Test fun thePhonesOwnRecognizerMissingTheLanguageTriesTheDefaultServiceOnceAndSaysNothing() {
        val d = dictation(onDeviceFirst = true)
        d.tap()
        assertTrue(services[0].onDevice)
        services[0].listener!!.error(12)          // this language's model is not on the phone
        assertEquals(2, services.size)
        assertFalse(services[1].onDevice)
        assertEquals("cancel", services[0].calls.last())
        assertTrue(d.listening)
        assertEquals(emptyList<String>(), said)
        services[0].listener!!.partial("late")    // the first session is gone
        assertEquals("", box)
        services[1].listener!!.error(12)          // the default service lacks it too: now it is said
        assertEquals(Mic.UNSUPPORTED, d.state)
        assertEquals(2, services.size)
    }

    @Test fun aStopByHandBeforeTheFallbackStartsMeansNoNewListening() {
        val turns = Turns()
        val d = dictation(onDeviceFirst = true, dispatcher = turns)
        d.tap()
        services[0].listener!!.error(12)          // the fallback waits for the next turn
        assertEquals(1, services.size)
        assertEquals(listOf("start"), services[0].calls)   // not let go inside its own callback
        d.tap()                                   // stop by hand in that gap
        assertTrue(d.finishing)
        assertNull(d.endedAt)                     // not ended yet
        clockMs += 5                              // so endedAt tells the turn from the tap
        turns.next()                              // the deferred fallback runs
        assertEquals(1, services.size)            // no new session
        assertEquals(listOf("start", "stop", "cancel"), services[0].calls)   // let go once
        assertFalse(d.listening)
        assertFalse(d.busy)                       // ended now: no dots and no held Send for the rest of the wait
        assertEquals(10_005L, d.endedAt)          // at the turn, not at the tap
        assertEquals(listOf(ChatDictation.stoppedLine), said)   // said once, after the microphone was let go
    }

    @Test fun aMicrophoneLineIsNewerThanTheLastSendUntilTheNextOne() {
        val search = "search"
        fun Dictation.line() = ChatDictation.boxLine(null, null, search, ChatDictation.micLine(state), refusedSinceSend)
        val d = dictation()
        d.sending()
        assertEquals(search, d.line())
        d.refused(Mic.DENIED)                     // tapped after the send: the tap is answered
        assertEquals(ChatDictation.micLine(Mic.DENIED), d.line())
        d.sending()                               // the next send: the old refusal gives way
        assertEquals(search, d.line())
        d.tap()
        services[0].listener!!.error(2)           // a failed listen counts as a refusal does
        assertEquals(ChatDictation.micLine(Mic.UNAVAILABLE), d.line())
    }

    @Test fun theSecondTapOfADoubleTapOnSendDoesNotOpenTheMicrophone() {
        val d = dictation()
        assertTrue(d.takesTap())                  // nothing sent yet
        d.sending()
        assertFalse(d.takesTap())
        clockMs += ChatDictation.sendSettleMs - 1
        assertFalse(d.takesTap())
        clockMs += 1
        assertTrue(d.takesTap())
        d.tap()
        d.sending()
        assertTrue(d.takesTap())                  // while listening a tap is Stop, never refused
    }

    @Test fun aTapMeantAsStopJustAfterItEndedDoesNotStartItAgain() {
        val d = dictation()
        d.tap()
        services[0].listener!!.error(7)           // it ended by itself as the person went to tap Stop
        assertFalse(d.busy)
        assertFalse(d.takesTap())
        clockMs += ChatDictation.sendSettleMs
        assertTrue(d.takesTap())
    }

    @Test fun sendRefusesOnlyTheTapsRightAfterDictationEndedOnItsOwnClock() {
        val d = dictation()
        assertTrue(d.sendTakes())                 // never dictated
        d.tap()
        services[0].listener!!.final("hello")
        assertFalse(d.sendTakes())
        clockMs += ChatDictation.sendSettleMs - 1
        assertFalse(d.sendTakes())
        clockMs += 1
        assertTrue(d.sendTakes())
    }

    @Test fun withNoDefaultServiceToTurnToThePhonesOwnFailureIsSaid() {
        val d = dictation(onDeviceFirst = true, defaultService = false)
        d.tap()
        services[0].listener!!.error(12)          // it has a recognizer, not for this language
        assertEquals(Mic.UNSUPPORTED, d.state)
        assertEquals(listOf(ChatDictation.micLine(Mic.UNSUPPORTED)), said)
        assertFalse(d.busy)
        said.clear()
        d.tap()
        services[1].listener!!.error(8)           // busy: try again in a moment
        assertEquals(Mic.UNAVAILABLE, d.state)
        assertEquals("cancel", services[1].calls.last())
    }

    @Test fun theDefaultServiceNeverListensWithoutAYes() {
        yes = false
        val d = dictation()                       // no on-device recognizer on this phone
        d.tap()
        assertTrue(d.asksDefaultService)
        assertFalse("start" in services[0].calls)
        assertFalse(d.busy)
        d.defaultServiceAnswered()                // Not now
        assertFalse(d.asksDefaultService)
        d.tap()                                   // asked again
        assertTrue(d.asksDefaultService)
        yes = true
        d.defaultServiceAnswered()                // Use it: the answer opens no microphone
        assertFalse(d.busy)
        assertTrue(services.none { "start" in it.calls })
        d.tap()
        assertTrue(d.listening)
        assertEquals(listOf("start"), services.last().calls)
    }

    @Test fun theSwitchMidSentenceStopsAndAsksFirst() {
        yes = false
        box = "Dear Dana,"
        val d = dictation(onDeviceFirst = true)
        d.tap()
        assertTrue(d.listening)                   // on the device: never asked
        assertFalse(d.asksDefaultService)
        services[0].listener!!.error(12)          // it would switch now
        assertTrue(d.asksDefaultService)
        assertFalse(d.busy)
        assertEquals("cancel", services[0].calls.last())
        assertFalse("start" in services[1].calls)
        assertEquals("Dear Dana,", box)
        yes = true
        d.defaultServiceAnswered()
        d.tap()
        services[2].listener!!.error(12)
        assertTrue(d.listening)                   // with the yes it switches as before
        services[3].listener!!.partial("the draft")
        assertEquals("Dear Dana, the draft", box)
    }

    @Test fun onlyTheDefaultServiceIsSaidToSendWordsAway() {
        val d = dictation(onDeviceFirst = true)
        d.tap()
        assertFalse(d.onDefaultService)           // this phone's own recognizer
        services[0].listener!!.error(12)          // falls back
        assertTrue(d.onDefaultService)
        d.tap()                                   // finishing: the service still has the microphone
        assertTrue(d.onDefaultService)
        services[1].listener!!.final("hello")
        assertFalse(d.onDefaultService)
        assertEquals(listOf(ChatDictation.stoppedLine), said)   // the line itself is never spoken
    }

    @Test fun theFallbackStartsOnTheNextTurn() {
        val turns = Turns()
        val d = dictation(onDeviceFirst = true, dispatcher = turns)
        d.tap()
        services[0].listener!!.error(13)
        assertEquals(1, services.size)
        turns.next()
        assertEquals(2, services.size)
        assertEquals("cancel", services[0].calls.last())
        assertTrue(d.listening)
    }

    @Test fun aStrayResultFromTheFailingRecognizerInTheGapDoesNotCancelTheSwitch() {
        val turns = Turns()
        val d = dictation(onDeviceFirst = true, dispatcher = turns)
        d.tap()
        services[0].listener!!.error(13)
        services[0].listener!!.final("stray")    // sent after its own error, before the next turn
        assertEquals("", box)
        assertTrue(d.busy)
        turns.next()
        assertEquals(2, services.size)            // the switch still happens
        assertTrue(d.listening)
    }

    @Test fun anErrorWhileTheLastWordsLandRefusesNothingAndStillLetsGo() {
        val d = dictation()
        d.tap()
        services[0].listener!!.partial("hello")
        d.tap()
        services[0].listener!!.error(2)
        assertEquals(Mic.READY, d.state)
        assertFalse(d.busy)
        assertEquals(listOf(ChatDictation.stoppedLine), said)   // the stop by hand, no refusal
        assertEquals("cancel", services[0].calls.last())
    }

    @Test fun anOldSessionsLateResultNeverWritesIntoANewOne() {
        val d = dictation()
        d.tap()
        services[0].listener!!.partial("first")
        d.reset()
        box = "first."
        d.tap()
        services[0].listener!!.partial("first and more")   // late, from the session that ended
        services[0].listener!!.final("first and more")
        assertEquals("first.", box)
        assertTrue(d.listening)
        services[1].listener!!.partial("second")
        assertEquals("first. second", box)
    }

    @Test fun aFinalResultAfterTheBoxWasTypedInWritesNothing() {
        val d = dictation()
        d.tap()
        services[0].listener!!.partial("hello")
        box = "hello?"
        services[0].listener!!.final("hello there")
        assertEquals("hello?", box)
        assertFalse(d.busy)
        assertEquals(listOf(ChatDictation.stoppedLine), said)   // said, even when the result found it first
    }

    @Test fun leavingLetsGoAtOnceKeepsTheWordsAndForgetsARefusal() {
        val d = dictation()
        d.tap()
        services[0].listener!!.partial("hello")
        d.reset()
        assertEquals("hello", box)
        assertEquals("cancel", services[0].calls.last())
        assertNull(services[0].calls.firstOrNull { it == "stop" })   // not a stop by hand: nothing more is waited for
        d.tap()
        d.tap()                                   // a stop by hand, then leaving while it finishes: nothing said
        said.clear()
        d.reset()
        assertEquals(emptyList<String>(), said)
        d.refused(Mic.UNSUPPORTED)
        d.reset()
        assertEquals(Mic.READY, d.state)
    }
}

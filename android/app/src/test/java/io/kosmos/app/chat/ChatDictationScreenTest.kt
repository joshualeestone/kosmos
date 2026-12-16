package io.kosmos.app.chat

import android.Manifest
import android.app.Application
import android.content.ComponentName
import android.content.IntentFilter
import android.os.Bundle
import android.os.SystemClock
import android.speech.RecognitionService
import android.speech.SpeechRecognizer
import androidx.activity.compose.LocalActivityResultRegistryOwner
import androidx.activity.result.ActivityResultRegistry
import androidx.activity.result.ActivityResultRegistryOwner
import androidx.activity.result.contract.ActivityResultContract
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import androidx.core.app.ActivityOptionsCompat
import androidx.test.core.app.ApplicationProvider
import io.kosmos.app.board.Chat
import io.kosmos.app.board.ChatDictation
import io.kosmos.app.board.ChatDictation.Mic
import io.kosmos.app.board.ChatPoller
import io.kosmos.app.board.ChatSearch
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.shadows.ShadowSpeechRecognizer
import org.robolectric.shadows.ShadowSystemClock
import java.time.Duration

/**
 * kosmos#8046 item 8, dictation: how ChatScreen is wired to it, on the real screen. ChatDictationFlowTest covers the
 * Dictation class and ChatDictationTest its decisions; neither sees the screen use them.
 */
@RunWith(RobolectricTestRunner::class)
class ChatDictationScreenTest {

    @get:Rule val rule = createComposeRule()

    private val now = 1_765_000_000_000L
    private var draft by mutableStateOf("")
    private val sent = mutableListOf<String>()
    private val noService = ChatDictation.micLine(Mic.NO_SERVICE)!!

    private var chat by mutableStateOf("a")
    /** Permission requests the screen made, by request code; the test answers them. */
    private val asked = mutableListOf<Int>()
    private val registry = object : ActivityResultRegistry() {
        override fun <I, O> onLaunch(requestCode: Int, contract: ActivityResultContract<I, O>, input: I, options: ActivityOptionsCompat?) {
            asked += requestCode
        }
    }

    private fun show() = rule.setContent {
        CompositionLocalProvider(LocalActivityResultRegistryOwner provides object : ActivityResultRegistryOwner {
            override val activityResultRegistry = registry }) { Screen() }
    }

    @androidx.compose.runtime.Composable
    private fun Screen() {
        ChatScreen(chatKey = chat, name = "Dana", draft = draft, onDraft = { draft = it }, currentDraft = { draft },
            state = ChatPoller.State(thread = Chat.Thread(Chat.parseRows(listOf(
                mapOf("at" to "2026-12-05T10:40:00Z", "from" to "dana", "text" to "hello"))), 0)),
            onSend = { text, _ -> sent += text; true }, onRetryPending = {}, onRetryRow = {}, onDelete = {}, onOpenBoard = {},
            onBack = {}, now = now, clock = { now }, session = "dana")
    }

    private fun tap(label: String) { rule.onNode(hasContentDescription(label), useUnmergedTree = true).performClick(); rule.waitForIdle() }
    private fun count(text: String) = rule.onAllNodes(hasText(text), useUnmergedTree = true).fetchSemanticsNodes().size
    private fun buttons(label: String) = rule.onAllNodes(hasContentDescription(label), useUnmergedTree = true).fetchSemanticsNodes().size
    private fun type(words: String) { rule.runOnIdle { draft = words }; rule.waitForIdle() }
    private fun settle() = ShadowSystemClock.advanceBy(Duration.ofMillis(ChatDictation.sendSettleMs + 100))

    private val app get() = ApplicationProvider.getApplicationContext<Application>()
    private fun speechServiceOnThePhone() {
        val service = ComponentName(app, "SpeechForTest")
        shadowOf(app.packageManager).addServiceIfNotPresent(service)
        shadowOf(app.packageManager).addIntentFilterForService(service, IntentFilter(RecognitionService.SERVICE_INTERFACE))
    }
    private fun refuse(request: Int) { rule.runOnIdle { registry.dispatchResult(request, false) }; rule.waitForIdle() }

    @Test fun theMicrophonesLineAndTheSearchsTakeTurnsByWhatCameLast() {
        show()
        tap(ChatSearch.searchAction)
        rule.onNode(hasSetTextAction() and hasContentDescription(ChatSearch.fieldLabel), useUnmergedTree = true).performTextInput("hello")
        type("first")
        val before = SystemClock.elapsedRealtime()
        tap("Send")
        assertEquals(listOf("first"), sent)
        assertEquals(1, count(ChatSearch.sentWhileSearching))

        tap(ChatDictation.micLabel(false))        // the second tap of a double tap on Send
        assertTrue("the clock moved on by itself, so this was no double tap", SystemClock.elapsedRealtime() - before < ChatDictation.sendSettleMs)
        assertEquals("a double tap on Send reached the microphone", 0, count(noService))

        settle(); tap(ChatDictation.micLabel(false))   // a tap of its own, on a phone with no speech service
        assertEquals("the tap's answer is drawn", 1, count(noService))
        assertEquals(0, count(ChatSearch.sentWhileSearching))

        type("second"); tap("Send")
        assertEquals(listOf("first", "second"), sent)
        assertEquals("the new send's line is drawn", 1, count(ChatSearch.sentWhileSearching))
        assertEquals(0, count(noService))
    }

    @Test fun aSecondTapBeforeThePermissionIsAnsweredAsksNothingMore() {
        speechServiceOnThePhone()
        show()
        tap(ChatDictation.micLabel(false)); tap(ChatDictation.micLabel(false))
        assertEquals(1, asked.size)
        refuse(asked[0])
        assertEquals(1, count(ChatDictation.micLine(Mic.DENIED_FOR_GOOD)!!))   // no dialog to come, as Robolectric answers
        tap(ChatDictation.micLabel(false))        // answered: the next tap asks again
        assertEquals(2, asked.size)
    }

    @Test fun anAnswerAfterTheChatChangedSaysNothingToTheNewOne() {
        speechServiceOnThePhone()
        show()
        tap(ChatDictation.micLabel(false))
        rule.runOnIdle { chat = "b" }; rule.waitForIdle()
        refuse(asked.single())
        assertEquals(0, count(ChatDictation.micLine(Mic.DENIED_FOR_GOOD)!!))
        tap(ChatDictation.micLabel(false))        // the new chat asks for itself
        assertEquals(2, asked.size)
        refuse(asked[1])
        assertEquals(1, count(ChatDictation.micLine(Mic.DENIED_FOR_GOOD)!!))
    }

    @Test fun typingUnderDictationStopsItAndSendWaitsAMoment() {
        shadowOf(app).grantPermissions(Manifest.permission.RECORD_AUDIO)
        speechServiceOnThePhone()
        show()
        tap(ChatDictation.micLabel(false))
        shadowOf(app.mainLooper).idle()
        rule.runOnIdle {
            shadowOf(ShadowSpeechRecognizer.getLatestSpeechRecognizer()).triggerOnPartialResults(Bundle().apply {
                putStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION, arrayListOf("hello there")) })
        }
        rule.waitForIdle()
        assertEquals("hello there", draft)
        assertEquals("no arrow while dictating", 0, buttons("Send"))

        type("hello there, Dana")                 // the person types: dictation stops by itself
        assertEquals(1, buttons("Send"))
        tap("Send")                               // where Stop was a moment ago
        assertEquals(emptyList<String>(), sent)
        settle(); tap("Send")
        assertEquals(listOf("hello there, Dana"), sent)
    }
}

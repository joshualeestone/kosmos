package io.kosmos.app

import android.content.Context
import android.view.HapticFeedbackConstants
import android.view.View
import androidx.test.core.app.ApplicationProvider
import io.kosmos.app.board.BoardReply
import io.kosmos.app.board.Chat
import io.kosmos.app.board.ChatPoller
import io.kosmos.app.chat.ChatHaptics
import io.kosmos.app.chat.ChatHaptics.Feel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.yield
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/** kosmos#8046 audit item 10: the chat's haptics (ChatHaptics), ported from the iPhone's Haptics.swift (kosmos#8246). */
@RunWith(RobolectricTestRunner::class)
class ChatHapticsTest {

    /** A view that records each haptic asked of it, and the flags: none may ask to ignore the phone's setting. */
    private class Taps : View(ApplicationProvider.getApplicationContext<Context>()) {
        val asked = mutableListOf<Int>()
        val flags = mutableListOf<Int>()
        override fun performHapticFeedback(feedbackConstant: Int): Boolean { asked.add(feedbackConstant); flags.add(0); return true }
        override fun performHapticFeedback(feedbackConstant: Int, flags: Int): Boolean {
            asked.add(feedbackConstant); this.flags.add(flags); return true
        }
    }

    private val failedC = ChatHaptics.constant(Feel.FAILED)
    private val decidedC = ChatHaptics.constant(Feel.DECIDED)
    private val sentC = ChatHaptics.constant(Feel.SENT)

    @Test fun eachFeelIsTheNearestPhoneConstantForItsAndroid() {
        assertEquals(HapticFeedbackConstants.CONTEXT_CLICK, ChatHaptics.constant(Feel.SENT, 24))
        assertEquals(HapticFeedbackConstants.CONTEXT_CLICK, ChatHaptics.constant(Feel.SENT, 36))
        assertEquals(HapticFeedbackConstants.VIRTUAL_KEY, ChatHaptics.constant(Feel.DECIDED, 29))
        assertEquals(HapticFeedbackConstants.CONFIRM, ChatHaptics.constant(Feel.DECIDED, 30))
        assertEquals(HapticFeedbackConstants.LONG_PRESS, ChatHaptics.constant(Feel.FAILED, 29))
        assertEquals(HapticFeedbackConstants.REJECT, ChatHaptics.constant(Feel.FAILED, 30))
        assertEquals("three feels, three taps", 3, Feel.values().map { ChatHaptics.constant(it, 36) }.toSet().size)
    }

    @Test fun noTapAsksToIgnoreThePhonesTouchFeedbackSetting() {
        val v = Taps()
        ChatHaptics.sent(v); ChatHaptics.decided(v); ChatHaptics.failed(v)
        assertEquals(listOf(sentC, decidedC, failedC), v.asked)
        assertTrue(v.flags.all { it and HapticFeedbackConstants.FLAG_IGNORE_GLOBAL_SETTING == 0 })
    }

    @Test fun aSendTapsAsItGoesAndBuzzesOnlyWhenTheAppKeptItBack() = runBlocking {
        val v = Taps()
        assertTrue(ChatHaptics.sending(v) { true })
        assertEquals(listOf(sentC), v.asked)
        v.asked.clear()
        assertFalse(ChatHaptics.sending(v) { false })
        assertEquals(listOf(sentC, failedC), v.asked)
    }

    @Test fun aPressBuzzesFirmOnlyWhenADecisionWentAndErrsOnAnyRefusal() {
        fun taps(r: Chat.PressResult?, decides: Boolean) = Taps().also { ChatHaptics.pressed(it, r, decides) }.asked
        assertEquals(listOf(decidedC), taps(Chat.PressResult.Sent, true))
        assertEquals("a plain question's answer", emptyList<Int>(), taps(Chat.PressResult.Sent, false))
        assertEquals("not sure is silent", emptyList<Int>(), taps(Chat.PressResult.NotSure("x"), true))
        assertEquals("nothing went (armed, or guarded)", emptyList<Int>(), taps(null, true))
        assertEquals(listOf(failedC), taps(Chat.PressResult.Refused("no"), true))
        assertEquals(listOf(failedC), taps(Chat.PressResult.Refused("no"), false))
    }

    // MARK: which press is a decision

    private fun row(id: String, perm: Chat.Permission? = null, deny: Chat.DenyOnly? = null) = Chat.Row(id, "2026-12-05T10:00:0${id}Z", null,
        "May I?", Chat.Who.AGENT, wayThrough = if (perm != null || deny != null) Chat.WayThrough.PERMISSION else Chat.WayThrough.QUESTION,
        permission = perm, denyOnly = deny)
    private val o1 = Chat.ChoiceOption(1, "Yes", false)
    private val o2 = Chat.ChoiceOption(2, "Yes, and don't ask again", true)
    private val o3 = Chat.ChoiceOption(3, "No", false)
    private val choices = Chat.Choices(listOf(o1, o2, o3), "May I?", "k")
    private val perm = Chat.Permission("edit", "Edit file", "notes.md", null, null, allow = 1, deny = 3)

    @Test fun anAllowOrDenyOnACardDecidesItsMoreOptionsDoNot() {
        val t = Chat.Thread(listOf(row("1", perm)), 0, choices)
        assertTrue(ChatHaptics.decides(o1, choices, t))
        assertTrue(ChatHaptics.decides(o3, choices, t))
        assertFalse("a card's more option", ChatHaptics.decides(o2, choices, t))
    }

    @Test fun aPlainQuestionNeverDecidesAndTheDenyOnlyNoAlwaysDoes() {
        assertFalse(ChatHaptics.decides(o1, choices, Chat.Thread(listOf(row("1")), 0, choices)))
        assertFalse("no thread read", ChatHaptics.decides(o1, choices, null))
        // Allow and Deny not both among the options: the card is not drawn, a question is.
        val noDeny = Chat.Choices(listOf(o1, o2), "May I?", "k")
        assertFalse(ChatHaptics.decides(o1, noDeny, Chat.Thread(listOf(row("1", perm)), 0, noDeny)))
        val d = Chat.Choices(listOf(o3), "May I?", "deny", denyOnly = true)
        assertTrue(ChatHaptics.decides(o3, d, Chat.Thread(listOf(row("1", deny = Chat.DenyOnly(3, "No", "May I?"))), 0)))
    }

    @Test fun theCardReadIsTheLiveAsksNotAnEarlierRows() {
        // An earlier card answered (reported), the live one a plain question: not a decision.
        val earlier = row("1", perm).copy(reported = true)
        assertFalse(ChatHaptics.decides(o1, choices, Chat.Thread(listOf(earlier, row("2")), 0, choices)))
    }

    // MARK: the failed watch

    private fun pending(id: String, s: Chat.PendingState) = Chat.Pending(id, "hi", 0L, s)

    @Test fun failedIsRefusedOrNoAnswerOrKeptAsFailedToDeliver() {
        val list = listOf(
            pending("a", Chat.PendingState.Failed("no")), pending("b", Chat.PendingState.Failed(null)),
            pending("c", Chat.PendingState.KeptUndelivered("A", Chat.failedWords)),
            pending("d", Chat.PendingState.KeptUndelivered("B", "Not sent")),
            pending("e", Chat.PendingState.KeptUndelivered("C", "Waiting to send")),
            pending("f", Chat.PendingState.KeptUndelivered("D", "Not confirmed")),
            pending("g", Chat.PendingState.Unconfirmed), pending("h", Chat.PendingState.Sending), pending("i", Chat.PendingState.Taken),
        )
        assertEquals(setOf("a", "b", "c"), ChatHaptics.failedIds(list))
    }

    @Test fun aNewFailureIsOneNotSeenAndARetryFailingAgainIsNew() {
        assertTrue(ChatHaptics.newFailure(emptySet(), setOf("a")))
        assertFalse(ChatHaptics.newFailure(setOf("a"), setOf("a")))
        assertFalse("one gone is not a failure", ChatHaptics.newFailure(setOf("a", "b"), setOf("a")))
        assertTrue(ChatHaptics.newFailure(setOf("a"), setOf("b")))
    }

    @Test fun theWatchBuzzesOncePerFailureInFrontAndNeverForOldOnes() = runBlocking {
        val v = Taps()
        var front = true
        val flow = MutableStateFlow(listOf(pending("old", Chat.PendingState.Failed(null))))
        val watch = launch { ChatHaptics.watchFailures(v, flow) { front } }
        yield()
        assertEquals("seeded: an old failure at open is silent", emptyList<Int>(), v.asked)
        flow.value = flow.value + pending("p", Chat.PendingState.Sending); yield()
        flow.value = listOf(flow.value[0], pending("p", Chat.PendingState.Failed("no"))); yield()
        assertEquals(listOf(failedC), v.asked)
        // Try again: sending, then failed again, buzzes again.
        flow.value = listOf(flow.value[0], pending("p", Chat.PendingState.Sending)); yield()
        flow.value = listOf(flow.value[0], pending("p", Chat.PendingState.Failed(null))); yield()
        assertEquals(listOf(failedC, failedC), v.asked)
        // In the background: taken in silently, and not buzzed later on coming back.
        front = false
        flow.value = flow.value + pending("q", Chat.PendingState.Failed(null)); yield()
        front = true
        flow.value = flow.value + pending("r", Chat.PendingState.Unconfirmed); yield()
        assertEquals(listOf(failedC, failedC), v.asked)
        watch.cancel()
    }

    // MARK: ChatPoller.retryRow's answer, which the host buzzes on

    private val mac = "https://studio.kosmosplus.com/"
    private val failedRow = BoardReply(200, mapOf("messages" to listOf(mapOf("at" to "A", "text" to "hi",
        "delivery" to mapOf("state" to "could_not", "retryable" to true)))), contentType = "application/json")

    @Test fun aTryAgainRefusedSaysTrueAndOneNotOfferedOrPlacedSaysFalse() = runBlocking {
        var cookie: String? = "tok"
        val replies = ArrayDeque(listOf(failedRow, BoardReply(400, mapOf("error" to "not now"), contentType = "application/json"), failedRow,
            BoardReply(200, mapOf("delivery" to mapOf("state" to "placed")), contentType = "application/json"), failedRow))
        val p = ChatPoller(mac, "dana", { replies.removeFirst() }, { cookie })
        p.readOnce()
        assertTrue("the Mac's no", p.retryRow(p.state.value.thread!!.rows.single()))
        assertFalse("sent", p.retryRow(p.state.value.thread!!.rows.single()))
        cookie = null
        assertTrue("no session to send it with", p.retryRow(p.state.value.thread!!.rows.single()))
        val placed = Chat.Row("x", "B", null, "hi", Chat.Who.PERSON)
        assertFalse("not offered", p.retryRow(placed))
    }

    @Test fun aTryAgainWithNoAnswerIsRefusedAndOneOnAnEndedSessionIsNot() = runBlocking {
        val replies = ArrayDeque(listOf(failedRow, BoardReply(0, null), failedRow, BoardReply(401, null)))
        val p = ChatPoller(mac, "dana", { replies.removeFirst() }, { "tok" })
        p.readOnce()
        assertTrue("no answer (the iPhone's out.refused)", p.retryRow(p.state.value.thread!!.rows.single()))
        assertFalse("an ended session hands back to sign in, silently", p.retryRow(p.state.value.thread!!.rows.single()))
        assertTrue(p.state.value.signedOut)
    }

    // MARK: the host's wiring, ChatHaptics.press and retryRow, against a real ChatPoller

    private val jsonT = "application/json"
    private val placedR = BoardReply(200, mapOf("delivery" to mapOf("state" to "placed")), contentType = jsonT)
    private fun askingBody(permission: Boolean) = BoardReply(200, mapOf(
        "messages" to listOf(buildMap<String, Any> {
            put("kind", "question"); put("text", "May I?"); put("at", "2026-12-05T10:00:00Z")
            if (permission) put("permission", mapOf("kind" to "edit", "target" to "notes.md", "says" to "Edit file", "allow" to 1, "deny" to 3,
                "request" to "0123456789abcdef".repeat(4)))
        }),
        "olderCount" to 0, "options" to listOf(mapOf("n" to 1, "label" to "Yes"), mapOf("n" to 2, "label" to "Yes, and don't ask again"),
            mapOf("n" to 3, "label" to "No")),
        "asking" to true, "asked" to "May I?", "question" to mapOf("text" to "May I?")), contentType = jsonT)

    /** A poller showing the question, then answering the press with [pressReply] and the read after it with the question. */
    private fun pressed(permission: Boolean, n: Int, pressReply: BoardReply): List<Int> = runBlocking {
        val replies = ArrayDeque(listOf(askingBody(permission), pressReply, askingBody(permission)))
        val p = ChatPoller(mac, "dana", { replies.removeFirst() }, { "tok" })
        p.readOnce()
        val c = p.state.value.thread!!.choices!!
        val v = Taps()
        ChatHaptics.press(v, p, c.options.first { it.n == n }, c, null)
        v.asked
    }

    @Test fun theHostsPressTapsFirmOnACardsAllowAndDenyOnly() {
        assertEquals("Allow", listOf(decidedC), pressed(true, 1, placedR))
        assertEquals("Deny", listOf(decidedC), pressed(true, 3, placedR))
        assertEquals("a card's more option goes, without the firm tap", emptyList<Int>(), pressed(true, 2, placedR))
        assertEquals("a plain question's answer", emptyList<Int>(), pressed(false, 1, placedR))
        assertEquals("refused", listOf(failedC), pressed(true, 1, BoardReply(400, mapOf("error" to "not now"), contentType = jsonT)))
        assertEquals("not sure", emptyList<Int>(), pressed(true, 1, BoardReply(0, null)))
    }

    @Test fun theHostsRowTryAgainBuzzesOnlyWhenRefused() = runBlocking {
        val replies = ArrayDeque(listOf(failedRow, BoardReply(400, mapOf("error" to "not now"), contentType = jsonT), failedRow,
            BoardReply(200, mapOf("delivery" to mapOf("state" to "placed")), contentType = jsonT), failedRow))
        val p = ChatPoller(mac, "dana", { replies.removeFirst() }, { "tok" })
        p.readOnce()
        val v = Taps()
        ChatHaptics.retryRow(v, p, p.state.value.thread!!.rows.single())
        assertEquals(listOf(failedC), v.asked)
        ChatHaptics.retryRow(v, p, p.state.value.thread!!.rows.single())
        assertEquals("sent: silent", listOf(failedC), v.asked)
    }

    // MARK: ChatPoller.press hands its result over before the read after it

    @Test fun aPressResultComesBeforeTheReadAfterIt() = runBlocking {
        val asking = BoardReply(200, mapOf("messages" to listOf(mapOf("kind" to "question", "text" to "Which one?", "at" to "2026-12-05T10:00:00Z")),
            "olderCount" to 0, "options" to listOf(mapOf("n" to 1, "label" to "Yes"), mapOf("n" to 2, "label" to "No")),
            "asking" to true, "asked" to "Which one?", "question" to mapOf("text" to "Which one?")), contentType = "application/json")
        val placedReply = BoardReply(200, mapOf("delivery" to mapOf("state" to "placed")), contentType = "application/json")
        var calls = 0
        val replies = ArrayDeque(listOf(asking, placedReply, asking))
        val p = ChatPoller(mac, "dana", { calls++; replies.removeFirst() }, { "tok" })
        p.readOnce()
        val c = p.state.value.thread!!.choices!!
        var seenAt = -1
        var got: Chat.PressResult? = null
        assertEquals(Chat.PressResult.Sent, p.press(c.options[0], c) { got = it; seenAt = calls })
        assertEquals(Chat.PressResult.Sent, got)
        assertEquals("handed over after the press, before the read", 2, seenAt)
        assertEquals("the read still follows", 3, calls)
    }
}

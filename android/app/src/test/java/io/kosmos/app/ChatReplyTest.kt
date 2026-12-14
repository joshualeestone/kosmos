package io.kosmos.app

import io.kosmos.app.board.BoardReply
import io.kosmos.app.board.BoardRequest
import io.kosmos.app.board.Chat
import io.kosmos.app.board.ChatPoller
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * kosmos#8046 slice C2 part 2: replying to one of the agent's messages, ported from the iPhone's LogicTests (section
 * "native chat: replying and reacting", and the client's reply_to checks): who may be answered, the request's reply_to,
 * the phone-sent reply's line, and Send as a new message for the Mac's two refusals.
 */
class ChatReplyTest {

    private val mac = "https://studio.kosmosplus.com/"
    private val json = "application/json"

    private fun parse(vararg rows: Map<String, Any?>) = Chat.parseRows(rows.toList())

    /** The iPhone's four base rows: Dana's message, the person's reply right under it, and two more replies. */
    private val rows = parse(
        mapOf("at" to "2026-10-24T10:00:00.000Z", "text" to "Here are pages 1 to 8.", "from" to "dana"),
        mapOf("at" to "2026-10-24T10:01:00.000Z", "text" to "Thanks, the captions next?", "from" to null,
            "replyTo" to "2026-10-24T10:00:00.000Z", "delivery" to mapOf("state" to "placed")),
        mapOf("at" to "2026-10-24T10:02:00.000Z", "text" to "On it", "from" to "dana", "replyTo" to "2026-10-20T09:00:00.000Z"),
        mapOf("at" to "2026-10-24T10:03:00.000Z", "text" to "ok", "from" to null, "replyTo" to "2026-10-24T10:00:30.000Z"),
    )

    @Test fun replyOnlyOnThisAgentsOwnMessages() {
        val r = parse(
            mapOf("at" to "T1", "text" to "hi", "from" to "dana"),
            mapOf("at" to "T2", "text" to "from elsewhere", "from" to "cleo"),
            mapOf("at" to "T3", "text" to "Tue or Wed?", "from" to "dana", "kind" to "question"),
            mapOf("at" to "T4", "text" to "me", "from" to null),
        )
        assertEquals(4, r.size)
        assertTrue(r[0].answerable("dana"))
        assertFalse("another sender's", r[1].answerable("dana"))
        assertFalse("a question", r[2].answerable("dana"))
        assertFalse("the person's", r[3].answerable("dana"))
        assertFalse("not this chat's agent", r[0].answerable("cleo"))
        assertFalse("no time from the Mac: nothing to name it by", r[0].copy(atRaw = null).answerable("dana"))
        assertFalse("a permission prompt", r[0].copy(wayThrough = Chat.WayThrough.PERMISSION).answerable("dana"))
    }

    @Test fun theReplyIsForgottenOnceItsMessageIsNotShown() {
        val t = Chat.Thread(rows, 0)
        val at = "2026-10-24T10:00:00.000Z"
        assertEquals("shown: the strip names it", "Here are pages 1 to 8.", Chat.replyTarget(Chat.Earlier(), t, at, "dana")?.text)
        assertNull("nothing chosen", Chat.replyTarget(Chat.Earlier(), t, null, "dana"))
        val moved = Chat.Thread(rows.drop(1), 0)
        assertNull("the window moved past it: gone, and the screen forgets the Reply", Chat.replyTarget(Chat.Earlier(), moved, at, "dana"))
        val page = Chat.Earlier(open = true, rows = rows.take(1))
        assertEquals("on an open earlier page: still shown", "Here are pages 1 to 8.", Chat.replyTarget(page, moved, at, "dana")?.text)
        assertNull("that page closed: gone", Chat.replyTarget(page.copy(open = false), moved, at, "dana"))
        assertNull("another agent's chat", Chat.replyTarget(Chat.Earlier(), t, at, "cleo"))
    }

    @Test fun aReplySendsReplyToAndAPlainMessageNone() {
        val reply = Chat.sendRequest(mac, "dana", "tok", "yes", replyTo = "2026-10-24T10:00:00.000Z")!!
        assertEquals("a reply sends reply_to, the message's `at` (the board's form)", "2026-10-24T10:00:00.000Z", reply.body?.get("reply_to"))
        assertEquals("yes", reply.body?.get("text"))
        assertFalse("no reply: no reply_to key", Chat.sendRequest(mac, "dana", "tok", "yes", replyTo = "")!!.body!!.containsKey("reply_to"))
        assertFalse(Chat.sendRequest(mac, "dana", "tok", "yes")!!.body!!.containsKey("reply_to"))
    }

    @Test fun sendAsANewMessageOnlyForTheMacsTwoRefusals() {
        assertTrue(Chat.replyRefusedForGood("That message is no longer in this conversation. Press × to send this as a new message."))
        assertTrue(Chat.replyRefusedForGood("This conversation is not kept on this computer, so there is no message to reply to. Send it as a new message."))
        assertFalse(Chat.replyRefusedForGood("Dana is at its trust prompt"))
        assertFalse(Chat.replyRefusedForGood(null))
        assertEquals("the board's Press x is dropped where the bubble has its own button", "That message is no longer in this conversation.",
            Chat.withoutStripInstruction("That message is no longer in this conversation. Press × to send this as a new message."))
        assertEquals("anything else is left alone", "Dana is busy", Chat.withoutStripInstruction("Dana is busy"))
    }

    @Test fun thePhoneSentRepliesLineIsLeftOutWhereTheKeptRowsWouldBe() {
        val last = rows.last().atRaw
        val reply = Chat.Pending("pr", "yes", 0, replyTo = last)
        val other = Chat.Pending("po", "and", 0, replyTo = "2026-10-24T10:00:00.000Z")
        assertEquals("right under its original (the newest shown row): left out", setOf("pr"), Chat.pendingRepliesUnderOriginal(listOf(reply), rows))
        assertTrue("one answering something further up is not", Chat.pendingRepliesUnderOriginal(listOf(other), rows).isEmpty())
        val second = Chat.Pending("ps", "also", 0, replyTo = last)
        assertEquals("two pending replies to the newest message: both left out (the chain)", setOf("pr", "ps"),
            Chat.pendingRepliesUnderOriginal(listOf(reply, second), rows))
        val ended = rows.take(2)
        val tail = Chat.Pending("pt", "one more", 0, replyTo = "2026-10-24T10:00:00.000Z")
        assertTrue(ended[1].id in Chat.repliesUnderOriginal(ended))
        assertEquals("under a left-out reply to the same message: left out too", setOf("pt"), Chat.pendingRepliesUnderOriginal(listOf(tail), ended))
        // Control for the chain: a plain send between them breaks it, as a kept message would.
        val plain = Chat.Pending("pp", "unrelated", 0)
        assertEquals(setOf("pr"), Chat.pendingRepliesUnderOriginal(listOf(reply, plain, second), rows))
        assertTrue("no rows: nothing to sit under", Chat.pendingRepliesUnderOriginal(listOf(reply), emptyList()).isEmpty())
    }

    @Test fun theStripNamesTheAgentAndTheGist() {
        assertEquals("Replying to Dana: Here are pages 1 to 8.", Chat.replyingLine(rows[0], "Dana", "dana"))
        val signed = parse(mapOf("at" to "T1", "text" to "Dana: the drafts are in\nsecond line", "from" to "dana"))[0]
        assertEquals("the agent's own leading name dropped, first line only", "Replying to Dana: the drafts are in",
            Chat.replyingLine(signed, "Dana", "dana"))
    }

    // MARK: the poller's reply_to (BoardClient.post, retry, retryWithoutReply)

    private class Stop : CancellationException("script ran out")

    private class Mac(vararg script: BoardReply) {
        val asked = mutableListOf<BoardRequest>()
        val left = ArrayDeque(script.toList())
        val net: suspend (BoardRequest) -> BoardReply = { r -> left.removeFirstOrNull()?.also { asked.add(r) } ?: throw Stop() }
        fun posted() = asked.filter { it.method == "POST" }.map { (it.body?.get("reply_to") as? String).orEmpty() }
    }

    private fun poller(m: Mac) =
        ChatPoller(mac, "dana", m.net, { "tok" }, now = { io.kosmos.app.board.Agents.isoDate("2026-12-05T10:00:00Z")!! }, sleep = {})

    private val gone = BoardReply(409, mapOf("error" to "That message is no longer in this conversation. Press × to send this as a new message."), contentType = json)
    private val taken = BoardReply(200, mapOf("delivery" to mapOf("state" to "placed"), "recorded" to false), contentType = json)

    @Test fun aReplyPostsItsReplyToAndTheBubbleKeepsIt() = runBlocking {
        val m = Mac(BoardReply(409, mapOf("error" to "busy"), contentType = json), taken)
        val p = poller(m)
        assertTrue(p.send("yes", replyTo = "2026-10-24T10:00:00.000Z"))
        assertEquals(listOf("2026-10-24T10:00:00.000Z"), m.posted())
        assertEquals("2026-10-24T10:00:00.000Z", p.state.value.pending.single().replyTo)
        p.retryPending(p.state.value.pending.single().id)
        assertEquals("a retry sends the same reply_to", listOf("2026-10-24T10:00:00.000Z", "2026-10-24T10:00:00.000Z"), m.posted())
        assertEquals("2026-10-24T10:00:00.000Z", p.state.value.pending.single().replyTo)
    }

    @Test fun sendAsANewMessageDropsTheReplyOnlyAsItGoes() = runBlocking {
        val m = Mac(gone, taken)
        val p = poller(m)
        p.send("about that", replyTo = "2026-10-20T09:00:00.000Z")
        val stale = p.state.value.pending.single()
        assertTrue("premise: the stale reply failed for good and keeps its reply_to",
            stale.failed && Chat.replyRefusedForGood((stale.state as Chat.PendingState.Failed).reason) && stale.replyTo != null)
        p.retryPending(stale.id, dropReply = true)
        assertEquals("Send as a new message: the same words, with no reply_to", listOf("2026-10-20T09:00:00.000Z", ""), m.posted())
        assertEquals("about that", m.asked.last().body?.get("text"))
        assertNull(p.state.value.pending.single().replyTo)
        assertEquals(Chat.PendingState.Taken, p.state.value.pending.single().state)
    }

    @Test fun aSendAsNewThatSendsNothingKeepsTheReply() = runBlocking {
        // No answer to the first send: the retry reads first, and that read finds the session ended, so nothing is sent
        // and the bubble stays: the reply is not dropped from a message that never went again.
        val m = Mac(BoardReply(0, null), BoardReply(401, null))
        val p = poller(m)
        p.send("about that", replyTo = "2026-10-20T09:00:00.000Z")
        p.retryPending(p.state.value.pending.single().id, dropReply = true)
        assertTrue("premise: the read ended the session", p.state.value.signedOut)
        assertEquals("one post, the first", listOf("2026-10-20T09:00:00.000Z"), m.posted())
        assertEquals("the reply kept", "2026-10-20T09:00:00.000Z", p.state.value.pending.single().replyTo)
    }

    // MARK: the strip around a send (Chat.sendAnswering, ChatView.send)

    private class Box(var draft: String = "", var replying: String? = null)

    private fun sendFrom(box: Box, ok: Boolean, chooseMeanwhile: String? = null, typeMeanwhile: String? = null): List<Pair<String, String?>> {
        val sent = mutableListOf<Pair<String, String?>>()
        runBlocking {
            Chat.submit({ box.draft }, { box.draft = it }, { false }) { text ->
                Chat.sendAnswering(text, box.replying, { box.draft }, { box.replying }, { box.replying = it }) { t, to ->
                    sent += t to to
                    chooseMeanwhile?.let { box.replying = it }
                    typeMeanwhile?.let { box.draft = it }
                    ok
                }
            }
        }
        return sent
    }

    @Test fun theStripGoesWithTheMessage() {
        val box = Box("yes", "A")
        assertEquals(listOf("yes" to "A"), sendFrom(box, ok = true))
        assertNull(box.replying)
        assertEquals("", box.draft)
    }

    @Test fun aSendThatDoesNotGoPutsTheWordsAndTheStripBack() {
        val box = Box("yes", "A")
        sendFrom(box, ok = false)
        assertEquals("yes", box.draft)
        assertEquals("A", box.replying)
    }

    @Test fun anotherReplyChosenMeanwhileIsKept() {
        val box = Box("yes", "A")
        sendFrom(box, ok = false, chooseMeanwhile = "B")
        assertEquals("B", box.replying)
    }

    @Test fun wordsTypedMeanwhileKeepTheBoxAndNoStripComesBack() {
        // As the iPhone: the words come back only into an empty box, and the strip only with them.
        val box = Box("yes", "A")
        sendFrom(box, ok = false, typeMeanwhile = "new words")
        assertEquals("new words", box.draft)
        assertNull(box.replying)
    }

    @Test fun aPlainSendIsUnchanged() {
        val box = Box("hi")
        assertEquals(listOf("hi" to null), sendFrom(box, ok = true))
        assertNull(box.replying)
    }

    @Test fun aPlainSendHasNoReply() = runBlocking {
        val m = Mac(taken)
        val p = poller(m)
        p.send("hi")
        assertEquals(listOf(""), m.posted())
        assertNull(p.state.value.pending.single().replyTo)
    }
}

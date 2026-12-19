package io.kosmos.app

import io.kosmos.app.board.Agents
import io.kosmos.app.board.BoardReply
import io.kosmos.app.board.BoardRequest
import io.kosmos.app.board.Chat
import io.kosmos.app.board.ChatPoller
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlinx.coroutines.yield
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** kosmos#10857 (the wake hello is Kosmos's line) and kosmos#10699 (an agent's offered answers), the rules and the sends. */
class ChatOfferedTest {

    private fun row(text: String, at: Int, from: String? = null, vararg more: Pair<String, Any?>): Map<String, Any?> =
        mapOf("at" to "2026-12-05T10:00:0$at.000Z", "text" to text, "from" to from, "delivery" to mapOf("state" to "placed")) + more
    private fun ask(at: Int, vararg options: String) = row("Shall I?", at, "dana", "options" to options.toList())
    private fun thread(vararg rows: Map<String, Any?>) = Chat.Thread(Chat.parseRows(rows.toList()), olderCount = 0)
    private fun offered(vararg rows: Map<String, Any?>, pending: List<Chat.Pending> = emptyList()) = Chat.offered(thread(*rows), pending, false)

    // MARK: the wake hello

    private fun wake(text: String = "hello", from: String? = null, vararg more: Pair<String, Any?>) =
        Chat.parseRows(listOf(row(text, 0, from, "automatic" to true, *more))).single()

    @Test fun theWakeHelloIsKosmossAndSaysHowFarItGot() {
        fun line(vararg d: Pair<String, Any?>) = wake(more = arrayOf("delivery" to mapOf(*d))).let { assertEquals(Chat.Who.KOSMOS, it.who); assertNull(it.notSent); Chat.wakeLine(it.wake!!, "Dana") }
        assertEquals("Kosmos said hello to wake Dana.", line("state" to "placed"))
        assertEquals("Kosmos said hello to wake Dana. It may not have reached them.", line("state" to "unconfirmed"))
        assertEquals("Kosmos tried to say hello to wake Dana, but it did not reach them. It is not running.", line("state" to "could_not", "because" to "it is not running"))
        assertEquals("no state known", "Kosmos tried to say hello to wake Dana, but it did not reach them.", line())
        assertEquals("Kosmos said hello to wake them.", Chat.wakeLine(Chat.Wake.Placed, ""))
    }

    @Test fun onlyTheExactShapeIsAWake() {
        val typed = Chat.parseRows(listOf(row("hello", 0))).single()
        assertEquals("a hello the person typed is theirs", Chat.Who.PERSON, typed.who)
        assertNull(typed.wake)
        assertNull("other automatic words", wake(text = "Please read your notes").wake)
        assertNull("an agent's hello", wake(from = "dana").wake)
        assertNull("with a file", wake(more = arrayOf("attachments" to listOf(mapOf("id" to "a", "name" to "a.txt")))).wake)
    }

    @Test fun aReplyToTheWakeNamesKosmos() {
        val rows = Chat.parseRows(listOf(row("hello", 0, null, "automatic" to true)))
        assertEquals(Chat.ReplyHead.Answers("Kosmos", "hello"), Chat.replyHead(rows[0].atRaw, rows, "Dana", olderLeft = 0))
    }

    // MARK: which row offers answers

    @Test fun theNewestReplyOffersUntilThePersonWrites() {
        assertEquals(listOf("Yes", "No"), offered(ask(1, "Yes", "No"))?.options)
        assertEquals("the newer one's", listOf("A"), offered(ask(1, "Yes"), ask(2, "A"))?.options)
        assertEquals("a later plain reply leaves them", listOf("Yes"), offered(ask(1, "Yes"), row("Also this.", 2, "dana"))?.options)
        assertNull("answered", offered(ask(1, "Yes"), row("Yes", 2)))
        assertNull("answered in other words, with a plain reply after", offered(ask(1, "Yes"), row("Wait", 2), row("ok", 3, "dana")))
        assertNotNull("Kosmos's wake answers nothing", offered(ask(1, "Yes"), row("hello", 2, null, "automatic" to true)))
        assertNotNull("nor do other automatic words", offered(ask(1, "Yes"), row("Pick up where you left off", 2, null, "automatic" to true)))
        assertNull("none offered", offered(row("Hi", 1, "dana")))
    }

    @Test fun onlyAnAgentsReplyOffers() {
        assertNull(offered(row("Yes?", 1, null, "options" to listOf("Yes"))))
        assertNull(offered(row("Pick", 1, "dana", "kind" to "question", "options" to listOf("Yes"))))
        assertNull(offered(row("Yes?", 1, "dana", "options" to "Yes")))
        assertEquals("what is not words is left out", listOf("Yes"), offered(row("Yes?", 1, "dana", "options" to listOf("Yes", "", 3, null)))?.options)
    }

    @Test fun whatThisPhoneSentCountsBeforeARead() {
        fun p(state: Chat.PendingState, after: Int = 1) = listOf(Chat.Pending("p0", "Yes", 0, state, after = "2026-12-05T10:00:0$after.000Z"))
        assertNull("taken", offered(ask(1, "Yes"), pending = p(Chat.PendingState.Kept("2026-12-05T10:00:02.000Z"))))
        assertNull(offered(ask(1, "Yes"), pending = p(Chat.PendingState.Taken)))
        assertNull("it may have arrived, and has nothing to tap", offered(ask(1, "Yes"), pending = p(Chat.PendingState.Unconfirmed)))
        assertNull("kept, as its row will be", offered(ask(1, "Yes"), pending = p(Chat.PendingState.KeptUndelivered("2026-12-05T10:00:02.000Z", "Not sent"))))
        assertFalse("refused: press again", offered(ask(1, "Yes"), pending = p(Chat.PendingState.Failed("It is not running.")))!!.off)
        assertTrue("no answer: it may have arrived", offered(ask(1, "Yes"), pending = p(Chat.PendingState.Failed(null)))!!.off)
        assertNull("an older message taken since", offered(ask(2, "Yes"), pending = p(Chat.PendingState.Kept("2026-12-05T10:00:03.000Z"))))
        assertNotNull("and one taken before it", offered(ask(2, "Yes"), pending = p(Chat.PendingState.Kept("2026-12-05T10:00:01.500Z"))))
        assertFalse("sent before this question", offered(ask(2, "Yes"), pending = p(Chat.PendingState.Failed(null)))!!.off)
    }

    @Test fun withoutAReadTheAnswersGoAndAnsweredOnesChangeNothing() {
        val open = thread(ask(1, "A"), ask(2, "Yes"))
        assertNull("none, not the older reply's either", Chat.offered(Chat.withoutChoices(open), emptyList(), false))
        val answered = thread(ask(1, "Yes"), row("Yes", 2))
        assertTrue("the same thread, so the next read stays small", Chat.withoutChoices(answered) === answered)
    }

    // MARK: a press

    private val asked = mutableListOf<BoardRequest>()
    private var rows = listOf(ask(1, "Yes", "Not yet"))
    private fun posts() = asked.filter { it.method == "POST" && it.url.endsWith("/thread") }.map { it.body }
    private fun poller(post: suspend () -> BoardReply) = ChatPoller("https://studio.kosmosplus.com/", "dana", { r ->
        asked.add(r)
        if (r.method == "GET") BoardReply(200, mapOf("messages" to rows, "olderCount" to 0), contentType = "application/json", etag = "e${asked.size}")
        else if (r.url.endsWith("/seen")) BoardReply(200, mapOf("seen" to true), contentType = "application/json")
        else post()
    }, { "tok" }, now = { Agents.isoDate("2026-12-05T10:00:05Z")!! }, sleep = {})
    private fun kept(): BoardReply {
        rows = rows + row("Yes", 2)
        return BoardReply(200, mapOf("delivery" to mapOf("state" to "placed", "at" to "2026-12-05T10:00:02.000Z")), contentType = "application/json")
    }

    @Test fun twoPressesSendOneAnswer() = runBlocking { withTimeout(10_000) {   // a second press that went would wait for good
        val gate = CompletableDeferred<Unit>()
        val p = poller { gate.await(); kept() }
        p.readOnce()
        val id = p.state.value.thread!!.rows.single().id
        val first = launch { assertTrue(p.answer(id, "Yes")) }
        yield()
        assertFalse("while the first is in the air", p.answer(id, "Yes"))
        assertFalse(p.answer(id, "Not yet"))
        gate.complete(Unit)
        first.join()
        assertFalse("once answered", p.answer(id, "Yes"))
        assertEquals("the person's own words, answering no message", listOf(mapOf<String, Any?>("text" to "Yes")), posts())
        assertEquals(2, p.state.value.thread!!.rows.size)
        assertTrue(p.state.value.pending.isEmpty())
    } }

    @Test fun aConversationNotReadYetOffersNothing() = runBlocking {
        var up = true
        val p = ChatPoller("https://studio.kosmosplus.com/", "dana", { r ->
            asked.add(r)
            if (!up) BoardReply(0, null) else BoardReply(200, mapOf("messages" to rows, "olderCount" to 0), contentType = "application/json", etag = "e1")
        }, { "tok" }, now = { Agents.isoDate("2026-12-05T10:00:05Z")!! }, sleep = {})
        p.readOnce()
        val id = p.state.value.thread!!.rows.single().id
        assertTrue(p.canAnswer(id, "Yes"))
        p.reopen()
        assertFalse("opened again: it may have been answered on the board", p.canAnswer(id, "Yes"))
        p.readOnce()
        assertTrue("back with the read, which asked for the whole thread", p.canAnswer(id, "Yes"))
        assertNull(asked.last().headers["If-None-Match"])
        up = false
        p.readOnce()
        assertFalse("the computer is not answering", p.canAnswer(id, "Yes"))
        assertFalse(p.answer(id, "Yes"))
        assertTrue(posts().isEmpty())
    }

    @Test fun aRefusedAnswerCanBePressedAgainAndOneWithNoAnswerCannot() = runBlocking {
        var reply = BoardReply(409, mapOf("error" to "it is busy"), contentType = "application/json")
        val p = poller { reply }
        p.readOnce()
        val id = p.state.value.thread!!.rows.single().id
        p.answer(id, "Yes")
        assertTrue("nothing went", p.canAnswer(id, "Yes"))
        reply = BoardReply(0, null)
        p.answer(id, "Yes")
        assertFalse("it may have arrived: its own Try again looks first", p.canAnswer(id, "Yes"))
        assertFalse("words it never offered", p.canAnswer(id, "Maybe"))
        assertEquals(2, posts().size)
    }
}

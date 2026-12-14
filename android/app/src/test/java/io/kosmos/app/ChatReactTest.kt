package io.kosmos.app

import io.kosmos.app.board.BoardReply
import io.kosmos.app.board.BoardRequest
import io.kosmos.app.board.Chat
import io.kosmos.app.board.ChatPoller
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.async
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.yield
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * kosmos#8046 slice C2 part 3: reactions on the agent's messages, ported from the iPhone's LogicTests (section "native
 * chat: replying and reacting"): the pills read from a row, the request, the Mac's answers, the one row repainted, and
 * the poller's toggle (one per pill at a time, a refusal said above the box and cleared by the next that goes).
 */
class ChatReactTest {

    private val mac = "https://studio.kosmosplus.com/"
    private val json = "application/json"
    private val thumbs = "👍"
    private val fire = "🔥"

    private val rows = Chat.parseRows(listOf(
        mapOf("at" to "2026-10-24T10:00:00.000Z", "text" to "Here are pages 1 to 8.", "from" to "dana",
            "reactions" to listOf(mapOf("emoji" to thumbs, "count" to 1, "who" to listOf("you"), "mine" to true))),
        mapOf("at" to "2026-10-24T10:01:00.000Z", "text" to "Thanks, the captions next?", "from" to null,
            "replyTo" to "2026-10-24T10:00:00.000Z", "delivery" to mapOf("state" to "placed")),
    ))

    @Test fun aRowCarriesItsPills() {
        assertEquals(listOf(Chat.Reaction(thumbs, 1, true)), rows[0].reactions)
        assertTrue(rows[1].reactions.isEmpty())
        assertEquals("no emoji is dropped, a count under 1 reads 1, mine only when true",
            listOf(Chat.Reaction("x", 1, false), Chat.Reaction("y", 3, false)),
            Chat.parseReactions(listOf(mapOf("emoji" to ""), mapOf("emoji" to "x", "count" to 0), mapOf("emoji" to "y", "count" to 3.0, "mine" to "yes"), "junk")))
        assertTrue(Chat.parseReactions(null).isEmpty())
        // Not a whole count, or out of range: one, as the iPhone's integer() gives nil (not 2.5 cut to 2, not a clamp).
        assertEquals(listOf(1, 1), Chat.parseReactions(listOf(mapOf("emoji" to "a", "count" to 2.5), mapOf("emoji" to "b", "count" to 1e12))).map { it.count })
    }

    @Test fun theQuickReactionsAreTheIphones() {
        assertEquals(listOf("👍", "❤️", "🔥", "😂", "👀", "✅", "🎉"), Chat.quickReactions)
        assertEquals(listOf(0x1F44D, 0x2764, 0x1F525, 0x1F602, 0x1F440, 0x2705, 0x1F389), Chat.quickReactions.map { it.codePointAt(0) })
    }

    @Test fun talkBackHasEachReactionThatIsNotYoursAndARemoveForEachThatIs() {
        val actions = Chat.reactActions(rows[0].reactions)
        assertEquals(7, actions.size)
        assertEquals("React with ❤️" to "❤️", actions[0])
        assertTrue("yours is not offered again", actions.none { it.first == "React with $thumbs" })
        assertEquals("Remove your $thumbs" to thumbs, actions.last())
        assertEquals("$thumbs 2", Chat.pillShown(Chat.Reaction(thumbs, 2, false)))
        assertEquals(thumbs, Chat.pillShown(Chat.Reaction(thumbs, 1, true)))
        assertEquals("$thumbs, 2, yours", Chat.pillSpoken(Chat.Reaction(thumbs, 2, true)))
    }

    @Test fun aReactionRequest() {
        val r = Chat.reactRequest(mac, "dana", "tok", "2026-10-24T10:00:00.000Z", fire)!!
        assertEquals("POST", r.method)
        assertEquals("https://studio.kosmosplus.com/api/agent/dana/thread/react", r.url)
        assertEquals(mapOf("at" to "2026-10-24T10:00:00.000Z", "emoji" to fire), r.body)
        assertNull("no agent name the app accepts", Chat.reactRequest(mac, "../x", "tok", "T", "x"))
        assertNull("no `at`", Chat.reactRequest(mac, "dana", "tok", "", "x"))
        assertNull("no emoji", Chat.reactRequest(mac, "dana", "tok", "T", ""))
    }

    @Test fun theMacsAnswers() {
        assertEquals("added: the message's fresh pills", Chat.ReactResult.Reacted("T1", listOf(Chat.Reaction("x", 1, true))),
            Chat.reactResult(BoardReply(200, mapOf("ok" to true, "op" to "add", "emoji" to "x", "at" to "T1",
                "reactions" to listOf(mapOf("emoji" to "x", "count" to 1, "who" to listOf("you"), "mine" to true))), contentType = json)))
        assertEquals("refused: the Mac's reason, as a sentence", Chat.ReactResult.Refused("There is no message from this agent at that time to react to."),
            Chat.reactResult(BoardReply(400, mapOf("ok" to false, "because" to "there is no message from this agent at that time to react to"), contentType = json)))
        assertEquals(Chat.ReactResult.Refused("No agent by that name."), Chat.reactResult(BoardReply(404, mapOf("error" to "no agent by that name"), contentType = json)))
        assertEquals("no answer", Chat.ReactResult.Refused(Chat.reactCouldNot), Chat.reactResult(BoardReply(0, null)))
        assertEquals("ok without an `at` is no answer it can show", Chat.ReactResult.Refused(Chat.reactCouldNot),
            Chat.reactResult(BoardReply(200, mapOf("ok" to true), contentType = json)))
    }

    @Test fun anAnswerRepaintsOnlyTheAgentsRowItNames() {
        val after = Chat.withReactions(rows, "2026-10-24T10:00:00.000Z", emptyList())
        assertTrue(after[0].reactions.isEmpty())
        assertEquals(rows[1], after[1])
        assertTrue("never a row of the person's", Chat.withReactions(rows, "2026-10-24T10:01:00.000Z", listOf(Chat.Reaction("x", 1, true)))[1].reactions.isEmpty())
    }

    // MARK: the poller (ChatView.reactTo with BoardClient.react)

    private class Stop : CancellationException("script ran out")

    private class Mac(vararg script: BoardReply) {
        val asked = mutableListOf<BoardRequest>()
        val left = ArrayDeque(script.toList())
        var gate: CompletableDeferred<Unit>? = null
        val net: suspend (BoardRequest) -> BoardReply = { r ->
            if (r.url.endsWith("/react")) gate?.await()
            left.removeFirstOrNull()?.also { asked.add(r) } ?: throw Stop()
        }
        fun reacts() = asked.count { it.url.endsWith("/react") }
    }

    private fun poller(m: Mac) =
        ChatPoller(mac, "dana", m.net, { "tok" }, now = { io.kosmos.app.board.Agents.isoDate("2026-12-05T10:00:00Z")!! }, sleep = {})

    private fun thread(vararg extra: Pair<String, Any>) = BoardReply(200, mapOf("messages" to listOf(
        mapOf("at" to "T1", "text" to "Here are pages 1 to 8.", "from" to "dana"),
        mapOf("at" to "T2", "text" to "thanks"),
    ), "olderCount" to 0) + extra.toMap(), contentType = json, etag = "e")

    private fun reacted(at: String, vararg pills: Map<String, Any>) =
        BoardReply(200, mapOf("ok" to true, "at" to at, "reactions" to pills.toList()), contentType = json)

    @Test fun anAnswerRepaintsTheRowAtOnce() = runBlocking {
        val m = Mac(thread(), reacted("T1", mapOf("emoji" to fire, "count" to 1, "mine" to true)))
        val p = poller(m)
        p.readOnce()
        assertEquals(Chat.ReactResult.Reacted("T1", listOf(Chat.Reaction(fire, 1, true))), p.react(fire, "T1"))
        assertEquals(listOf(Chat.Reaction(fire, 1, true)), p.state.value.thread!!.rows[0].reactions)
        assertTrue(p.state.value.reacting.isEmpty())
    }

    @Test fun aRefusalIsSaidAboveTheBoxAndTheNextReactionThatGoesClearsIt() = runBlocking {
        val m = Mac(thread(), BoardReply(400, mapOf("because" to "dana is busy"), contentType = json), reacted("T1"))
        val p = poller(m)
        p.readOnce()
        p.react(fire, "T1")
        assertEquals("Dana is busy.", p.state.value.note)
        p.react(thumbs, "T1")
        assertNull(p.state.value.note)
        assertNull(p.state.value.reactNote)
    }

    /** A failed row's Try again with no session to send it with: a line above the box that is not a reaction's. */
    private val failedRow = mapOf("at" to "A", "text" to "hi", "delivery" to mapOf("state" to "could_not", "retryable" to true))

    @Test fun aReactionLeavesAnotherLineAlone() = runBlocking {
        val read = BoardReply(200, mapOf("messages" to listOf(mapOf("at" to "T1", "text" to "pages", "from" to "dana"), failedRow)), contentType = json)
        var cookie: String? = "tok"
        val m = Mac(read, reacted("T1"))
        val p = ChatPoller(mac, "dana", m.net, { cookie }, sleep = {})
        p.readOnce()
        cookie = null
        p.retryRow(p.state.value.thread!!.rows.last())
        assertEquals("premise: another line is shown", "We could not send it again.", p.state.value.note)
        cookie = "tok"
        assertTrue(p.react(fire, "T1") is Chat.ReactResult.Reacted)
        assertEquals("We could not send it again.", p.state.value.note)
    }

    @Test fun aRefusalReplacedByAnotherLineIsNotClearedEither() = runBlocking {
        val read = BoardReply(200, mapOf("messages" to listOf(mapOf("at" to "T1", "text" to "pages", "from" to "dana"), failedRow)), contentType = json)
        var cookie: String? = "tok"
        val m = Mac(read, BoardReply(400, mapOf("because" to "dana is busy"), contentType = json), reacted("T1"))
        val p = ChatPoller(mac, "dana", m.net, { cookie }, sleep = {})
        p.readOnce()
        p.react(fire, "T1")
        assertEquals("Dana is busy.", p.state.value.note)
        cookie = null
        p.retryRow(p.state.value.thread!!.rows.last())
        cookie = "tok"
        p.react(thumbs, "T1")
        assertEquals("the line shown now is not the reaction's", "We could not send it again.", p.state.value.note)
    }

    @Test fun aRefusalFromBeforeTheChatWasOpenedAgainIsNotSaid() = runBlocking {
        val m = Mac(thread(), BoardReply(400, mapOf("because" to "dana is busy"), contentType = json),
            reacted("T1", mapOf("emoji" to fire, "count" to 1, "mine" to true)))
        val p = poller(m)
        p.readOnce()
        m.gate = CompletableDeferred()
        val first = async { p.react(fire, "T1") }
        yield()
        p.reopen()
        m.gate!!.complete(Unit)
        assertTrue(first.await() is Chat.ReactResult.Refused)
        assertNull("not said in the new opening", p.state.value.note)
        // Control: an answer that went still repaints in a new opening (the pills are the Mac's own).
        m.gate = CompletableDeferred()
        val second = async { p.react(fire, "T1") }
        yield()
        p.reopen()
        m.gate!!.complete(Unit)
        assertTrue(second.await() is Chat.ReactResult.Reacted)
        assertEquals(listOf(Chat.Reaction(fire, 1, true)), p.state.value.thread!!.rows[0].reactions)
    }

    @Test fun aRefusalShownInTheLastOpeningGoesWhenTheChatOpensAgain() = runBlocking {
        val m = Mac(thread(), BoardReply(400, mapOf("because" to "dana is busy"), contentType = json))
        val p = poller(m)
        p.readOnce()
        p.react(fire, "T1")
        assertEquals("Dana is busy.", p.state.value.note)
        p.reopen()
        assertNull(p.state.value.note)
    }

    @Test fun anotherLineIsKeptWhenTheChatOpensAgain() = runBlocking {
        val read = BoardReply(200, mapOf("messages" to listOf(mapOf("at" to "T1", "text" to "pages", "from" to "dana"), failedRow)), contentType = json)
        var cookie: String? = "tok"
        val p = ChatPoller(mac, "dana", Mac(read).net, { cookie }, sleep = {})
        p.readOnce()
        cookie = null
        p.retryRow(p.state.value.thread!!.rows.last())
        p.reopen()
        assertEquals("not a reaction's: kept, as before this change", "We could not send it again.", p.state.value.note)
    }

    @Test fun aSecondTapOnTheSamePillWhileTheFirstIsOutSendsNothing() = runBlocking {
        val m = Mac(thread(), reacted("T1", mapOf("emoji" to fire, "count" to 1, "mine" to true)))
        val p = poller(m)
        p.readOnce()
        m.gate = CompletableDeferred()
        val first = async { p.react(fire, "T1") }
        yield()
        assertTrue("in the air", "T1|$fire" in p.state.value.reacting)
        assertNull("the second tap does nothing", p.react(fire, "T1"))
        m.gate!!.complete(Unit)
        first.await()
        assertEquals(1, m.reacts())
        assertTrue(p.state.value.reacting.isEmpty())
    }

    @Test fun noAnswerSaysTheBoardsSentence() = runBlocking {
        val m = Mac(thread(), BoardReply(0, null))
        val p = poller(m)
        p.readOnce()
        assertEquals(Chat.ReactResult.Refused(Chat.reactCouldNot), p.react(fire, "T1"))
        assertEquals(Chat.reactCouldNot, p.state.value.note)
        assertTrue("the row is unchanged", p.state.value.thread!!.rows[0].reactions.isEmpty())
    }

    @Test fun anEndedSessionHandsBack() = runBlocking {
        val m = Mac(thread(), BoardReply(401, null))
        val p = poller(m)
        p.readOnce()
        p.react(fire, "T1")
        assertTrue(p.state.value.signedOut)
        assertNull("handed back, nothing said above the box", p.state.value.note)
    }

    @Test fun aTryAgainRefusedWithTheSameWordsIsNotTakenForTheReactions() = runBlocking {
        val read = BoardReply(200, mapOf("messages" to listOf(mapOf("at" to "T1", "text" to "pages", "from" to "dana"), failedRow)), contentType = json)
        val busy = BoardReply(400, mapOf("error" to "dana is busy"), contentType = json)   // reactResult and retryResult both say an error field
        // The script: the first read; the reaction's refusal; the Try again's refusal, then the read retryRow always makes;
        // the second reaction's answer.
        val m = Mac(read, busy, busy, read, reacted("T1"))
        val p = ChatPoller(mac, "dana", m.net, { "tok" }, sleep = {})
        p.readOnce()
        p.react(fire, "T1")
        assertEquals("premise: the reaction's refusal", "Dana is busy.", p.state.value.note)
        p.retryRow(p.state.value.thread!!.rows.last())
        assertEquals("premise: the Try again's, the same words", "Dana is busy.", p.state.value.note)
        assertTrue(p.react(thumbs, "T1") is Chat.ReactResult.Reacted)
        assertEquals("the Try again's line stays", "Dana is busy.", p.state.value.note)
        p.reopen()
        assertEquals("and through an opening", "Dana is busy.", p.state.value.note)
    }
}

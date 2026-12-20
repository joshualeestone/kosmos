package io.kosmos.app

import io.kosmos.app.board.Chat
import io.kosmos.app.board.ChatPoller
import io.kosmos.app.board.ChatSearch
import io.kosmos.app.board.Gifs
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.yield
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test

/** kosmos#8046 audit item 7: search in the conversation (ChatSearch), with the iPhone's vectors (ios/LogicTests/main.swift,
 *  "chat search", kosmos#7089) and the view the screen draws while searching. */
class ChatSearchTest {

    private fun row(id: String, text: String, who: Chat.Who, way: Chat.WayThrough? = null, reported: Boolean = false) =
        // A valid time for any id (seconds from its length, held under 60).
        Chat.Row(id, "2026-12-05T10:00:%02dZ".format(id.length % 60), null, text, who, wayThrough = way, reported = reported)

    // The iPhone's rows: a, k, q the agent's; p the person's; b a Kosmos line.
    private val rows = listOf(
        row("a", "I will fix the build", Chat.Who.AGENT),
        row("p", "Please ship it", Chat.Who.PERSON),
        row("k", "Mona Lisa joined", Chat.Who.AGENT),
        row("q", "Which branch?", Chat.Who.AGENT),
        row("b", "The agent restarted", Chat.Who.KOSMOS),
    )
    private fun ids(q: String, name: String = "Mona Lisa") = ChatSearch.filter(rows, name, q).map { it.id }

    @Test fun theIphonesVectors() {
        assertEquals("no words keeps every row, in order", listOf("a", "p", "k", "q", "b"), ids(""))
        assertEquals("only spaces is no search", listOf("a", "p", "k", "q", "b"), ids("   \n"))
        assertTrue(!ChatSearch.searching("  ") && ChatSearch.searching(" x "))
        assertEquals("any case matches the text", listOf("a"), ids("FIX"))
        assertEquals("the words are trimmed", listOf("p"), ids("  ship  "))
        assertEquals("the agent's name keeps every one of its rows; a Kosmos line only by its text", listOf("a", "k", "q"), ids("lisa"))
        assertEquals("words past the name match only text", listOf("k"), ids("mona lisa j"))
        assertEquals(emptyList<String>(), ids("nothing like this"))
        assertEquals("Nothing here matches \"fix\". Clearing the search brings the conversation back.", ChatSearch.noMatch("  fix  "))
        assertEquals("the name in any case", listOf("a", "k", "q"), ids("lisa", "MONA LISA"))
        assertEquals("no name known: by text only", listOf("k"), ids("lisa", ""))
        assertEquals("Once it arrives, your message shows only if it matches the search.", ChatSearch.sentWhileSearching)
        // The list's key: the same words in another case or with spaces round them are the same list.
        assertEquals(ChatSearch.needle(" Fix "), ChatSearch.needle("fix"))
        assertEquals("", ChatSearch.needle("  "))
    }

    // MARK: what the screen draws

    private val sent = Chat.Pending("p1", "on its way", 0L)
    private fun state(thread: Chat.Thread?, earlier: Chat.Earlier = Chat.Earlier(), pending: List<Chat.Pending> = listOf(sent)) =
        ChatPoller.State(thread = thread, earlier = earlier, pending = pending)

    @Test fun neitherOpenNorSearchingIsTheStateItself() {
        val s = state(Chat.Thread(rows, 0))
        assertSame(s, ChatSearch.view(s, "Mona Lisa", "", open = false).state)
        val none = state(null)
        assertSame("no thread read: nothing to filter", none, ChatSearch.view(none, "x", "fix", open = true).state)
    }

    @Test fun searchingFiltersTheLoadedPagesAndTheLatestReadAsOneAndHidesSends() {
        val older = listOf(row("e1", "fix the old one", Chat.Who.AGENT), row("e2", "unrelated", Chat.Who.PERSON))
        val e = Chat.Earlier(open = true, rows = older, because = "failed", loading = true)
        val v = ChatSearch.view(state(Chat.Thread(rows, 3), e), "Mona Lisa", "fix", open = true).state
        assertEquals(listOf("e1", "a"), v.thread!!.rows.map { it.id })
        assertFalse("no earlier pages while searching", v.earlier.open)
        assertNull("no failed page line either", v.earlier.because)
        assertFalse(v.earlier.loading)
        assertTrue("sends show once they arrive, if they match", v.pending.isEmpty())
    }

    @Test fun theOpenRowWithNoWordsShowsEverythingAndTheSendsButLoadsNoEarlierPage() {
        val e = Chat.Earlier(open = true, rows = listOf(row("e1", "older", Chat.Who.AGENT)))
        val v = ChatSearch.view(state(Chat.Thread(rows, 1), e), "Mona Lisa", "  ", open = true).state
        assertEquals(listOf("e1", "a", "p", "k", "q", "b"), v.thread!!.rows.map { it.id })
        assertFalse(v.earlier.open)
        assertEquals(listOf(sent), v.pending)
    }

    // MARK: the live ask keeps its buttons only when the words keep it

    private val choices = Chat.Choices(listOf(Chat.ChoiceOption(1, "Yes", false), Chat.ChoiceOption(2, "No", false)), "Deploy now?", "k")
    private val asks = listOf(
        row("o", "Use the old branch?", Chat.Who.AGENT, Chat.WayThrough.QUESTION),   // an older ask, never answered
        row("m", "build done", Chat.Who.AGENT),
        row("l", "Deploy now?", Chat.Who.AGENT, Chat.WayThrough.QUESTION),           // the live ask
    )

    @Test fun aSearchKeepingTheLiveAskKeepsItsButtons() {
        val v = ChatSearch.view(state(Chat.Thread(asks, 0, choices)), "dana", "deploy", open = true)
        assertTrue(v.asking)
        assertEquals(choices, v.state.thread!!.choices)
        assertEquals("l", Chat.liveAsk(v.state.thread!!.rows)!!.id)
        assertEquals(choices, Chat.choicesFor(v.state.thread!!.rows.single(), v.state.thread!!))
    }

    @Test fun aSearchDroppingTheLiveAskGivesAnOlderAskNoButtonsAndNoAskingLine() {
        val v = ChatSearch.view(state(Chat.Thread(asks, 0, choices)), "dana", "branch", open = true)
        assertFalse(v.asking)
        val t = v.state.thread!!
        assertEquals(listOf("o"), t.rows.map { it.id })
        assertNull(t.choices)
        assertNull("the older ask is not made the live one", Chat.liveAsk(t.rows))
        assertNull(Chat.choicesFor(t.rows.single(), t))
        // Without the guard: the same filter alone would hand the older ask the live one's buttons.
        val naive = Chat.Thread(ChatSearch.filter(asks, "dana", "branch"), 0, choices)
        assertEquals("the defect the guard prevents", choices, Chat.choicesFor(naive.rows.single(), naive))
    }

    @Test fun aDenyOnlyNoNeverMovesToAnOlderAsk() {
        // An older permission row carrying a deny-only No of its own (not what the Mac sends today, but nothing here relies
        // on that): once the words drop the live row, the older one must not take the No.
        fun deny(id: String, asked: String) = row(id, asked, Chat.Who.AGENT, Chat.WayThrough.PERMISSION).copy(denyOnly = Chat.DenyOnly(3, "No", asked))
        val all = listOf(deny("o", "May I edit?"), deny("l", "May I delete?"))
        val v = ChatSearch.view(state(Chat.Thread(all, 0)), "dana", "edit", open = true)
        assertFalse(v.asking)
        assertNull(Chat.liveChoices(v.state.thread!!))
        val naive = Chat.Thread(ChatSearch.filter(all, "dana", "edit"), 0)
        assertEquals("the defect the guard prevents", "May I edit?", Chat.liveChoices(naive)!!.asked)
    }

    @Test fun aNewerReportedAskDroppedKeepsTheLiveAsksButtonsButNotTheAskingLine() {
        val all = listOf(
            row("l", "Deploy now?", Chat.Who.AGENT, Chat.WayThrough.QUESTION),
            row("r", "Which region?", Chat.Who.AGENT, Chat.WayThrough.QUESTION, reported = true),
        )
        val v = ChatSearch.view(state(Chat.Thread(all, 0, choices)), "dana", "deploy", open = true)
        assertEquals("the live ask keeps its buttons", choices, Chat.choicesFor(v.state.thread!!.rows.single(), v.state.thread!!))
        assertFalse("the asking line read the dropped ask in the whole view", v.asking)
    }

    @Test fun aPersonsAnswerDroppedTakesTheAskingLineAway() {
        val all = listOf(row("l", "Deploy now?", Chat.Who.AGENT, Chat.WayThrough.QUESTION), row("y", "yes go", Chat.Who.PERSON))
        val dropped = ChatSearch.view(state(Chat.Thread(all, 0)), "dana", "deploy", open = true)
        assertFalse("the answer is filtered out, so 'answer here' would be wrong", dropped.asking)
        // Control: askingNow over the filtered rows would draw it, which is what the flag prevents.
        assertTrue(Chat.askingNow(dropped.state.thread!!.rows.single(), dropped.state.thread!!.rows, waiting = true, approval = false))
        assertTrue("kept: nothing changes", ChatSearch.view(state(Chat.Thread(all, 0)), "dana", "o", open = true).asking)
    }

    // MARK: the line under the box, only for a message that went

    private fun submitWhileSearching(draft: String, held: Boolean, sends: Boolean): Boolean {
        var box = draft
        var marked = false
        runBlocking {
            Chat.submit({ box }, { box = it }, { held }) { ChatSearch.sending(true, { marked = it }) { sends } }
        }
        return marked
    }

    @Test fun theSentLineOnlyForAMessageThatWent() {
        assertTrue(submitWhileSearching("hello", held = false, sends = true))
        assertFalse("held for a press: the words stay", submitWhileSearching("hello", held = true, sends = true))
        assertFalse("too long: refused", submitWhileSearching("x".repeat(Chat.maxMessage + 1), held = false, sends = true))
        assertFalse("the send did not go", submitWhileSearching("hello", held = false, sends = false))
        var marked = false
        runBlocking { ChatSearch.sending(false, { marked = it }) { true } }
        assertFalse("not searching: no line", marked)
        marked = false
        runCatching { runBlocking { ChatSearch.sending(true, { marked = it }) { error("boom") } } }
        assertFalse("a send that throws takes the line away", marked)
        marked = false
        runBlocking {
            val job = launch { ChatSearch.sending(true, { marked = it }) { awaitCancellation() } }
            yield(); assertTrue("set while the send is out", marked)
            job.cancel(); job.join()
        }
        assertFalse("a cancelled wait takes the line away", marked)
    }

    @Test fun aGifSentWhileSearchingGetsTheSentLineOnlyWhenItWent() {
        assertEquals(true, ChatSearch.gifSentWhileSearching(searching = true, refused = null))
        assertEquals(false, ChatSearch.gifSentWhileSearching(searching = true, refused = Gifs.sendFailed))
        assertEquals(false, ChatSearch.gifSentWhileSearching(searching = false, refused = null))
    }

    @Test fun noAskAtAllKeepsNothingToGuard() {
        assertTrue(ChatSearch.view(state(Chat.Thread(rows, 0)), "Mona Lisa", "fix", open = true).asking)
    }

    // MARK: nothing matches

    @Test fun nothingMatchesOnlyWhenRowsAreLoadedAndNoneMatch() {
        fun nothing(s: ChatPoller.State, name: String, q: String) = ChatSearch.nothingMatches(s, ChatSearch.view(s, name, q, open = true), q)
        assertTrue(nothing(state(Chat.Thread(rows, 0)), "Mona Lisa", "zebra"))
        assertFalse(nothing(state(Chat.Thread(rows, 0)), "Mona Lisa", "fix"))
        assertFalse("no words", nothing(state(Chat.Thread(rows, 0)), "Mona Lisa", " "))
        assertFalse("an empty conversation says it is empty instead", nothing(state(Chat.Thread(emptyList(), 0), pending = emptyList()), "x", "zebra"))
        // No rows yet, only sends on their way, which searching hides: without the line the screen would be blank (the
        // empty line is not drawn while sends are shown in the normal view).
        assertTrue("sends hidden by the search: say nothing matches", nothing(state(Chat.Thread(emptyList(), 0)), "x", "zebra"))
        assertFalse("no thread read", nothing(state(null), "x", "zebra"))
        val e = Chat.Earlier(open = true, rows = listOf(row("e1", "zebra crossing", Chat.Who.AGENT)))
        assertFalse("an earlier page counts", nothing(state(Chat.Thread(rows, 1), e), "Mona Lisa", "zebra"))
    }

    // MARK: an ask on an earlier page is never made the live one

    @Test fun anOldPermissionOnAnEarlierPageTakesNoAskingLineOrButtons() {
        val old = row("older|0|p", "May I edit?", Chat.Who.AGENT, Chat.WayThrough.PERMISSION)
            .copy(denyOnly = Chat.DenyOnly(3, "No", "May I edit?"))
        val e = Chat.Earlier(open = true, rows = listOf(old))
        val s = state(Chat.Thread(rows, 1), e)
        for (q in listOf("", "edit")) {
            val v = ChatSearch.view(s, "dana", q, open = true)
            assertFalse("words '$q': the normal view draws no asking line here", v.asking)
            assertNull("words '$q': no buttons on the old row", Chat.liveChoices(v.state.thread!!))
        }
        // Controls: the rows alone, folded and unguarded, would draw both.
        val naive = Chat.Thread(Chat.shownRows(e, Chat.Thread(rows, 1)), 1)
        assertTrue(Chat.askingNow(old, naive.rows, waiting = true, approval = true))
        assertEquals("May I edit?", Chat.liveChoices(naive)!!.asked)
    }

    @Test fun theLatestReadsOwnAskStaysLiveWithAnEarlierPageOpen() {
        val e = Chat.Earlier(open = true, rows = listOf(row("older|0|o", "Old question?", Chat.Who.AGENT, Chat.WayThrough.QUESTION)))
        val v = ChatSearch.view(state(Chat.Thread(asks, 1, choices), e), "dana", "", open = true)
        assertTrue(v.asking)
        assertEquals(choices, Chat.liveChoices(v.state.thread!!))
        assertEquals("l", Chat.liveAsk(v.state.thread!!.rows)!!.id)
    }

    // MARK: reply lines while searching (ChatView's headFor and hiddenHeads)

    private fun at(id: String, t: String, text: String, who: Chat.Who, replyTo: String? = null) =
        Chat.Row(id, t, null, text, who, replyTo = replyTo)
    private val talk = listOf(
        at("o", "2026-12-05T10:00:00Z", "Deploy plan v2 is ready", Chat.Who.AGENT),
        at("x", "2026-12-05T10:01:00Z", "unrelated", Chat.Who.PERSON),
        at("r", "2026-12-05T10:02:00Z", "ship it", Chat.Who.PERSON, replyTo = "2026-12-05T10:00:00Z"),
    )

    @Test fun aMatchWhoseOriginalIsFilteredOutStillNamesIt() {
        val v = ChatSearch.view(state(Chat.Thread(talk, 0)), "Dana", "ship", open = true)
        assertEquals(listOf("r"), v.state.thread!!.rows.map { it.id })
        val l = v.loaded!!
        assertTrue(l.searching)
        assertEquals(Chat.ReplyHead.Answers("Dana", "Deploy plan v2 is ready"), Chat.replyHead("2026-12-05T10:00:00Z", l.rows, "Dana", "", l.olderLeft))
        // Control: the filtered rows alone would say the original is unavailable.
        assertEquals(Chat.ReplyHead.Unavailable, Chat.replyHead("2026-12-05T10:00:00Z", v.state.thread!!.rows, "Dana", "", 0))
    }

    @Test fun whileSearchingNoReplyLineIsHiddenAndTheEmptyRowHidesAsBefore() {
        // "i" keeps the original and the reply and drops the row between: now next to each other, the filtered list alone
        // would hide the reply's line, which the whole conversation shows.
        val v = ChatSearch.view(state(Chat.Thread(talk, 0)), "Dana", "i", open = true)
        assertEquals(listOf("o", "r"), v.state.thread!!.rows.map { it.id })
        assertEquals("the control: hidden by the filtered list", setOf("r"), Chat.repliesUnderOriginal(v.state.thread!!.rows))
        assertEquals("not hidden in the whole conversation", emptySet<String>(), Chat.repliesUnderOriginal(talk))
        assertTrue("searching: the screen hides none", v.loaded!!.searching)
        val open = ChatSearch.view(state(Chat.Thread(talk, 0)), "Dana", " ", open = true).loaded!!
        assertFalse("the empty row filters nothing, so lines hide as in the normal view", open.searching)
        assertNull("not in search mode: nothing passed", ChatSearch.view(state(Chat.Thread(talk, 0)), "Dana", "", open = false).loaded)
    }

    @Test fun theLoadedRowsCountOlderMessagesAsTheNormalViewDoes() {
        val e = Chat.Earlier(open = true, before = 7, rows = listOf(at("older|0|e", "2026-12-04T10:00:00Z", "older", Chat.Who.AGENT)))
        val l = ChatSearch.view(state(Chat.Thread(talk, 40), e), "Dana", "ship", open = true).loaded!!
        assertEquals(7, l.olderLeft)
        assertEquals(listOf("older|0|e", "o", "x", "r"), l.rows.map { it.id })
        assertEquals(40, ChatSearch.view(state(Chat.Thread(talk, 40)), "Dana", "ship", open = true).loaded!!.olderLeft)
    }

    @Test fun tryAgainStaysWhereTheNormalViewPutsIt() {
        val failed = Chat.Row("f", "2026-12-05T10:00:00Z", null, "fix the invoice", Chat.Who.PERSON, notSent = Chat.failedWords,
            resendable = true, retryable = true)
        val newer = Chat.Row("n", "2026-12-05T11:00:00Z", null, "thanks", Chat.Who.PERSON)
        val t = Chat.Thread(listOf(failed, newer), 0)
        val v = ChatSearch.view(state(t), "Dana", "invoice", open = true)
        assertEquals(listOf("f"), v.state.thread!!.rows.map { it.id })
        assertEquals("the normal view's newest", "2026-12-05T11:00:00Z", v.loaded!!.newestMineAt)
        assertNull("no try again on the older failed message", Chat.failedLine(failed, v.loaded!!.newestMineAt, flying = false)!!.button)
        // Control: the filtered rows alone make it the newest, and it would offer "try again" that sends nothing.
        assertEquals("try again", Chat.failedLine(failed, Chat.newestMineAt(v.state.thread!!.rows), flying = false)!!.button)
    }
}

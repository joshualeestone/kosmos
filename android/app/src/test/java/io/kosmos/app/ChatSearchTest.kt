package io.kosmos.app

import io.kosmos.app.board.Chat
import io.kosmos.app.board.ChatPoller
import io.kosmos.app.board.ChatSearch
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
        Chat.Row(id, "2026-12-05T10:00:0${id.length}Z", null, text, who, wayThrough = way, reported = reported)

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
        assertTrue(v.keepsAsk)
        assertEquals(choices, v.state.thread!!.choices)
        assertEquals("l", Chat.liveAsk(v.state.thread!!.rows)!!.id)
        assertEquals(choices, Chat.choicesFor(v.state.thread!!.rows.single(), v.state.thread!!))
    }

    @Test fun aSearchDroppingTheLiveAskGivesAnOlderAskNoButtonsAndNoAskingLine() {
        val v = ChatSearch.view(state(Chat.Thread(asks, 0, choices)), "dana", "branch", open = true)
        assertFalse(v.keepsAsk)
        val t = v.state.thread!!
        assertEquals(listOf("o"), t.rows.map { it.id })
        assertNull(t.choices)
        assertNull("the older ask is not made the live one", Chat.liveAsk(t.rows))
        assertNull(Chat.choicesFor(t.rows.single(), t))
        // Without the guard: the same filter alone would hand the older ask the live one's buttons.
        val naive = Chat.Thread(ChatSearch.filter(asks, "dana", "branch"), 0, choices)
        assertEquals("the defect the guard prevents", choices, Chat.choicesFor(naive.rows.single(), naive))
    }

    @Test fun aDenyOnlyNoOnTheLiveRowGoesWithIt() {
        val live = row("l", "May I delete?", Chat.Who.AGENT, Chat.WayThrough.PERMISSION).copy(denyOnly = Chat.DenyOnly(3, "No", "May I delete?"))
        val t = Chat.Thread(listOf(row("o", "May I edit?", Chat.Who.AGENT, Chat.WayThrough.PERMISSION), live), 0)
        val v = ChatSearch.view(state(t), "dana", "edit", open = true)
        assertFalse(v.keepsAsk)
        assertNull(Chat.liveChoices(v.state.thread!!))
    }

    @Test fun noAskAtAllKeepsNothingToGuard() {
        assertTrue(ChatSearch.view(state(Chat.Thread(rows, 0)), "Mona Lisa", "fix", open = true).keepsAsk)
    }

    // MARK: nothing matches

    @Test fun nothingMatchesOnlyWhenRowsAreLoadedAndNoneMatch() {
        assertTrue(ChatSearch.nothingMatches(state(Chat.Thread(rows, 0)), "Mona Lisa", "zebra"))
        assertFalse(ChatSearch.nothingMatches(state(Chat.Thread(rows, 0)), "Mona Lisa", "fix"))
        assertFalse("no words", ChatSearch.nothingMatches(state(Chat.Thread(rows, 0)), "Mona Lisa", " "))
        assertFalse("an empty conversation says it is empty instead", ChatSearch.nothingMatches(state(Chat.Thread(emptyList(), 0)), "x", "zebra"))
        assertFalse("no thread read", ChatSearch.nothingMatches(state(null), "x", "zebra"))
        val e = Chat.Earlier(open = true, rows = listOf(row("e1", "zebra crossing", Chat.Who.AGENT)))
        assertFalse("an earlier page counts", ChatSearch.nothingMatches(state(Chat.Thread(rows, 1), e), "Mona Lisa", "zebra"))
    }
}

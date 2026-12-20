package io.kosmos.app

import io.kosmos.app.board.Agents
import io.kosmos.app.board.BoardReply
import io.kosmos.app.board.BoardRequest
import io.kosmos.app.board.Chat
import io.kosmos.app.board.ChatPoller
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** kosmos#8046 slice A2 (kosmos#7016, #7020 and #8952 on the iPhone): answering a permission in the native chat. */
class ChatPermissionsTest {

    private val mac = "https://studio.kosmosplus.com/"
    private val json = "application/json"
    private val hex = "0123456789abcdef".repeat(4)

    private fun opt(n: Int, label: String) = mapOf("n" to n, "label" to label)
    private val perm = mapOf("kind" to "edit", "target" to "notes.md", "says" to "Edit file", "allow" to 1, "deny" to 3, "request" to hex,
        "detail" to "--- a\n+++ b", "reason" to "To fix the list")
    private val denyRow = mapOf("kind" to "question", "text" to "May I?", "denyOnly" to mapOf("n" to 3, "label" to "No", "asked" to "May I?"))

    private fun body(messages: List<Any>, options: List<Any>? = listOf(opt(1, "Yes"), opt(2, "Yes, and don't ask again"), opt(3, "No")),
                     asking: Boolean = true): Map<String, Any?> = buildMap {
        put("messages", messages); put("olderCount", 0)
        if (options != null) { put("options", options); put("asking", asking); put("asked", "May I?"); put("question", mapOf("text" to "May I?")) }
    }
    private fun thread(b: Map<String, Any?>) = (Chat.readThread(BoardReply(200, b, contentType = json)) as Chat.ThreadRead.Got).thread
    private fun row(text: String, vararg extra: Pair<String, Any>) = mapOf("kind" to "question", "text" to text) + extra

    // MARK: the pure rules

    @Test fun aPermissionIsReadOnlyOnAQuestionRowWithWholeNumberAllowAndDeny() {
        val p = Chat.parsePermission(perm)!!
        assertEquals(Chat.Permission("edit", "Edit file", "notes.md", "--- a\n+++ b", "To fix the list", 1, 3), p)
        assertEquals("an absent kind is other", "other", Chat.parsePermission(mapOf("allow" to 1, "deny" to 2))!!.kind)
        assertNull("an empty word is none", Chat.parsePermission(mapOf("allow" to 1, "deny" to 2, "says" to ""))!!.says)
        assertNull(Chat.parsePermission(mapOf("allow" to 1)))
        assertNull("a boolean is not a number", Chat.parsePermission(mapOf("allow" to true, "deny" to 2)))
        assertNull(Chat.parsePermission(mapOf("allow" to 1.5, "deny" to 2)))
        val t = thread(body(listOf(row("May I?", "permission" to perm), mapOf("from" to "dana", "text" to "x", "permission" to perm))))
        assertEquals(p, t.rows[0].permission)
        assertEquals(Chat.WayThrough.PERMISSION, t.rows[0].wayThrough)
        assertNull("only on a question row", t.rows[1].permission)
    }

    @Test fun aDenyOnlyNoIsAWholeNumberOneToNineWithWordsAndAnIdentity() {
        assertEquals(Chat.DenyOnly(3, "No", "May I?"), Chat.parseDenyOnly(mapOf("n" to 3, "label" to "No", "asked" to "May I?")))
        assertNull(Chat.parseDenyOnly(mapOf("n" to 0, "label" to "No", "asked" to "May I?")))
        assertNull(Chat.parseDenyOnly(mapOf("n" to 10, "label" to "No", "asked" to "May I?")))
        assertNull(Chat.parseDenyOnly(mapOf("n" to true, "label" to "No", "asked" to "May I?")))
        assertNull(Chat.parseDenyOnly(mapOf("n" to 3, "label" to "", "asked" to "May I?")))
        assertNull(Chat.parseDenyOnly(mapOf("n" to 3, "label" to "No", "asked" to "")))
        val t = thread(body(listOf(denyRow), options = null))
        assertEquals(Chat.WayThrough.PERMISSION, t.rows[0].wayThrough)
        assertEquals(Chat.DenyOnly(3, "No", "May I?"), t.rows[0].denyOnly)
    }

    @Test fun theCardTakesAllowAndDenyByNumberAndTheRestForShowDetails() {
        val c = thread(body(listOf(row("May I?", "permission" to perm)))).choices!!
        val p = Chat.parsePermission(perm)!!
        val b = Chat.cardButtons(c, p)!!
        assertEquals(1, b.allow.n); assertEquals(3, b.deny.n); assertEquals(listOf(2), b.more.map { it.n })
        assertNull("Allow not among the options: no card", Chat.cardButtons(c, p.copy(allow = 7)))
        assertNull("Allow and Deny the same: no card", Chat.cardButtons(c, p.copy(deny = 1)))
    }

    @Test fun theLiveAskIsDrawnAsTheDenyOnlyCardThenThePermissionCardElseTheQuestion() {
        val t = thread(body(listOf(row("May I?", "permission" to perm))))
        val c = t.choices!!
        val card = Chat.shape(t.rows[0], c) as Chat.Shape.Card
        assertEquals(Chat.cardButtons(c, Chat.parsePermission(perm)!!), card.buttons)
        // A permission whose Allow is not among the options falls back to the question's buttons, as on the iPhone.
        val odd = thread(body(listOf(row("May I?", "permission" to perm + ("allow" to 7)))))
        assertEquals(Chat.Shape.Question, Chat.shape(odd.rows[0], odd.choices!!))
        assertEquals(Chat.Shape.Question, Chat.shape(thread(body(listOf(row("Which?")))).rows[0], c))
        val d = thread(body(listOf(denyRow), options = null))
        assertEquals(Chat.Shape.DenyOnly(Chat.ChoiceOption(3, "No", false)), Chat.shape(d.rows[0], Chat.liveChoices(d)!!))
    }

    @Test fun whatThePermissionWantsIsSaidInTheBoardsWords() {
        assertEquals("Wants to change a file: notes.md.", Chat.permissionAsk(Chat.parsePermission(perm)!!))
        assertEquals("Wants to run a command that deletes files.", Chat.permissionAsk(Chat.Permission("delete", null, null, null, null, 1, 2)))
        assertEquals("do something that needs your permission", Chat.permissionDoes("whatever"))
        assertEquals("fetch something from the web", Chat.permissionDoes("fetch"))
    }

    @Test fun aDenyOnlyRowTakesItsNoOnlyWhenLiveAndWithNoButtonsFromTheMac() {
        val t = thread(body(listOf(row("Old?"), denyRow), options = null))
        assertNull(t.choices)
        val c = Chat.choicesFor(t.rows[1], t)!!
        assertTrue(c.denyOnly)
        assertEquals(listOf(Chat.ChoiceOption(3, "No", false)), c.options)
        assertEquals("May I?", c.asked)
        assertEquals("deny\u0003May I?\u00033\u0001No", c.key)
        assertNull("an older row never", Chat.choicesFor(t.rows[0], t))
        assertEquals(c, Chat.liveChoices(t))
        // Not the live row any more (a newer question came): no No.
        val later = thread(body(listOf(denyRow, row("Next?")), options = null))
        assertNull(Chat.choicesFor(later.rows[0], later))
        // The Mac's own buttons win over the No (Board.choices(for:)).
        val both = thread(body(listOf(denyRow)))
        assertFalse(Chat.choicesFor(both.rows[0], both)!!.denyOnly)
    }

    @Test fun noThreadReadTakesTheNoAwayToo() {
        val t = thread(body(listOf(denyRow), options = null))
        val w = Chat.withoutChoices(t)
        assertNull(w.rows[0].denyOnly)
        assertNull(Chat.liveChoices(w))
        // Control: a thread with nothing to drop is the same thread.
        val plain = thread(body(listOf(mapOf("from" to "dana", "text" to "hi")), options = null))
        assertTrue(Chat.withoutChoices(plain) === plain)
    }

    @Test fun theCardsLinesSayAllowedOrDeniedAndSettle() {
        val main = Chat.ChoicesPart.Main(allow = 1, deny = 3)
        fun ans(n: Int) = Chat.Answered("k", 0, sure = true, n = n)
        assertEquals(Chat.ChoicesState(off = true, note = "Allowed.", settled = true), Chat.choicesState(main, false, false, ans(1), null, false))
        assertEquals(Chat.ChoicesState(off = true, note = "Denied.", settled = true), Chat.choicesState(main, false, false, ans(3), null, false))
        assertEquals(Chat.ChoicesState(off = true, note = "Sent."), Chat.choicesState(main, false, false, ans(2), null, false))
        assertEquals("Show details says nothing for it", Chat.ChoicesState(off = true), Chat.choicesState(Chat.ChoicesPart.More, false, false, ans(2), null, false))
        // The deny-only card: allow -1 is no option's number, so a Deny settles as Denied. and never Allowed.
        assertEquals("Denied.", Chat.choicesState(Chat.ChoicesPart.Main(-1, 3), false, false, ans(3), null, false).note)
    }

    @Test fun theStateOfOneGroupReadsOnlyItsOwnArmedChoice() {
        val c = thread(body(listOf(row("May I?", "permission" to perm)), options = listOf(opt(1, "Yes"), mapOf("n" to 2, "label" to "Always", "lasting" to true), opt(3, "No")))).choices!!
        val b = Chat.cardButtons(c, Chat.parsePermission(perm)!!)!!
        val armed = Chat.Armed(c.key, 2, 0)
        val more = Chat.shownChoicesState(c, false, false, null, armed, null, 1, Chat.ChoicesPart.More, b.more)
        val main = Chat.shownChoicesState(c, false, false, null, armed, null, 1, Chat.ChoicesPart.Main(1, 3), listOf(b.allow, b.deny))
        assertEquals(2, more.armedN); assertEquals(Chat.choiceArmNote, more.note)
        assertNull("the arm note sits with the armed button", main.armedN); assertNull(main.note)
    }

    // MARK: where to answer (kosmos#8952)

    private val waits = Agents.Agent(session = "dana", name = "Dana", role = null, state = "needs_you")

    @Test fun theAgentWaitsOnAnAnswerOnlyInAWaitingStateAndNotBroken() {
        assertTrue(Chat.waitsOnAnswer(waits))
        assertTrue(Chat.waitsOnAnswer(waits.copy(state = "question")))
        assertTrue(Chat.waitsOnAnswer(waits.copy(state = "approval")))
        assertFalse(Chat.waitsOnAnswer(waits.copy(state = "working")))
        assertFalse(Chat.waitsOnAnswer(waits.copy(crashLooping = true)))
        assertFalse(Chat.waitsOnAnswer(waits.copy(restartFailed = true)))
    }

    @Test fun theNewestAskSaysWhereToAnswerWhileTheAgentWaits() {
        val t = thread(body(listOf(row("Old?"), row("Which one?")), options = null))
        assertTrue(Chat.askingNow(t.rows[1], t.rows, waiting = true, approval = false))
        assertFalse("not while it does not wait", Chat.askingNow(t.rows[1], t.rows, waiting = false, approval = false))
        assertFalse("only the newest", Chat.askingNow(t.rows[0], t.rows, waiting = true, approval = false))
        // A question is past once the person replied after it; a permission is not (typed words do not answer one).
        val replied = thread(body(listOf(row("Which one?"), mapOf("text" to "the first")), options = null))
        assertFalse(Chat.askingNow(replied.rows[0], replied.rows, waiting = true, approval = false))
        assertTrue("awaitingApproval reads it as a permission", Chat.askingNow(replied.rows[0], replied.rows, waiting = true, approval = true))
        val perm = thread(body(listOf(row("May I?", "permission" to mapOf("allow" to 1, "deny" to 2)), mapOf("text" to "go on")), options = null))
        assertTrue(Chat.askingNow(perm.rows[0], perm.rows, waiting = true, approval = false))
        // A reply that never went does not count.
        val failed = thread(body(listOf(row("Which one?"), mapOf("text" to "x", "delivery" to mapOf("state" to "could_not"))), options = null))
        assertTrue(Chat.askingNow(failed.rows[0], failed.rows, waiting = true, approval = false))
        // kosmos#11600 (decided on #11466): one held for Kosmos to send by itself counts, as on the iPhone. It shows
        // nothing under it, so it reads as sent, and the line would invite a second answer.
        val held = thread(body(listOf(row("Which one?"), mapOf("text" to "x", "delivery" to mapOf("state" to "held",
            "because" to "held: its input box holds text not yet sent; Kosmos sends it once the box is clear"))), options = null))
        assertNull(held.rows[1].notSent)
        assertFalse("CONTROL: it has not reached the agent", held.rows[1].reached)
        assertFalse("a held reply counts as a reply", Chat.askingNow(held.rows[0], held.rows, waiting = true, approval = false))
        assertTrue("a permission still waits on the computer", Chat.askingNow(held.rows[0], held.rows, waiting = true, approval = true))
        // The same reply, then never delivered: its row gains the miss note (#11472), and the line comes back.
        val missed = thread(body(listOf(row("Which one?"), mapOf("text" to "x", "delivery" to mapOf("state" to "could_not",
            "because" to "Kosmos kept it for a day and could not type it"))), options = null))
        assertEquals(Chat.failedWords, missed.rows[1].notSent)
        assertTrue("a missed reply brings the line back", Chat.askingNow(missed.rows[0], missed.rows, waiting = true, approval = false))
    }

    @Test fun theLineSaysWhereEachKindIsAnswered() {
        assertEquals(Chat.WayThrough.PERMISSION, Chat.askedWay(Chat.WayThrough.QUESTION, approval = true))
        assertEquals(Chat.WayThrough.QUESTION, Chat.askedWay(Chat.WayThrough.QUESTION, approval = false))
        assertEquals("Dana needs your permission. Answer it on your computer.", Chat.wayThroughLine(Chat.WayThrough.PERMISSION, "Dana", open = true))
        assertEquals("Dana asked you something. Reply here or on your computer.", Chat.wayThroughLine(Chat.WayThrough.QUESTION, "Dana", open = true))
        assertEquals("Dana asked for your permission.", Chat.wayThroughLine(Chat.WayThrough.PERMISSION, "Dana", open = false))
    }

    // MARK: the poller

    private class Stop : kotlinx.coroutines.CancellationException("script ran out")
    private class Mac(vararg script: BoardReply) {
        val asked = mutableListOf<BoardRequest>()
        val left = ArrayDeque(script.toList())
        val net: suspend (BoardRequest) -> BoardReply = { r -> left.removeFirstOrNull()?.also { asked.add(r) } ?: throw Stop() }
        fun posts() = asked.filter { it.method == "POST" && it.url.endsWith("/thread") }
    }
    private var clock = 1_000_000L
    private fun poller(m: Mac) = ChatPoller(mac, "dana", m.net, { "tok" }, now = { clock }, sleep = {})
    private fun got(b: Map<String, Any?>, etag: String = "e") = BoardReply(200, b, contentType = json, etag = etag)
    private val placed = BoardReply(200, mapOf("delivery" to mapOf("state" to "placed")), contentType = json)

    @Test fun aDenyOnlyPressSaysSoAndTheMacTypesOnlyTheNo() {
        val m = Mac(got(body(listOf(denyRow), options = null)), placed, got(body(listOf(mapOf("from" to "dana", "text" to "ok")), options = null)))
        val p = poller(m)
        runBlocking { p.readOnce() }
        val c = Chat.liveChoices(p.state.value.thread!!)!!
        assertEquals(Chat.PressResult.Sent, runBlocking { p.press(c.options[0], c) })
        val b = m.posts().single().body!!
        assertEquals("3", b["text"]); assertEquals("No", b["chose"]); assertEquals("May I?", b["asked"]); assertEquals(true, b["denyOnly"])
        assertNull(b["request"])
    }

    @Test fun aCardPressNamesItsRequest() {
        val m = Mac(got(body(listOf(row("May I?", "permission" to perm)))), placed, got(body(listOf(mapOf("from" to "dana", "text" to "ok")), options = null)))
        val p = poller(m)
        runBlocking { p.readOnce() }
        val c = Chat.liveChoices(p.state.value.thread!!)!!
        assertEquals(Chat.PressResult.Sent, runBlocking { p.press(c.options[2], c) })
        val b = m.posts().single().body!!
        assertEquals(hex, b["request"]); assertEquals("3", b["text"]); assertNull("a card Deny is not deny-only", b["denyOnly"])
    }

    @Test fun aDroppedNoIsNotPressedAndItsTagGoes() {
        val m = Mac(got(body(listOf(denyRow), options = null), etag = "d1"), BoardReply(0, null))
        val p = poller(m)
        runBlocking { p.readOnce() }
        val c = Chat.liveChoices(p.state.value.thread!!)!!
        assertEquals("d1", p.state.value.etag)
        runBlocking { p.readOnce() }   // no answer: no thread read, no No
        assertNull(Chat.liveChoices(p.state.value.thread!!))
        assertNull("the next read asks whole", p.state.value.etag)
        assertNull("a stale frame's press sends nothing", runBlocking { p.press(c.options[0], c) })
        assertEquals(0, m.posts().size)
    }

    @Test fun aDenyOnlyNoDroppedByAReopenOrARefusedReadDropsTheTagToo() {
        val m = Mac(got(body(listOf(denyRow), options = null), etag = "d1"))
        val p = poller(m)
        runBlocking { p.readOnce() }
        p.reopen()
        assertNull(p.state.value.thread!!.rows[0].denyOnly)
        assertNull("a reopen asks whole", p.state.value.etag)
        val m2 = Mac(got(body(listOf(denyRow), options = null), etag = "d1"), BoardReply(403, mapOf("error" to "no"), contentType = json))
        val p2 = poller(m2)
        runBlocking { p2.readOnce(); p2.readOnce() }
        assertNull(Chat.liveChoices(p2.state.value.thread!!))
        assertNull("a refused read asks whole", p2.state.value.etag)
        // Control: nothing to drop keeps the tag.
        val m3 = Mac(got(body(listOf(mapOf("from" to "dana", "text" to "hi")), options = null), etag = "k1"))
        val p3 = poller(m3)
        runBlocking { p3.readOnce() }
        p3.reopen()
        assertEquals("k1", p3.state.value.etag)
    }

    @Test fun aRefusalLineStaysWhileTheSameNoIsLiveAndGoesWhenItIsNot() {
        val refused = BoardReply(200, mapOf("delivery" to mapOf("state" to "could_not", "because" to "the prompt moved on")), contentType = json)
        val m = Mac(got(body(listOf(denyRow), options = null)), refused, got(body(listOf(denyRow), options = null)),
            got(body(listOf(mapOf("from" to "dana", "text" to "ok")), options = null)))
        val p = poller(m)
        runBlocking { p.readOnce() }
        val c = Chat.liveChoices(p.state.value.thread!!)!!
        assertTrue(runBlocking { p.press(c.options[0], c) } is Chat.PressResult.Refused)
        assertNotNull("the same No still live: the line stays", p.state.value.pressLine)
        runBlocking { p.readOnce() }
        assertNull("the prompt gone: the line goes", p.state.value.pressLine)
    }

    /** kosmos#10329 review: the other options' TalkBack name is the iPhone's (ChatChoices.swift, groupLabel). */
    @Test fun theOtherOptionsAreCalledOtherChoices() {
        assertEquals("Other choices", Chat.otherChoices)
    }
}

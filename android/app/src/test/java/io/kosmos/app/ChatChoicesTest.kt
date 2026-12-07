package io.kosmos.app

import io.kosmos.app.board.BoardReply
import io.kosmos.app.board.BoardRequest
import io.kosmos.app.board.Chat
import io.kosmos.app.board.ChatPoller
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.yield
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** kosmos#8046 slice A1 (kosmos#7016 on the iPhone): answering an agent's question in the native chat. */
class ChatChoicesTest {

    private val mac = "https://studio.kosmosplus.com/"
    private val json = "application/json"
    private val hex = "0123456789abcdef".repeat(4)

    private fun opt(n: Int, label: String, lasting: Boolean? = null): Map<String, Any> =
        if (lasting == null) mapOf("n" to n, "label" to label) else mapOf("n" to n, "label" to label, "lasting" to lasting)

    /** A thread body asking [asked] now, with [options], under the question [text]. */
    private fun asking(
        asked: String = "Which one?", options: List<Any> = listOf(opt(1, "Yes"), opt(2, "No")), text: String = "Pick.\nWhich one?",
        presence: String? = null, asking: Any = true, messages: List<Any> = listOf(mapOf("kind" to "question", "text" to "Which one?", "at" to "2026-12-05T10:00:00Z")),
    ): Map<String, Any?> = buildMap {
        put("messages", messages); put("olderCount", 0); put("options", options); put("asking", asking); put("asked", asked)
        put("question", mapOf("text" to text)); presence?.let { put("presence", it) }
    }

    // MARK: the pure rules

    @Test fun choicesComeOnlyWhereTheAgentAsksNowAndTheMacNamedTheQuestion() {
        val c = Chat.parseChoices(asking())!!
        assertEquals(listOf(Chat.ChoiceOption(1, "Yes", false), Chat.ChoiceOption(2, "No", false)), c.options)
        assertEquals("Which one?", c.asked)
        assertNull(c.request)
        assertNull(Chat.parseChoices(asking(asking = false)))
        assertNull("only a real true", Chat.parseChoices(asking(asking = "true")))
        assertNull(Chat.parseChoices(asking(asked = "")))
        assertNull("presence off: nothing can be typed", Chat.parseChoices(asking(presence = "off")))
        assertNotNull(Chat.parseChoices(asking(presence = "on")))
        assertNull(Chat.parseChoices(asking(options = emptyList())))
        // An option needs a whole number (never a boolean) and words; one that is not an object spoils the whole list.
        assertEquals(listOf(2), Chat.parseChoices(asking(options = listOf(mapOf("n" to true, "label" to "x"), opt(2, "No"))))!!.options.map { it.n })
        assertEquals(listOf(2), Chat.parseChoices(asking(options = listOf(mapOf("n" to 1.5, "label" to "x"), opt(2, "No"))))!!.options.map { it.n })
        assertEquals(listOf(1), Chat.parseChoices(asking(options = listOf(mapOf("n" to 1.0, "label" to "x"))))!!.options.map { it.n })
        assertNull(Chat.parseChoices(asking(options = listOf(opt(1, "Yes"), "2"))))
        assertEquals(listOf(true, false), Chat.parseChoices(asking(options = listOf(opt(1, "A", true), opt(2, "B", lasting = false))))!!.options.map { it.lasting })
    }

    @Test fun theKeyChangesWithTheHeaderAndTheOptionsButNotWithTheLinesBelowTheQuestion() {
        val base = Chat.parseChoices(asking(text = "Pick.\nWhich one?\n> 1 Yes\n  2 No"))!!.key
        assertEquals("the highlight below the question moves without a new question",
            base, Chat.parseChoices(asking(text = "Pick.\n  Which one?  \n  1 Yes\n> 2 No"))!!.key)
        assertFalse(base == Chat.parseChoices(asking(text = "Choose.\nWhich one?"))!!.key)
        assertFalse(base == Chat.parseChoices(asking(text = "Pick.\nWhich one?", options = listOf(opt(1, "Yes"), opt(2, "Maybe"))))!!.key)
        assertEquals("Pick.\nWhich one?", Chat.choiceHead("Pick.\n\tWhich one? \nrest", "Which one?"))
        assertEquals("a\nsays Which one? here", Chat.choiceHead("a\nsays Which one? here\nb", "Which one?"))
        assertEquals("", Chat.choiceHead("nothing here", "Which one?"))
    }

    @Test fun aPermissionsRequestIsTheMacsOwnValueOnTheLiveRow() {
        fun q(request: Any?, reported: Boolean = false) = mapOf("kind" to "question", "text" to "x", "reported" to reported, "permission" to mapOf("request" to request))
        assertEquals(hex, Chat.permissionRequest(listOf(q(hex))))
        assertNull("uppercase is not the Mac's", Chat.permissionRequest(listOf(q(hex.uppercase()))))
        assertNull(Chat.permissionRequest(listOf(q(hex + "0"))))
        assertNull("a reported row is past", Chat.permissionRequest(listOf(q(hex, reported = true))))
        assertEquals("the last such row", "f".repeat(64), Chat.permissionRequest(listOf(q(hex), q("f".repeat(64)))))
        assertEquals(hex, Chat.parseChoices(asking(messages = listOf(q(hex))))!!.request)
    }

    @Test fun onlyTheLiveUnreportedAskTakesTheButtons() {
        val read = Chat.readThread(BoardReply(200, asking(messages = listOf(
            mapOf("kind" to "question", "text" to "Which one?", "reported" to true),
            mapOf("kind" to "question", "text" to "May I?", "permission" to mapOf("allow" to 1, "deny" to 2)),
            mapOf("kind" to "question", "text" to "Which one?"),
            mapOf("from" to "dana", "text" to "hello"),
        )), contentType = json)) as Chat.ThreadRead.Got
        val t = read.thread
        assertNotNull(t.choices)
        assertEquals(listOf(false, false, true, false), t.rows.map { Chat.choicesFor(it, t) != null })
        assertEquals("an older permission keeps its line", Chat.WayThrough.PERMISSION, t.rows[1].wayThrough)
        assertNull(Chat.choicesFor(t.rows[2], Chat.withoutChoices(t)))
    }

    @Test fun aLivePermissionsOptionsAreDrawnOnItsOwnRowAndNeverUnderAnOlderQuestion() {
        fun rows(vararg r: Map<String, Any>) = (Chat.readThread(BoardReply(200, asking(messages = r.toList()), contentType = json)) as Chat.ThreadRead.Got).thread
        val q = mapOf("kind" to "question", "text" to "Which one?")
        // The live ask is a permission: its own row takes the card's choices; the older question takes nothing.
        val perm = rows(q, mapOf("kind" to "question", "text" to "May I?", "permission" to mapOf("allow" to 1, "deny" to 2, "request" to hex)))
        assertNotNull(perm.choices!!.request)
        assertEquals(listOf(false, true), perm.rows.map { Chat.choicesFor(it, perm) != null })
        // While a card is live the Mac puts `permission` on every unreported question row: still the live row alone.
        val p = mapOf("allow" to 1, "deny" to 2, "request" to hex)
        val every = rows(mapOf("kind" to "question", "text" to "Old?", "permission" to p), mapOf("kind" to "question", "text" to "May I?", "permission" to p))
        assertEquals(listOf(false, true), every.rows.map { Chat.choicesFor(it, every) != null })
        // A deny-only permission row live: its No on that row only.
        val deny = rows(q, mapOf("kind" to "question", "text" to "May I?", "denyOnly" to mapOf("n" to 2, "label" to "No", "asked" to "May I?")))
        assertEquals(listOf(false, true), deny.rows.map { Chat.choicesFor(it, deny) != null })
        // Two unreported questions: only the live (last) one draws the buttons, never the older one's words.
        val two = rows(mapOf("kind" to "question", "text" to "Old?"), q)
        assertEquals(listOf(false, true), two.rows.map { Chat.choicesFor(it, two) != null })
        // Control: the live ask is the question, after a reported permission.
        val asks = rows(mapOf("kind" to "question", "text" to "May I?", "permission" to mapOf("allow" to 1, "deny" to 2), "reported" to true), q)
        assertEquals(listOf(false, true), asks.rows.map { Chat.choicesFor(it, asks) != null })
    }

    @Test fun aPressTypesTheDigitAndNamesTheQuestion() {
        val c = Chat.parseChoices(asking(messages = listOf(mapOf("kind" to "question", "text" to "x", "permission" to mapOf("request" to hex)))))!!
        val r = Chat.pressRequest(mac, "dana", "tok", Chat.ChoiceOption(2, "No", false), c)!!
        assertEquals("POST", r.method)
        assertEquals("https://studio.kosmosplus.com/api/agent/dana/thread", r.url)
        assertEquals(mapOf("text" to "2", "chose" to "No", "asked" to "Which one?", "request" to hex), r.body)
        assertEquals(Chat.sendTimeoutMs, r.timeoutMs)
        val lasting = Chat.pressRequest(mac, "dana", "tok", Chat.ChoiceOption(3, "Always", true), Chat.parseChoices(asking())!!)!!
        assertEquals(mapOf("text" to "3", "chose" to "Always", "asked" to "Which one?", "lasting" to true), lasting.body)
        assertNull("no gate session", Chat.pressRequest(mac, "dana", null, Chat.ChoiceOption(1, "Yes", false), c))
        assertNull(Chat.pressRequest(mac, "../x", "tok", Chat.ChoiceOption(1, "Yes", false), c))
    }

    @Test fun onlyPlacedIsSentAndCouldNotTypedNothing() {
        fun r(status: Int, body: Map<String, Any?>?) = Chat.pressResult(BoardReply(status, body, contentType = json))
        assertEquals(Chat.PressResult.NotSure(Chat.choiceUnsure), r(0, null))
        assertEquals(Chat.PressResult.NotSure(Chat.choiceUnsure), r(503, mapOf("error" to "down")))
        assertEquals(Chat.PressResult.Refused("Busy."), r(409, mapOf("error" to "busy")))
        assertEquals(Chat.PressResult.Refused("That did not go; try again."), r(400, null))
        assertEquals(Chat.PressResult.Sent, r(200, mapOf("delivery" to mapOf("state" to "placed"))))
        assertEquals(Chat.PressResult.Refused("The menu closed."), r(200, mapOf("delivery" to mapOf("state" to "could_not", "because" to "the menu closed"))))
        assertEquals(Chat.PressResult.Refused("That did not go; try again."), r(200, mapOf("delivery" to mapOf("state" to "could_not"))))
        assertEquals(Chat.PressResult.NotSure(Chat.choiceUnsure + " It is slow."), r(200, mapOf("delivery" to mapOf("state" to "unconfirmed", "because" to "it is slow"))))
        assertEquals(Chat.PressResult.NotSure(Chat.choiceUnsure), r(200, emptyMap()))
        assertFalse(Chat.PressResult.Refused("x").mayHaveSent)
        assertTrue(Chat.PressResult.NotSure("x").mayHaveSent)
        assertTrue(Chat.PressResult.Sent.mayHaveSent)
    }

    @Test fun whatTheButtonsShowNow() {
        val plain = Chat.ChoicesPart.Plain
        val main = Chat.ChoicesPart.Main(allow = 1, deny = 2)
        val sure = { n: Int -> Chat.Answered("k", 0, sure = true, n = n) }
        assertEquals(Chat.ChoicesState(), Chat.choicesState(plain, false, false, null, null, false))
        assertEquals(Chat.ChoicesState(off = true, note = Chat.choiceSending), Chat.choicesState(plain, true, false, null, null, false))
        assertEquals(Chat.ChoicesState(off = true), Chat.choicesState(Chat.ChoicesPart.More, true, false, null, null, false))
        assertEquals("a typed send in the air", Chat.ChoicesState(off = true), Chat.choicesState(plain, false, true, null, null, false))
        assertEquals(Chat.ChoicesState(off = true, note = "Sent."), Chat.choicesState(plain, false, false, sure(2), null, false))
        assertEquals(Chat.ChoicesState(off = true, note = "Allowed.", settled = true), Chat.choicesState(main, false, false, sure(1), null, false))
        assertEquals(Chat.ChoicesState(off = true, note = "Denied.", settled = true), Chat.choicesState(main, false, false, sure(2), null, false))
        assertEquals(Chat.ChoicesState(off = true, note = "Sent."), Chat.choicesState(main, false, false, sure(3), null, false))
        assertEquals(Chat.ChoicesState(armedN = 3, note = Chat.choiceArmNote), Chat.choicesState(plain, false, false, null, 3, false))
        assertEquals(Chat.ChoicesState(note = Chat.choiceUnsure, danger = true), Chat.choicesState(plain, false, false, null, null, true))
        assertEquals("an unsure answer keeps the buttons off with no note", Chat.ChoicesState(off = true),
            Chat.choicesState(plain, false, false, Chat.Answered("k", 0, sure = false, n = 1), null, false))
    }

    @Test fun aLastingChoiceNeedsASecondPressWithinFifteenSeconds() {
        val lasting = Chat.ChoiceOption(3, "Always", true)
        assertEquals(Chat.ArmStep.Send, Chat.armStep(null, Chat.ChoiceOption(1, "Yes", false), "k", 0))
        val first = Chat.armStep(null, lasting, "k", 1_000) as Chat.ArmStep.Arm
        val armed = first.armed
        assertEquals("a double-tap is one gesture", Chat.ArmStep.Ignore, Chat.armStep(armed, lasting, "k", 1_500))
        assertEquals(Chat.ArmStep.Send, Chat.armStep(armed, lasting, "k", 1_600))
        assertEquals(Chat.ArmStep.Send, Chat.armStep(armed, lasting, "k", 15_999))
        assertEquals("too late: armed again", Chat.ArmStep.Arm(Chat.Armed("k", 3, 16_000)), Chat.armStep(armed, lasting, "k", 16_000))
        assertEquals("another question", Chat.ArmStep.Arm(Chat.Armed("k2", 3, 2_000)), Chat.armStep(armed, lasting, "k2", 2_000))
        assertEquals(Chat.ArmStep.Arm(Chat.Armed("k", 4, 2_000)), Chat.armStep(armed, Chat.ChoiceOption(4, "Never", true), "k", 2_000))
        assertTrue(Chat.isArmed(armed, 3, "k", 15_999))
        assertFalse(Chat.isArmed(armed, 3, "k", 16_000))
        assertFalse(Chat.isArmed(armed, 3, "k2", 2_000))
        assertNotNull(Chat.answeredNow(Chat.Answered("k", 0, true, 1), "k", 5_999))
        assertNull(Chat.answeredNow(Chat.Answered("k", 0, true, 1), "k", 6_000))
        assertNull(Chat.answeredNow(Chat.Answered("k", 0, true, 1), "k2", 0))
    }

    @Test fun theScreenReadsTheButtonsAgainstThePollersClock() {
        val c = Chat.parseChoices(asking(options = listOf(opt(1, "Yes"), opt(2, "Always", true))))!!
        val sure = Chat.Answered(c.key, 1_000, sure = true, n = 1)
        // A typed send in the air turns the buttons off with no line; a press in the air says Sending.
        assertEquals(Chat.ChoicesState(off = true), Chat.shownChoicesState(c, false, true, null, null, null, 1_000))
        assertEquals(Chat.ChoicesState(off = true, note = Chat.choiceSending), Chat.shownChoicesState(c, true, false, null, null, null, 1_000))
        // The answered lock holds until it runs out, then the buttons come back on.
        assertEquals(Chat.ChoicesState(off = true, note = "Sent."), Chat.shownChoicesState(c, false, false, sure, null, null, 1_000 + Chat.answeredLockMs - 1))
        assertEquals(Chat.ChoicesState(), Chat.shownChoicesState(c, false, false, sure, null, null, 1_000 + Chat.answeredLockMs))
        assertEquals("another question's lock does not hold this one", Chat.ChoicesState(),
            Chat.shownChoicesState(c, false, false, sure.copy(key = "other"), null, null, 1_000))
        // The armed choice is this question's own option, until its window runs out.
        val armed = Chat.Armed(c.key, 2, 1_000)
        assertEquals(Chat.ChoicesState(armedN = 2, note = Chat.choiceArmNote), Chat.shownChoicesState(c, false, false, null, armed, null, 1_000 + Chat.armWindowMs - 1))
        assertEquals(Chat.ChoicesState(), Chat.shownChoicesState(c, false, false, null, armed, null, 1_000 + Chat.armWindowMs))
        assertEquals(Chat.ChoicesState(note = Chat.choiceUnsure, danger = true), Chat.shownChoicesState(c, false, false, null, null, c.key, 1_000))
        assertEquals(Chat.ChoicesState(), Chat.shownChoicesState(c, false, false, null, null, "other", 1_000))
        // When the screen must draw them again: the soonest end still ahead, and nothing once both have passed.
        assertEquals(1_000 + Chat.answeredLockMs, Chat.choicesChangeAt(armed, sure, 1_000))
        assertEquals(1_000 + Chat.armWindowMs, Chat.choicesChangeAt(armed, sure, 1_000 + Chat.answeredLockMs))
        assertNull(Chat.choicesChangeAt(armed, sure, 1_000 + Chat.armWindowMs))
        assertNull(Chat.choicesChangeAt(null, null, 0))
    }

    // MARK: the composer's Send (Chat.submit, which ChatScreen calls)

    /** A box, a hold that reports a press in the air, and a send; [sendOk] false stands for a send the poller refused. */
    private class Composer(var draft: String, var pressing: Boolean = false, val sendOk: () -> Boolean = { true }) {
        val sent = mutableListOf<String>()
        var holds = 0
        var onSend: () -> Unit = {}
        suspend fun submit() = Chat.submit({ draft }, { draft = it }, { if (pressing) { holds++; true } else false },
            { t -> onSend(); sent.add(t); sendOk() })
    }

    @Test fun aSendWaitsInTheBoxWhileAPressIsInTheAir() = runBlocking {
        val c = Composer("hello", pressing = true)
        assertNull(c.submit())
        assertEquals("the box is not touched, so nothing takes the wait line away", "hello", c.draft)
        assertEquals(emptyList<String>(), c.sent)
        assertEquals(1, c.holds)
        // Control: no press, the words go and the box empties.
        val d = Composer("hello")
        assertNull(d.submit())
        assertEquals("", d.draft)
        assertEquals(listOf("hello"), d.sent)
        assertEquals(0, d.holds)
    }

    @Test fun aPressThatStartsWhileTheWordsGoPutsThemBackAndSaysWhyAgain() = runBlocking {
        val c = Composer("hello", sendOk = { false })
        c.onSend = { c.pressing = true }   // the press went into the air between the tap and the send
        c.submit()
        assertEquals("hello", c.draft)
        assertEquals("said again after the refill", 1, c.holds)
        // Typed meanwhile: the new words stay, nothing is put back over them.
        val d = Composer("hello", sendOk = { false })
        d.onSend = { d.draft = "new"; d.pressing = true }
        d.submit()
        assertEquals("new", d.draft)
        assertEquals(0, d.holds)
    }

    @Test fun wordsTooLongSayWhyAndAnEmptyBoxDoesNothing() = runBlocking {
        val c = Composer("x".repeat(Chat.maxMessage + 1))
        assertEquals(Chat.tooLongLine, c.submit())
        assertEquals(Chat.maxMessage + 1, c.draft.length)
        assertEquals(emptyList<String>(), c.sent)
        val e = Composer("   ", pressing = true)
        assertNull(e.submit())
        assertEquals("nothing to send says nothing, press or not", 0, e.holds)
    }

    // MARK: the press, sequenced by the poller

    private class Stop : CancellationException("script ran out")

    private class Mac(vararg script: BoardReply) {
        val asked = mutableListOf<BoardRequest>()
        val left = ArrayDeque(script.toList())
        val net: suspend (BoardRequest) -> BoardReply = { r -> left.removeFirstOrNull()?.also { asked.add(r) } ?: throw Stop() }
        fun posts() = asked.filter { it.method == "POST" && it.url.endsWith("/thread") }
    }

    private var clock = 1_000_000L
    private fun poller(m: Mac, cookie: String? = "tok") = ChatPoller(mac, "dana", m.net, { cookie }, now = { clock }, sleep = {})
    private fun got(body: Map<String, Any?>, etag: String = "e") = BoardReply(200, body, contentType = json, etag = etag)
    private val placed = BoardReply(200, mapOf("delivery" to mapOf("state" to "placed")), contentType = json)
    private val notAsking = mapOf<String, Any?>("messages" to listOf(mapOf("from" to "dana", "text" to "thanks")), "olderCount" to 0)

    /** A poller whose last read showed the question (read once, not run, so nothing is marked seen). */
    private fun shown(m: Mac): Pair<ChatPoller, Chat.Choices> {
        val p = poller(m)
        runBlocking { p.readOnce() }
        return p to p.state.value.thread!!.choices!!
    }

    @Test fun aPressAnswersAndTheButtonsStayOffWhileTheNextReadMayStillShowTheQuestion() {
        val m = Mac(got(asking()), placed, got(asking()))
        val (p, c) = shown(m)
        val result = runBlocking { p.press(c.options[1], c) }
        assertEquals(Chat.PressResult.Sent, result)
        assertEquals(mapOf("text" to "2", "chose" to "No", "asked" to "Which one?"), m.posts().single().body)
        assertEquals("read again straight after", 3, m.asked.size)
        val s = p.state.value
        assertFalse(s.pressing)
        assertEquals(Chat.Answered(c.key, clock, sure = true, n = 2), s.answered)
        assertNull(s.pressLine)
        // A second press inside the lock asks nothing; after it, the same question can be pressed again.
        clock += Chat.answeredLockMs - 1
        assertNull(runBlocking { p.press(c.options[0], c) })
        assertEquals(1, m.posts().size)
        clock += 1
        m.left.addAll(listOf(placed, got(asking())))
        assertEquals(Chat.PressResult.Sent, runBlocking { p.press(c.options[0], c) })
        assertEquals(2, m.posts().size)
    }

    @Test fun aLastingChoiceIsSentOnlyOnItsSecondPress() {
        val m = Mac(got(asking(options = listOf(opt(1, "Yes"), opt(2, "Always", true)))), placed, got(notAsking))
        val (p, c) = shown(m)
        assertNull(runBlocking { p.press(c.options[1], c) })
        assertEquals("the first press only arms it", 0, m.posts().size)
        assertEquals(Chat.Armed(c.key, 2, clock), p.state.value.armed)
        clock += 300
        assertNull("a double-tap", runBlocking { p.press(c.options[1], c) })
        clock += 700
        assertEquals(Chat.PressResult.Sent, runBlocking { p.press(c.options[1], c) })
        assertEquals(true, m.posts().single().body!!["lasting"])
        assertNull(p.state.value.armed)
    }

    @Test fun aRefusedPressBringsTheButtonsBackAndSaysWhyUntilTheQuestionChanges() {
        val refused = BoardReply(200, mapOf("delivery" to mapOf("state" to "could_not", "because" to "the menu closed")), contentType = json)
        val m = Mac(got(asking()), refused, got(asking(), etag = "e2"))
        val (p, c) = shown(m)
        assertEquals(Chat.PressResult.Refused("The menu closed."), runBlocking { p.press(c.options[0], c) })
        val s = p.state.value
        assertNull("nothing was typed: no lock", s.answered)
        // The read straight after showed the same question: the line stays.
        assertEquals("The menu closed.", s.pressLine)
        assertEquals(c.key, s.pressLineKey)
        // Another question (or none) on the next read: the line goes.
        m.left.add(got(asking(asked = "Which two?", text = "Which two?")))
        runBlocking { p.readOnce() }
        assertNull(p.state.value.pressLine)
    }

    @Test fun aPressThatMayHaveGoneSaysSoInTheDangerLine() {
        val m = Mac(got(asking()), BoardReply(0, null), got(asking()))
        val (p, c) = shown(m)
        assertEquals(Chat.PressResult.NotSure(Chat.choiceUnsure), runBlocking { p.press(c.options[0], c) })
        val s = p.state.value
        assertEquals(c.key, s.unsureKey)
        assertEquals(Chat.choiceUnsure, s.pressLine)
        assertEquals(Chat.Answered(c.key, clock, sure = false, n = 1), s.answered)
    }

    @Test fun noGateSessionHandsBackAndAnUnreadableCookieJarSaysTheComputerIsNotAnswering() {
        val m = Mac(got(asking()), got(asking()))
        var cookie: () -> String? = { "tok" }
        val p = ChatPoller(mac, "dana", m.net, { cookie() }, now = { clock }, sleep = {})
        runBlocking { p.readOnce() }
        val c = p.state.value.thread!!.choices!!
        // A jar that throws is a hiccup, not an ended session: nothing sent, the buttons back, the computer named.
        cookie = { throw IllegalStateException("no WebView provider") }
        assertEquals(Chat.PressResult.Refused("Studio isn't answering. Try again in a moment."), runBlocking { p.press(c.options[0], c, macName = "Studio") })
        assertFalse(p.state.value.signedOut)
        assertNull(p.state.value.answered)
        // The read after it failed too, so the buttons went: a press on them now (a stale frame) sends nothing.
        assertNull(p.state.value.thread!!.choices)
        cookie = { "tok" }
        val line = p.state.value.pressLine
        assertEquals("Studio isn't answering. Try again in a moment.", line)
        assertNull(runBlocking { p.press(c.options[0], c, macName = "Studio") })
        assertEquals("the stale press changes nothing, the refusal's line included", line, p.state.value.pressLine)
        assertFalse(p.state.value.pressing)
        assertEquals(0, m.posts().size)
        // Control: a read brings them back, and the press is taken again.
        runBlocking { p.readOnce() }
        assertEquals(c.key, p.state.value.thread!!.choices!!.key)
        // No session at all: signed out, as a read with none is, so the host hands back to sign in.
        cookie = { null }
        assertNull(runBlocking { p.press(c.options[0], c, macName = "Studio") })
        assertTrue(p.state.value.signedOut)
        assertEquals(0, m.posts().size)
    }

    @Test fun anEndedSessionOnAPressHandsBack() {
        val m = Mac(got(asking()), BoardReply(401, null, contentType = json))
        val (p, c) = shown(m)
        assertNull(runBlocking { p.press(c.options[0], c) })
        assertTrue(p.state.value.signedOut)
        assertNull(p.state.value.answered)
        assertEquals("no read with the dead session", 2, m.asked.size)
    }

    @Test fun aTypedSendWaitsWhileAPressIsInTheAirAndAPressWaitsForATypedSend() = runBlocking {
        val gate = CompletableDeferred<BoardReply>()
        val asked = mutableListOf<BoardRequest>()
        val script = ArrayDeque(listOf(got(asking())))
        val p = ChatPoller(mac, "dana", { r -> asked.add(r); if (r.body?.get("chose") != null || r.body?.get("text") == "hi") gate.await() else script.removeFirst() },
            { "tok" }, now = { clock }, sleep = {})
        p.readOnce()
        val c = p.state.value.thread!!.choices!!
        val press = launch { p.press(c.options[0], c) }
        yield()
        assertTrue(p.state.value.pressing)
        // The words go back in the box, and the line says why; nothing is posted.
        assertFalse(p.send("hello"))
        assertEquals(Chat.choiceWaitLine, p.state.value.note)
        assertEquals(1, asked.count { it.method == "POST" })
        script.add(got(notAsking))
        gate.complete(placed)
        press.join()
        assertNull("the wait line goes once the press has", p.state.value.note)
        // A typed send in the air: a press does nothing.
        val gate2 = CompletableDeferred<BoardReply>()
        val p2 = ChatPoller(mac, "dana", { r -> if (r.method == "POST") gate2.await() else got(asking()) }, { "tok" }, now = { clock }, sleep = {})
        p2.readOnce()
        val c2 = p2.state.value.thread!!.choices!!
        val send = launch { p2.send("hi") }
        yield()
        assertTrue(p2.state.value.sending)
        assertNull(p2.press(c2.options[0], c2))
        assertFalse(p2.state.value.pressing)
        gate2.complete(BoardReply(200, mapOf("delivery" to mapOf("state" to "placed"), "at" to "2026-12-05T10:00:05Z"), contentType = json))
        send.join()
    }

    @Test fun aTryAgainWaitsForAPressInTheAirAndSaysWhy() = runBlocking {
        val gate = CompletableDeferred<BoardReply>()
        val asked = mutableListOf<BoardRequest>()
        val reads = ArrayDeque(listOf(got(asking())))
        // A failed send to try again: the Mac refused it with a reason, so a Try again goes straight out (no read first).
        val p = ChatPoller(mac, "dana", { r ->
            asked.add(r)
            when {
                r.body?.get("chose") != null -> gate.await()
                r.method == "POST" -> BoardReply(409, mapOf("error" to "busy"), contentType = json)
                else -> reads.removeFirstOrNull() ?: got(asking())
            }
        }, { "tok" }, now = { clock }, sleep = {})
        p.readOnce()
        assertTrue(p.send("hello"))
        val failed = p.state.value.pending.single()
        assertTrue(failed.failed)
        val c = p.state.value.thread!!.choices!!
        val press = launch { p.press(c.options[0], c) }
        yield()
        val postsBefore = asked.count { it.method == "POST" }
        p.retryPending(failed.id)
        assertEquals("nothing typed while the press is in the air", postsBefore, asked.count { it.method == "POST" })
        assertEquals(Chat.choiceWaitLine, p.state.value.note)
        // A kept row's Try again (offered: failed, sendable again, the newest of the person's) waits the same way.
        p.clearNote()
        p.retryRow(Chat.Row("r", "2026-12-05T10:00:01Z", null, "x", Chat.Who.PERSON, notSent = Chat.failedWords,
            resendable = true, retryable = true))
        assertEquals(postsBefore, asked.count { it.method == "POST" })
        assertEquals(Chat.choiceWaitLine, p.state.value.note)
        // A Try again on nothing offered says nothing about the press (the offer is checked first).
        p.clearNote()
        p.retryPending("no such send")
        p.retryRow(Chat.Row("r", "2026-12-05T10:00:01Z", null, "x", Chat.Who.PERSON))
        assertNull(p.state.value.note)
        // Control: once the press has gone, the same Try again goes out.
        gate.complete(placed)
        press.join()
        assertFalse(p.holdForPress())
        p.retryPending(failed.id)
        assertEquals(postsBefore + 1, asked.count { it.method == "POST" })
    }

    @Test fun aPressThatLandsWhileATryAgainReadsItsSessionStopsTheTryAgain() = runBlocking {
        // The app's session read suspends (Dispatchers.IO): gate it, so a press can land inside it.
        val cookieGate = CompletableDeferred<Unit>()
        var gateNext = false
        val pressGate = CompletableDeferred<BoardReply>()
        val asked = mutableListOf<BoardRequest>()
        val p = ChatPoller(mac, "dana", { r ->
            asked.add(r)
            when {
                r.body?.get("chose") != null -> pressGate.await()
                r.method == "POST" -> placed
                else -> got(asking())
            }
        }, { if (gateNext) { gateNext = false; cookieGate.await() }; "tok" }, now = { clock }, sleep = {})
        p.readOnce()
        val c = p.state.value.thread!!.choices!!
        val row = Chat.Row("r", "2026-12-05T10:00:01Z", null, "x", Chat.Who.PERSON, notSent = Chat.failedWords,
            resendable = true, retryable = true)
        gateNext = true
        val retry = launch { p.retryRow(row) }
        yield()   // the Try again waits on its session read
        assertTrue(p.state.value.flying.isEmpty())
        val press = launch { p.press(c.options[0], c) }
        yield()   // the press passed its guard (nothing flying yet) and is in the air
        assertTrue(p.state.value.pressing)
        cookieGate.complete(Unit)
        retry.join()
        assertEquals("only the key went, never the paste with it", 1, asked.count { it.method == "POST" })
        assertEquals(Chat.choiceWaitLine, p.state.value.note)
        assertTrue(p.state.value.flying.isEmpty())
        pressGate.complete(placed)
        press.join()
        // Control: with no press in the air, the same Try again goes out.
        clock += Chat.answeredLockMs
        p.retryRow(row)
        assertEquals(1, asked.count { it.method == "POST" && it.body?.get("chose") == null })
    }

    @Test fun aPressCancelledPartWayTurnsTheButtonsBackOnAndRecordsNoAnswer() = runBlocking {
        val gate = CompletableDeferred<BoardReply>()
        val p = ChatPoller(mac, "dana", { r -> if (r.method == "POST") gate.await() else got(asking()) }, { "tok" }, now = { clock }, sleep = {})
        p.readOnce()
        val c = p.state.value.thread!!.choices!!
        val press = launch { p.press(c.options[0], c) }
        yield()
        assertTrue(p.state.value.pressing)
        press.cancel()
        press.join()
        assertFalse(p.state.value.pressing)
        assertNull(p.state.value.answered)
        assertNull(p.state.value.pressLine)
    }

    @Test fun reopeningTakesAwayTheLastOpeningsPressLineAndArmButKeepsTheLock() {
        val q = asking(options = listOf(opt(1, "Yes"), opt(2, "Always", true)))
        // The read after the press shows the same question, so its line stays until the chat is opened again.
        val m = Mac(got(q), BoardReply(0, null), got(q))
        val (p, c) = shown(m)
        runBlocking { p.press(c.options[0], c) }
        assertEquals(Chat.choiceUnsure, p.state.value.pressLine)
        clock += Chat.answeredLockMs
        runBlocking { p.press(c.options[1], c) }   // arms the lasting one
        assertNotNull(p.state.value.armed)
        val lock = p.state.value.answered
        p.reopen()
        val s = p.state.value
        assertNull(s.pressLine)
        assertNull(s.pressLineKey)
        assertNull(s.unsureKey)
        assertNull(s.armed)
        assertEquals(lock, s.answered)
    }

    @Test fun noThreadReadNoButtons() {
        // An unanswered read takes the buttons away and the next read asks for the window whole (no ETag).
        val m = Mac(got(asking(), etag = "e1"), BoardReply(0, null))
        val (p, _) = shown(m)
        runBlocking { p.readOnce() }
        assertNull(p.state.value.thread!!.choices)
        assertNull(p.state.value.etag)
        // A refused read the same (a whole window was shown, so the rows stay).
        val m2 = Mac(got(asking(), etag = "e1"), BoardReply(403, mapOf("error" to "no"), contentType = json))
        val (p2, _) = shown(m2)
        runBlocking { p2.readOnce() }
        assertNull(p2.state.value.thread!!.choices)
        assertEquals(1, p2.state.value.thread!!.rows.size)
        assertNull(p2.state.value.etag)
        // Opening the chat again: the kept rows, no buttons until a read.
        val m3 = Mac(got(asking(), etag = "e1"))
        val (p3, _) = shown(m3)
        p3.reopen()
        assertNull(p3.state.value.thread!!.choices)
        assertNull(p3.state.value.etag)
        // Control: a read that does not ask keeps its tag (nothing was dropped).
        val m4 = Mac(got(notAsking, etag = "e1"), BoardReply(0, null))
        val p4 = poller(m4)
        runBlocking { p4.readOnce(); p4.readOnce() }
        assertEquals("e1", p4.state.value.etag)
    }
}

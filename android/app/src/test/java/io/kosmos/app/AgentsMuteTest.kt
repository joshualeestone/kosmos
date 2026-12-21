package io.kosmos.app

import io.kosmos.app.board.Agents
import io.kosmos.app.board.AgentsPoller
import io.kosmos.app.board.BoardBytes
import io.kosmos.app.board.BoardReply
import io.kosmos.app.board.BoardRequest
import kotlinx.coroutines.awaitCancellation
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

/**
 * kosmos#11485 slice 2b: muting one agent's notifications from Android, as the iPhone's LogicTests section "muting an
 * agent from the phone" pins it: the row's level, the request, the words, the hold against a late read, a save that
 * fails going back, and a failure note that clears itself once the list agrees.
 */
class AgentsMuteTest {

    private val mac = "https://studio.kosmosplus.com/"
    private val json = "application/json"

    private fun row(session: String, notify: String? = null): Map<String, Any?> =
        mapOf("sessionName" to session, "state" to "idle") + (if (notify != null) mapOf("notify" to notify) else emptyMap())

    private fun list(vararg rows: Map<String, Any?>) = BoardReply(200, mapOf("agents" to rows.toList()), contentType = json)

    /** A list for [mac] holding dana and cleo, as read. */
    private fun listed(danaMuted: Boolean = false): Agents.TabState {
        val read = Agents.afterRead(
            Agents.TabState(seenMac = mac), mac,
            list(row("dana", if (danaMuted) "muted" else "all"), row("cleo", "all")), 1_000L,
        )
        assertEquals("premise: the list is up", mac, read.state.listMac)
        return read.state
    }

    private fun saved(vararg names: String) = BoardReply(200, mapOf("ok" to true, "muted" to names.toList()), contentType = json)

    @Test fun theRowSaysWhetherItIsMuted() {
        val agents = Agents.parseAgents(mapOf("agents" to listOf(row("dana", "muted"), row("cleo", "all"), row("oz"))))!!
        assertEquals(listOf(true, false, false), agents.map { it.muted })
    }

    @Test fun theRequestIsTheDesktopsPut() {
        val r = Agents.muteRequest(mac, "tok", "dana", muted = true)!!
        assertEquals("PUT", r.method)
        assertEquals(mac + "api/agent-notify", r.url)
        assertEquals(mapOf("name" to "dana", "notify" to "muted"), r.body)
        assertEquals("unmuting saves all", "all", Agents.muteRequest(mac, "tok", "dana", muted = false)!!.body!!["notify"])
        assertNull("not an agent's session name: nothing is sent", Agents.muteRequest(mac, "tok", "../x", muted = true))
    }

    @Test fun theAnswersList() {
        assertEquals(setOf("dana"), Agents.parseMuted(mapOf("ok" to true, "muted" to listOf("dana"))))
        assertEquals(emptySet<String>(), Agents.parseMuted(mapOf("ok" to true, "muted" to emptyList<String>())))
        assertNull(Agents.parseMuted(mapOf("ok" to false, "muted" to listOf("dana"))))
        assertNull(Agents.parseMuted(mapOf("ok" to true)))
        assertNull(Agents.parseMuted(mapOf("ok" to true, "muted" to listOf("dana", 3))))
        assertNull(Agents.parseMuted(null))
    }

    @Test fun theWordsWhenItDoesNotSave() {
        assertEquals("That could not be saved: 500 agents are muted already. Unmute one first.",
            Agents.muteFailure(true, 400, mapOf("error" to "too many muted agents")))
        assertEquals("Notifications cannot be changed right now: Kosmos cannot read or save its list of muted agents.",
            Agents.muteFailure(true, 500, null))
        val older = "This computer's Kosmos cannot mute an agent yet. Update Kosmos on it, then try again."
        assertEquals(older, Agents.muteFailure(true, 404, null))
        assertEquals(older, Agents.muteFailure(false, 405, null))
        assertEquals("That agent could not be muted. Try again in a moment.", Agents.muteFailure(true, 0, null))
        assertEquals("That agent could not be unmuted. Try again in a moment.", Agents.muteFailure(false, 400, mapOf("error" to "x")))
    }

    @Test fun aPressShowsAtOnceAndOneSaveAtATime() {
        val s = Agents.muteStarted(listed(), "dana", want = true, now = 2_000L)!!
        assertTrue(Agents.isMuted(s, "dana"))
        assertTrue("dana" in s.muting)
        assertNull("a second press while it saves is ignored", Agents.muteStarted(s, "dana", want = false, now = 2_100L))
        assertNull("no list, nothing to save against", Agents.muteStarted(Agents.TabState(), "dana", want = true, now = 2_000L))
    }

    // A 200 whose body is not the saved list (an older Mac's page, or a garbled answer) is not taken as saved.
    @Test fun aTwoHundredThatIsNotTheListIsNotSaved() {
        val pressed = Agents.muteStarted(listed(), "dana", want = true, now = 2_000L)!!
        val page = BoardReply(200, null, contentType = "text/html")
        val s = Agents.muteAnswered(pressed, mac, "dana", pressed.muting.getValue("dana"), want = true, reply = page, now = 2_500L)
        assertFalse("shown as not muted", Agents.isMuted(s, "dana"))
        assertEquals("dana", s.muteNote?.session)
        assertTrue("the gate's sign-in page is a sign-out", s.muteNote!!.words.contains("signed you out"))
        val garbled = Agents.muteAnswered(pressed, mac, "dana", pressed.muting.getValue("dana"), want = true,
            reply = BoardReply(200, mapOf("ok" to true), contentType = json), now = 2_500L)
        assertFalse("control: a JSON 200 that is not the list is not a sign-out", garbled.muteNote!!.words.contains("signed you out"))
    }

    // A note about one agent stays when another agent's bell is pressed.
    @Test fun aPressKeepsAnotherAgentsNote() {
        val pressed = Agents.muteStarted(listed(), "dana", want = true, now = 2_000L)!!
        val failed = Agents.muteAnswered(pressed, mac, "dana", pressed.muting.getValue("dana"), want = true,
            reply = BoardReply(500, null, contentType = json), now = 2_500L)
        assertEquals("dana", failed.muteNote?.session)
        assertEquals("dana", Agents.muteStarted(failed, "cleo", want = true, now = 2_600L)!!.muteNote?.session)
        assertNull("its own press puts it away", Agents.muteStarted(failed, "dana", want = true, now = 2_600L)!!.muteNote)
    }

    // ...and stays when that other agent's save then succeeds.
    @Test fun aSaveKeepsAnotherAgentsNote() {
        val pressed = Agents.muteStarted(listed(), "dana", want = true, now = 2_000L)!!
        val failed = Agents.muteAnswered(pressed, mac, "dana", pressed.muting.getValue("dana"), want = true,
            reply = BoardReply(500, null, contentType = json), now = 2_500L)
        val cleo = Agents.muteStarted(failed, "cleo", want = true, now = 2_600L)!!
        val s = Agents.muteAnswered(cleo, mac, "cleo", cleo.muting.getValue("cleo"), want = true, reply = saved("cleo"), now = 2_700L)
        assertTrue("premise: cleo's save took", s.feed.agents.first { it.session == "cleo" }.muted)
        assertEquals("cleo's save must keep dana's note", "dana", s.muteNote?.session)
    }

    // A 200 whose list does not hold the level asked for: the row takes the saved level, held, and a note says so.
    @Test fun aSavedListThatDisagreesShowsTheSavedLevel() {
        val pressed = Agents.muteStarted(listed(), "dana", want = true, now = 2_000L)!!
        val s = Agents.muteAnswered(pressed, mac, "dana", pressed.muting.getValue("dana"), want = true, reply = saved(), now = 2_500L)
        assertFalse("the row shows what was saved", s.feed.agents.first { it.session == "dana" }.muted)
        assertFalse("held at the saved level", Agents.isMuted(s, "dana"))
        assertEquals("That agent could not be muted. Try again in a moment.", s.muteNote?.words)
    }

    @Test fun aSaveTheRowTakesAndOnlyThatRow() {
        val pressed = Agents.muteStarted(listed(), "dana", want = true, now = 2_000L)!!
        val s = Agents.muteAnswered(pressed, mac, "dana", pressed.muting.getValue("dana"), want = true, reply = saved("dana"), now = 2_500L)
        assertFalse("the save is over", "dana" in s.muting)
        assertTrue(s.feed.agents.first { it.session == "dana" }.muted)
        assertFalse("another agent's row is untouched", s.feed.agents.first { it.session == "cleo" }.muted)
        assertNull(s.muteNote)
    }

    // A read already in the air when the save answered still says unmuted: held inside the window, the row decides after.
    @Test fun aLateReadCannotFlipTheBellInsideTheHold() {
        val pressed = Agents.muteStarted(listed(), "dana", want = true, now = 2_000L)!!
        val s = Agents.muteAnswered(pressed, mac, "dana", pressed.muting.getValue("dana"), want = true, reply = saved("dana"), now = 2_500L)
        val late = list(row("dana", "all"), row("cleo", "all"))
        val inside = Agents.afterRead(s, mac, late, 2_500L + 1_000L).state
        assertFalse("premise: the late row says unmuted", inside.feed.agents.first { it.session == "dana" }.muted)
        assertTrue("held", Agents.isMuted(inside, "dana"))
        val after = Agents.afterRead(inside, mac, late, 2_500L + Agents.muteHoldMs).state
        assertFalse("after the hold the row decides", Agents.isMuted(after, "dana"))
    }

    @Test fun aFailedUnmuteGoesBack() {
        val pressed = Agents.muteStarted(listed(danaMuted = true), "dana", want = false, now = 2_000L)!!
        assertFalse("premise: it showed unmuted at once", Agents.isMuted(pressed, "dana"))
        val s = Agents.muteAnswered(pressed, mac, "dana", pressed.muting.getValue("dana"), want = false, reply = BoardReply(500, null, contentType = json), now = 2_500L)
        assertTrue("back to muted", Agents.isMuted(s, "dana"))
        assertEquals(Agents.MuteNote("dana",
            "Notifications cannot be changed right now: Kosmos cannot read or save its list of muted agents.", wanted = false), s.muteNote)
    }

    // A 200 whose list lacks the agent is not saved; the note stays while the list disagrees, and goes once it agrees (the
    // save landed after all, say a later retry on the desktop).
    @Test fun aNoteClearsItselfOnceTheListAgrees() {
        val pressed = Agents.muteStarted(listed(), "dana", want = true, now = 2_000L)!!
        val s = Agents.muteAnswered(pressed, mac, "dana", pressed.muting.getValue("dana"), want = true, reply = saved(), now = 2_500L)
        assertFalse(Agents.isMuted(s, "dana"))
        assertNotNull(s.muteNote)
        val later = 2_500L + Agents.muteHoldMs
        val disagrees = Agents.afterRead(s, mac, list(row("dana", "all"), row("cleo", "all")), later).state
        assertNotNull("the list still says unmuted: the note stays", disagrees.muteNote)
        val agrees = Agents.afterRead(disagrees, mac, list(row("dana", "muted"), row("cleo", "all")), later + 5_000L).state
        assertNull(agrees.muteNote)
        assertTrue(Agents.isMuted(agrees, "dana"))
    }

    // The list moved to another Mac: an answer for the old Mac changes nothing.
    @Test fun anAnswerForAListNoLongerShownChangesNothing() {
        val pressed = Agents.muteStarted(listed(), "dana", want = true, now = 2_000L)!!
        val other = pressed.copy(listMac = "https://other.kosmosplus.com/")
        val s = Agents.muteAnswered(other, mac, "dana", other.muting.getValue("dana"), want = false, reply = BoardReply(500, null, contentType = json), now = 2_500L)
        assertEquals(other, s)
    }

    // The list goes and comes back on the same Mac while a save is in the air: the bell is not left saving, and the
    // late answer does not touch the next save for the same agent.
    @Test fun aListLostMidSaveLeavesTheBellUsable() {
        val pressed = Agents.muteStarted(listed(), "dana", want = true, now = 2_000L)!!
        val firstId = pressed.muting.getValue("dana")
        val signedOut = BoardReply(401, null, contentType = json)
        val first401 = Agents.afterRead(pressed, mac, signedOut, 3_000L).state
        val gone = Agents.afterRead(first401, mac, signedOut, 3_000L + Agents.unauthorizedGraceMs).state
        assertTrue("premise: the list went", gone.listMac == null)
        assertTrue(gone.muting.isEmpty())
        val back = Agents.afterRead(gone.copy(boardOver = false, handBack = false), mac, list(row("dana", "all"), row("cleo", "all")), 4_000L).state
        assertEquals(mac, back.listMac)
        val again = Agents.muteStarted(back, "dana", want = true, now = 4_100L)
        assertNotNull("the bell takes a press again", again)
        val late = Agents.muteAnswered(again!!, mac, "dana", firstId, want = true, reply = BoardReply(500, null, contentType = json), now = 4_200L)
        assertEquals("the first save's late answer changes nothing", again, late)
    }

    // The board moves to another Mac and back while a save is in the air, and the same agent is pressed again: the
    // first save's late answer is not taken for the new one.
    @Test fun aMoveAwayAndBackKeepsSavesApart() {
        val host = "login.kosmosplus.com"
        val pressed = Agents.muteStarted(listed(), "dana", want = true, now = 2_000L)!!
        val firstId = pressed.muting.getValue("dana")
        val away = Agents.pageSettled(pressed, "https://other.kosmosplus.com/", failed = false, coordinatorHost = host)
        val home = Agents.pageSettled(away, mac, failed = false, coordinatorHost = host)
        assertEquals("premise: back on the first Mac with its state rebuilt", mac, home.seenMac)
        val relisted = Agents.afterRead(home, mac, list(row("dana", "all"), row("cleo", "all")), 3_000L).state
        val again = Agents.muteStarted(relisted, "dana", want = true, now = 3_100L)!!
        val late = Agents.muteAnswered(again, mac, "dana", firstId, want = true, reply = BoardReply(500, null, contentType = json), now = 3_200L)
        assertEquals(again, late)
    }

    // A save slower than the hold (a slow network; a request may take 15 s): the bell keeps the pressed level until it
    // answers, and only then does the hold start to age.
    @Test fun aSaveSlowerThanTheHoldKeepsItsLevel() {
        val pressed = Agents.muteStarted(listed(), "dana", want = true, now = 2_000L)!!
        val late = list(row("dana", "all"), row("cleo", "all"))
        val stillSaving = Agents.afterRead(pressed, mac, late, 2_000L + Agents.muteHoldMs + 1_000L).state
        assertTrue("held while the save is in the air", Agents.isMuted(stillSaving, "dana"))
        val answeredAt = 2_000L + 14_000L
        val s = Agents.muteAnswered(stillSaving, mac, "dana", stillSaving.muting.getValue("dana"), want = true, reply = saved("dana"), now = answeredAt)
        assertTrue(Agents.isMuted(Agents.afterRead(s, mac, late, answeredAt + 1_000L).state, "dana"))
    }

    @Test fun theRowSaysMutedInWords() {
        val dana = Agents.parseAgents(mapOf("agents" to listOf(row("dana", "muted"))))!!.single()
        assertTrue(Agents.rowLabel(dana, stale = false, muted = true).contains("notifications muted"))
        // The label follows the level it is given (the held one), not the row: a row still saying muted, held unmuted.
        assertTrue("premise: the row says muted", dana.muted)
        assertFalse(Agents.rowLabel(dana, stale = false, muted = false).contains("muted"))
    }

    @Test fun aPressThatCannotBeSentSaysSignedOut() {
        assertNull("not an agent: no press", Agents.muteStarted(listed(), "not an agent!", want = true, now = 2_000L))
        assertTrue(Agents.muteFailure(true, 401, null).contains("signed you out"))
    }

    // The poller end to end: one list read, then the press saves through the same network and the row takes the answer.
    @Test fun thePollerSavesThroughTheMac() = runBlocking {
        val asked = mutableListOf<BoardRequest>()
        val answers = ArrayDeque(listOf(list(row("dana", "all")), saved("dana")))
        var clock = 1_000L
        val p = AgentsPoller(
            "login.kosmosplus.com",
            status = { r -> asked.add(r); answers.removeFirstOrNull() ?: awaitCancellation() },
            picture = { BoardBytes(404, null, null) },
            cookie = { "tok" },
            now = { clock },
            // One read only; the hold's wait moves the clock past it.
            sleep = { ms -> if (ms == Agents.muteHoldMs) clock += ms else awaitCancellation() },
        )
        p.pageSettled(mac, failed = false)
        val job = launch { p.run { } }
        withTimeout(5_000) { while (p.state.value.listMac == null) yield() }
        p.toggleMute("dana")
        assertEquals("PUT", asked[1].method)
        assertEquals(mac + "api/agent-notify", asked[1].url)
        assertTrue("the row took the saved level", p.state.value.feed.agents.single().muted)
        assertTrue("the hold is gone after its time", p.state.value.muteHeld.isEmpty())
        assertTrue(Agents.isMuted(p.state.value, "dana"))
        job.cancel(); job.join()
    }

    /** A poller with one list read, dana unmuted, whose save is answered by [save]. */
    private fun pollerWithSave(save: suspend (BoardRequest) -> BoardReply): AgentsPoller {
        var first = true
        var clock = 1_000L
        return AgentsPoller(
            "login.kosmosplus.com",
            status = { r -> if (first) { first = false; list(row("dana", "all")) } else save(r) },
            picture = { BoardBytes(404, null, null) },
            cookie = { "tok" },
            now = { clock },
            sleep = { ms -> if (ms == Agents.muteHoldMs) clock += ms else awaitCancellation() },
        )
    }

    // No cookie when the press is sent: nothing goes out, and the note says signed out (AgentsPoller's 401 fallback).
    @Test fun aPressWithNoCookieThroughThePollerSaysSignedOut() = runBlocking {
        val asked = mutableListOf<BoardRequest>()
        var cookies = 0
        var clock = 1_000L
        val p = AgentsPoller(
            "login.kosmosplus.com",
            status = { r -> asked.add(r); if (asked.size == 1) list(row("dana", "all")) else awaitCancellation() },
            picture = { BoardBytes(404, null, null) },
            cookie = { cookies++; if (cookies == 1) "tok" else null },
            now = { clock },
            sleep = { ms -> if (ms == Agents.muteHoldMs) clock += ms else awaitCancellation() },
        )
        p.pageSettled(mac, failed = false)
        val job = launch { p.run { } }
        withTimeout(5_000) { while (p.state.value.listMac == null) yield() }
        p.toggleMute("dana")
        assertEquals("no PUT was sent", 1, asked.size)
        assertTrue(p.state.value.muteNote!!.words.contains("signed you out"))
        assertFalse(Agents.isMuted(p.state.value, "dana"))
        job.cancel(); job.join()
    }

    @Test fun aFailedSaveThroughThePollerGoesBackAndSaysWhy() = runBlocking {
        val p = pollerWithSave { BoardReply(500, null, contentType = json) }
        p.pageSettled(mac, failed = false)
        val job = launch { p.run { } }
        withTimeout(5_000) { while (p.state.value.listMac == null) yield() }
        p.toggleMute("dana")
        assertFalse("back to unmuted", Agents.isMuted(p.state.value, "dana"))
        assertFalse(p.state.value.feed.agents.single().muted)
        assertEquals("dana", p.state.value.muteNote?.session)
        assertTrue(p.state.value.muting.isEmpty())
        assertTrue("the hold let go after its time", p.state.value.muteHeld.isEmpty())
        p.dismissMuteNote()
        assertNull(p.state.value.muteNote)
        job.cancel(); job.join()
    }

    // The caller went away while the save was in the air: it is no longer saving, and its hold ages out as any other.
    @Test fun aCancelledSaveEndsAndItsHoldAgesOut() = runBlocking {
        val inAir = kotlinx.coroutines.CompletableDeferred<Unit>()
        val p = pollerWithSave { inAir.complete(Unit); awaitCancellation() }
        p.pageSettled(mac, failed = false)
        val job = launch { p.run { } }
        withTimeout(5_000) { while (p.state.value.listMac == null) yield() }
        val save = launch { p.toggleMute("dana") }
        inAir.await()
        assertTrue("premise: it shows muted while saving", Agents.isMuted(p.state.value, "dana"))
        save.cancel(); save.join()
        assertTrue("not saving", p.state.value.muting.isEmpty())
        assertTrue("held, so a read in the air does not flip it", Agents.isMuted(p.state.value, "dana"))
        assertNotNull("the bell takes a press again", Agents.muteStarted(p.state.value, "dana", want = false, now = 1_000L))
        val aged = Agents.pruneMuteHolds(p.state.value, 1_000L + Agents.muteHoldMs)
        assertFalse("after the hold the row decides", Agents.isMuted(aged, "dana"))
        job.cancel(); job.join()
    }
}

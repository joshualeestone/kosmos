package io.kosmos.app.chat

import io.kosmos.app.board.Chat
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * kosmos#11691: Talk mode's decisions on Android, pinned to the same cases as the iPhone's ios/LogicTests/talk/main.swift
 * (kosmos#11644), so the two phones keep behaving alike.
 */
class TalkLogicTest {

    @Test fun timingsMatchTheIphone() {
        assertEquals(1500L, Talk.QUIET_MS)
        assertEquals(2, Talk.COUNTDOWN)
        assertEquals(600, Talk.READ_MAX)
        assertEquals(6, Talk.QUIET_RESTARTS)
        assertEquals(60_000L, Talk.QUIET_END_MS)
        assertEquals(600_000L, Talk.IDLE_END_MS)
        assertEquals(300_000L, Talk.READING_END_MS)
    }

    @Test fun onlyWordsAddedSinceTheMicOpenedCount() {
        assertFalse("an empty box is nothing said", Talk.added("", ""))
        assertFalse("a draft already there starts nothing", Talk.added("draft", "draft"))
        assertFalse("spaces are nothing", Talk.added("draft  ", "draft"))
        assertTrue(Talk.added("draft and more", "draft"))
        assertTrue(Talk.added("hello", ""))
        assertFalse("an emptied box is nothing", Talk.added("   ", "draft"))
    }

    @Test fun theCountdownStartsAfterTheQuietAndEndsAtZero() {
        assertNull("nothing heard", Talk.countdownLeft("words", null, 10_000))
        assertNull("no words", Talk.countdownLeft("  ", 0, 10_000))
        assertNull("not quiet long enough", Talk.countdownLeft("words", 0, 1_499))
        assertEquals(2, Talk.countdownLeft("words", 0, 1_500))
        assertEquals(2, Talk.countdownLeft("words", 0, 2_400))
        assertEquals(1, Talk.countdownLeft("words", 0, 2_600))
        assertEquals(0, Talk.countdownLeft("words", 0, 3_500))
        assertEquals(0, Talk.countdownLeft("words", 0, 9_000))
    }

    @Test fun aPermissionIsAskingOnlyWhileItWaits() {
        assertTrue(Talk.asking(permission = true, newestAsk = true, liveButtons = true, agentWaiting = false))
        assertTrue(Talk.asking(permission = true, newestAsk = true, liveButtons = false, agentWaiting = true))
        assertFalse("answered: no buttons, no wait", Talk.asking(true, true, false, false))
        assertFalse("an older question", Talk.asking(true, false, true, true))
        assertFalse("not a permission", Talk.asking(false, true, true, true))
    }

    @Test fun aPermissionComesFirstAndOnlyTheNewestReplyIsRead() {
        val rows = listOf(
            Talk.Row("1", fromAgent = true, text = "Old reply"),
            Talk.Row("2", fromAgent = false, text = "Mine"),
            Talk.Row("3", fromAgent = true, text = "First new"),
            Talk.Row("4", fromAgent = true, text = "Second new"),
        )
        assertEquals(Talk.Next.Read("4", "Second new"), Talk.next(rows, setOf("1"), emptySet(), "Ada"))
        assertEquals("the person's own row is never read", Talk.Next.None, Talk.next(listOf(rows[1]), emptySet(), emptySet(), "Ada"))
        val asking = rows + Talk.Row("5", fromAgent = true, text = "Run the deploy?", asking = true, buttons = true)
        assertEquals(
            Talk.Next.AskTap("5", "Ada is asking permission. Run the deploy? Answer with a tap on the screen."),
            Talk.next(asking, setOf("1", "2", "3", "4", "5"), emptySet(), "Ada"),
        )
        assertEquals("asked once, never again", Talk.Next.None, Talk.next(asking, setOf("1", "2", "3", "4", "5"), setOf("5"), "Ada"))
        assertEquals("a reply with nothing to say aloud is not read", Talk.Next.None, Talk.next(listOf(Talk.Row("9", true, "  ")), emptySet(), emptySet(), "Ada"))
    }

    @Test fun theNewestUnreadReplyIsTheOneRead() {
        val rows = listOf(Talk.Row("3", true, "First new"), Talk.Row("4", true, "Second new"))
        assertEquals("read rows are never read again", Talk.Next.None, Talk.next(rows, setOf("3", "4"), emptySet(), "Ada"))
        assertEquals(Talk.Next.Read("3", "First new"), Talk.next(rows.take(1), emptySet(), emptySet(), "Ada"))
    }

    @Test fun aPermissionIsAnsweredWhenItStopsAskingOrGoes() {
        val rows = listOf(Talk.Row("5", true, "Run it?", asking = true))
        assertFalse(Talk.answered("5", rows))
        assertTrue(Talk.answered("5", listOf(Talk.Row("5", true, "Run it?", asking = false))))
        assertTrue("gone counts as answered", Talk.answered("5", emptyList()))
    }

    @Test fun whereToAnswerIsSaid() {
        assertEquals("Ada is asking permission. Answer it on your computer.", Talk.permissionLine("Ada", "", buttons = false))
        assertEquals("Ada is asking permission. Run it? Answer with a tap on the screen.", Talk.permissionLine("Ada", "Run it?", buttons = true))
    }

    @Test fun spokenTextDropsCodeLinksAndMarks() {
        assertEquals("Look: (code on screen) done.", Talk.spoken("Look:\n```\nlet x = 1\n```\ndone."))
        assertEquals("Run npm test now", Talk.spoken("Run `npm test` now"))
        assertEquals("See the docs and a link", Talk.spoken("See [the docs](https://x.example/a) and https://y.example/b"))
        assertEquals("Heading item bold snake_case", Talk.spoken("# Heading\n- item\n**bold** snake_case"))
        val long = "A sentence that goes on. ".repeat(40)
        val said = Talk.spoken(long)
        assertTrue(said.endsWith("The rest is on screen."))
        assertTrue(said.length <= Talk.READ_MAX + " The rest is on screen.".length)
        val noStop = "word ".repeat(200)
        assertTrue(Talk.spoken(noStop).endsWith(". The rest is on screen."))
    }

    @Test fun barLinesMatchTheIphoneAndHaveNoEmDash() {
        val phases = listOf(Talk.Phase.Listening, Talk.Phase.Counting(2), Talk.Phase.Waiting, Talk.Phase.Reading, Talk.Phase.TapToAnswer, Talk.Phase.NotSent)
        assertEquals("", Talk.barLine(Talk.Phase.Off, "Ada"))
        assertEquals("Listening. Talk, then pause to send.", Talk.barLine(Talk.Phase.Listening, "Ada"))
        assertEquals("Sending in 2", Talk.barLine(Talk.Phase.Counting(2), "Ada"))
        assertEquals("Sent. Waiting for Ada.", Talk.barLine(Talk.Phase.Waiting, "Ada"))
        for (p in phases) assertFalse(p.toString(), Talk.barLine(p, "Ada").contains(0x2014.toChar()))
    }

    @Test fun talkIsRefusedWithoutOnDeviceRecognitionOrAVoice() {
        assertNull(Talk.refusal(allowed = true, recognizer = true, onDevice = true, voice = true))
        assertEquals("Talk needs the microphone. Allow it for Kosmos in Settings.", Talk.refusal(false, true, true, true))
        assertEquals("Talk is not available on this phone.", Talk.refusal(true, false, false, true))
        assertTrue(Talk.refusal(true, true, false, true)!!.contains("on this phone itself"))
        assertTrue(Talk.refusal(true, true, true, false)!!.contains("a voice on this phone"))
        assertEquals("an old phone is told why before any microphone question",
            "Talk needs Android 12 or newer, for speech recognition on the phone itself.", Talk.refusal(false, true, false, true, newEnough = false))
        assertEquals("no recognizer at all comes first", "Talk is not available on this phone.", Talk.refusal(false, false, false, false, newEnough = false))
    }

    private fun row(id: String, who: Chat.Who, way: Chat.WayThrough? = null, reported: Boolean = false) =
        Chat.Row(id, null, null, "words $id", who, wayThrough = way, reported = reported)

    @Test fun theChatsRowsMarkOnlyTheNewestWaitingPermission() {
        val t = Chat.Thread(listOf(
            row("a", Chat.Who.AGENT, Chat.WayThrough.PERMISSION),
            row("b", Chat.Who.PERSON),
            row("c", Chat.Who.AGENT, Chat.WayThrough.PERMISSION),
        ), 0)
        val waiting = Talk.rows(t, waiting = true, approval = false)
        assertEquals(listOf(false, false, true), waiting.map { it.asking })
        assertEquals(listOf(true, false, true), waiting.map { it.fromAgent })
        assertFalse("no buttons on the phone: answered on the computer", waiting[2].buttons)
        assertEquals("not waiting and no buttons: nothing asks", listOf(false, false, false), Talk.rows(t, false, false).map { it.asking })
        val q = Chat.Thread(listOf(row("q", Chat.Who.AGENT, Chat.WayThrough.QUESTION)), 0)
        assertFalse("a plain question is not a permission", Talk.rows(q, true, false)[0].asking)
        assertTrue("a question while approval is pending is one", Talk.rows(q, true, true)[0].asking)
        val rep = Chat.Thread(listOf(row("r", Chat.Who.AGENT, Chat.WayThrough.PERMISSION, reported = true)), 0)
        assertFalse("the agent's own report of a question never asks", Talk.rows(rep, true, true)[0].asking)
        assertEquals(emptyList<Talk.Row>(), Talk.rows(null, true, true))
    }

    @Test fun readingTheNewestMarksOlderRepliesReadToo() {
        val rows = listOf(
            Talk.Row("a", true, "older"), Talk.Row("m", false, "mine"), Talk.Row("p", true, "Run?", asking = true),
            Talk.Row("b", true, "newest"), Talk.Row("c", true, "after"),
        )
        assertEquals("older replies, never the person's row, a permission, or a later reply", setOf("a", "b"), Talk.readThrough(rows, "b"))
        assertEquals(setOf("z"), Talk.readThrough(rows, "z"))
        // Read through b: the older a is never read after it.
        assertEquals(Talk.Next.Read("c", "after"), Talk.next(rows.filter { it.id != "p" }, Talk.readThrough(rows, "b"), emptySet(), "Ada"))
        assertEquals(Talk.Next.None, Talk.next(rows.take(4).filter { it.id != "p" }, Talk.readThrough(rows, "b"), emptySet(), "Ada"))
    }
}

package io.kosmos.app

import io.kosmos.app.board.ChatPull
import io.kosmos.app.board.ChatPull.Phase
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** kosmos#8046 slice I: the iPhone's PullRefreshLogic cases, ported. */
class ChatPullTest {
    @Test fun aPullLetGoPastTheThresholdReadsOnce() {
        val p = ChatPull()
        assertFalse(p.moved(30f, dragging = true)); assertEquals(Phase.Pulling, p.phase)
        // The tap comes once, when the pull first reaches the threshold.
        assertTrue(p.moved(72f, dragging = true)); assertEquals(Phase.Armed, p.phase)
        assertFalse(p.moved(90f, dragging = true))
        assertTrue(p.released()); assertEquals(Phase.Refreshing, p.phase)
    }

    @Test fun aPullBroughtBackOrLetGoShortReadsNothing() {
        val p = ChatPull()
        p.moved(80f, dragging = true)
        assertFalse(p.moved(50f, dragging = true)); assertEquals(Phase.Pulling, p.phase)
        assertFalse(p.released()); assertEquals(Phase.Idle, p.phase)
        // Armed again after coming back under: the tap comes again.
        p.moved(40f, dragging = true)
        assertTrue(p.moved(75f, dragging = true))
    }

    @Test fun aFlingPastTheEndReadsNothing() {
        val p = ChatPull()
        assertFalse(p.moved(120f, dragging = false)); assertEquals(Phase.Idle, p.phase)
        assertFalse(p.released())
        // An armed pull whose finger is cleared before its release is told still reads on that release.
        p.moved(80f, dragging = true); p.moved(80f, dragging = false)
        assertEquals(Phase.Armed, p.phase); assertTrue(p.released())
    }

    @Test fun nothingStartsWhileReadingOrBeforeTheListIsBack() {
        val p = ChatPull()
        p.moved(80f, dragging = true); p.released()
        // A second pull while the read is out does nothing.
        assertFalse(p.moved(100f, dragging = true)); assertEquals(Phase.Refreshing, p.phase)
        assertFalse(p.released())
        assertTrue(p.ended()); assertFalse(p.ended())   // the dots go once
        // Still past the end after the read: settling, and a pull now starts nothing.
        assertFalse(p.moved(90f, dragging = true)); assertEquals(Phase.Settling, p.phase)
        assertFalse(p.released())
        p.moved(0f, dragging = false); assertEquals(Phase.Idle, p.phase)
        p.moved(80f, dragging = true); assertTrue(p.released())
    }

    @Test fun aPullThatStopsCountingReadsNothing() {
        val p = ChatPull()
        p.moved(90f, dragging = true)
        p.dropped(); assertEquals(Phase.Idle, p.phase)
        assertFalse(p.released())
        // A read already out is not dropped.
        p.moved(90f, dragging = true); p.released(); p.dropped()
        assertEquals(Phase.Refreshing, p.phase)
    }

    @Test fun theDotsFadeInWithThePull() {
        assertEquals(0f, ChatPull.shown(0f, refreshing = false))
        assertEquals(0.5f, ChatPull.shown(36f, refreshing = false))
        assertEquals(1f, ChatPull.shown(200f, refreshing = false))
        assertEquals(1f, ChatPull.shown(0f, refreshing = true))
    }
}

package io.kosmos.app

import io.kosmos.app.chat.AnchorItem
import io.kosmos.app.chat.AnchorMove
import io.kosmos.app.chat.anchorMove
import org.junit.Assert.assertEquals
import org.junit.Test

/** kosmos#8046 slice B: the anchor step's rule, which keeps the reader's place as earlier rows land above it. */
class ChatAnchorTest {
    private val day = "day|2026-12-06"

    @Test fun aPageLandingAboveMovesTheFirstMessageOnScreenBackToItsPlace() {
        // A day line at the top, then the message the reader sees first, 40 px below the top.
        val shown = listOf(AnchorItem(day, 0, 0, 40), AnchorItem("m401", 1, 40, 80))
        val move = anchorMove(shown, 0, listOf("day|2026-12-05", "m200", day, "m401"))
        assertEquals(AnchorMove.To(index = 3, offset = -40, shift = 2), move)
    }

    @Test fun neverADayLineNorTheFailedLine() {
        val shown = listOf(AnchorItem("earlier|failed", 0, 0, 60), AnchorItem(day, 1, 60, 40), AnchorItem("m401", 2, 100, 80))
        assertEquals(AnchorMove.To(3, -100, 1), anchorMove(shown, 0, listOf("x", "earlier|failed", day, "m401")))
    }

    @Test fun anItemScrolledAboveTheTopIsNotTheAnchor() {
        // m400 ends at 20, above the top at 30: the anchor is m401.
        val shown = listOf(AnchorItem("m400", 0, -60, 80), AnchorItem("m401", 1, 20, 80))
        assertEquals(AnchorMove.To(2, -20, 1), anchorMove(shown, 30, listOf("new", "m400", "m401")))
    }

    @Test fun nothingAboveChangedMovesNothing() {
        // A line added below (a new message, a send): the anchor's index is the same.
        val shown = listOf(AnchorItem("m401", 0, 0, 80), AnchorItem("m402", 1, 80, 80))
        assertEquals(AnchorMove.Stay, anchorMove(shown, 0, listOf("m401", "m402", "m403")))
    }

    @Test fun anAskStillWaitingForItsLayoutIsReplacedEvenWhereNothingMoved() {
        // Two compositions before one layout: the second sees the same layout, where the anchor's index happens to be its
        // index in the new lines; the first one's ask (for lines now gone) is replaced, with no shift of its own.
        val shown = listOf(AnchorItem("m401", 1, 20, 80))
        assertEquals(AnchorMove.To(1, -20, 0), anchorMove(shown, 0, listOf("x", "m401"), replace = true))
        assertEquals(AnchorMove.Stay, anchorMove(shown, 0, listOf("x", "m401")))
    }

    @Test fun linesGoneAboveMoveItUp() {
        val shown = listOf(AnchorItem("m401", 5, 10, 80))
        assertEquals(AnchorMove.To(1, -10, -4), anchorMove(shown, 0, listOf("x", "m401")))
    }

    @Test fun theAnchorsOwnLineGoneIsSaid() {
        assertEquals(AnchorMove.Gone, anchorMove(listOf(AnchorItem("m401", 2, 0, 80)), 0, listOf("m500", "m501")))
    }

    @Test fun nothingOnScreenToKeep() {
        assertEquals(AnchorMove.Stay, anchorMove(emptyList(), 0, listOf("m1")))
        assertEquals(AnchorMove.Stay, anchorMove(listOf(AnchorItem(day, 0, 0, 40)), 0, listOf("x", day)))
    }
}

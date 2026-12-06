package io.kosmos.app

import android.view.WindowManager.LayoutParams
import io.kosmos.app.chat.KeyboardHold
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** kosmos#8046: the chat's keyboard hold, as ChatScreen.KeyboardLeftToTheChat drives it on one window. */
class KeyboardHoldTest {

    private val pan = LayoutParams.SOFT_INPUT_ADJUST_PAN
    private val nothing = LayoutParams.SOFT_INPUT_ADJUST_NOTHING

    @Test fun theMaskIsAndroids() {
        assertEquals(LayoutParams.SOFT_INPUT_MASK_ADJUST, KeyboardHold.MASK_ADJUST)
    }

    @Test fun theLastChatToLeaveGetsTheOriginalBackOnce() {
        val h = KeyboardHold()
        h.enter(pan)
        assertTrue(h.held)
        h.leave()
        assertFalse(h.held)
        assertEquals(pan, h.restoreDue())
        assertNull("a second posted restore puts nothing back", h.restoreDue())
    }

    @Test fun aCloseThenAnOpenInOneFrameKeepsTheOriginal() {
        val h = KeyboardHold()
        h.enter(pan)
        h.leave()                // the leaving chat first
        h.enter(nothing)         // the entering one reads the hold's own setting
        assertNull("its restore, posted, finds a chat holding", h.restoreDue())
        h.leave()
        assertEquals("the window's own mode, not the hold's", pan, h.restoreDue())
    }

    @Test fun anOpenThenACloseInOneFrameKeepsTheOriginal() {
        val h = KeyboardHold()
        h.enter(pan)
        h.enter(nothing)         // the entering chat first
        h.leave()
        assertNull(h.restoreDue())
        h.leave()
        assertEquals(pan, h.restoreDue())
    }

    @Test fun anUnspecifiedOriginalIsStillPutBack() {
        val h = KeyboardHold()
        h.enter(LayoutParams.SOFT_INPUT_ADJUST_UNSPECIFIED)
        h.leave()
        assertEquals(LayoutParams.SOFT_INPUT_ADJUST_UNSPECIFIED, h.restoreDue())
    }

    @Test fun lettingGoOfAHoldNeverTakenChangesNothing() {
        val h = KeyboardHold()
        h.leave()
        assertFalse(h.held)
        assertNull(h.restoreDue())
        h.enter(pan)
        assertTrue("one enter still holds: the stray leave did not count below zero", h.held)
        h.leave()
        assertEquals(pan, h.restoreDue())
    }

    @Test fun onlyTheAdjustPartChanges() {
        val visible = LayoutParams.SOFT_INPUT_STATE_VISIBLE or LayoutParams.SOFT_INPUT_IS_FORWARD_NAVIGATION
        assertEquals(visible or nothing, KeyboardHold.withAdjust(visible or pan, nothing))
        assertEquals("unspecified clears only the adjust part", visible, KeyboardHold.withAdjust(visible or nothing, 0))
    }
}

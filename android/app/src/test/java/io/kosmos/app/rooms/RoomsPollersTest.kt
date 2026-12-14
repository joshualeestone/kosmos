package io.kosmos.app.rooms

import kotlinx.coroutines.isActive
import org.junit.After
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotSame
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/**
 * kosmos#8046 (shell-to-main review, iteration 3): the Projects tab's poller and its posts outlive a recreation of the
 * activity, and end with the session.
 */
@RunWith(RobolectricTestRunner::class)
class RoomsPollersTest {

    @After fun tidy() { RoomsPollers.get("tidy"); RoomsPollers.get(null) }

    @Test fun theSameSessionKeepsItsPollerAndItsPostsScope() {
        val p = RoomsPollers.get("kst_a")
        val scope = RoomsPollers.scope(p)
        assertSame("a recreation gets the same poller back", p, RoomsPollers.get("kst_a"))
        assertSame("and the same live scope", scope, RoomsPollers.scope(p))
        assertTrue(scope.isActive)
    }

    @Test fun anotherSessionEndsTheOldPollersPosts() {
        val old = RoomsPollers.get("kst_a")
        val oldScope = RoomsPollers.scope(old)
        val fresh = RoomsPollers.get("kst_b")
        assertNotSame(old, fresh)
        assertFalse("the old session's posts end", oldScope.isActive)
        assertFalse("and a screen still holding the old poller gets a dead scope", RoomsPollers.scope(old).isActive)
        assertTrue(RoomsPollers.scope(fresh).isActive)
    }
}

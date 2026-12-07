package io.kosmos.app

import io.kosmos.app.rooms.PressHold
import io.kosmos.app.rooms.PressHold.Release
import io.kosmos.app.shell.AppTabs.Tab
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** kosmos#10064 piece 4: a tab press that owes the move off a Projects page waits for the page on its way. */
class PressHoldTest {

    private val host = "kosmosplus.com"
    private val idle = PressHold.State()

    @Test fun aPressThatOwesNothingNeverWaits() {
        val loading = PressHold.started(PressHold.requested(idle))
        val (s, now) = PressHold.pressed(loading, Tab.SETTINGS, owed = false)
        assertEquals("a load of the tab's own holds no press", Tab.SETTINGS, now)
        assertNull(s.held)
    }

    @Test fun anOwedPressWithNothingOnItsWayRunsAtOnce() {
        val (s, now) = PressHold.pressed(idle, Tab.PROJECTS, owed = true)
        assertEquals(Tab.PROJECTS, now)
        assertNull(s.held)
    }

    @Test fun anOwedPressDuringALoadWaitsAndRunsOnThePageThatArrived() {
        var s = PressHold.started(PressHold.requested(idle))               // the Board button's page on its way
        val (held, now) = PressHold.pressed(s, Tab.PROJECTS, owed = true)
        assertNull("not run on the page being replaced", now)
        s = held
        assertNull("nothing released while it loads", PressHold.release(s, Tab.PROJECTS))
        s = PressHold.finished(s, onFrontDoor = false)
        val (after, release) = PressHold.release(s, Tab.PROJECTS)!!
        assertEquals(Release.Run(Tab.PROJECTS), release)
        assertNull(after.held)
        assertNull("released once", PressHold.release(after, Tab.PROJECTS))
    }

    @Test fun aPressHeldBeforeTheLoadStartedStillWaits() {
        // Our loadUrl was called; onPageStarted has not come yet.
        val (held, now) = PressHold.pressed(PressHold.requested(idle), Tab.PROJECTS, owed = true)
        assertNull(now)
        assertEquals(Tab.PROJECTS, held.held)
    }

    @Test fun aLateFinishOfTheReplacedLoadReleasesNothing() {
        // A press held during load A; our own load B is asked for (it drops that press, see below); a press held for B;
        // then A's finish arrives late, before B's start.
        var s = PressHold.requested(PressHold.started(idle))
        s = PressHold.pressed(s, Tab.PROJECTS, owed = true).first
        s = PressHold.finished(s, onFrontDoor = false)                    // A's, late
        assertTrue("still on its way", s.loading)
        assertNull("so the press still waits", PressHold.release(s, Tab.PROJECTS))
        s = PressHold.finished(PressHold.started(s), onFrontDoor = false) // B's own start and finish
        assertEquals(Release.Run(Tab.PROJECTS), PressHold.release(s, Tab.PROJECTS)!!.second)
    }

    @Test fun aPageAskedForAfterThePressDropsIt() {
        // A press held for page A; the person opens another board page B (or taps a notification) meanwhile. The press
        // was for A and must never run on B.
        var s = PressHold.pressed(PressHold.started(PressHold.requested(idle)), Tab.PROJECTS, owed = true).first
        s = PressHold.requested(s)
        assertNull(s.held)
        s = PressHold.finished(PressHold.started(s), onFrontDoor = false)
        assertNull("nothing runs on the page the person asked for", PressHold.release(s, Tab.PROJECTS))
    }

    @Test fun theFrontDoorIsStillOnItsWay() {
        // A tapped notification: the coordinator's front door finishes, then sends the WebView on to the computer.
        var s = PressHold.started(PressHold.requested(idle))
        s = PressHold.finished(s, onFrontDoor = true)
        assertFalse(s.loading)
        val (held, now) = PressHold.pressed(s, Tab.SETTINGS, owed = true)
        assertNull("a press on the front door waits for the computer's page", now)
        s = held
        assertNull("not released on the front door", PressHold.release(s, Tab.SETTINGS))
        s = PressHold.finished(PressHold.started(s), onFrontDoor = false)  // the computer's page
        assertEquals(Release.Run(Tab.SETTINGS), PressHold.release(s, Tab.SETTINGS)!!.second)
    }

    @Test fun aFrontDoorThatNeverMovesOnKeepsOnlyOnePressWaiting() {
        var s = PressHold.finished(PressHold.started(PressHold.requested(idle)), onFrontDoor = true)
        s = PressHold.pressed(s, Tab.SETTINGS, owed = true).first
        val (after, now) = PressHold.pressed(s, Tab.SETTINGS, owed = true)
        assertEquals("the second press runs at once", Tab.SETTINGS, now)
        assertNull(after.held)
    }

    @Test fun aLaterPressOfAnotherTabReplacesTheHeldOne() {
        var s = PressHold.pressed(PressHold.started(PressHold.requested(idle)), Tab.PROJECTS, owed = true).first
        s = PressHold.pressed(s, Tab.SETTINGS, owed = true).first
        assertEquals(Tab.SETTINGS, s.held)
    }

    @Test fun pressingTheHeldTabAgainDuringAHungLoadRunsItAtOnce() {
        var s = PressHold.pressed(PressHold.started(PressHold.requested(idle)), Tab.SETTINGS, owed = true).first
        val (after, now) = PressHold.pressed(s, Tab.SETTINGS, owed = true)
        assertEquals("the second press is the timeout", Tab.SETTINGS, now)
        assertNull(after.held)
        assertTrue("the load is still on its way", after.loading)
    }

    @Test fun aFailedFrontDoorDoesNotHoldThePress() {
        // Android: onReceivedError, then onPageFinished for the same (front door) address.
        var s = PressHold.pressed(PressHold.started(PressHold.requested(idle)), Tab.SETTINGS, owed = true).first
        s = PressHold.failed(s)
        s = PressHold.finished(s, onFrontDoor = true, failed = true)
        assertFalse(s.onFrontDoor)
        assertEquals(Release.Run(Tab.SETTINGS), PressHold.release(s, Tab.SETTINGS)!!.second)
    }

    @Test fun ourReloadUnderTheListIsMarkedUntilItLands() {
        var s = PressHold.requested(idle, reload = true)
        assertTrue(s.reloading)
        s = PressHold.started(s)
        assertTrue("still on its way after its start", s.reloading)
        assertNull("a press made now waits for the reload's page", PressHold.pressed(s, Tab.SETTINGS, owed = true).second)
        assertFalse(PressHold.finished(s, onFrontDoor = false).reloading)
        assertFalse(PressHold.failed(s).reloading)
        assertFalse("a page asked for otherwise is not the reload", PressHold.requested(s).reloading)
    }

    @Test fun anotherTabChosenMeanwhileOwesTheReloadInstead() {
        var s = PressHold.pressed(PressHold.started(PressHold.requested(idle)), Tab.PROJECTS, owed = true).first
        s = PressHold.finished(s, onFrontDoor = false)
        assertEquals("Agents was pressed since (no door): the reload is owed, no door runs", Release.OweReload,
            PressHold.release(s, Tab.AGENTS)!!.second)
    }

    @Test fun aFailedLoadReleasesThePressOnWhatIsShown() {
        var s = PressHold.pressed(PressHold.started(PressHold.requested(idle)), Tab.PROJECTS, owed = true).first
        s = PressHold.failed(s)
        assertEquals("it runs on the error page; the door is absent there, so its answer owes the reload",
            Release.Run(Tab.PROJECTS), PressHold.release(s, Tab.PROJECTS)!!.second)
    }

    @Test fun aFailureBeforeTheStartIsNotLeftWaitingForIt() {
        // WebView may report a main frame's error before onPageStarted.
        var s = PressHold.pressed(PressHold.requested(idle), Tab.PROJECTS, owed = true).first
        s = PressHold.failed(s)
        assertFalse(s.awaitingStart)
        assertEquals(Release.Run(Tab.PROJECTS), PressHold.release(s, Tab.PROJECTS)!!.second)
    }

    @Test fun theFrontDoorIsTheCoordinatorsOwnHost() {
        assertTrue(PressHold.isFrontDoor("https://kosmosplus.com/?open=studio.kosmosplus.com", host))
        assertTrue(PressHold.isFrontDoor("https://KosmosPlus.com/?open=a.kosmosplus.com&agent=x", host))
        assertFalse("the coordinator's sign-in step does not move on", PressHold.isFrontDoor("https://kosmosplus.com/", host))
        assertFalse(PressHold.isFrontDoor("https://kosmosplus.com/?opened=1", host))
        assertFalse("a computer's own page", PressHold.isFrontDoor("https://studio.kosmosplus.com/?tab=projects", host))
        assertFalse(PressHold.isFrontDoor(null, host))
        assertFalse(PressHold.isFrontDoor("not a url", host))
    }
}

package io.kosmos.app

import io.kosmos.app.rooms.PressHold
import io.kosmos.app.rooms.PressHold.Release
import io.kosmos.app.shell.AppTabs.DoorAnswer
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
        val loading = PressHold.started(PressHold.requested())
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
        var s = PressHold.started(PressHold.requested())               // the Board button's page on its way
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
        val (held, now) = PressHold.pressed(PressHold.requested(), Tab.PROJECTS, owed = true)
        assertNull(now)
        assertEquals(Tab.PROJECTS, held.held)
    }

    @Test fun aLateFinishOfTheReplacedLoadReleasesNothing() {
        // Our own load B is asked for while load A is on its way; a press is held for B; then A's finish arrives late,
        // before B's start.
        var s = PressHold.requested()
        s = PressHold.pressed(s, Tab.PROJECTS, owed = true).state
        s = PressHold.finished(s, onFrontDoor = false)                    // A's, late
        assertTrue("still on its way", s.loading)
        assertNull("so the press still waits", PressHold.release(s, Tab.PROJECTS))
        s = PressHold.finished(PressHold.started(s), onFrontDoor = false) // B's own start and finish
        assertEquals(Release.Run(Tab.PROJECTS), PressHold.release(s, Tab.PROJECTS)!!.second)
    }

    @Test fun aPageAskedForAfterThePressDropsIt() {
        // A press held for page A; the person opens another board page B (or taps a notification) meanwhile. The press
        // was for A and must never run on B.
        var s = PressHold.pressed(PressHold.started(PressHold.requested()), Tab.PROJECTS, owed = true).state
        assertEquals("held for page A", Tab.PROJECTS, s.held)
        s = PressHold.requested()
        assertNull(s.held)
        s = PressHold.finished(PressHold.started(s), onFrontDoor = false)
        assertNull("nothing runs on the page the person asked for", PressHold.release(s, Tab.PROJECTS))
    }

    @Test fun theFrontDoorIsStillOnItsWay() {
        // A tapped notification: the coordinator's front door finishes, then sends the WebView on to the computer.
        var s = PressHold.started(PressHold.requested())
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
        var s = PressHold.finished(PressHold.started(PressHold.requested()), onFrontDoor = true)
        s = PressHold.pressed(s, Tab.SETTINGS, owed = true).state
        val (after, now) = PressHold.pressed(s, Tab.SETTINGS, owed = true)
        assertEquals("the second press runs at once", Tab.SETTINGS, now)
        assertEquals("held still, for a hand-off that may yet come", Tab.SETTINGS, after.held)
    }

    @Test fun aLaterPressOfAnotherTabReplacesTheHeldOne() {
        var s = PressHold.pressed(PressHold.started(PressHold.requested()), Tab.PROJECTS, owed = true).state
        s = PressHold.pressed(s, Tab.SETTINGS, owed = true).state
        assertEquals(Tab.SETTINGS, s.held)
    }

    @Test fun pressingTheHeldTabAgainDuringAHungLoadRunsItAtOnce() {
        var s = PressHold.pressed(PressHold.started(PressHold.requested()), Tab.SETTINGS, owed = true).state
        val (after, now) = PressHold.pressed(s, Tab.SETTINGS, owed = true)
        assertEquals("the second press is the timeout", Tab.SETTINGS, now)
        assertEquals("and runs again on the page that arrives", Tab.SETTINGS, after.held)
        assertTrue("the load is still on its way", after.loading)
        val (_, release) = PressHold.release(PressHold.finished(after, onFrontDoor = false), Tab.SETTINGS)!!
        assertEquals(Release.Run(Tab.SETTINGS), release)
    }

    @Test fun aFailedFrontDoorDoesNotHoldThePress() {
        // Android: onReceivedError, then onPageFinished for the same (front door) address.
        var s = PressHold.pressed(PressHold.started(PressHold.requested()), Tab.SETTINGS, owed = true).state
        s = PressHold.failed(s)
        s = PressHold.finished(s, onFrontDoor = true, failed = true)
        assertFalse(s.onFrontDoor)
        assertEquals(Release.Run(Tab.SETTINGS), PressHold.release(s, Tab.SETTINGS)!!.second)
    }

    @Test fun ourReloadUnderTheListIsMarkedUntilItLands() {
        var s = PressHold.requested(reload = true)
        assertTrue(s.reloading)
        s = PressHold.started(s)
        assertTrue("still on its way after its start", s.reloading)
        assertNull("a press made now waits for the reload's page", PressHold.pressed(s, Tab.SETTINGS, owed = true).runNow)
        assertFalse(PressHold.finished(s, onFrontDoor = false).reloading)
        assertFalse(PressHold.failed(s).reloading)
        assertFalse("a page asked for otherwise is not the reload", PressHold.requested().reloading)
    }

    @Test fun anotherTabChosenMeanwhileOwesTheReloadInstead() {
        var s = PressHold.pressed(PressHold.started(PressHold.requested()), Tab.PROJECTS, owed = true).state
        s = PressHold.finished(s, onFrontDoor = false)
        assertEquals("Agents was pressed since (no door): the reload is owed, no door runs", Release.OweReload,
            PressHold.release(s, Tab.AGENTS)!!.second)
    }

    @Test fun aFailedLoadReleasesThePressOnWhatIsShown() {
        var s = PressHold.pressed(PressHold.started(PressHold.requested()), Tab.PROJECTS, owed = true).state
        s = PressHold.failed(s)
        assertEquals("it runs on the error page; the door is absent there, so its answer owes the reload",
            Release.Run(Tab.PROJECTS), PressHold.release(s, Tab.PROJECTS)!!.second)
    }

    @Test fun aFailureBeforeTheStartIsNotLeftWaitingForIt() {
        // WebView may report a main frame's error before onPageStarted.
        var s = PressHold.pressed(PressHold.requested(), Tab.PROJECTS, owed = true).state
        s = PressHold.failed(s)
        assertFalse(s.awaitingStart)
        assertEquals(Release.Run(Tab.PROJECTS), PressHold.release(s, Tab.PROJECTS)!!.second)
    }

    @Test fun aPressOwedWhileThePageIsOnItsWayAlwaysOwesTheReload() {
        val loading = PressHold.started(PressHold.requested())
        val held = PressHold.pressed(loading, Tab.PROJECTS, owed = true)
        assertNull(held.runNow)
        assertTrue("held: the page may never arrive, so the reload is owed (on Projects it runs at once)", held.oweReload)
        val again = PressHold.pressed(held.state, Tab.PROJECTS, owed = true)
        assertEquals(Tab.PROJECTS, again.runNow)
        assertTrue("run on the page being replaced: its door's answer cannot clear the debt", again.oweReload)
    }

    @Test fun aPressWithNothingOnItsWayOwesNoReloadOfItsOwn() {
        assertFalse("the door's answer decides", PressHold.pressed(idle, Tab.PROJECTS, owed = true).oweReload)
        assertFalse("not owed: never", PressHold.pressed(PressHold.started(PressHold.requested()), Tab.PROJECTS, owed = false).oweReload)
    }

    @Test fun aFrontDoorThatOpensNothingStillOwesTheReload() {
        // A notice for another account: the front door finishes and opens nothing, so nothing more ever arrives.
        val s = PressHold.finished(PressHold.started(PressHold.requested()), onFrontDoor = true)
        val press = PressHold.pressed(s, Tab.PROJECTS, owed = true)
        assertNull("held for a hand-off that may come", press.runNow)
        assertTrue("and the reload replaces the front door if it does not", press.oweReload)
        assertEquals(Tab.PROJECTS, press.state.held)
    }

    @Test fun aPressDuringOurReloadOwesNoSecondReload() {
        val s = PressHold.started(PressHold.requested(reload = true))
        assertFalse("the reload on its way is the one owed", PressHold.pressed(s, Tab.PROJECTS, owed = true).oweReload)
        val settings = PressHold.pressed(s, Tab.SETTINGS, owed = true)
        assertFalse("nor for another tab: it would only restart that reload", settings.oweReload)
        assertNull("which still waits for the page the reload brings", settings.runNow)
    }

    @Test fun aSecondPressDuringOurReloadRunsOnThePageItBrings() {
        var s = PressHold.started(PressHold.requested(reload = true))
        s = PressHold.pressed(s, Tab.SETTINGS, owed = true).state
        val again = PressHold.pressed(s, Tab.SETTINGS, owed = true)
        assertEquals(Tab.SETTINGS, again.runNow)
        assertEquals("still held: run now, it answered on the page being replaced", Tab.SETTINGS, again.state.held)
        val (_, release) = PressHold.release(PressHold.finished(again.state, onFrontDoor = false), Tab.SETTINGS)!!
        assertEquals("so it runs on the Projects page the reload brought; a refusal there owes no second reload",
            Release.Run(Tab.SETTINGS, owesOnRefusal = false), release)
    }

    @Test fun aSecondPressWithNothingOnItsWayHoldsNothing() {
        val (s, now) = PressHold.pressed(idle.copy(held = Tab.SETTINGS), Tab.SETTINGS, owed = true)
        assertEquals(Tab.SETTINGS, now)
        assertNull(s.held)
    }

    @Test fun aTabWithNoDoorEndsTheHoldAndOwesTheReload() {
        // Settings held during a load; Agents pressed (no door); then Settings again, still during the load.
        var s = PressHold.pressed(PressHold.started(PressHold.requested()), Tab.SETTINGS, owed = true).state
        val by = PressHold.passedBy(s)
        assertNull(by.state.held)
        assertTrue("the reload is owed in its place", by.oweReload)
        val again = PressHold.pressed(by.state, Tab.SETTINGS, owed = true)
        assertNull("a fresh press, not the second press that runs at once: it waits", again.runNow)
        assertFalse("nothing held: nothing owed by passing by", PressHold.passedBy(idle).oweReload)
        val duringOurs = PressHold.pressed(PressHold.started(PressHold.requested(reload = true)), Tab.SETTINGS, owed = true).state
        assertFalse("during our own reload: that reload is the one owed", PressHold.passedBy(duringOurs).oweReload)
    }

    @Test fun aReleasedPressAsksAgainUntilTheBoardHasItsDoor() {
        val d = DoorAnswer.NO_DOOR
        assertEquals(PressHold.HeldRun.RETRY, PressHold.afterHeldRun(d, 0))
        assertEquals(PressHold.HeldRun.RETRY, PressHold.afterHeldRun(d, PressHold.doorTries - 2))
        assertEquals("then gives up, the reload still owed", PressHold.HeldRun.OWED, PressHold.afterHeldRun(d, PressHold.doorTries - 1))
        assertEquals("opened pays the reload", PressHold.HeldRun.PAID,
            PressHold.afterHeldRun(DoorAnswer.OPENED, 0))
        assertEquals("an unreadable answer is not asked again", PressHold.HeldRun.OWED,
            PressHold.afterHeldRun(DoorAnswer.ABSENT, 0))
        assertEquals("a refusal is not asked again", PressHold.HeldRun.OWED,
            PressHold.afterHeldRun(DoorAnswer.REFUSED, 0))
    }

    @Test fun aRetryStopsOnceThePersonMovesOn() {
        assertTrue(PressHold.stillMine(idle, Tab.SETTINGS, Tab.SETTINGS))
        assertFalse("another tab selected", PressHold.stillMine(idle, Tab.AGENTS, Tab.SETTINGS))
        assertFalse("a new page on its way", PressHold.stillMine(PressHold.requested(), Tab.SETTINGS, Tab.SETTINGS))
        assertFalse("a newer press held", PressHold.stillMine(idle.copy(held = Tab.PROJECTS), Tab.SETTINGS, Tab.SETTINGS))
        assertFalse("a front door that has yet to hand off", PressHold.stillMine(idle.copy(onFrontDoor = true), Tab.SETTINGS, Tab.SETTINGS))
    }

    @Test fun aPressWhosePageMovesOnByItselfIsHeldAgain() {
        val loading = PressHold.started(idle)   // the board's own navigation, no page we asked for
        assertEquals(Tab.SETTINGS, PressHold.reheld(loading, Tab.SETTINGS, Tab.SETTINGS)?.held)
        assertNull("another tab selected since", PressHold.reheld(loading, Tab.AGENTS, Tab.SETTINGS))
        assertNull("nothing on its way: not held", PressHold.reheld(idle, Tab.SETTINGS, Tab.SETTINGS))
        assertEquals("a front door that came and finished between two tries", Tab.SETTINGS,
            PressHold.reheld(idle.copy(onFrontDoor = true), Tab.SETTINGS, Tab.SETTINGS)?.held)
        assertNull("a newer press already held", PressHold.reheld(loading.copy(held = Tab.PROJECTS), Tab.SETTINGS, Tab.SETTINGS))
    }

    @Test fun aPressIsOwedForEachReasonAndOnlyThose() {
        assertFalse(PressHold.owed(idle, reloadOwed = false, wasOver = false))
        assertTrue("the reload under the list owed", PressHold.owed(idle, reloadOwed = true, wasOver = false))
        assertTrue("a Projects board page was over", PressHold.owed(idle, reloadOwed = false, wasOver = true))
        assertTrue("a press already held", PressHold.owed(idle.copy(held = Tab.SETTINGS), reloadOwed = false, wasOver = false))
        assertTrue("our own reload on its way", PressHold.owed(PressHold.requested(reload = true), reloadOwed = false, wasOver = false))
        assertFalse("another load on its way is not itself a debt", PressHold.owed(PressHold.requested(), reloadOwed = false, wasOver = false))
    }

    @Test fun aRefusalOnThePageOurReloadBroughtOwesNoSecondOne() {
        var s = PressHold.pressed(PressHold.started(PressHold.requested(reload = true)), Tab.PROJECTS, owed = true).state
        s = PressHold.finished(s, onFrontDoor = false)
        assertEquals(Release.Run(Tab.PROJECTS, owesOnRefusal = false), PressHold.release(s, Tab.PROJECTS)!!.second)
        // Any other page: a refusal owes it, as before.
        var t = PressHold.pressed(PressHold.started(PressHold.requested()), Tab.PROJECTS, owed = true).state
        t = PressHold.finished(t, onFrontDoor = false)
        assertEquals(Release.Run(Tab.PROJECTS, owesOnRefusal = true), PressHold.release(t, Tab.PROJECTS)!!.second)
        assertFalse("a failed reload is not the page it meant to bring",
            PressHold.finished(PressHold.started(PressHold.requested(reload = true)), onFrontDoor = false, failed = true).reloaded)
        assertFalse("the next page started is not it either", PressHold.started(s).reloaded)
    }

    @Test fun anOpenedAnswerPaysEvenAsThePageMovesOn() {
        val moving = PressHold.started(idle)   // the door's own click started a load before its answer came back
        assertEquals(PressHold.HeldRun.PAID, PressHold.afterAnswer(moving, Tab.SETTINGS, Tab.SETTINGS, DoorAnswer.OPENED, 0))
        assertEquals("not opened, the page moving: held again for it", PressHold.HeldRun.REHOLD,
            PressHold.afterAnswer(moving, Tab.SETTINGS, Tab.SETTINGS, DoorAnswer.NO_DOOR, 0))
        assertEquals("unanswered, the page moving: held again", PressHold.HeldRun.REHOLD,
            PressHold.afterAnswer(moving, Tab.SETTINGS, Tab.SETTINGS, null, 0))
        assertEquals("another tab chosen since: even opened decides nothing", PressHold.HeldRun.DROP,
            PressHold.afterAnswer(idle, Tab.AGENTS, Tab.SETTINGS, DoorAnswer.OPENED, 0))
        assertEquals("a newer press held: dropped", PressHold.HeldRun.DROP,
            PressHold.afterAnswer(idle.copy(held = Tab.PROJECTS), Tab.SETTINGS, Tab.SETTINGS, DoorAnswer.OPENED, 0))
        assertEquals("unanswered, nothing on its way: owed, never sent again", PressHold.HeldRun.OWED,
            PressHold.afterAnswer(idle, Tab.SETTINGS, Tab.SETTINGS, null, 0))
        assertEquals("no door yet: asked again", PressHold.HeldRun.RETRY,
            PressHold.afterAnswer(idle, Tab.SETTINGS, Tab.SETTINGS, DoorAnswer.NO_DOOR, 0))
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

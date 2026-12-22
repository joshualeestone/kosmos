package io.kosmos.app.probe11726

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import io.kosmos.app.MainActivity
import org.junit.FixMethodOrder
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.junit.runners.MethodSorters
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** kosmos#11726 measurement only (not for merge): NightBarsTest's resumed sequence, a configuration change, then a room screen. */
@RunWith(RobolectricTestRunner::class)
@FixMethodOrder(MethodSorters.NAME_ASCENDING)
class ProbeInPlaceTest {
    @get:Rule val rule = createComposeRule()
    private fun idle() = org.robolectric.Shadows.shadowOf(android.os.Looper.getMainLooper()).idle()
    private fun say(at: String) = println("probe11726 InPlace " + at + " running=" + androidx.compose.runtime.Recomposer.runningRecomposers.value.size + " pending=" + androidx.compose.runtime.Recomposer.runningRecomposers.value.map { it.hasPendingWork })

    @Test @Config(qualifiers = "notnight") fun a_resumeSwitchAndDestroy() {
        val screen = Robolectric.buildActivity(MainActivity::class.java).setup()
        idle(); say("resumed")
        val before = screen.get()
        val c = android.content.res.Configuration(before.resources.configuration)
        c.orientation = if (c.orientation == android.content.res.Configuration.ORIENTATION_PORTRAIT) android.content.res.Configuration.ORIENTATION_LANDSCAPE else android.content.res.Configuration.ORIENTATION_PORTRAIT; val w = c.screenWidthDp; c.screenWidthDp = c.screenHeightDp; c.screenHeightDp = w
        screen.configurationChange(c)
        idle(); say("switched same=" + (before === screen.get()))
        screen.pause().stop().destroy()
        idle(); say("destroyed")
    }

    @Test fun b_whatIsLeft() {
        val lp = org.robolectric.Shadows.shadowOf(android.os.Looper.getMainLooper())
        println("probe11726 left idling=" + androidx.test.espresso.IdlingRegistry.getInstance().resources.map { it.name } +
            " looperIdle=" + lp.isIdle + " nextTaskIn=" + (lp.nextScheduledTaskTime.toMillis() - android.os.SystemClock.uptimeMillis()) +
            " snapshotPending=" + androidx.compose.runtime.snapshots.Snapshot.current.hasPendingChanges())
        for ((t, st) in Thread.getAllStackTraces()) {
            if (t.isDaemon && !t.name.startsWith("DefaultDispatcher")) continue
            println("probe11726 thread " + t.name + " " + t.state + " :: " + st.take(8).joinToString(" < ") { it.className.substringAfterLast('.') + "." + it.methodName })
        }
    }

    @Test fun c_aRoomScreenAfterwardsGoesIdle() {
        say("next test")
        val box = androidx.compose.runtime.mutableStateOf(io.kosmos.app.board.RoomsPoller.Box())
        rule.setContent {
            io.kosmos.app.rooms.RoomScreen(project = io.kosmos.app.board.Rooms.parseProjects(mapOf("projects" to listOf(mapOf("id" to "spring", "name" to "Spring"))))!!.projects[0],
                state = io.kosmos.app.board.Rooms.RoomState("spring"), onBack = {}, onLoadOlder = {}, draft = "", returned = null, onReturnedTaken = {}, onDraft = {},
                box = box.value, onPost = {}, onOpenBoard = {})
        }
        box.value = io.kosmos.app.board.RoomsPoller.Box(line = "Not posted. No.")
        rule.onNodeWithText("Not posted. No.").assertIsDisplayed()
    }
}

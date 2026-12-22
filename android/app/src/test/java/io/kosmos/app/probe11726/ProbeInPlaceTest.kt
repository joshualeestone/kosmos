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
        for ((t, st) in Thread.getAllStackTraces()) {
            val mine = st.filter { it.className.startsWith("io.kosmos") }
            if (mine.isNotEmpty()) println("probe11726 endA " + t.name + " " + t.state + " :: " + mine.take(6).joinToString(" < ") { it.className.substringAfterLast('.') + "." + it.methodName + ":" + it.lineNumber })
        }
    }

    @Test fun b_whatIsLeft() {
        val lp = org.robolectric.Shadows.shadowOf(android.os.Looper.getMainLooper())
        println("probe11726 left looperIdle=" + lp.isIdle + " nextTaskIn=" + (lp.nextScheduledTaskTime.toMillis() - android.os.SystemClock.uptimeMillis()) +
            " snapshotPending=" + androidx.compose.runtime.snapshots.Snapshot.current.hasPendingChanges())
        android.os.Looper.getMainLooper().dump({ line -> println("probe11726 queue " + line) }, "")
        for ((t, st) in Thread.getAllStackTraces()) {
            if (t.isDaemon && !t.name.startsWith("DefaultDispatcher")) continue
            println("probe11726 thread " + t.name + " " + t.state + " :: " + st.take(8).joinToString(" < ") { it.className.substringAfterLast('.') + "." + it.methodName })
        }
    }

    @Test fun c_aRoomScreenAfterwardsGoesIdle() {
        say("next test")
        val box = androidx.compose.runtime.mutableStateOf(io.kosmos.app.board.RoomsPoller.Box())
        try { rule.setContent {
            io.kosmos.app.rooms.RoomScreen(project = io.kosmos.app.board.Rooms.parseProjects(mapOf("projects" to listOf(mapOf("id" to "spring", "name" to "Spring"))))!!.projects[0],
                state = io.kosmos.app.board.Rooms.RoomState("spring"), onBack = {}, onLoadOlder = {}, draft = "", returned = null, onReturnedTaken = {}, onDraft = {},
                box = box.value, onPost = {}, onOpenBoard = {})
        }
        box.value = io.kosmos.app.board.RoomsPoller.Box(line = "Not posted. No.")
        rule.onNodeWithText("Not posted. No.").assertIsDisplayed() } catch (e: Throwable) {
            println("probe11726 FAILED " + e.javaClass.simpleName + " snapshotPending=" + androidx.compose.runtime.snapshots.Snapshot.current.hasPendingChanges() +
                " recomposers=" + androidx.compose.runtime.Recomposer.runningRecomposers.value.map { it.hasPendingWork })
            android.os.Looper.getMainLooper().dump({ line -> println("probe11726 fqueue " + line) }, "")
            try {
                val gsm = Class.forName("androidx.compose.ui.platform.GlobalSnapshotManager")
                fun flag(n: String) = gsm.getDeclaredField(n).apply { isAccessible = true }.get(null)
                println("probe11726 fgsm started=" + flag("started") + " sent=" + flag("sent"))
                val main = Class.forName("androidx.compose.ui.platform.AndroidUiDispatcher").getMethod("access\$getMain\$delegate\$cp").invoke(null) as Lazy<*>
                val ctx = main.value as kotlin.coroutines.CoroutineContext
                val d = ctx[kotlin.coroutines.ContinuationInterceptor]!!
                fun f(n: String) = d.javaClass.getDeclaredField(n).apply { isAccessible = true }.get(d)
                val ch = f("choreographer"); val h = f("handler") as android.os.Handler
                println("probe11726 fui trampoline=" + f("scheduledTrampolineDispatch") + " frame=" + f("scheduledFrameDispatch") + " queued=" + (f("toRunTrampolined") as Collection<*>).size +
                    " what=" + (f("toRunTrampolined") as Collection<*>).map { it.toString().take(160) } + " onFrame=" + (f("toRunOnFrame") as Collection<*>).size + " sameChoreographer=" + (ch === android.view.Choreographer.getInstance()) +
                    " handlerLooperIsMain=" + (h.looper === android.os.Looper.getMainLooper()))
            } catch (x: Throwable) { println("probe11726 fui reflect failed " + x) }
            try {
                var reg: Any? = null
                var c: Class<*>? = rule.javaClass
                while (c != null && reg == null) { for (f in c.declaredFields) if (f.type.simpleName == "ComposeRootRegistry") { f.isAccessible = true; reg = f.get(rule) }; c = c.superclass }
                for (which in listOf("getCreatedComposeRoots", "getRegisteredComposeRoots")) {
                    @Suppress("UNCHECKED_CAST") val roots = reg!!.javaClass.getMethod(which).invoke(reg) as Set<androidx.compose.ui.platform.ViewRootForTest>
                    for (r in roots) { val v = r.view
                        println("probe11726 froot " + which + " view=" + v.javaClass.simpleName + "@" + System.identityHashCode(v) + " root=" + v.rootView.javaClass.simpleName + " rootParent=" + v.rootView.parent?.javaClass?.simpleName +
                            " attached=" + v.isAttachedToWindow + " ctx=" + v.context.javaClass.name + " layoutReq=" + v.isLayoutRequested + " hasPendingMeasureOrLayout=" + r.hasPendingMeasureOrLayout)
                    }
                }
            } catch (x: Throwable) { println("probe11726 froot reflect failed " + x) }
            for ((t, st) in Thread.getAllStackTraces()) {
                val mine = st.filter { it.className.startsWith("io.kosmos") || it.className.startsWith("java.net") || it.className.startsWith("sun.nio") || it.className.contains("compose") }
                if (mine.isEmpty()) continue
                println("probe11726 fthread " + t.name + " " + t.state + " :: " + mine.take(10).joinToString(" < ") { it.className.substringAfterLast('.') + "." + it.methodName + ":" + it.lineNumber })
            }
            throw e
        }
    }
}

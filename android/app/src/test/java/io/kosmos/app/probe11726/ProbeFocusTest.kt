package io.kosmos.app.probe11726

import android.view.View
import android.view.ViewGroup
import androidx.compose.ui.platform.ViewRootForTest
import androidx.compose.ui.semantics.SemanticsNode
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import io.kosmos.app.MainActivity
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner

/** kosmos#11726 measurement only (not for merge): what on MainActivity's first screen keeps its Recomposer busy. */
@RunWith(RobolectricTestRunner::class)
class ProbeFocusTest {
    private fun idle() = org.robolectric.Shadows.shadowOf(android.os.Looper.getMainLooper()).idle()
    private fun pending() = androidx.compose.runtime.Recomposer.runningRecomposers.value.map { it.hasPendingWork }
    private fun roots(v: View): List<ViewRootForTest> =
        (if (v is ViewRootForTest) listOf(v) else emptyList()) + ((v as? ViewGroup)?.let { g -> (0 until g.childCount).flatMap { roots(g.getChildAt(it)) } } ?: emptyList())
    private fun walk(n: SemanticsNode, out: MutableList<String>) {
        val c = n.config
        if (c.getOrNull(SemanticsProperties.Focused) == true) out += "FOCUSED " + (c.getOrNull(SemanticsProperties.EditableText) ?: "") + " " + (c.getOrNull(SemanticsProperties.Text) ?: "")
        n.children.forEach { walk(it, out) }
    }

    @Test fun whatIsBusy() {
        val screen = Robolectric.buildActivity(MainActivity::class.java).setup()
        idle()
        val found = mutableListOf<String>()
        val rs = roots(screen.get().window.decorView)
        rs.forEach { walk(it.semanticsOwner.unmergedRootSemanticsNode, found) }
        println("probe11726 Focus roots=" + rs.size + " pending=" + pending() + " focused=" + found + " viewFocus=" + screen.get().currentFocus?.javaClass?.simpleName)
        rs.forEach { it.view.clearFocus() }
        idle()
        println("probe11726 Focus afterClear pending=" + pending())
        org.robolectric.Shadows.shadowOf(android.os.Looper.getMainLooper()).idleFor(java.time.Duration.ofSeconds(3))
        println("probe11726 Focus after3s pending=" + pending())
        screen.pause().stop().destroy()
        idle()
    }
}

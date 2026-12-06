package io.kosmos.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * kosmos#8046 rooms, Johnny Cage's review of #10091: a notification tapped while the app is open on Projects loads its
 * page in the WebView, which the native rooms list may cover. MainActivity's LaunchedEffect(pushTap) therefore opens it
 * as a board page over the tab (rooms.openBoard(), behind roomsPushOpensBoard on the Projects tab). RoomsPollerTest pins
 * the decision; nothing there can see the wiring, and a Compose effect cannot run on the JVM, so this reads the source,
 * as ChromeClientGuardTest does. Deleting the call, or passing another tab, would otherwise pass every test and drop the
 * tap under the list.
 */
class RoomsPushTapGuardTest {
    private fun srcMain(): File {
        var dir: File? = File(System.getProperty("user.dir") ?: ".").absoluteFile
        while (dir != null) {
            File(dir, "src/main/java").takeIf { it.isDirectory }?.let { return it }
            File(dir, "android/app/src/main/java").takeIf { it.isDirectory }?.let { return it }
            dir = dir.parentFile
        }
        error("no src/main/java above ${System.getProperty("user.dir")}")
    }

    private val wiring = "if (roomsPushOpensBoard(projectsTab, webViewReady = webView != null)) rooms.openBoard()"

    /**
     * [source] with its line comments taken out, so a call commented out with // is no call. Block comments are not
     * handled, and a // inside a string cuts its line; neither occurs in the push-tap effect, and the openers are
     * matched exactly, so a reformat turns this test red, never falsely green.
     */
    fun code(source: String): String = source.lines().joinToString("\n") { it.substringBefore("//") }

    /** The block opened by the first [opener] in [source], braces included, by brace count; null when there is none. */
    fun block(source: String, opener: String): String? {
        val start = source.indexOf(opener).takeIf { it >= 0 } ?: return null
        var depth = 0
        for (i in source.indexOf('{', start) until source.length) {
            when (source[i]) {
                '{' -> depth++
                '}' -> if (--depth == 0) return source.substring(start, i + 1)
            }
        }
        return null
    }

    /** The push-tap effect in [source], comments out. */
    fun pushTapEffect(source: String): String? = block(code(source), "LaunchedEffect(pushTap) {")

    /** Whether [effect] opens the board page, once, inside the block for a tap it loads, on the Projects tab. */
    fun opensTheBoardPage(effect: String?): Boolean {
        val loads = effect?.let { block(it, "if (t.loadsOver(firstTap)) {") } ?: return false
        return loads.split(wiring).size == 2 && effect.split(wiring).size == 2
    }

    @Test fun aTapLoadedOnProjectsOpensAsABoardPage() {
        val main = File(srcMain(), "io/kosmos/app/MainActivity.kt").readText()
        val effect = pushTapEffect(main)
        assertTrue("found the push-tap effect", effect != null)
        assertTrue("it opens the tapped page as a board page over Projects, once, inside the tap it loads. If MainActivity " +
            "was only reformatted or renamed, update `wiring` and the openers here to match:\n$effect", opensTheBoardPage(effect))
    }

    @Test fun theGuardCanFail() {
        val good = """
            LaunchedEffect(pushTap) {
                val t = pushTap ?: return@LaunchedEffect
                if (t.loadsOver(firstTap)) {
                    poller.pushTapped(t.url, agentsTab)?.let { applyEffect(it) }
                    $wiring
                }
            }
        """.trimIndent()
        assertTrue("CONTROL: the wiring as written passes", opensTheBoardPage(pushTapEffect(good)))
        assertEquals("CONTROL: the block ends at its own brace", good, pushTapEffect("val x = 1\n$good\nval y = 2"))
        assertTrue("the call deleted", !opensTheBoardPage(pushTapEffect(good.replace(" rooms.openBoard()", " Unit"))))
        assertTrue("another tab passed", !opensTheBoardPage(pushTapEffect(good.replace("roomsPushOpensBoard(projectsTab", "roomsPushOpensBoard(agentsTab"))))
        assertTrue("outside the tap it loads", !opensTheBoardPage(pushTapEffect(good.replace("if (t.loadsOver(firstTap)) {", "run {"))))
        assertTrue("after the tap's block closes", !opensTheBoardPage(pushTapEffect(good.replace(
            "applyEffect(it) }\n        $wiring\n    }", "applyEffect(it) }\n    }\n    $wiring"))))
        assertTrue("commented out", !opensTheBoardPage(pushTapEffect(good.replace(wiring, "// $wiring"))))
        assertTrue("no effect at all", !opensTheBoardPage(pushTapEffect("LaunchedEffect(Unit) { }")))
    }
}

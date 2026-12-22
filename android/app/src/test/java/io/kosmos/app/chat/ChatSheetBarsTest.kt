package io.kosmos.app.chat

import android.content.res.Configuration
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.core.view.WindowCompat
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.shadows.ShadowDialog

/**
 * kosmos#11678: an open sheet's bars follow a light/dark switch. A real ModalBottomSheet is shown with
 * SheetBarsFollowTheMode inside, the mode is switched each way while it stays open, and the icons are read from the
 * sheet's own window. Every sheet or dialog in the app's source is held to the call.
 */
@RunWith(RobolectricTestRunner::class)
@OptIn(ExperimentalMaterial3Api::class)
class ChatSheetBarsTest {

    @get:Rule val rule = createComposeRule()

    private fun mode(night: Boolean) = Configuration().apply {
        uiMode = (if (night) Configuration.UI_MODE_NIGHT_YES else Configuration.UI_MODE_NIGHT_NO) or
            Configuration.UI_MODE_TYPE_NORMAL
    }

    @Test fun anOpenSheetsIconsFollowTheModeEachWay() {
        val night = mutableStateOf(false)
        rule.setContent {
            ModalBottomSheet(onDismissRequest = {}) {
                CompositionLocalProvider(LocalConfiguration provides mode(night.value)) { SheetBarsFollowTheMode() }
            }
        }
        rule.waitForIdle()
        val window = checkNotNull(ShadowDialog.getLatestDialog()?.window) { "the sheet's window" }
        fun icons() = WindowCompat.getInsetsController(window, window.decorView).let {
            it.isAppearanceLightStatusBars to it.isAppearanceLightNavigationBars
        }
        assertEquals("light: dark icons", true to true, icons())
        night.value = true
        rule.waitForIdle()
        assertEquals("to dark: white icons", false to false, icons())
        night.value = false
        rule.waitForIdle()
        assertEquals("back to light: dark icons", true to true, icons())
    }

    /**
     * Every sheet or dialog window the app opens, in any file, starts its content with the call, so its bars follow a
     * switch. Read from the source (a text check, not a run): a line outside a comment that calls one of the four
     * names must end with its content's brace, and the next line must be the call. Not covered: a sheet or dialog
     * under another name (a library's own, or a wrapper of ours), and a call placed elsewhere in its content. A
     * DropdownMenu or Popup is left out on purpose: it is a popup over the window, which keeps the window's bars.
     * The control: the chat's two sheets are among those found.
     */
    @Test fun everySheetInTheAppSetsItsBarsAgain() {
        var dir: File? = File(System.getProperty("user.dir") ?: ".").absoluteFile
        var main: File? = null
        while (dir != null && main == null) {
            main = listOf(File(dir, "src/main"), File(dir, "android/app/src/main")).firstOrNull {
                File(it, "java/io/kosmos/app/chat/ChatScreen.kt").isFile
            }
            dir = dir.parentFile
        }
        val root = main ?: error("no src/main above ${System.getProperty("user.dir")}")
        val opens = Regex("""(^|[^\w.])(ModalBottomSheet|Dialog|AlertDialog|BasicAlertDialog)\(""")
        fun code(line: String) = line.trim().let { !it.startsWith("*") && !it.startsWith("/") }
        val found = root.walkTopDown().filter { it.isFile && it.extension == "kt" }.flatMap { file ->
            val lines = file.readLines()
            lines.indices.filter { code(lines[it]) && opens.containsMatchIn(lines[it]) }.map { at ->
                val name = "${file.name}:${at + 1}"
                val next = lines.drop(at + 1).firstOrNull { it.isNotBlank() }?.trim()
                Triple(name, lines[at].trimEnd().endsWith("{"), next == "SheetBarsFollowTheMode()")
            }
        }.toList()
        assertEquals("the control: the chat's two sheets are found", 2,
            found.count { it.first.startsWith("ChatScreen.kt:") })
        for ((where, opensContent, calls) in found) {
            assertEquals("$where opens its content on the same line", true, opensContent)
            assertEquals("$where starts its content with SheetBarsFollowTheMode()", true, calls)
        }
    }
}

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
 * sheet's own window. The chat's sheets are held to the call by counting it against the sheets in ChatScreen.kt.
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

    @Test fun everyChatSheetSetsItsBarsAgain() {
        val path = "src/main/java/io/kosmos/app/chat/ChatScreen.kt"
        var dir: File? = File(System.getProperty("user.dir") ?: ".").absoluteFile
        var file: File? = null
        while (dir != null && file == null) {
            file = listOf(File(dir, path), File(dir, "android/app/$path")).firstOrNull { it.isFile }
            dir = dir.parentFile
        }
        val source = file?.readText() ?: error("no $path above ${System.getProperty("user.dir")}")
        val sheets = Regex("""\bModalBottomSheet\(""").findAll(source).count()
        val calls = Regex("""^\s*SheetBarsFollowTheMode\(\)\s*$""", RegexOption.MULTILINE).findAll(source).count()
        assertEquals("the control: the chat has its two sheets", 2, sheets)
        assertEquals("one call in each sheet", sheets, calls)
    }
}

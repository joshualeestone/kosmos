package io.kosmos.app

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.material3.Surface
import androidx.compose.ui.Modifier
import io.kosmos.app.board.AllowList
import io.kosmos.app.board.Board
import io.kosmos.app.shell.AppTextSize
import io.kosmos.app.shell.ShellLoad
import io.kosmos.app.shell.TextSizePanel
import io.kosmos.app.signin.AllowListPreview
import io.kosmos.app.signin.NativeSignIn
import io.kosmos.app.shell.KosmosTheme
import io.kosmos.app.signin.NativeSignInScreen

/**
 * Debug build only (kosmos#8046 text size, Liu Kang's review of #10041 item 3). Draws one native screen, under the
 * app's own text size (AppTextSize, as MainActivity does), from made-up data, so a screen that needs a signed-in
 * account can be looked at at a large phone text size without signing in:
 *
 *   adb shell am start -n io.kosmos.app/.TextSizeGalleryActivity --es screen allow
 *
 * Screens: email, code, allow, allow-none, error, error-mac, panel, probe (the density the text is drawn with). Nothing here sends anything: the sign-in steps are
 * given an address that resolves nowhere (.invalid), so a stray press cannot reach Kosmos+.
 */
class TextSizeGalleryActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val screen = intent.getStringExtra("screen") ?: "email"
        val nowhere = "https://gallery.invalid"
        setContent {
            AppTextSize {
                when (screen) {
                    "code" -> NativeSignInScreen(origin = nowhere, onSignedIn = {}, onWeb = {},
                        startAt = NativeSignIn.Screen.Code(email = "someone.with.a.long.address@example.com"))
                    "allow" -> AllowListPreview(AllowList.State(code = "482107", rows = rows(asking = true)))
                    "allow-none" -> AllowListPreview(AllowList.State(rows = rows(asking = false)))
                    "error", "error-mac" -> KosmosTheme {
                        Surface(Modifier.fillMaxSize().systemBarsPadding()) {
                            BoardErrorPane(
                                failure = if (screen == "error-mac") ShellLoad.LoadFailure.MAC_UNREACHABLE else ShellLoad.LoadFailure.UNREACHABLE,
                                onRetry = {},
                            )
                        }
                    }
                    "probe" -> KosmosTheme { Surface(Modifier.fillMaxSize().systemBarsPadding()) { Probe() } }
                    "panel" -> KosmosTheme { Surface(Modifier.fillMaxSize()) { TextSizePanel(Modifier.systemBarsPadding()) } }
                    else -> NativeSignInScreen(origin = nowhere, onSignedIn = {}, onWeb = {})
                }
            }
        }
    }

    /** Every state a row can show, with long made-up computer names (the longest a person is likely to give one). */
    private fun rows(asking: Boolean): List<Board.AllowRow> {
        val states = if (asking) Board.AllowState.entries else Board.AllowState.entries.filter { it.settled && it != Board.AllowState.ALLOWED }
        return states.mapIndexed { i, st ->
            Board.AllowRow(name = listOf("Studio Mac mini upstairs", "MacBook Pro 16-inch", "Office", "Cloud computer")[i % 4] + " " + (i + 1),
                address = "mac$i.example.invalid", state = st)
        }
    }

    /** What the text under AppTextSize is drawn with: the density's class and scale, what 30 sp comes to through it,
     *  and a measured line beside a drawn one, so a device shows whether native text grows linearly. */
    @androidx.compose.runtime.Composable
    private fun Probe() {
        val d = androidx.compose.ui.platform.LocalDensity.current
        val m = androidx.compose.ui.text.rememberTextMeasurer()
        val style = androidx.compose.ui.text.TextStyle(fontSize = androidx.compose.ui.unit.TextUnit(20f, androidx.compose.ui.unit.TextUnitType.Sp))
        val measured = m.measure("Check your email", style).size.width
        val px = with(d) { androidx.compose.ui.unit.TextUnit(20f, androidx.compose.ui.unit.TextUnitType.Sp).toPx() }
        androidx.compose.foundation.layout.Column {
            androidx.compose.material3.Text("probe class=${d::class.java.simpleName} density=${d.density} fontScale=${d.fontScale} 20sp=${px}px measured=${measured}px",
                style = androidx.compose.ui.text.TextStyle(fontSize = androidx.compose.ui.unit.TextUnit(10f, androidx.compose.ui.unit.TextUnitType.Sp)))
            androidx.compose.material3.Text("Check your email", style = style, softWrap = false)
            // As the preview asks for its size (boardSp): drawn, this is the linear width (20 sp times the factor at
            // 1.0's width), wider than the lines above, which follow Android's font table above a scale of 1.03.
            androidx.compose.material3.Text("Check your email", style = style.copy(fontSize = io.kosmos.app.shell.boardSp(20.0), letterSpacing = androidx.compose.ui.unit.TextUnit(0f, androidx.compose.ui.unit.TextUnitType.Sp)), softWrap = false)
        }
    }
}

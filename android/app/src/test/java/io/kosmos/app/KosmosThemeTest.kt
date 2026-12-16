package io.kosmos.app

import androidx.compose.material3.ColorScheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import io.kosmos.app.agents.agentsPalette
import io.kosmos.app.shell.kosmosScheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** kosmos#11225: the app's frame is light or dark with the phone, in Kosmos's colours, never Android's stock scheme. */
class KosmosThemeTest {
    private fun roles(s: ColorScheme): Map<String, Color> = mapOf(
        "primary" to s.primary, "onPrimary" to s.onPrimary, "primaryContainer" to s.primaryContainer, "onPrimaryContainer" to s.onPrimaryContainer,
        "secondary" to s.secondary, "onSecondary" to s.onSecondary, "secondaryContainer" to s.secondaryContainer, "onSecondaryContainer" to s.onSecondaryContainer,
        "tertiary" to s.tertiary, "onTertiary" to s.onTertiary, "tertiaryContainer" to s.tertiaryContainer, "onTertiaryContainer" to s.onTertiaryContainer,
        "inversePrimary" to s.inversePrimary, "inverseSurface" to s.inverseSurface, "inverseOnSurface" to s.inverseOnSurface,
        "background" to s.background, "onBackground" to s.onBackground, "surface" to s.surface, "onSurface" to s.onSurface,
        "surfaceVariant" to s.surfaceVariant, "onSurfaceVariant" to s.onSurfaceVariant, "surfaceTint" to s.surfaceTint,
        "surfaceDim" to s.surfaceDim, "surfaceBright" to s.surfaceBright, "surfaceContainerLowest" to s.surfaceContainerLowest, "surfaceContainerLow" to s.surfaceContainerLow, "surfaceContainer" to s.surfaceContainer,
        "surfaceContainerHigh" to s.surfaceContainerHigh, "surfaceContainerHighest" to s.surfaceContainerHighest,
        "outline" to s.outline, "outlineVariant" to s.outlineVariant,
    )

    private fun contrast(a: Color, b: Color): Double {
        val x = a.luminance() + 0.05; val y = b.luminance() + 0.05
        return (maxOf(x, y) / minOf(x, y)).toDouble()
    }

    @Test fun theBarIsDarkInDarkModeAndLightInLight() {
        assertEquals(Color(0xff17191c), kosmosScheme(agentsPalette(dark = true)).surface)
        assertEquals(Color(0xffffffff), kosmosScheme(agentsPalette(dark = false)).surface)
        // CONTROL: the stock scheme a bare MaterialTheme gives is light, so this test would see it come back.
        assertTrue(lightColorScheme().surface.luminance() > 0.8f)
    }

    @Test fun noRoleKeepsTheStockColour() {
        for (dark in listOf(true, false)) {
            val ours = roles(kosmosScheme(agentsPalette(dark)))
            val stock = roles(if (dark) darkColorScheme() else lightColorScheme())
            assertEquals("dark=$dark: roles still in Android's stock colour", emptySet<String>(),
                ours.filter { (k, v) -> v == stock[k] }.keys)
        }
    }

    @Test fun theWordsCanBeRead() {
        for (dark in listOf(true, false)) {
            val s = kosmosScheme(agentsPalette(dark))
            for ((name, pair) in mapOf(
                "a tab not chosen" to (s.onSurfaceVariant to s.surface), "the chosen tab" to (s.primary to s.surface),
                "words on the page" to (s.onBackground to s.background), "a button's word" to (s.onPrimary to s.primary), "an error" to (s.error to s.surface),
                "the preview bubble" to (s.onSurface to s.surfaceVariant),
            )) assertTrue("dark=$dark: $name has contrast ${contrast(pair.first, pair.second)}", contrast(pair.first, pair.second) >= 4.5)
            assertTrue("dark=$dark: a button's border", contrast(s.outline, s.surface) >= 3.0)
        }
    }

    /** Any call of MaterialTheme, with colours or not, on one line or two; reading MaterialTheme.colorScheme is not one. */
    private val call = Regex("""\bMaterialTheme\s*[({]""")
    private fun withoutComments(code: String) = code.replace(Regex("""/\*[\s\S]*?\*/"""), "").replace(Regex("""//.*"""), "")

    /** The two files that give a scheme of their own: the app's theme, and the sign-in screens'. */
    private val themes = setOf("KosmosTheme.kt", "NativeSignInScreen.kt")

    @Test fun onlyTheThemesCallMaterialTheme() {
        for (bug in listOf("MaterialTheme { }", "MaterialTheme(colorScheme = lightColorScheme()) { }", "MaterialTheme\n  {\n}"))
            assertTrue("CONTROL: sees $bug", call.containsMatchIn(bug))
        for (fine in listOf("KosmosTheme { }", "color = MaterialTheme.colorScheme.primary"))
            assertTrue("CONTROL: leaves $fine", !call.containsMatchIn(fine))
        var dir: File? = File(System.getProperty("user.dir") ?: ".").absoluteFile
        val main = "src/main/java/io/kosmos/app/MainActivity.kt"
        while (dir != null && !File(dir, main).isFile && !File(dir, "android/app/$main").isFile) dir = dir.parentFile
        val app = if (File(dir!!, main).isFile) dir else File(dir, "android/app")
        val files = listOf("main", "debug").flatMap { File(app, "src/$it/java").walk().filter { f -> f.extension == "kt" }.toList() }
        assertEquals("use KosmosTheme", themes, files.filter { call.containsMatchIn(withoutComments(it.readText())) }.map { it.name }.toSet())
        assertTrue("the app itself is drawn in KosmosTheme",
            Regex("""setContent\s*\{\s*AppTextSize\s*\{\s*KosmosTheme\s*\{""").containsMatchIn(withoutComments(File(app, main).readText())))
    }
}

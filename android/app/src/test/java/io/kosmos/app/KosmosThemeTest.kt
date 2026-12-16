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
        "secondary" to s.secondary, "secondaryContainer" to s.secondaryContainer, "onSecondaryContainer" to s.onSecondaryContainer,
        "tertiary" to s.tertiary, "tertiaryContainer" to s.tertiaryContainer, "onTertiaryContainer" to s.onTertiaryContainer,
        "inversePrimary" to s.inversePrimary, "inverseSurface" to s.inverseSurface, "inverseOnSurface" to s.inverseOnSurface,
        "background" to s.background, "onBackground" to s.onBackground, "surface" to s.surface, "onSurface" to s.onSurface,
        "surfaceVariant" to s.surfaceVariant, "onSurfaceVariant" to s.onSurfaceVariant, "surfaceTint" to s.surfaceTint,
        "surfaceDim" to s.surfaceDim, "surfaceContainerLow" to s.surfaceContainerLow, "surfaceContainer" to s.surfaceContainer,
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
            // White on white is a match of values, not a role left out: light Kosmos words and Material share none else.
            val kept = ours.filter { (k, v) -> v == stock[k] && v != Color.White }.keys
            assertEquals("dark=$dark: roles still in Android's stock colour", emptySet<String>(), kept)
        }
    }

    @Test fun theWordsCanBeRead() {
        for (dark in listOf(true, false)) {
            val s = kosmosScheme(agentsPalette(dark))
            for ((name, pair) in mapOf(
                "a tab not chosen" to (s.onSurfaceVariant to s.surface), "the chosen tab" to (s.primary to s.surface),
                "words on the page" to (s.onBackground to s.background), "a button's word" to (s.onPrimary to s.primary),
                "the preview bubble" to (s.onSurface to s.surfaceVariant),
            )) assertTrue("dark=$dark: $name has contrast ${contrast(pair.first, pair.second)}", contrast(pair.first, pair.second) >= 4.5)
        }
    }

    /** A bare `MaterialTheme {` (or `MaterialTheme(` with no colours) is the stock light scheme: the cause of #11225. */
    private val bare = Regex("""\bMaterialTheme\s*(\{|\((?![^)]*colorScheme))""")

    @Test fun nothingDrawsInTheBareTheme() {
        assertTrue("CONTROL: the pattern sees the bare form", bare.containsMatchIn("setContent { MaterialTheme { Text(\"x\") } }"))
        var dir: File? = File(System.getProperty("user.dir") ?: ".").absoluteFile
        while (dir != null && !File(dir, "src/main/java/io/kosmos/app").isDirectory && !File(dir, "android/app/src/main/java/io/kosmos/app").isDirectory) dir = dir.parentFile
        val app = if (File(dir!!, "src/main/java/io/kosmos/app").isDirectory) dir else File(dir, "android/app")
        val files = listOf("main", "debug").flatMap { File(app, "src/$it/java").walk().filter { f -> f.extension == "kt" }.toList() }
        assertTrue("CONTROL: found the app's files", files.any { it.name == "MainActivity.kt" })
        val hits = files.filter { f -> f.readLines().any { l -> bare.containsMatchIn(l.substringBefore("//")) && !l.trimStart().startsWith("*") } }.map { it.name }
        assertEquals("use KosmosTheme", emptyList<String>(), hits)
    }
}

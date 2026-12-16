package io.kosmos.app.shell

import androidx.compose.material3.ColorScheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.graphics.Color
import io.kosmos.app.agents.AgentsPalette
import io.kosmos.app.agents.agentsPalette

/**
 * kosmos#11225: the app's own colours for everything drawn outside a native screen (the tab bar, the text size panel,
 * the page that could not load), light or dark with the phone. A bare MaterialTheme is Android's stock LIGHT scheme day
 * and night, which left a white bar with purple words under a dark screen. Every role Material's
 * stock scheme tints purple is named. Left stock: the scrim (black) and the error containers, which nothing here draws.
 * The native screens pass their own colours; what they leave to the theme (the Not now border) comes from here.
 */
@Composable
fun KosmosTheme(content: @Composable () -> Unit) {
    val p = agentsPalette()
    MaterialTheme(colorScheme = remember(p.dark) { kosmosScheme(p) }, content = content)
}

/** The board's tokens as a Material scheme. The sign-in screens keep a smaller one of their own, from the same tokens. */
internal fun kosmosScheme(p: AgentsPalette): ColorScheme = (if (p.dark) darkColorScheme() else lightColorScheme()).copy(
    primary = p.primary, onPrimary = p.ground, primaryContainer = p.avatarFill, onPrimaryContainer = p.primary,
    secondary = p.secondary, onSecondary = p.ground, secondaryContainer = p.avatarFill, onSecondaryContainer = p.primary,
    tertiary = p.secondary, onTertiary = p.ground, tertiaryContainer = p.avatarFill, onTertiaryContainer = p.primary,
    inversePrimary = p.ground, inverseSurface = p.primary, inverseOnSurface = p.ground,
    background = p.ground, onBackground = p.primary,
    surface = p.card, onSurface = p.primary, surfaceVariant = p.avatarFill, onSurfaceVariant = p.secondary,
    surfaceTint = p.card, surfaceBright = p.card, surfaceDim = p.ground,
    surfaceContainerLowest = p.ground, surfaceContainerLow = p.card, surfaceContainer = p.card,
    surfaceContainerHigh = p.card, surfaceContainerHighest = p.avatarFill,
    outline = p.secondary, outlineVariant = p.separator,   // secondary: a button's border has to be seen (quiet is 2.1:1)
    error = if (p.dark) Color(0xffff8c82) else Color(0xffb3261e), onError = p.ground,
)

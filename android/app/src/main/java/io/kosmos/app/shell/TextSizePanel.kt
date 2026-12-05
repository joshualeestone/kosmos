package io.kosmos.app.shell

import android.content.Context
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.disabled
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/**
 * kosmos#8046 text size: the Compose wiring over [TextSizeLogic]. [AppTextSize] wraps the app's root, so every native
 * text follows the one factor; [TextSizePanel] is the control at the top of the Settings tab (Mona Lisa's order on
 * #9832: the control row, the preview, the reset, the footer).
 */

/** The chosen step and the phone's own scale, for the panel and the board's page script. */
class AppTextSizeState(val step: Int, val phoneScale: Float, val set: (Int) -> Unit) {
    val factor: Double get() = TextSizeLogic.factor(phoneScale, step)
}

val LocalAppTextSize = staticCompositionLocalOf { AppTextSizeState(TextSizeLogic.defaultStep, 1f) {} }

/** The app's own preferences, on this phone only. */
private const val PREFS = "io.kosmos.app.settings"

/** The saved step; anything unreadable (a value of another type throws in getInt) is the default, never a crash. */
internal fun loadStep(context: Context): Int {
    val p = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    val stored = runCatching { if (p.contains(TextSizeLogic.storeKey)) p.getInt(TextSizeLogic.storeKey, -1) else null }.getOrNull()
    return TextSizeLogic.step(stored)
}

internal fun saveStep(context: Context, step: Int) {
    context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putInt(TextSizeLogic.storeKey, step).apply()
}

/** The px pages remembered for the board's zoom (TextSizeLogic.rememberPx), oldest first; unreadable is none. Kept as
 *  one newline-separated string, because a string set has no order to drop the oldest by. */
internal fun loadPxPages(context: Context): List<String> {
    val p = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    val stored = runCatching { p.getString(TextSizeLogic.pxPagesKey, null) }.getOrNull() ?: return emptyList()
    return stored.split('\n').filter { it.isNotEmpty() }.takeLast(TextSizeLogic.pxPagesKept)
}

internal fun savePxPages(context: Context, pages: List<String>) {
    context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(TextSizeLogic.pxPagesKey, pages.joinToString("\n")).apply()
}

/**
 * The density the app draws at: Compose's own, at [TextSizeLogic.factor]. Its sp goes through Android 14's non-linear
 * font table from a scale of about 1.03 up, as every Android app's text does: small text grows with the factor, a
 * headline grows less (at 2.0 a 30 sp title is about 1.27 times, not double, so it does not overflow its screen).
 *
 * Liu Kang's review of #10041, item 3, and a measurement on an emulator: a density of our own whose sp was linear
 * (LinearDensity, review 1) never reached drawn text. Compose's text node lays out with its measure scope as the
 * density (foundation 1.7, TextStringSimpleNode.measure), and a measure scope carries only the density and the font
 * scale, so its sp conversion is Compose's default, non-linear one. Measured at a phone scale of 2.0: the provided
 * density said 30 sp was 100.5 px, a TextMeasurer through it measured 762 px, and the same Text as drawn was 480 px.
 * So the root now provides the density the text node really uses, and the sizes that must be exact ask it for the sp
 * that draws at the dp they need ([exactSp]), which the same table turns back into that dp.
 */
internal fun appDensity(density: Float, factor: Double): Density = Density(density, factor.toFloat())

/** The sp that draws at exactly [dp] under the current density, through its own font table (see [appDensity]). */
@Composable
internal fun exactSp(dp: Dp): TextUnit = with(LocalDensity.current) { dp.toSp() }

/** The sp that draws at exactly [sp] times the factor, as the board's rem text does: the preview's message size. */
@Composable
internal fun boardSp(sp: Double): TextUnit = LocalDensity.current.boardSpOf(sp)

/** [boardSp] for a given density (the test calls this one). */
internal fun Density.boardSpOf(sp: Double): TextUnit = (sp * fontScale).dp.toSp()

/** The app's root: reads the phone's own scale, then draws everything under it at [TextSizeLogic.factor]. */
@Composable
fun AppTextSize(content: @Composable () -> Unit) {
    val context = LocalContext.current
    val phoneScale = LocalConfiguration.current.fontScale
    var step by remember { mutableIntStateOf(loadStep(context)) }
    val state = AppTextSizeState(step, phoneScale) { s -> step = TextSizeLogic.step(s); saveStep(context, step) }
    val density = LocalDensity.current.density
    CompositionLocalProvider(
        LocalDensity provides appDensity(density, state.factor),
        LocalAppTextSize provides state,
    ) { content() }
}

/**
 * Review 9: a Dialog, Popup, DropdownMenu or ModalBottomSheet gets its own window, whose LocalDensity is the window's
 * own again, so the step does not reach it. Wrap such content in this. TextSizeScopeGuardTest fails on one without it
 * (the iPhone's sheets had the same gap, #9832).
 */
@Composable
fun AppTextSizeScope(content: @Composable () -> Unit) {
    val density = LocalDensity.current.density
    val factor = LocalAppTextSize.current.factor
    CompositionLocalProvider(LocalDensity provides appDensity(density, factor)) { content() }
}

/** A size in sp that stays at [dp] whatever the factor: the row's glyphs and label do not grow (Mona Lisa). */
@Composable
private fun fixedSp(dp: Dp) = exactSp(dp)

@Composable
fun TextSizePanel(modifier: Modifier = Modifier) {
    val ts = LocalAppTextSize.current
    val haptics = LocalHapticFeedback.current
    val smaller = TextSizeLogic.smallerStep(ts.phoneScale, ts.step)
    val larger = TextSizeLogic.largerStep(ts.phoneScale, ts.step)
    val colors = MaterialTheme.colorScheme
    fun go(to: Int?) { to ?: return; ts.set(to); haptics.performHapticFeedback(HapticFeedbackType.TextHandleMove) }
    // The heading and the value grow with the setting, up to 1.35 times, so the label never wraps; the glyphs stay fixed.
    val grow = TextSizeLogic.labelScale(ts.factor).toFloat()
    // After Reset the row it was on goes away: keyboard focus moves to the plus, as on the board (review 3), once the
    // redrawn row has it on; at a phone scale where the plus stays off, to the minus (review 4). Only with a keyboard
    // or D-pad: in touch mode a clickable takes no focus (review 5). TalkBack hears the new value from the label's
    // live region; its own focus is not moved.
    val plusFocus = remember { FocusRequester() }
    val minusFocus = remember { FocusRequester() }
    var focusAfterReset by remember { mutableStateOf(false) }
    LaunchedEffect(focusAfterReset, ts.step) {
        if (!focusAfterReset) return@LaunchedEffect
        focusAfterReset = false
        runCatching { if (larger != null) plusFocus.requestFocus() else minusFocus.requestFocus() }
    }

    // Never more than 45% of the screen, scrolling inside itself past that, so the board's page under it always has
    // room at the largest size, in landscape and on a small phone (review 2).
    val most = (LocalConfiguration.current.screenHeightDp * 0.45f).dp
    Column(
        // The surface first, then the status bar's inset, so the strip under the status bar is the panel's colour.
        modifier = Modifier.fillMaxWidth().background(colors.surface).then(modifier).heightIn(max = most)
            .verticalScroll(rememberScrollState()).padding(horizontal = 16.dp, vertical = 8.dp),
    ) {
        // The heading grows with the setting, inside a slot of its largest height, so the row under it and its two
        // buttons stay at one place on screen at every step (Mona Lisa; review 5).
        Box(modifier = Modifier.height((20 * TextSizeLogic.labelGrowsTo).dp), contentAlignment = Alignment.BottomStart) { Text(
            "Text size", style = MaterialTheme.typography.titleSmall, fontSize = fixedSp(14.dp * grow), lineHeight = fixedSp(20.dp * grow),
            color = colors.onSurfaceVariant, modifier = Modifier.semantics { heading() },
        ) }

        // 1. The control row: a fixed height, the two buttons pinned to its ends.
        Row(modifier = Modifier.fillMaxWidth().height(52.dp), verticalAlignment = Alignment.CenterVertically) {
            StepButton(glyph = "A−", label = "Smaller text", glyphSize = 16.dp, enabled = smaller != null, focus = minusFocus) { go(smaller) }
            Box(modifier = Modifier.weight(1f), contentAlignment = Alignment.Center) {
                Text(
                    TextSizeLogic.shown(ts.phoneScale, ts.step),
                    fontSize = fixedSp(17.dp * grow),
                    lineHeight = fixedSp(24.dp * grow), // fits the fixed 52 dp row at every step
                    fontWeight = FontWeight.SemiBold,
                    style = MaterialTheme.typography.bodyLarge.copy(fontFeatureSettings = "tnum"),
                    color = colors.onSurface,
                    maxLines = 1,
                    softWrap = false,
                    overflow = TextOverflow.Clip,
                    modifier = Modifier.semantics {
                        contentDescription = TextSizeLogic.spokenShown(ts.phoneScale, ts.step)
                        liveRegion = LiveRegionMode.Polite
                    },
                )
            }
            StepButton(glyph = "A+", label = "Larger text", glyphSize = 22.dp, enabled = larger != null, focus = plusFocus) { go(larger) }
        }

        // 2. The preview: the board's two sentences at a real message's size times the same factor.
        Column(
            modifier = Modifier.fillMaxWidth().padding(vertical = 12.dp)
                .clearAndSetSemantics {
                    contentDescription = "Preview: " + TextSizeLogic.previewMine + " " + TextSizeLogic.previewAgent
                },
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            // The board's bubble is at most 85% of the conversation's width: here, of the panel's.
            Box(modifier = Modifier.fillMaxWidth(), contentAlignment = Alignment.CenterEnd) {
                Box(modifier = Modifier.fillMaxWidth(0.85f), contentAlignment = Alignment.CenterEnd) {
                    Bubble(TextSizeLogic.previewMine, mine = true)
                }
            }
            Box(modifier = Modifier.fillMaxWidth(0.85f)) { Bubble(TextSizeLogic.previewAgent, mine = false) }
        }

        // 3. Reset, only while not at 100%, below the preview so its coming and going moves nothing under the thumb.
        if (TextSizeLogic.showsReset(ts.step)) {
            Box(
                modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp)
                    .clickable(role = Role.Button) { go(TextSizeLogic.defaultStep); focusAfterReset = true },
                contentAlignment = Alignment.CenterStart,
            ) { Text("Reset to default", color = colors.primary, style = MaterialTheme.typography.bodyMedium) }
        }

        val footer = TextSizeLogic.footer +
            (if (TextSizeLogic.showsCapNote(ts.phoneScale, ts.step)) " " + TextSizeLogic.capNote else "")
        Text(footer, style = MaterialTheme.typography.bodySmall, color = colors.onSurfaceVariant)
    }
}

@Composable
private fun StepButton(glyph: String, label: String, glyphSize: Dp, enabled: Boolean, focus: FocusRequester? = null, onClick: () -> Unit) {
    Box(
        modifier = Modifier.size(48.dp)
            .then(if (focus != null) Modifier.focusRequester(focus) else Modifier)
            .alpha(if (enabled) 1f else 0.35f)   // at an end it stays in place, dimmed: never hidden
            .clickable(enabled = enabled, role = Role.Button, onClick = onClick)
            .clearAndSetSemantics {
                contentDescription = label   // TalkBack says "Smaller text" or "Larger text", not the glyph
                role = Role.Button
                if (!enabled) disabled()
            },
        contentAlignment = Alignment.Center,
    ) {
        Text(glyph, fontSize = fixedSp(glyphSize), fontWeight = FontWeight.SemiBold, color = MaterialTheme.colorScheme.primary)
    }
}

/** The board's chat bubble's shape and text (12 corner, 8 by 12 padding, 13 on 18 times the factor, as [boardSp]).
 *  Its colours are the app's theme, not the board's, and its width is 85% of the panel, not of a conversation: the
 *  same text size as a direct message, not always the same line breaks (review 2). */
@Composable
private fun Bubble(text: String, mine: Boolean) {
    val colors = MaterialTheme.colorScheme
    val shape = RoundedCornerShape(12.dp)
    val base = Modifier
    val drawn = if (mine) base.border(1.dp, colors.outlineVariant, shape).background(colors.surface, shape)
    else base.background(colors.surfaceVariant, shape)
    Text(
        text,
        // Exactly the board's message at this step: its rem is linear, our sp is not (see appDensity).
        fontSize = boardSp(TextSizeLogic.messageSize),
        lineHeight = boardSp(TextSizeLogic.messageLeading),
        letterSpacing = 0.sp, // the board's message has normal spacing; M3's bodyLarge adds 0.5 sp (review 3)
        color = colors.onSurface,
        modifier = drawn.padding(horizontal = 12.dp, vertical = 8.dp),
    )
}

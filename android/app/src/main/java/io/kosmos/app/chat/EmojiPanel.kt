package io.kosmos.app.chat

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.sizeIn
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.paneTitle
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import io.kosmos.app.board.ChatEmoji

/** kosmos#8046 audit item 8: the emoji face inside the message box (the iPhone's ComposerEmojiButton, the board's
 *  .emojibtn), a 44 dp target. With the panel open it is a keyboard, and takes the person back to typing. */
@Composable
internal fun EmojiButton(open: Boolean, p: ChatPalette, onClick: () -> Unit) {
    // The iPhone's accessibility hint is TalkBack's click label ("double-tap to ..."), only while it opens the panel.
    Box(Modifier.sizeIn(minWidth = 44.dp, minHeight = 44.dp).clip(CircleShape)
        .clickable(role = Role.Button, onClickLabel = if (open) null else ChatEmoji.buttonClickLabel, onClick = onClick)
        .clearAndSetSemantics { contentDescription = if (open) ChatEmoji.keyboardLabel else ChatEmoji.buttonLabel },
        contentAlignment = Alignment.Center) {
        if (open) KeyboardGlyph(p.secondary) else FaceGlyph(p.secondary)
    }
}

/** A smiling face, 20 dp, drawn (the app carries no icon set): the iPhone's face.smiling; with [plus], its More (a small
 *  plus at the top right, as the iPhone's). */
@Composable
internal fun FaceGlyph(color: Color, plus: Boolean = false) = Canvas(Modifier.size(20.dp)) {
    val w = size.minDimension
    val line = w * 0.08f
    drawCircle(color, radius = w / 2 - line / 2, style = Stroke(line))
    drawCircle(color, radius = w * 0.06f, center = Offset(w * 0.35f, w * 0.40f))
    drawCircle(color, radius = w * 0.06f, center = Offset(w * 0.65f, w * 0.40f))
    drawArc(color, startAngle = 20f, sweepAngle = 140f, useCenter = false, topLeft = Offset(w * 0.28f, w * 0.30f),
        size = Size(w * 0.44f, w * 0.40f), style = Stroke(line, cap = StrokeCap.Round))
    if (plus) {
        // Inside the canvas (arms to 0.98w and 0.02w), over the face's ring at its top right, as the iPhone's overlay.
        val c = Offset(w * 0.86f, w * 0.14f); val r = w * 0.2f
        drawLine(color, Offset(c.x - r * 0.6f, c.y), Offset(c.x + r * 0.6f, c.y), strokeWidth = line, cap = StrokeCap.Round)
        drawLine(color, Offset(c.x, c.y - r * 0.6f), Offset(c.x, c.y + r * 0.6f), strokeWidth = line, cap = StrokeCap.Round)
    }
}

/** A keyboard, 22 by 16 dp, drawn: the iPhone's keyboard symbol. */
@Composable
private fun KeyboardGlyph(color: Color) = Canvas(Modifier.size(22.dp, 16.dp)) {
    val line = size.height * 0.1f
    drawRoundRect(color, topLeft = Offset(line / 2, line / 2), size = Size(size.width - line, size.height - line),
        cornerRadius = CornerRadius(size.height * 0.18f), style = Stroke(line))
    val key = size.height * 0.11f
    for (row in 0..1) for (col in 0..4) {
        drawRect(color, topLeft = Offset(size.width * (0.17f + col * 0.15f), size.height * (0.28f + row * 0.2f)), size = Size(key, key))
    }
    drawRect(color, topLeft = Offset(size.width * 0.3f, size.height * 0.68f), size = Size(size.width * 0.4f, key))
}

/** The board's emoji panel (#pj-emoji, the iPhone's EmojiPanel): the 80 in a grid, eight to a row, in the keyboard's
 *  place while open, 216 dp high as the iPhone's. The glyphs keep one size whatever the text size (the iPhone's fixed
 *  28 pt), so eight always fit a row; each is a 44 dp target that TalkBack names by the emoji itself. */
@Composable
internal fun EmojiPanel(p: ChatPalette, pick: (String) -> Unit, modifier: Modifier = Modifier) {
    // The card colour runs down under the navigation bar, as the iPhone's under the home indicator (its review 8); the
    // composer above keeps the sideways insets, so the panel takes the bottom one only.
    // The grid 216 dp as the iPhone's, but never more than 40% of the screen's height, so in landscape on a phone the
    // conversation keeps room (the rows past it scroll); a navigation bar at the bottom adds its own room under it.
    val tall = minOf(216f, LocalConfiguration.current.screenHeightDp * 0.4f).dp
    EmojiGrid(p, pick, modifier.background(p.card).windowInsetsPadding(WindowInsets.navigationBars.only(WindowInsetsSides.Bottom)).height(tall).semantics { paneTitle = ChatEmoji.panelLabel })
}

/** The grid shared by the panel and More (the iPhone's EmojiPanel and its sheet's picker). */
@Composable
internal fun EmojiGrid(p: ChatPalette, pick: (String) -> Unit, modifier: Modifier = Modifier, marked: Set<String> = emptySet(),
                       spoken: (String) -> String = { it }) {
    val glyph = with(LocalDensity.current) { 28.dp.toSp() }
    // 4 dp at the sides, so at 360 dp wide and wider each of the eight is at least 44 dp wide (always 44 dp high).
    LazyVerticalGrid(GridCells.Fixed(ChatEmoji.perRow), modifier.fillMaxWidth(), contentPadding = PaddingValues(horizontal = 4.dp, vertical = 8.dp)) {
        items(ChatEmoji.all, key = { it }) { e ->
            // The person's own in their bubble colour, as the quick row marks it (the iPhone adds a gold ring; Android's
            // reactions mark the person's own by colour alone, the pills too).
            Box(Modifier.heightIn(min = 44.dp).fillMaxWidth().clip(RoundedCornerShape(12.dp))
                .background(if (e in marked) p.personBubble else Color.Transparent)
                .clickable(role = Role.Button) { pick(e) }
                .clearAndSetSemantics { contentDescription = spoken(e); role = Role.Button },
                contentAlignment = Alignment.Center) { Text(e, fontSize = glyph, lineHeight = glyph) }
        }
    }
}
